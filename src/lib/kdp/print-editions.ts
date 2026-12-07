import { createHash, randomUUID } from "node:crypto";
import { unzipSync, zipSync } from "fflate";
import { canonicalJson } from "@/lib/kdp/editorial-text-v2";
import { generatePrintCover, type CoverInput } from "@/lib/kdp/print-cover";
import { generatePrintInterior, type PrintCheck } from "@/lib/kdp/print-interior";
import { printOptions, type PrintSnapshot } from "@/lib/kdp/print-source";
import { publicationYear, readEditorialPrint } from "@/lib/kdp/editorial-details";
import type { createClient } from "@/lib/supabase/server";
import type { Json, Tables } from "@/types/database";

export const PRINT_ENGINE_VERSION = 3;
const BUCKET = "kdp-print-editions";
const MAX_ZIP = 50 * 1024 * 1024;
type Client = Awaited<ReturnType<typeof createClient>>;
export type EditionRow = Tables<"kdp_exports">;
export const editionFiles = { interior: "interno.pdf", cover: "copertina.pdf", report: "validazione.json" } as const;
type EditionFile = typeof editionFiles[keyof typeof editionFiles];
type CoverSourceFile = "sorgenti/fronte" | "sorgenti/retro" | "sorgenti/copertina.pdf";
type EditionReport = {
  version: string; book: string; engine: number; snapshot: string; createdAt: string; pages: number;
  parentInterior: string | null; coverMode: CoverInput["mode"] | null; manuscriptStart: number;
  contentVersion: string; settingsVersion: string; assetVersion: string;
  coverSourceHashes: Record<string, string>;
  coverCopyVersion?: string;
  settings: Record<string, unknown>; assetHashes: Record<string, string>;
  hashes: Partial<Record<EditionFile | CoverSourceFile, string>>; interiorChecks: PrintCheck[]; checks: PrintCheck[];
};

export function hashFile(value: Uint8Array | string) {
  return createHash("sha256").update(value).digest("hex");
}

export function snapshotVersion(snapshot: PrintSnapshot) {
  const { book, settings, sections, blocks, assets, importProject, editorial } = snapshot;
  const options = readEditorialPrint(book.editorial_print);
  const fields = editorial?.fields ?? {};
  const automatic = !sections.some(section => section.section_type === "title_page" && section.section_status !== "archived"
    && sections.every(other => other.sort_order >= section.sort_order || other.section_status === "archived"));
  const show = (key: typeof options.hidden[number]) => automatic && !options.hidden.includes(key);
  const visible = {
    series: show("series") ? editorial?.seriesName || fields.series || "" : "",
    volume: show("volume") ? fields.volume || "" : "",
    brand: show("brand") || options.copyright ? fields.brand || "" : "",
    year: show("year") || options.copyright ? publicationYear(fields) : "",
    legal: options.copyright ? [fields.edition,fields.isbn,fields.imprint,fields.contributors] : [],
    logo: show("logo") ? editorial?.seriesLogo ?? null : null,
  };
  const omit = (row: object, ignored: readonly string[]) =>
    Object.fromEntries(Object.entries(row).filter(([key]) => !ignored.includes(key)));
  const withoutAudit = (row: object) => omit(row,["updated_at","updated_by_user_id","updated_by_email"]);
  return hashFile(canonicalJson({
    book: { title:book.title, subtitle:book.subtitle, author:book.author_name, language:book.language, options },
    settings: omit(settings,["updated_at","created_at"]), sections:sections.map(withoutAudit), blocks:blocks.map(withoutAudit), assets,
    importProject, visible,
  }));
}

export function coverCopyVersion(snapshot: PrintSnapshot) {
  return hashFile(canonicalJson({ title:snapshot.book.title, author:snapshot.book.author_name, blurb:snapshot.editorial?.approvedBlurb ?? "" }));
}

export function editionReport(row: Pick<EditionRow, "validation_report">): EditionReport | null {
  const report = (row.validation_report as { edition?: EditionReport } | null)?.edition;
  return typeof report?.snapshot === "string" && typeof report.version === "string" && Array.isArray(report.checks)
    && Array.isArray(report.interiorChecks) && report.hashes && report.assetHashes ? report : null;
}

export function isCurrentEdition(report: EditionReport, snapshot: string, coverCopy?: string) {
  return report.engine === PRINT_ENGINE_VERSION && report.snapshot === snapshot &&
    (!report.coverMode || coverCopy === undefined || report.coverCopyVersion === coverCopy);
}

export async function readPrintSnapshot(client: Client, bookId: string): Promise<PrintSnapshot | null> {
  const { data, error } = await client.rpc("kdp_print_snapshot", { p_book_id: bookId });
  if (error) throw new Error("Impossibile leggere lo snapshot di stampa. Verifica che la migrazione del Task 02 sia applicata.");
  const snapshot = data as unknown as PrintSnapshot | null;
  if (snapshot && !snapshot.settings) throw new Error("Impostazioni KDP mancanti.");
  return snapshot;
}

export const EDITION_HISTORY_SIZE = 30;

export async function readEditions(client: Client, bookId: string, offset = 0) {
  const result = await client.from("kdp_exports").select("*").eq("book_id", bookId)
    .eq("export_type", "print_edition").order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(offset, offset + EDITION_HISTORY_SIZE);
  if (result.error) throw new Error("Storico delle edizioni non disponibile.");
  return result.data;
}

export async function readEdition(client: Client, bookId: string, editionId: string) {
  const result = await client.from("kdp_exports").select("*").eq("book_id", bookId)
    .eq("id", editionId).eq("export_type", "print_edition").maybeSingle();
  if (result.error || !result.data?.file_path) return null;
  return result.data;
}

export async function downloadEdition(client: Client, row: EditionRow) {
  if (!row.file_path) throw new Error("Pacchetto non disponibile.");
  const result = await client.storage.from(BUCKET).download(row.file_path);
  if (result.error || !result.data || result.data.size > MAX_ZIP) throw new Error("Pacchetto non disponibile.");
  const bytes = new Uint8Array(await result.data.arrayBuffer());
  const expected = (row.validation_report as { zipHash?: string } | null)?.zipHash;
  if (!expected || expected !== hashFile(bytes)) throw new Error("Integrità del pacchetto non verificata.");
  return bytes;
}

export function readEditionFile(bytes: Uint8Array, name: EditionFile, report: EditionReport) {
  const files = unzipSync(bytes, { filter: file => file.name === name && file.originalSize <= MAX_ZIP });
  const data = files[name];
  if (!data || report.hashes[name] !== hashFile(data)) throw new Error("File assente o integrità non verificata.");
  return data;
}

async function loadPrintAsset(client: Client, path: string) {
  const result = await client.storage.from("kdp-assets").download(path);
  if (result.error || !result.data || result.data.size > 20 * 1024 * 1024) throw new Error("Asset di stampa non disponibile.");
  const bytes = new Uint8Array(await result.data.arrayBuffer());
  return { bytes, hash: hashFile(bytes) };
}

async function checkAssetVersions(client: Client, snapshot: PrintSnapshot, hashes: Record<string, string>) {
  const assets = new Map(snapshot.assets.map(asset => [asset.id, asset.file_path]));
  // Read sequentially so a large book cannot multiply the peak memory usage.
  for (const [id, hash] of Object.entries(hashes)) {
    const path = assets.get(id);
    if (!path || (await loadPrintAsset(client, path)).hash !== hash) {
      throw new Error("Un’immagine è cambiata durante la generazione. Rigenera l’interno.");
    }
  }
}

export async function savePrintEdition(
  client: Client, actor: string, snapshot: PrintSnapshot,
  cover?: { sourceEdition: string; input: CoverInput },
) {
  const bookId = snapshot.book.id;
  if (snapshot.book.archived_at || snapshot.book.status === "archived") throw new Error("Ripristina il libro prima di esportare.");
  const version = randomUUID();
  const current = snapshotVersion(snapshot);
  let interiorBytes: Uint8Array;
  let interiorChecks: PrintCheck[];
  let count: number;
  let assetHashes: Record<string, string>;
  let manuscriptStart: number;
  if (cover) {
    const row = await readEdition(client, bookId, cover.sourceEdition);
    const previous = row && editionReport(row);
    if (!previous || !row || !isCurrentEdition(previous, current)) {
      throw new Error("L’interno selezionato è obsoleto. Rigeneralo prima di verificare la copertina.");
    }
    interiorBytes = readEditionFile(await downloadEdition(client, row), editionFiles.interior, previous);
    ({ interiorChecks, pages: count, assetHashes, manuscriptStart } = previous);
  } else {
    const interior = await generatePrintInterior(snapshot, path => loadPrintAsset(client, path));
    ({ bytes: interiorBytes, checks: interiorChecks, count, imageHashes: assetHashes, manuscriptStart } = interior);
  }
  const full = cover ? await generatePrintCover(snapshot.settings, count, cover.input) : null;
  const checks: PrintCheck[] = [
    ...interiorChecks, ...(full?.checks ?? []),
    { name: "Corrispondenza interno e copertina", state: full ? "passed" : "not_checked",
      detail: full ? "Copertina verificata sul conteggio e sulle impostazioni dello stesso interno archiviato." : "Copertina da aggiungere al pacchetto." },
    { name: "Amazon Print Previewer", state: "not_checked", detail: "Caricare i file in KDP per la verifica esterna. Il preflight interno non equivale all’approvazione Amazon." },
  ];
  const s = snapshot.settings;
  const { trim_size, bleed, interior_type, paper_type, body_font, heading_font, body_font_size, line_height,
    margin_top, margin_bottom, margin_inner, margin_outer, page_numbering, header_enabled, footer_enabled } = s;
  const settings = { trim_size, bleed, interior_type, paper_type, body_font, heading_font, body_font_size, line_height,
    margin_top, margin_bottom, margin_inner, margin_outer, page_numbering, header_enabled, footer_enabled, ...printOptions(s.print_options) };
  const report: EditionReport = {
    book: bookId, version, engine: PRINT_ENGINE_VERSION, snapshot: current, createdAt: new Date().toISOString(),
    pages: count, parentInterior: cover?.sourceEdition ?? null, coverMode: cover?.input.mode ?? null,
    manuscriptStart, settings, assetHashes, interiorChecks, checks, ...(cover ? { coverCopyVersion:coverCopyVersion(snapshot) } : {}),
    contentVersion: hashFile(canonicalJson({ title: snapshot.book.title, subtitle: snapshot.book.subtitle,
      author: snapshot.book.author_name, sections: snapshot.sections, blocks: snapshot.blocks })),
    settingsVersion: hashFile(canonicalJson(settings)),
    assetVersion: hashFile(canonicalJson(assetHashes)),
    coverSourceHashes: !cover ? {} : cover.input.mode === "import"
      ? { importedPdf: hashFile(cover.input.bytes) }
      : { front: hashFile(cover.input.front), back: hashFile(cover.input.back) },
    hashes: { [editionFiles.interior]: hashFile(interiorBytes) },
  };
  const payload: Record<string, Uint8Array> = { [editionFiles.interior]: interiorBytes };
  if (full) {
    payload[editionFiles.cover] = full.bytes;
    report.hashes[editionFiles.cover] = hashFile(full.bytes);
  }
  if (cover?.input.mode === "compose") {
    payload["sorgenti/fronte"] = cover.input.front;
    payload["sorgenti/retro"] = cover.input.back;
    report.hashes["sorgenti/fronte"] = hashFile(cover.input.front);
    report.hashes["sorgenti/retro"] = hashFile(cover.input.back);
  }
  if (cover?.input.mode === "import") {
    payload["sorgenti/copertina.pdf"] = cover.input.bytes;
    report.hashes["sorgenti/copertina.pdf"] = hashFile(cover.input.bytes);
  }
  const reportBytes = new TextEncoder().encode(JSON.stringify(report, null, 2));
  report.hashes[editionFiles.report] = hashFile(reportBytes);
  payload[editionFiles.report] = reportBytes;
  const zip = zipSync(payload, { level: 0 });
  if (zip.length > MAX_ZIP - 1024) throw new Error("Pacchetto superiore al limite di archiviazione di 50 MiB.");
  await checkAssetVersions(client, snapshot, assetHashes);
  const filePath = `${bookId}/${actor}/${version}.zip`;
  const bucket = client.storage.from(BUCKET);
  const upload = await bucket.upload(filePath, zip, { contentType: "application/zip", upsert: false });
  if (upload.error) throw new Error("Impossibile archiviare privatamente i file di stampa.");
  try {
    const latest = await readPrintSnapshot(client, bookId);
    if (!latest || snapshotVersion(latest) !== current || (cover && coverCopyVersion(latest) !== report.coverCopyVersion)) {
      throw new Error("Il libro è cambiato durante la generazione. Rigenera sul contenuto aggiornato.");
    }
    const slug = snapshot.book.title.normalize("NFKD").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 64) || "libro";
    const row = await client.from("kdp_exports").insert({
      id: version, book_id: bookId, export_type: "print_edition", file_name: `${slug}-stampa-${version.slice(0, 8)}.zip`,
      file_path: filePath, print_created_by: actor, page_count: count, created_at: report.createdAt,
      validation_status: checks.some(check => check.state === "warning") ? "warning" : "passed",
      validation_report: { edition: report, zipHash: hashFile(zip) } as unknown as Json,
    });
    if (row.error) throw new Error("Archivio non confermato. Verifica lo storico prima di riprovare.");
  } catch (error) {
    // Storage RLS refuses deletion when the insert succeeded but its response was lost.
    await bucket.remove([filePath]).catch(() => undefined);
    throw error;
  }
  return report;
}
