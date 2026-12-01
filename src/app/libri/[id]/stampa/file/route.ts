import { NextResponse } from "next/server";
import { downloadEdition, editionFiles, editionReport, readEdition, readEditionFile } from "@/lib/kdp/print-editions";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const query = new URL(request.url).searchParams;
  const version = query.get("version") ?? "";
  const file = query.get("file");
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(version)) return new Response(null, { status: 404 });
  if (file !== "zip" && file !== "interior" && file !== "cover" && file !== "report") return new Response(null, { status: 404 });
  const client = await createClient();
  const { data } = await client.auth.getUser();
  if (!data.user) return new Response(null, { status: 401 });
  const row = await readEdition(client, id, version);
  const report = row && editionReport(row);
  if (!row || !report || (file === "cover" && !report.coverMode) || (file === "zip" && !report.coverMode)) {
    return new Response(null, { status: 404 });
  }
  try {
    const zip = await downloadEdition(client, row);
    const bytes = file === "zip" ? zip : readEditionFile(zip, editionFiles[file], report);
    const contentType = file === "zip" ? "application/zip" : file === "report" ? "application/json" : "application/pdf";
    const name = (row.file_name ?? `stampa-${version}.zip`).replace(/[^a-zA-Z0-9._-]/g, "");
    const filename = file === "zip" ? name : name.replace(/\.zip$/, `-${editionFiles[file]}`);
    let position = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (position === bytes.length) { controller.close(); return; }
        const next = bytes.subarray(position, position + 64 * 1024);
        position += next.byteLength;
        controller.enqueue(next);
      },
    });
    return new Response(body, {
      headers: {
        "Cache-Control": "private, no-store", "Content-Type": contentType,
        "Content-Disposition": `${query.get("preview") === "1" && contentType === "application/pdf" ? "inline" : "attachment"}; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Il file non è disponibile o la verifica di integrità è fallita." }, { status: 409 });
  }
}
