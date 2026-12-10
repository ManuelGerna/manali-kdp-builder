import { NextResponse } from "next/server";
import type { CoverInput } from "@/lib/kdp/print-cover";
import { readPrintSnapshot, savePrintEdition } from "@/lib/kdp/print-editions";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 120;
const MAX_REQUEST = 4 * 1024 * 1024;

async function boundedForm(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Richiesta vuota.");
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REQUEST) {
      await reader.cancel();
      throw new Error("Limite di upload: 4 MiB complessivi.");
    }
    chunks.push(Uint8Array.from(value));
  }
  return new Response(new Blob(chunks), { headers: { "Content-Type": request.headers.get("content-type")! } }).formData();
}

async function readFile(form: FormData, name: string) {
  const file = form.get(name);
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_REQUEST) throw new Error("Seleziona un file valido. Limite totale: 4 MiB.");
  return new Uint8Array(await file.arrayBuffer());
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
  // Browser requests originate from the workspace. This also rejects cross-site HTML form submissions.
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site" ||
      !request.headers.get("content-type")?.startsWith("multipart/form-data;")) return fail("Richiesta non valida.", 403);
  if (Number(request.headers.get("content-length")) > MAX_REQUEST) return fail("Limite di upload: 4 MiB complessivi.", 413);
  const { id } = await context.params;
  const client = await createClient();
  const { data } = await client.auth.getUser();
  if (!data.user) return fail("Accesso richiesto.", 401);
  try {
    const snapshot = await readPrintSnapshot(client, id);
    if (!snapshot) return fail("Libro editoriale non accessibile o flusso definitivo non disponibile.", 404);
    const form = await boundedForm(request);
    const field = (name: string) => {
      const value = form.get(name);
      return typeof value === "string" ? value.slice(0, 4000) : "";
    };
    const mode = field("mode");
    if (mode === "settings") {
      const preset = field("preset");
      const tocLevel = Number(field("tocLevel"));
      if (!["classic", "ornamental", "essential"].includes(preset) || ![0, 1, 2].includes(tocLevel)) {
        return fail("Impostazioni stampa non valide.", 422);
      }
      if (snapshot.book.archived_at || snapshot.book.status === "archived") return fail("Ripristina il libro prima di modificare le impostazioni.", 409);
      if (field("settingsRevision") !== snapshot.settings.updated_at) return fail("Le impostazioni sono cambiate. Ricarica la pagina e riprova.", 409);
      const { error, data: updated } = await client.from("kdp_book_settings").update({
        print_options: { preset, tocLevel, ornaments: field("ornaments") === "on",
          ...(field("illustratedOpening") === "on" ? { illustratedOpening: true } : {}) },
        page_numbering: field("pageNumbering") === "on",
        header_enabled: field("header") === "on",
        footer_enabled: field("footer") === "on",
      }).eq("book_id", id).eq("updated_at", snapshot.settings.updated_at).select("id").maybeSingle();
      if (error || !updated) return fail("Impostazioni non salvate. Ricarica la pagina e riprova.", 409);
      return NextResponse.json({ saved: true });
    }
    let cover: { sourceEdition: string; input: CoverInput } | undefined;
    if (mode === "import" || mode === "compose") {
      const sourceEdition = field("sourceEdition");
      if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(sourceEdition)) return fail("Seleziona un interno valido.", 422);
      const input: CoverInput = mode === "import"
        ? { mode, bytes: await readFile(form, "pdf"), reviewed: field("reviewed") === "on" }
        : { mode, front: await readFile(form, "front"), back: await readFile(form, "back"),
            background: field("background"), ink: field("ink"), spine: field("spine"), author: field("author"), blurb: field("blurb") };
      if (input.mode === "compose" && input.front.length + input.back.length > MAX_REQUEST) return fail("Limite di upload: 4 MiB complessivi.", 413);
      cover = { sourceEdition, input };
    } else if (mode !== "interior") {
      return fail("Operazione non riconosciuta.", 422);
    }
    const report = await savePrintEdition(client, data.user.id, snapshot, cover);
    return NextResponse.json({ version: report.version });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Generazione fallita.", 422);
  }
}
