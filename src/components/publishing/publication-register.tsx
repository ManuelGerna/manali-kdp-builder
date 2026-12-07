"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { confirmations, publicationStatuses, type Metadata } from "@/lib/kdp/publishing-fields";
import type { PublishingEdition } from "@/lib/kdp/publishing-repository";
import type { Tables } from "@/types/database";
import { PublishingField, savePublishingPayload } from "./field-editor";
import { PricingCalculator } from "./pricing-calculator";

type Row = Tables<"kdp_publications">;

export function PublicationRegister({ bookId, revision, metadata, editions, row, gaps, archived, suggestion }: {
  bookId: string; revision: number; metadata: Metadata; editions: PublishingEdition[];
  row?: Row; gaps: string[]; archived: boolean; suggestion?: number;
}) {
  const router = useRouter();
  const frozen = Boolean(row?.submitted_on && row.metadata_revision);
  const historical = editions.find(item => item.id === row?.print_edition_id);
  const [editionId, setEdition] = useState(frozen ? row?.print_edition_id ?? "" :
    historical?.complete ? historical.id : editions.find(item => item.complete)?.id ?? "");
  const [status, setStatus] = useState(row?.status ?? "preparing");
  const [checklist, setChecklist] = useState<Record<string, boolean>>(
    row?.metadata_revision === revision && row.print_edition_id === editionId && historical?.complete
      ? (row.checklist as Record<string, boolean>) : {},
  );
  const [details, setDetails] = useState({ asin: row?.asin ?? "", amazonUrl: row?.amazon_url ?? "",
    submittedOn: row?.submitted_on ?? "", publishedOn: row?.published_on ?? "", issuedIsbn: row?.isbn ?? "" });
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [message, setMessage] = useState("");
  const selected = editions.find(item => item.id === editionId);
  const current = selected?.complete ? selected : undefined;
  const economicEdition = current ?? editions.find(item => item.current);
  const files = (file: string) => `/libri/${bookId}/stampa/file?version=${editionId}&file=${file}`;
  const missing = [...gaps, ...(!current ? ["Pacchetto definitivo coerente"] : []),
    ...Object.entries(confirmations).filter(([key]) => !checklist[key]).map(([, label]) => label)];
  const blocked = pending || archived;
  async function save() {
    setFailure(""); setMessage(""); setPending(true);
    try {
      const result = await savePublishingPayload(bookId, { operation: "publication", entryId: row?.id, entryRevision: row?.revision ?? 0,
        metadataRevision: revision, editionId, status, checklist, ...details });
      setMessage("Registro aggiornato.");
      router.replace(`/libri/${bookId}/pubblicazione?edizione=${result.id}`, { scroll: false });
      router.refresh();
    } catch (error) { setFailure((error as Error).message); }
    finally { setPending(false); }
  }
  return <div className="publishing-stack">
    <Card title="File e validazione dell’edizione">
      <label className="field"><span>Pacchetto da usare</span>
        <select value={editionId} disabled={frozen || blocked} onChange={event => {
          setEdition(event.target.value); setChecklist({}); setStatus("preparing");
        }}>
          <option value="">Seleziona un’edizione</option>
          {editions.map(item => <option key={item.id} value={item.id} disabled={!item.complete && !frozen}>
            {item.id.slice(0, 8)} · {item.pages} pagine · {item.complete ? "Completa e attuale" : !item.current ? "Obsoleta" : "Incompleta"}
          </option>)}
        </select>
      </label>
      {current ? <>
        <p className="page-copy">{current.config.trim_size}″ · {current.config.interior_type} · carta {current.config.paper_type} · {current.config.bleed ? "con bleed" : "senza bleed"} · {current.pages} pagine. Preflight interno {current.checkState === "warning" ? "con avvisi" : "superato"}.</p>
        <div className="card-actions">
          <a className="secondary-button" href={files("interior")}>PDF interno</a>
          <a className="secondary-button" href={files("cover")}>PDF copertina</a>
          <a className="secondary-button" href={files("report")}>Report tecnico</a>
          <a className="button" href={files("zip")}>Pacchetto di stampa ZIP</a>
        </div>
        <details><summary>Esito del preflight interno</summary>
          <ul>{current.checks.filter(check => check.state !== "passed").map((check, index) => <li key={index}>{check.name} · {check.detail}</li>)}</ul>
        </details>
      </> : <p className="form-note">{historical && !historical.current ? "Il file registrato appartiene a uno snapshot precedente. " : ""}Serve un pacchetto attuale con interno e copertina.</p>}
      <div className="card-actions"><Link className="secondary-button" href={`/libri/${bookId}/stampa`}>Stampa definitiva</Link>
        <Link className="secondary-button" href={`/libri/${bookId}/copertina`}>Copertina</Link></div>
    </Card>
    <PricingCalculator key={`${economicEdition?.id}-${revision}`} edition={economicEdition} market={metadata.values.marketplace || "Amazon.it"}
      listPrice={metadata.values.price ?? ""} override={metadata.values.printCost} suggestion={suggestion} />
    <Card title="Checklist e registro manuale">
      <p className="page-copy">I file e i metadati salvati vengono associati a questa registrazione. Dopo l’invio il collegamento resta storico. Per un’altra edizione crea una nuova voce.</p>
      {frozen ? <p>Associazione storica · metadati r{row?.metadata_revision} · stampa {row?.print_edition_id?.slice(0, 8) ?? "—"}</p> : <>
        {Object.entries(confirmations).map(([key, label]) => <label className="publishing-check" key={key}>
          <input type="checkbox" checked={Boolean(checklist[key])} disabled={blocked || (key === "files" && !current)}
            onChange={event => setChecklist(previous => ({ ...previous, [key]: event.target.checked }))} /> {label}
        </label>)}
        {missing.length ? <details><summary>Readiness · {missing.length} verifiche da completare</summary><ul>
          {missing.map((item, index) => <li key={index}>{item}</li>)}</ul></details> :
          <p className="form-note form-note-success">Checklist completa per l’invio manuale.</p>}
      </>}
      <label className="field"><span>Stato registrato a mano</span><select disabled={blocked} value={status} onChange={event => setStatus(event.target.value)}>
        {Object.entries(publicationStatuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select></label>
      <div className="publishing-fields-grid">
        {([["asin", "ASIN", 10], ["issuedIsbn", "ISBN assegnato", 20], ["amazonUrl", "URL pagina Amazon", 1000],
          ["submittedOn", "Data invio (AAAA-MM-GG)", 10], ["publishedOn", "Data pubblicazione (AAAA-MM-GG)", 10]] as const)
          .map(([key, label, max]) => <PublishingField key={key} spec={{ key, label, max }} value={details[key]} disabled={blocked}
            change={value => setDetails(previous => ({ ...previous, [key]: value }))} />)}
      </div>
      <div className="card-actions"><button className="button" type="button" disabled={blocked} onClick={save}>{pending ? "Salvataggio…" : "Salva stato e checklist"}</button>
        {row?.print_edition_id && (frozen || (row.metadata_revision === revision && row.print_edition_id === editionId && current)) &&
          <a className="secondary-button" href={`/libri/${bookId}/pubblicazione/pacchetto?edizione=${row.id}`}>
            {frozen || row.status === "ready" ? "Scarica pacchetto completo KDP" : "Scarica pacchetto per il collaudo KDP"}
          </a>}
        <a href="https://kdp.amazon.com/it_IT/bookshelf" target="_blank" rel="noreferrer" className="secondary-button">Apri Amazon KDP</a>
        {row && <Link className="secondary-button" href={`/libri/${bookId}/pubblicazione?nuova=1`}>Nuova registrazione</Link>}</div>
      {message && <p role="status">{message}</p>}
      {failure && <p className="form-note form-note-error" role="alert">{failure}</p>}
    </Card>
  </div>;
}
