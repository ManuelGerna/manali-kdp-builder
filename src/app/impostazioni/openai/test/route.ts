import { NextResponse } from "next/server";
import { publishingSession } from "@/lib/kdp/publishing-repository";
import { testAIConnection } from "@/lib/kdp/publishing-pipeline";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site" ||
    request.headers.get("x-kdp-connection-test") !== "1") return NextResponse.json({ error: "Richiesta non valida." }, { status: 403 });
  try {
    const { user } = await publishingSession();
    if (!user) return NextResponse.json({ error: "Accesso richiesto." }, { status: 401 });
    await testAIConnection(user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Test non riuscito." }, { status: 422 });
  }
}
