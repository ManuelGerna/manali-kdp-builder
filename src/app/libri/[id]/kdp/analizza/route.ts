import { NextResponse } from "next/server";
import { marketplaces } from "@/lib/kdp/publishing-fields";
import { readAIConfig } from "@/lib/kdp/publishing-openai";
import { runPublishingAnalysis, type AnalysisOperation } from "@/lib/kdp/publishing-pipeline";
import { publishingBook, publishingSession, readPublishingEditions } from "@/lib/kdp/publishing-repository";

export const runtime = "nodejs";
export const maxDuration = 300;
const operations = ["full", "market", "keywords", "metadata", "pricing"];

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site" ||
    !request.headers.get("content-type")?.startsWith("application/json")) return fail("Richiesta non valida.", 403);
  try {
    const { client, user } = await publishingSession();
    if (!user) return fail("Accesso richiesto.", 401);
    const { id } = await context.params;
    const book = await publishingBook(client, id);
    if (!book || book.archived_at || book.status === "archived") return fail("Libro non disponibile.", 404);
    const payload = await request.json();
    const marketplace = marketplaces.find(value => value === payload?.marketplace);
    if (payload?.consent !== true || !marketplace || !operations.includes(payload?.operation)) return fail("Conferma il consenso e il marketplace.", 422);
    const ai = readAIConfig();
    if (!ai.config) return fail(ai.notice, 503);
    const { snapshot, editions } = await readPublishingEditions(client, id);
    if (!snapshot) return fail("L’analisi integrale è disponibile per i libri editoriali V1/V2.", 422);
    const encode = new TextEncoder();
    let connected = true;
    return new Response(new ReadableStream({
      async start(controller) {
        const send = (event: Record<string, string>) => {
          if (connected) controller.enqueue(encode.encode(JSON.stringify(event) + "\n"));
        };
        try {
          send({ progress: "Snapshot del manoscritto acquisito. Verifica cache e budget." });
          const run = await runPublishingAnalysis({ userId: user.id, book, snapshot, marketplace,
            operation: payload.operation as AnalysisOperation,
            pages: editions.find(edition => edition.current)?.pages ?? null,
            progress: progress => send({ progress }),
          });
          send({ run });
        } catch (error) {
          send({ error: error instanceof Error ? error.message : "Analisi interrotta." });
        } finally {
          if (connected) controller.close();
        }
      },
      cancel() { connected = false; },
    }), { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "private, no-store" } });
  } catch {
    return fail("Impossibile avviare l’analisi. Il flusso manuale resta disponibile.", 422);
  }
}
