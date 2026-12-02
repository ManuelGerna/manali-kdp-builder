import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { AnalysisControls } from "./analysis-controls";
import { MetadataEditor } from "./field-editor";
import { PricingCalculator } from "./pricing-calculator";
import { PublicationRegister } from "./publication-register";
import { readAIConfig, PROMPT_VERSION } from "@/lib/kdp/publishing-openai";
import { manuscriptForAnalysis } from "@/lib/kdp/publishing-manuscript";
import { publishingBook, publishingGaps, publishingSession, readPublishingEditions, readPublishingMetadata, uuidPattern } from "@/lib/kdp/publishing-repository";
import { publicationStatuses, validateMetadata, type PublicationStatus } from "@/lib/kdp/publishing-fields";
import type { ManuscriptInsight, MarketReport, Proposal } from "@/lib/kdp/publishing-ai-schema";
import type { Tables } from "@/types/database";

export const publishingDate = (value: string) => new Intl.DateTimeFormat("it-IT", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Rome",
}).format(new Date(value));

function AnalysisResults({ run, stale }: { run: Tables<"kdp_ai_runs">; stale: boolean }) {
  const manuscript = (run.manuscript ?? []) as unknown as ManuscriptInsight[];
  const market = run.market as unknown as MarketReport | null;
  const result = run.result as unknown as Proposal | null;
  const context = run.context as Record<string, unknown>;
  const found = (value: string) => value || "Non disponibile";
  return <>
    <Card title="Panoramica analisi">
      <p className="page-copy">{publishingDate(run.started_at)} · {String(context.marketplace)} · {String(context.model)} · {String(context.prompt)}</p>
      {stale && <p className="form-note form-note-warning">Analisi riferita a un manoscritto o a una configurazione precedente. Le proposte restano consultabili nello storico.</p>}
      {manuscript.map((part, index) => <details key={index} open={index === 0}>
        <summary>{manuscript.length > 1 ? `Parte ${index + 1} · ` : ""}{part.subject}</summary>
        <dl className="publishing-facts">
          {[
            ["Argomenti secondari", part.secondary.join(" · ")], ["Pubblico", part.audience], ["Esigenze", part.needs.join(" · ")],
            ["Elementi distintivi", part.distinctions.join(" · ")], ["Benefici percepiti", part.benefits.join(" · ")],
            ["Intenti", part.intents.join(" · ")], ["Posizionamento", part.positioning], ["Affermazioni da verificare", part.risks.join(" · ")],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{found(value)}</dd></div>)}
        </dl>
      </details>)}
      {result?.differentiation.length ? <details><summary>Suggerimenti di differenziazione</summary><ul>{result.differentiation.map((item, i) => <li key={i}>{item}</li>)}</ul></details> : null}
    </Card>
    <Card title="Ricerca di mercato e concorrenti">
      {market ? <>
        <p className="page-copy">Rilevazione {publishingDate(market.observedAt)} · {market.marketplace}.</p>
        {market.limitation && <p className="form-note">{market.limitation}</p>}
        {market.competitors.map(item => <details key={item.url}><summary>{item.title}</summary>
          {item.subtitle && <p>{item.subtitle}</p>}
          <p>{item.evidence}</p>
          <dl className="publishing-facts">{[
            ["Formati", item.formats], ["Prezzo osservato", item.price], ["Valutazione", item.rating],
            ["Recensioni", item.reviews], ["Classifica", item.rank], ["Categoria osservata", item.category],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{found(value)}</dd></div>)}</dl>
          <a href={item.url} target="_blank" rel="noreferrer">Verifica la scheda Amazon</a>
        </details>)}
        {market.signals.length > 0 && <ul>{market.signals.map((item, index) => <li key={index}>
          {item.observation} · <a href={item.url} target="_blank" rel="noreferrer">Fonte</a>
        </li>)}</ul>}
      </> : <p className="page-copy">Ricerca non disponibile.</p>}
    </Card>
    <Card title="Keyword Intelligence">
      <p className="page-copy">I punteggi esprimono una valutazione qualitativa. Gli indicatori di competizione si limitano a evidenze osservabili e verificabili.</p>
      {result?.finalKeywords.length ? <p><strong>Set proposto</strong> · {result.finalKeywords.join(" · ")}</p> : null}
      {result?.keywords.map((item, index) => <details key={index}><summary>{item.phrase} · {item.score}/100</summary>
        <dl className="publishing-facts">{[
          ["Intento", item.intent], ["Pertinenza", item.relevance], ["Motivazione", item.rationale],
          ["Concorrenza osservabile", item.competition], ["Limiti", item.limitations],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{found(value)}</dd></div>)}</dl>
        {item.evidenceUrl ? <a href={item.evidenceUrl} target="_blank" rel="noreferrer">Evidenza</a> : <small>Evidenza web non disponibile</small>}
      </details>)}
      {result?.categories.length ? <details><summary>Percorsi categoria suggeriti</summary>{result.categories.map((category, index) =>
        <p key={index}><strong>{category.path}</strong> · da confermare in KDP · {category.rationale} {category.evidenceUrl &&
          <a href={category.evidenceUrl} target="_blank" rel="noreferrer">Evidenza</a>}</p>)}</details> : null}
    </Card>
    {result?.priceRationale && <Card title="Motivazione della proposta di prezzo"><p>{result.priceRationale}</p></Card>}
  </>;
}

export async function PublishingWorkspace({ id, mode, analysisId, publicationId, newPublication }: {
  id: string; mode: "seo" | "publishing"; analysisId?: string; publicationId?: string; newPublication?: boolean;
}) {
  const { client, user } = await publishingSession();
  if (!user) redirect("/login");
  const book = await publishingBook(client, id);
  if (!book) notFound();
  const base = `/libri/${id}`;
  const seo = mode === "seo";
  const title = seo ? "SEO e metadati" : "Centro pubblicazione";
  const archived = Boolean(book.archived_at) || book.status === "archived";
  try {
    const [saved, versions, publications, runs, selectedRun] = await Promise.all([
      readPublishingMetadata(client, book),
      client.from("kdp_publishing_versions").select("*").eq("book_id", id).order("revision", { ascending: false }).limit(20),
      client.from("kdp_publications").select("*").eq("book_id", id).order("updated_at", { ascending: false }).limit(50),
      client.from("kdp_ai_runs").select("id,status,started_at,finished_at,lease_until,error_code").eq("book_id", id).eq("kind", "analysis")
        .order("started_at", { ascending: false }).limit(20),
      analysisId && uuidPattern.test(analysisId) && seo ?
        client.from("kdp_ai_runs").select("*").eq("book_id", id).eq("id", analysisId).eq("status", "complete").maybeSingle() :
        client.from("kdp_ai_runs").select("*").eq("book_id", id).eq("status", "complete").order("started_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if ([versions, publications, runs, selectedRun].some(item => item.error)) throw new Error("Lo storico del centro pubblicazione non è disponibile.");
    const entries = publications.data ?? [];
    const row = newPublication ? undefined : entries.find(item => item.id === publicationId) ?? entries[0];
    const print = await readPublishingEditions(client, id, row?.print_edition_id ?? undefined).catch(() => ({ snapshot: null, editions: [], failed: true }));
    const latest = print.editions.find(edition => edition.current);
    const edition = print.editions.find(item => item.id === row?.print_edition_id && item.complete) ?? print.editions.find(item => item.complete);
    const run = selectedRun.data;
    const proposal = run?.result as unknown as Proposal | null ?? null;
    const runContext = run?.context as Record<string, unknown> | undefined;
    const config = readAIConfig();
    let currentContent = "";
    if (print.snapshot && run) {
      try { currentContent = manuscriptForAnalysis(print.snapshot).hash; } catch { /* show stale when canonical text cannot be verified */ }
    }
    const stale = Boolean(run && (run.content_hash !== currentContent || runContext?.trim !== print.snapshot?.settings.trim_size ||
      runContext?.paper !== print.snapshot?.settings.paper_type || runContext?.ink !== print.snapshot?.settings.interior_type ||
      runContext?.bleed !== print.snapshot?.settings.bleed ||
      runContext?.pages !== (latest?.pages ?? null) || runContext?.language !== book.language ||
      runContext?.model !== config.model || runContext?.prompt !== PROMPT_VERSION || runContext?.marketplace !== saved.metadata.values.marketplace));
    const gaps = publishingGaps(saved.metadata, saved.revision, edition).filter(gap => !gap.startsWith("Seleziona un pacchetto"));
    const suggestion = proposal?.price && runContext?.marketplace === saved.metadata.values.marketplace && !stale ? proposal.price : undefined;
    return <AppShell title={title} eyebrow={book.title}
      description={seo ? "Analisi, proposte e metadati approvati per Amazon KDP." : "Prepara i tre passaggi KDP, scarica i file e registra lo stato della pubblicazione."}
      actions={<><Link className="secondary-button" href={`${base}/${seo ? "pubblicazione" : "kdp"}`}>{seo ? "Centro pubblicazione" : "SEO e metadati"}</Link>
        {!seo && <a className="button" href="https://kdp.amazon.com/it_IT/bookshelf" target="_blank" rel="noreferrer">Apri Amazon KDP</a>}</>}>
      <div className="publishing-stack">
        {archived && <p className="form-note">Libro archiviato. Lo storico resta consultabile.</p>}
        {"failed" in print && <p className="form-note">Verifica la migrazione del TASK 02 o l’accesso agli export di stampa.</p>}
        {seo && <Card title="Analizza libro e mercato">
          <AnalysisControls bookId={id} initialMarket={saved.metadata.values.marketplace}
            availability={archived ? "Libro archiviato." : !print.snapshot ? "Analisi integrale disponibile nel flusso editoriale V1/V2." : config.notice} />
        </Card>}
        {seo && run ? <AnalysisResults run={run} stale={stale} /> : null}
        <MetadataEditor key={`${id}-${mode}-${saved.revision}-${book.updated_at}`} bookId={id} bookUpdatedAt={book.updated_at} original={saved.metadata} revision={saved.revision}
          proposal={seo ? proposal : null} mode={mode} archived={archived} />
        {seo ? <PricingCalculator key={`${latest?.id}-${saved.revision}`} edition={latest} market={saved.metadata.values.marketplace || "Amazon.it"}
          listPrice={saved.metadata.values.price ?? ""} override={saved.metadata.values.printCost} suggestion={suggestion} /> :
          <PublicationRegister key={`${row?.id ?? "new"}-${row?.revision ?? 0}-${saved.revision}-${edition?.id}`} bookId={id} row={row}
            revision={saved.revision} metadata={saved.metadata} editions={print.editions} gaps={gaps} archived={archived} suggestion={suggestion} />}
        <Card title="Fonti e storico">
          {seo ? <>
            {run && (run.market as unknown as MarketReport | null)?.sources.map(source => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title || source.url}</a>)}
            {(runs.data ?? []).length ? <ul className="panel-list">{runs.data!.map(item => <li key={item.id}>
              {publishingDate(item.started_at)} · {item.status === "complete" ? <Link href={`${base}/kdp?analisi=${item.id}`}>Analisi {item.id.slice(0, 8)}</Link> :
                item.status === "failed" ? `Errore registrato (${item.error_code ?? "non disponibile"})` :
                Date.parse(item.lease_until) > Date.now() ? "In corso" : "Interrotta o scaduta"}
            </li>)}</ul> : <p className="page-copy">Nessuna analisi registrata.</p>}
          </> : <ul className="panel-list">{entries.map(entry => <li key={entry.id}>
            <Link href={`${base}/pubblicazione?edizione=${entry.id}`}>{entry.edition_label || "Paperback"} · {entry.marketplace} · {publicationStatuses[entry.status as PublicationStatus]}</Link>
          </li>)}</ul>}
          <details><summary>Revisioni dei metadati</summary>
            {(versions.data ?? []).map(version => {
              let document;
              try { document = validateMetadata(version.document); } catch { return null; }
              return <details key={version.revision}><summary>r{version.revision} · {publishingDate(version.created_at)}</summary>
                <dl className="publishing-facts">{Object.entries(document.values).filter(([, value]) => value).map(([key, value]) =>
                  <div key={key}><dt>{key}{document.approved.includes(key) ? " · approvato" : ""}</dt><dd>{value}</dd></div>)}</dl>
              </details>;
            })}
          </details>
          <p className="page-copy">Dopo la pubblicazione, modifiche ai metadati identificativi possono richiedere una nuova edizione.</p>
          <div className="card-actions">
            <a href="https://kdp.amazon.com/it_IT/help/topic/G201097560" target="_blank" rel="noreferrer">Linee guida metadati</a>
            <a href="https://kdp.amazon.com/it_IT/help/topic/G200672390" target="_blank" rel="noreferrer">Dichiarazioni IA e diritti</a>
          </div>
        </Card>
      </div>
    </AppShell>;
  } catch (error) {
    return <AppShell title={title} eyebrow={book.title}>
      <Card title="Centro pubblicazione non disponibile"><p role="alert">{(error as Error).message}</p></Card>
    </AppShell>;
  }
}
