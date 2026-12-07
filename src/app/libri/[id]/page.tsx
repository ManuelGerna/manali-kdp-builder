import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BookVisibilityBadge } from "@/components/kdp/book-visibility-badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FieldRow } from "@/components/ui/field-row";
import { StatusPill } from "@/components/ui/status-pill";
import { ArchiveBookForm, RestoreBookForm } from "@/app/libri/book-archive-actions";
import { listAssets } from "@/lib/kdp/assets";
import { getBookDetail, isBookArchived } from "@/lib/kdp/books";
import { BOOK_STATUSES, type BookStatus } from "@/lib/kdp/constants";
import { getBookContentMode } from "@/lib/kdp/editorial-book-mode";
import { getImportedPagesReadModel } from "@/lib/kdp/imported-pages";
import { printSpecs } from "@/lib/kdp/print-specs";
import { missingMetadata } from "@/lib/kdp/publishing-fields";
import { publishingGaps, readPublishingEditions, readPublishingMetadata } from "@/lib/kdp/publishing-repository";
import { listSectionBlocks } from "@/lib/kdp/section-blocks";
import { buildPreExportValidation } from "@/lib/kdp/validation";
import { createClient, hasSupabaseServerConfig } from "@/lib/supabase/server";

type StepState = "done" | "pending" | "blocked";
type Step = { title: string; href: string; state: StepState; detail: string };
const stateLabels = { done: "Completato", pending: "Da completare", blocked: "Bloccato" };
const stateIcons = { done: "✓", pending: "○", blocked: "!" };

export default async function BookDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const client = hasSupabaseServerConfig() ? await createClient().catch(() => null) : null;
  if (!client) return <AppShell title="Libretto"><EmptyState title="Supabase non disponibile" description="Impossibile leggere il libro." /></AppShell>;

  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/login");

  const result = await getBookDetail(client, id);
  if (!result.data) return <AppShell title={result.notFound ? "Libretto non trovato" : "Errore"}>
    <EmptyState title="Dettaglio non disponibile" description={result.error} />
    <Link href="/libri">Torna ai libri</Link>
  </AppShell>;

  const { book, sections, settings } = result.data;
  const archived = isBookArchived(book);
  const base = `/libri/${id}`;
  const status = archived ? "archived" : BOOK_STATUSES.includes(book.status as BookStatus) ? book.status as BookStatus : "draft";
  const [blocks, assets, mode, imported, commercial] = await Promise.all([
    listSectionBlocks(client, id),
    listAssets(client, id),
    getBookContentMode(client, id).catch(() => null),
    getImportedPagesReadModel(client, { bookId: id, sections }),
    readPublishingMetadata(client, book).catch(() => null),
  ]);
  const editorial = mode === "editorial";
  const report = blocks.data && assets.data ? buildPreExportValidation({ book, sections, settings, blocks: blocks.data, assets: assets.data }) : null;
  const printing = editorial && !archived ? await readPublishingEditions(client, id).catch(() => null) : null;
  const current = printing?.editions.find(edition => edition.current);
  const packageEdition = printing?.editions.find(edition => edition.complete);
  const printErrors = (packageEdition ?? current)?.checks.filter(check => check.state === "failed") ?? [];
  const printWarnings = (packageEdition ?? current)?.checks.filter(check => check.state === "warning") ?? [];
  const contentChecks = report?.checks.filter(check => ["contenuti", "immagini"].includes(check.category)) ?? [];
  const contentFailure = contentChecks.find(check => check.status === "failed");
  const contentAttention = contentChecks.find(check => check.status === "warning");
  const formatFailure = report?.checks.find(check => check.category === "impostazioni_kdp" && check.status === "failed");
  let formatError = formatFailure?.description ?? (settings ? "" : "Impostazioni KDP mancanti.");
  if (editorial && settings && !formatError) {
    try {
      printSpecs(settings);
      if (settings.body_font !== "Lora" || settings.heading_font !== "Cormorant Garamond") {
        formatError = "Seleziona Lora per il corpo e Cormorant Garamond per i titoli.";
      }
    } catch (error) {
      formatError = (error as Error).message;
    }
  }
  const identityLink = `${base}/dati-editoriali`;
  const previewLink = `${base}/${editorial ? "stampa#anteprima-stampa" : "anteprima"}`;
  const validationLink = `${base}/${editorial
    ? packageEdition ? "copertina#validazione-stampa"
      : current && !printErrors.length ? "copertina" : current ? "stampa#validazione-stampa" : "stampa"
    : "validazione"}`;
  const commercialGaps = commercial ? missingMetadata(commercial.metadata) : [];
  if (commercial && packageEdition) {
    const priceGap = publishingGaps(commercial.metadata, commercial.revision, packageEdition)
      .find(gap => gap === "Prezzo sotto il minimo stimato KDP");
    if (priceGap) commercialGaps.push(priceGap);
  }
  const identityComplete = Boolean(book.title.trim() && book.author_name.trim());
  const validationFailure = report?.checks.find(check => check.status === "failed");
  const zip = packageEdition ? `${base}/stampa/file?version=${packageEdition.id}&file=zip` : null;

  const steps: Step[] = [
    { title: "Dati del libro", href: identityLink, state: identityComplete ? "done" : "blocked",
      detail: identityComplete ? "Titolo e autore salvati." : "Compila titolo e autore." },
    { title: "Contenuti e immagini", href: `${base}/contenuti`, state: !report || contentFailure ? "blocked" : contentAttention ? "pending" : "done",
      detail: contentFailure?.description ?? contentAttention?.description ?? (report ? "Controlli sui contenuti superati." : "Impossibile leggere contenuti o immagini.") },
    { title: "Design e impaginazione", href: `${base}/${editorial ? "stampa" : "impostazioni"}`, state: formatError ? "blocked" : "done",
      detail: formatError || "Impostazioni di impaginazione disponibili." },
    { title: "Anteprima definitiva", href: previewLink, state: !mode || (editorial && !printing && !archived) ? "blocked" : current ? "done" : "pending",
      detail: !mode || (editorial && !printing && !archived) ? "Impossibile leggere lo stato dell’anteprima."
        : current ? "Anteprima del PDF aggiornato disponibile." : editorial ? "Genera e apri il PDF interno." : "Apri l’anteprima del libro." },
    { title: "Validazione finale", href: validationLink,
      state: editorial ? (!printing && !archived) || printErrors.length ? "blocked" : packageEdition && !printWarnings.length ? "done" : "pending"
        : !report || validationFailure ? "blocked" : report.summary.warning ? "pending" : "done",
      detail: editorial ? printErrors[0]?.detail ?? printWarnings[0]?.detail ?? (!printing && !archived ? "Controlli di stampa non disponibili."
        : packageEdition ? "Controlli interni del pacchetto superati." : current ? "Aggiungi la copertina per validare il pacchetto." : "Genera il PDF per avviare i controlli.")
        : validationFailure?.description ?? (report ? report.summary.finalMessage : "Controlli pre-export non disponibili.") },
    { title: "Dati commerciali KDP", href: `${base}/pubblicazione`, state: !commercial ? "blocked" : commercial.revision && !commercialGaps.length ? "done" : "pending",
      detail: !commercial ? "Metadati non disponibili." : commercialGaps[0] ?? (commercial.revision ? "Dati commerciali salvati." : "Salva i metadati commerciali.") },
    { title: "Esportazione", href: zip ?? `${base}/${editorial ? current ? "copertina" : "stampa" : `export/pdf${report && !report.summary.failed && !report.summary.warning ? "" : "?mode=technical"}`}`,
      state: zip ? "done" : !mode || (!editorial && (!report || validationFailure)) || (editorial && (!printing && !archived || printErrors.length)) ? "blocked" : "pending",
      detail: zip ? "Scarica il pacchetto di stampa." : !mode ? "Percorso di esportazione non disponibile."
        : editorial ? printErrors[0]?.detail ?? (printing ? "Genera interno e copertina aggiornati." : "Stato dei file di stampa non disponibile.")
        : validationFailure?.description ?? "Scarica il PDF tecnico disponibile." },
  ];
  const next = archived ? null : steps.find(step => step.state !== "done");
  const summary = imported.data?.summary;
  const showImported = book.book_type === "generic_kdp_book" || Boolean(summary?.pageCount);

  return (
    <AppShell title={book.title} eyebrow="Panoramica" description={book.subtitle || undefined}>
      <section className="book-overview-hero" aria-label="Dati del libro">
        <div>
          <p>{book.author_name}</p>
          {commercial?.metadata.values.series && <p>
            {book.series_id ? <Link href={`/collane?id=${book.series_id}`}>{commercial.metadata.values.series}</Link> : commercial.metadata.values.series}
            {commercial.metadata.values.volume ? ` · Volume ${commercial.metadata.values.volume}` : ""}
          </p>}
          <div className="book-card-badges">
            <StatusPill status={status} />
            <BookVisibilityBadge visibility={book.visibility} />
          </div>
        </div>
        <div className="book-overview-actions">
          {archived ? <RestoreBookForm bookId={id} /> : <Link className="secondary-button" href={identityLink}>Modifica dati del libro</Link>}
        </div>
      </section>

      {archived ? <p className="form-note form-note-warning" role="status">Ripristina il libro per riprendere la preparazione.</p> :
        <section className="publishing-path" aria-labelledby="publishing-path-title">
          <h2 id="publishing-path-title">Percorso di pubblicazione</h2>
          {next && <p className="publishing-next"><strong>Prossima azione</strong> <Link href={next.href}>{next.title}</Link><span>{next.detail}</span></p>}
          <ol>
            {steps.map(step => <li className={`is-${step.state}`} key={step.title}>
              <span aria-hidden="true">{stateIcons[step.state]}</span>
              <div><Link href={step.href}>{step.title}</Link><small>{stateLabels[step.state]} · {step.detail}</small></div>
            </li>)}
          </ol>
        </section>}

      <details className="panel book-overview-details">
        <summary>Dati tecnici e operazioni</summary>
        <div className="grid two">
          <Card title="Scheda tecnica">
            <ul className="panel-list">
              <FieldRow label="Lingua" value={book.language.toUpperCase()} />
              <FieldRow label="Parti" value={sections.length} />
              {settings && <>
                <FieldRow label="Formato" value={settings.trim_size} />
                <FieldRow label="Carta e interno" value={`${settings.paper_type} · ${settings.interior_type}`} />
                <FieldRow label="Font" value={`${settings.heading_font} · ${settings.body_font}`} />
                <FieldRow label="Margini" value={`${settings.margin_top}/${settings.margin_bottom}/${settings.margin_inner}/${settings.margin_outer}`} />
              </>}
            </ul>
            <Link href={`${base}/impostazioni`}>Impostazioni complete</Link>
          </Card>
          {showImported && <Card title="Pagine importate">
            <p>{summary ? `${summary.pageCount} pagine · ${summary.templateCount} template · ${summary.unassignedPageCount} senza sezione` : imported.error ?? "Pagine importate non disponibili."}</p>
            <Link href={`${base}/pagine-importate`}>Apri pagine importate</Link>
          </Card>}
          <div className="card-actions">
            {!archived && <>
              <Link className="secondary-button" href={`${base}/importa`}>Importa bozza</Link>
              <ArchiveBookForm bookId={id} title={book.title} />
            </>}
            <Link className="secondary-button" href={`${base}/kdp`}>SEO e metadati</Link>
            <Link className="secondary-button" href={`${base}/copertina`}>Copertina</Link>
            <Link className="secondary-button" href={`${base}/export/pdf?mode=technical`}>PDF tecnico diagnostico</Link>
            <Link className="secondary-button" href={archived ? "/libri?view=archived" : "/libri"}>Torna ai libri</Link>
          </div>
        </div>
      </details>
    </AppShell>
  );
}
