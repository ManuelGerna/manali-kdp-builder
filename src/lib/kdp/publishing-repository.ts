import "server-only";
import { createClient as createSupabase } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { Database, Json, Tables } from "@/types/database";
import { coverCopyVersion, editionReport, isCurrentEdition, readPrintSnapshot, snapshotVersion } from "./print-editions";
import { amazonUrl, centralizedFields, confirmations, isIsoDate, kdpDecimal, marketplaces, missingMetadata, publicationStatuses, validateMetadata, type Metadata } from "./publishing-fields";
import { calculatePaperback, costOfPrint, kdpCurrency } from "./publishing-pricing";
import type { PrintConfig } from "./print-specs";

type Client = SupabaseClient<Database>;
export type PublishingBook = Pick<Tables<"kdp_books">, "id" | "title" | "subtitle" | "author_name" | "language" | "archived_at" | "status" | "updated_at"> &
  Partial<Pick<Tables<"kdp_books">, "series_id">>;
export const asJson = (value: unknown) => value as Json;
export const uuidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function aiService() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return createSupabase<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export async function publishingSession() {
  const client = await createClient();
  const { data } = await client.auth.getUser();
  return { client, user: data.user };
}

export async function publishingBook(client: Client, id: string): Promise<PublishingBook | null> {
  if (!uuidPattern.test(id)) return null;
  const { data, error } = await client.from("kdp_books").select("id,title,subtitle,author_name,language,archived_at,status,updated_at,series_id").eq("id", id).maybeSingle();
  if (error) throw new Error("Impossibile leggere il libro.");
  return data;
}

export function defaultMetadata(book: PublishingBook): Metadata {
  return { approved: [], values: { title: book.title, subtitle: book.subtitle ?? "", author: book.author_name,
    language: ({ it: "Italiano", en: "Inglese" } as Record<string, string>)[book.language] ?? book.language, marketplace: "Amazon.it" } };
}

function withBookIdentity(book: PublishingBook, metadata: Metadata, seriesName?: string): Metadata {
  const defaults = defaultMetadata(book).values;
  const identity: Record<string,string> = { title: defaults.title, subtitle: defaults.subtitle, author: defaults.author, language: defaults.language };
  if (book.series_id) identity.series = seriesName ?? "";
  const changed = Object.keys(identity).filter(key => identity[key] !== (metadata.values[key] ?? ""));
  return {
    values: { ...metadata.values, ...identity },
    approved: metadata.approved.filter(key => !changed.includes(key)),
  };
}

export async function readPublishingMetadata(client: Client, book: PublishingBook) {
  const [stored, series] = await Promise.all([
    client.from("kdp_publishing_metadata").select("*").eq("book_id", book.id).maybeSingle(),
    book.series_id ? client.from("kdp_series").select("name").eq("id",book.series_id).maybeSingle() : null,
  ]);
  if (stored.error || series?.error) throw new Error("Metadati non disponibili. Verifica la migrazione del centro pubblicazione.");
  return { revision: stored.data?.revision ?? 0,
    metadata: withBookIdentity(book, stored.data ? validateMetadata(stored.data.document) : defaultMetadata(book), series?.data?.name) };
}

export async function savePublishingMetadata(client: Client, book: PublishingBook, revision: unknown, input: unknown, expectedBookUpdatedAt: unknown) {
  if (!Number.isSafeInteger(revision) || Number(revision) < 0) throw new Error("Revisione non valida.");
  const requested = validateMetadata(input);
  const current = await readPublishingMetadata(client, book);
  if (current.revision !== Number(revision)) throw new Error("I metadati sono cambiati. Ricarica e riprova.");
  const values = { ...requested.values };
  for (const key of centralizedFields) values[key] = current.metadata.values[key] ?? "";
  if (book.series_id) values.series = "";
  const metadata = validateMetadata({ values, approved: requested.approved.filter(key =>
    !centralizedFields.includes(key) || (requested.values[key] === current.metadata.values[key])) });
  if (book.archived_at || book.status === "archived") throw new Error("Ripristina il libro per modificare i metadati.");
  if (typeof expectedBookUpdatedAt !== "string" || !expectedBookUpdatedAt) throw new Error("Versione del libro mancante. Ricarica la pagina.");
  const result = await client.rpc("kdp_save_publishing_metadata", { p_book_id: book.id, p_expected_book_updated_at: expectedBookUpdatedAt,
    p_expected_revision: Number(revision), p_document: asJson(metadata) });
  if (result.error || !result.data) throw new Error("Salvataggio non confermato. Libro o metadati potrebbero essere cambiati: ricarica prima di riprovare.");
  return { revision: result.data, metadata: withBookIdentity(book, metadata, current.metadata.values.series) };
}

export type PublishingEdition = {
  id: string; pages: number; createdAt: string; config: PrintConfig; current: boolean; complete: boolean;
  checkState: string; checks: { name: string; state: string; detail: string }[];
};

export function qualifyEdition(report: { coverMode: unknown; checks: { state: string }[] }, current: boolean, validation: string) {
  return current && Boolean(report.coverMode) && ["passed", "warning"].includes(validation) && !report.checks.some(check => check.state === "failed");
}

export async function readPublishingEditions(client: Client, bookId: string, includeId?: string) {
  const snapshot = await readPrintSnapshot(client, bookId);
  if (!snapshot) return { snapshot, editions: [] as PublishingEdition[] };
  const query = () => client.from("kdp_exports").select("*").eq("book_id", bookId).eq("export_type", "print_edition");
  const [latest, selected] = await Promise.all([
    query().order("created_at", { ascending: false }).limit(50),
    includeId && uuidPattern.test(includeId) ? query().eq("id", includeId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  if (latest.error || selected.error || !latest.data) throw new Error("Storico stampa non disponibile.");
  const rows = selected.data && !latest.data.some(row => row.id === selected.data?.id) ? [...latest.data, selected.data] : latest.data;
  const hash = snapshotVersion(snapshot);
  const candidates = rows.flatMap(row => {
    const report = editionReport(row);
    if (!report?.settings || !Number.isInteger(report.pages) || report.pages < 1) return [];
    const current = isCurrentEdition(report, hash, coverCopyVersion(snapshot));
    return [{
      id: row.id, pages: report.pages, createdAt: row.created_at, config: report.settings as unknown as PrintConfig,
      current, path: qualifyEdition(report, current, row.validation_status) && report.hashes["interno.pdf"] &&
        report.hashes["copertina.pdf"] ? row.file_path : null,
      checkState: row.validation_status, checks: report.checks,
    }];
  });
  const editions: PublishingEdition[] = [];
  const bucket = client.storage.from("kdp-print-editions");
  for (let start = 0; start < candidates.length; start += 6) {
    editions.push(...await Promise.all(candidates.slice(start, start + 6).map(async ({ path, ...edition }) => {
      const exists = path ? await bucket.exists(path) : null;
      return { ...edition, complete: exists?.data === true && !exists.error };
    })));
  }
  return { snapshot, editions };
}

export function publishingGaps(metadata: Metadata, revision: number, edition: PublishingEdition | undefined) {
  const gaps = missingMetadata(metadata);
  if (!revision) gaps.push("Salva i metadati");
  if (!edition?.complete) gaps.push("Seleziona un pacchetto di stampa completo e aggiornato");
  if (edition?.complete) {
    const price = kdpDecimal(metadata.values.price ?? "");
    const cost = kdpDecimal(metadata.values.printCost ?? "") ?? costOfPrint(metadata.values.marketplace, edition.config, edition.pages);
    const economics = cost !== null && price !== null ? calculatePaperback(metadata.values.marketplace, cost, price) : null;
    if (economics && price !== null && price < economics.minimum) gaps.push("Prezzo sotto il minimo stimato KDP");
  }
  return gaps;
}

export async function savePublication(client: Client, book: PublishingBook, payload: Record<string, unknown>) {
  if (book.archived_at || book.status === "archived") throw new Error("Ripristina il libro per aggiornare la pubblicazione.");
  const str = (name: string, limit: number) => {
    const value = payload[name] ?? "";
    if (typeof value !== "string" || value.length > limit) throw new Error("Valore del registro non valido.");
    return value.trim();
  };
  const status = str("status", 16);
  if (!Object.hasOwn(publicationStatuses, status)) throw new Error("Stato non riconosciuto.");
  const entryId = str("entryId", 36);
  const editionId = str("editionId", 36);
  if ([entryId, editionId].some(id => id && !uuidPattern.test(id))) throw new Error("Identificativo non valido.");
  const revision = Number(payload.entryRevision);
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("Revisione del registro non valida.");
  const current = await readPublishingMetadata(client, book);
  const existing = entryId ? await client.from("kdp_publications").select("*").eq("id", entryId).eq("book_id", book.id).maybeSingle() : null;
  if (existing && (!existing.data || existing.error || existing.data.revision !== revision)) throw new Error("Il registro è cambiato. Ricarica la pagina.");
  const previous = existing?.data;
  const frozen = Boolean(previous && previous.submitted_on && previous.metadata_revision);
  if (!frozen && payload.metadataRevision !== current.revision) throw new Error("I metadati sono cambiati. Ricarica la pagina.");
  const values = current.metadata.values;
  const market = frozen ? previous!.marketplace : values.marketplace;
  const currency = kdpCurrency(market);
  if (!currency || !marketplaces.some(value => value === market)) throw new Error("Seleziona il marketplace nei metadati.");
  const asin = str("asin", 10).toUpperCase();
  const amazon = str("amazonUrl", 1000);
  const sent = str("submittedOn", 10) || (frozen ? previous!.submitted_on! : "");
  const published = str("publishedOn", 10);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
  if (asin && !/^[A-Z0-9]{10}$/.test(asin)) throw new Error("ASIN non valido.");
  if (amazon && !amazonUrl(amazon)) throw new Error("Inserisci un URL HTTPS Amazon valido.");
  if ([sent, published].some(date => date && !isIsoDate(date)) || (sent && published && published < sent)) throw new Error("Controlla le date di invio e pubblicazione.");
  if ((sent && sent > today) || (published && published > today)) throw new Error("Registra solo date effettive già trascorse o odierne.");
  if (["submitted", "review", "published"].includes(status) && !sent) throw new Error("Inserisci la data effettiva di invio.");
  if (status === "published" && (!published || !asin || !amazon)) throw new Error("Per registrare la pubblicazione servono data, ASIN e URL Amazon.");
  const checks = payload.checklist as Record<string, unknown> | null;
  const checklist = Object.fromEntries(Object.keys(confirmations).map(key => [key, checks?.[key] === true]));
  let printEditionId = frozen ? previous!.print_edition_id : editionId || null;
  if (!frozen) {
    const { editions } = await readPublishingEditions(client, book.id, editionId);
    const edition = editions.find(item => item.id === editionId);
    if (editionId && !edition?.complete) {
      if (status !== "preparing") throw new Error("Il pacchetto selezionato è obsoleto o incompleto.");
      printEditionId = null;
      checklist.files = false;
    }
    if (["ready", "submitted", "review", "published"].includes(status)) {
      const gaps = publishingGaps(current.metadata, current.revision, edition);
      if (gaps.length || !Object.values(checklist).every(Boolean)) throw new Error(`Completa metadati, file e conferme prima di registrare lo stato. ${gaps.join(" · ")}`);
    }
  }
  const extraIsbn = str("issuedIsbn", 20);
  if (extraIsbn) validateMetadata({ values: { isbn: extraIsbn }, approved: [] });
  const row = {
    book_id: book.id, revision: previous ? revision + 1 : 1, format: "paperback",
    marketplace: market, currency, edition_label: frozen ? previous!.edition_label : values.edition || "",
    isbn: extraIsbn || (frozen ? previous!.isbn : values.isbn || ""), asin,
    metadata_revision: frozen ? previous!.metadata_revision : current.revision || null,
    metadata_snapshot: frozen ? previous!.metadata_snapshot : asJson(current.metadata),
    print_edition_id: printEditionId, list_price: frozen ? previous!.list_price : kdpDecimal(values.price ?? ""),
    submitted_on: sent || null, published_on: published || null, amazon_url: amazon, status,
    checklist: asJson(frozen ? previous!.checklist : checklist), updated_at: new Date().toISOString(),
  };
  const saved = previous ? await client.from("kdp_publications").update(row).eq("id", entryId).eq("book_id", book.id)
    .eq("revision", revision).select("id,revision").maybeSingle()
    : await client.from("kdp_publications").insert(row).select("id,revision").single();
  if (saved.error || !saved.data) throw new Error("Salvataggio del registro non confermato. Verifica la versione corrente.");
  return saved.data;
}
