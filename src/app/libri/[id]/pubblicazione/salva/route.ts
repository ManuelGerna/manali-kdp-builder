import { NextResponse } from "next/server";
import { publishingBook, publishingSession, savePublication, savePublishingMetadata } from "@/lib/kdp/publishing-repository";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site" ||
    !request.headers.get("content-type")?.startsWith("application/json")) return fail("Richiesta non valida.", 403);
  try {
    const { client, user } = await publishingSession();
    if (!user) return fail("Accesso richiesto.", 401);
    const book = await publishingBook(client, (await context.params).id);
    if (!book) return fail("Libro non trovato.", 404);
    if (Number(request.headers.get("content-length")) > 48_000) return fail("Richiesta troppo grande.", 413);
    const raw = await request.text();
    if (raw.length > 48_000) return fail("Richiesta troppo grande.", 413);
    const input = JSON.parse(raw);
    if (input?.operation === "metadata") return NextResponse.json(await savePublishingMetadata(client, book, input.revision, input.metadata, input.bookUpdatedAt));
    if (input?.operation === "publication") return NextResponse.json(await savePublication(client, book, input));
    return fail("Operazione non riconosciuta.", 422);
  } catch (error) {
    return fail(error instanceof Error && !(error instanceof SyntaxError) ? error.message : "Salvataggio non disponibile.", 422);
  }
}
