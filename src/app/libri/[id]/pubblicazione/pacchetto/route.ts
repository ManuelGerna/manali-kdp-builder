import { NextResponse } from "next/server";
import { zipSync } from "fflate";
import { allFields, confirmations, validateMetadata } from "@/lib/kdp/publishing-fields";
import { publishingBook, publishingSession, qualifyEdition, readPublishingMetadata, uuidPattern } from "@/lib/kdp/publishing-repository";
import { coverCopyVersion, downloadEdition, editionFiles, editionReport, isCurrentEdition,
  readEdition, readEditionFile, readPrintSnapshot, snapshotVersion } from "@/lib/kdp/print-editions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const fail = (error: string, status = 409) => NextResponse.json({error}, {status});
  const { id } = await params;
  const entry = new URL(request.url).searchParams.get("edizione") ?? "";
  if (!uuidPattern.test(entry)) return fail("Registrazione non trovata.",404);
  const {client,user} = await publishingSession();
  if (!user) return fail("Accedi al KDP Builder.",401);
  try {
    const book = await publishingBook(client,id);
    if (!book) return fail("Libro non accessibile.",404);
    const {data:row,error} = await client.from("kdp_publications").select("*").eq("book_id",id).eq("id",entry).maybeSingle();
    if (error || !row?.print_edition_id || !row.metadata_revision) return fail("Salva la registrazione con file e metadati selezionati.");
    const checklist = (row.checklist as Record<string,boolean> | null) ?? {};
    const allConfirmed = Object.keys(confirmations).every(key => checklist[key] === true);
    const edition = await readEdition(client,id,row.print_edition_id);
    const report = edition && editionReport(edition);
    if (!edition || !report?.coverMode) return fail("Interno o copertina non disponibili.");
    let metadata = row.metadata_snapshot ? validateMetadata(row.metadata_snapshot) : null;
    if (!row.submitted_on) {
      const [current,print] = await Promise.all([readPublishingMetadata(client,book),readPrintSnapshot(client,id)]);
      if (!metadata || !print || current.revision!==row.metadata_revision ||
        JSON.stringify(current.metadata.values)!==JSON.stringify(metadata.values) ||
        !qualifyEdition(report,isCurrentEdition(report,snapshotVersion(print),coverCopyVersion(print)),edition.validation_status)) {
        return fail("La registrazione selezionata usa metadati o file superati. Aggiornala prima di esportare.");
      }
    } else if (!metadata) {
      const history = await client.from("kdp_publishing_versions").select("document").eq("book_id",id).eq("revision",row.metadata_revision).maybeSingle();
      if (!history.data || history.error) return fail("Revisione storica dei metadati non disponibile.");
      metadata = validateMetadata(history.data.document);
    }
    if (!metadata) return fail("Metadati non disponibili.");
    const bytes = await downloadEdition(client,edition);
    const json = (value:unknown) => new TextEncoder().encode(JSON.stringify(value,null,2));
    const descriptors = allFields.filter(field => field.key !== "marketNotes");
    const values = Object.fromEntries(descriptors.map(field => [field.key,metadata.values[field.key] || ""]));
    const zip = zipSync({
      [editionFiles.interior]: readEditionFile(bytes,editionFiles.interior,report),
      [editionFiles.cover]: readEditionFile(bytes,editionFiles.cover,report),
      [editionFiles.report]: readEditionFile(bytes,editionFiles.report,report),
      "metadati-kdp.json":json({values,approved:metadata.approved}),
      "versioni.json":json({bookId:id,entryId:row.id,metadataRevision:row.metadata_revision,printEditionId:report.version,
        printSnapshot:report.snapshot,printEngine:report.engine,hashes:report.hashes}),
      "checklist.json":json({status:row.status,ready:allConfirmed && (row.status==="ready"||Boolean(row.submitted_on)),
        confirmations,checklist,amazonPrintPreviewer:checklist.files ? "Confermato nel registro" : "Da eseguire su Amazon KDP"}),
    },{level:0});
    let offset=0;
    const body = new ReadableStream<Uint8Array>({pull(controller) {
      if (offset >= zip.length) { controller.close(); return; }
      const chunk = zip.subarray(offset,offset+65536);
      offset += chunk.length;
      controller.enqueue(chunk);
    }});
    return new Response(body,{headers:{"Cache-Control":"private, no-store","Content-Type":"application/zip",
      "Content-Disposition":`attachment; filename="pacchetto-kdp-${entry.slice(0,8)}.zip"`,"X-Content-Type-Options":"nosniff"}});
  } catch { return fail("Pacchetto non disponibile o verifica di integrità fallita."); }
}
