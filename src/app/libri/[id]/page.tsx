import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BookVisibilityBadge } from "@/components/kdp/book-visibility-badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FieldRow } from "@/components/ui/field-row";
import { StatusPill } from "@/components/ui/status-pill";
import {
  ArchiveBookForm,
  RestoreBookForm,
} from "@/app/libri/book-archive-actions";
import { listAssets } from "@/lib/kdp/assets";
import { getBookContentMode } from "@/lib/kdp/editorial-book-mode";
import { getImportedPagesReadModel } from "@/lib/kdp/imported-pages";
import { formatInternalOwner } from "@/lib/kdp/ownership";
import {
  AI_USAGE_LABELS,
  BOOK_TYPE_OPTIONS,
  BOOK_STATUSES,
  INTERIOR_TYPE_LABELS,
  PAPER_TYPE_LABELS,
  SECTION_TYPE_LABELS,
  TRIM_SIZE_LABELS,
  type AiUsageType,
  type BookStatus,
  type InteriorType,
  type PaperType,
  type SectionType,
  type TrimSize,
} from "@/lib/kdp/constants";
import { getBookDetail, isBookArchived, type KdpBook } from "@/lib/kdp/books";
import { listSectionBlocks } from "@/lib/kdp/section-blocks";
import {
  buildPreExportValidation,
  getExportReadiness,
  type ExportReadiness,
} from "@/lib/kdp/validation";
import {
  createClient,
  hasSupabaseServerConfig,
} from "@/lib/supabase/server";

type BookDetailPageProps = {
  params: Promise<{
    id: string;
  }>;
};

function toBookStatus(book: KdpBook): BookStatus {
  if (isBookArchived(book)) {
    return "archived";
  }

  const status = book.status;

  return BOOK_STATUSES.includes(status as BookStatus)
    ? (status as BookStatus)
    : "draft";
}

function formatAiUsage(aiUsageType: string) {
  return AI_USAGE_LABELS[aiUsageType as AiUsageType] ?? aiUsageType;
}

function formatBookType(bookType: string) {
  const option = BOOK_TYPE_OPTIONS.find((item) => item.value === bookType);

  if (option) {
    return option.label;
  }

  if (bookType === "generic_kdp_book") {
    return "Generic KDP book";
  }

  return bookType.replaceAll("_", " ");
}

function formatBoolean(value: boolean) {
  return value ? "Si" : "No";
}

function formatTrimSize(trimSize: string) {
  return TRIM_SIZE_LABELS[trimSize as TrimSize] ?? trimSize;
}

function formatInteriorType(interiorType: string) {
  return (
    INTERIOR_TYPE_LABELS[interiorType as InteriorType] ??
    interiorType.replaceAll("_", " ")
  );
}

function formatPaperType(paperType: string) {
  return PAPER_TYPE_LABELS[paperType as PaperType] ?? paperType;
}

function formatSectionType(sectionType: string) {
  return (
    SECTION_TYPE_LABELS[sectionType as SectionType] ??
    sectionType.replaceAll("_", " ")
  );
}

function getPdfExportGateCopy(readiness: ExportReadiness) {
  if (readiness.status === "blocked") {
    return {
      buttonLabel: "Scarica PDF tecnico di prova",
      description:
        "Bloccato per KDP. Risolvi gli elementi da sistemare nella validazione.",
      hrefSuffix: "export/pdf?mode=technical",
      note:
        "Disponibile solo come test interno. Non caricare questo PDF su Amazon KDP.",
      statusClass: "failed",
      statusLabel: "Export PDF finale bloccato",
    };
  }

  if (readiness.status === "available_with_warnings") {
    return {
      buttonLabel: "Scarica PDF tecnico",
      description: readiness.description,
      hrefSuffix: "export/pdf?mode=technical",
      note: "Controlla le attenzioni prima di caricare su KDP.",
      statusClass: "warning",
      statusLabel: "Export PDF quasi pronto",
    };
  }

  return {
    buttonLabel: "Scarica PDF tecnico",
    description: readiness.description,
    hrefSuffix: "export/pdf",
    note: "Il libretto e' pronto per il prossimo step PDF.",
    statusClass: "passed",
    statusLabel: "Export PDF pronto",
  };
}

export default async function BookDetailPage({ params }: BookDetailPageProps) {
  const { id } = await params;

  if (!hasSupabaseServerConfig()) {
    return (
      <AppShell
        title="Libretto"
        eyebrow="Dettaglio libro"
        description="Supabase non configurato."
        actions={
          <Link className="secondary-button" href="/libri">
            Torna ai libri
          </Link>
        }
      >
        <EmptyState
          title="Supabase non configurato"
          description="Configura le variabili dedicate a KDP Builder per leggere il dettaglio reale."
        />
      </AppShell>
    );
  }

  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    return (
      <AppShell
        title="Libretto"
        eyebrow="Dettaglio libro"
        description="Supabase non disponibile."
        actions={
          <Link className="secondary-button" href="/libri">
            Torna ai libri
          </Link>
        }
      >
        <EmptyState
          title="Supabase non disponibile"
          description="Non riesco a inizializzare il collegamento al database."
        />
      </AppShell>
    );
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect("/login");
  }

  const detailResult = await getBookDetail(supabase, id);

  if (detailResult.data === null) {
    return (
      <AppShell
        title={detailResult.notFound ? "Libretto non trovato" : "Errore"}
        eyebrow="Dettaglio libro"
        description={detailResult.error}
        actions={
          <Link className="secondary-button" href="/libri">
            Torna ai libri
          </Link>
        }
      >
        <EmptyState
          title={detailResult.notFound ? "Libretto non trovato" : "Errore"}
          description={detailResult.error}
        />
      </AppShell>
    );
  }

  const { book, settings, sections } = detailResult.data;
  const archived = isBookArchived(book);
  const [blocksResult, assetsResult, contentMode] = await Promise.all([
    listSectionBlocks(supabase, book.id),
    listAssets(supabase, book.id),
    getBookContentMode(supabase, book.id).catch(() => null),
  ]);
  const importedPagesResult = await getImportedPagesReadModel(supabase, {
    bookId: book.id,
    sections,
  });
  const importedPagesSummary = importedPagesResult.data?.summary ?? null;
  const showImportedPagesCard =
    book.book_type === "generic_kdp_book" ||
    Boolean(importedPagesSummary?.pageCount);
  let exportReadiness: ExportReadiness;

  if (blocksResult.data === null || assetsResult.data === null) {
    exportReadiness = {
      description:
        "Non riesco a verificare lo stato export. Apri la validazione prima di procedere.",
      label: "Bloccato",
      status: "blocked",
    };
  } else {
    exportReadiness = getExportReadiness(
      buildPreExportValidation({
        assets: assetsResult.data,
        blocks: blocksResult.data,
        book,
        sections,
        settings,
      }),
    );
  }

  const pdfExportGate = getPdfExportGateCopy(exportReadiness);
  const hasImages = (assetsResult.data ?? []).some(
    (asset) => asset.asset_type === "image" && asset.status !== "rejected",
  );

  return (
    <AppShell
      title={book.title}
      eyebrow="Dettaglio libro"
      description={
        archived
          ? "Libretto archiviato, fuori dal flusso quotidiano."
          : book.subtitle || "Dettaglio reale del libretto KDP."
      }
      actions={
        <>
          {archived ? (
            <RestoreBookForm bookId={book.id} />
          ) : (
            <>
              <Link
                className="secondary-button"
                href={`/libri/${book.id}/importa`}
              >
                Importa bozza
              </Link>
              <ArchiveBookForm bookId={book.id} title={book.title} />
            </>
          )}
          <Link
            className="secondary-button"
            href={archived ? "/libri?view=archived" : "/libri"}
          >
            {archived ? "Torna agli archiviati" : "Torna ai libri"}
          </Link>
        </>
      }
    >
      {archived ? (
        <p className="form-note form-note-warning page-message" role="status">
          Questo libretto e archiviato. Resta nel database e puo essere
          ripristinato dalla vista Archiviati.
        </p>
      ) : null}

      <section className="book-overview-hero" aria-label="Riepilogo libro">
        <div className="book-cover-placeholder" aria-hidden="true">
          <span>{book.title.slice(0, 1).toUpperCase()}</span>
          <small>COPERTINA</small>
        </div>
        <div>
          <p className="eyebrow">Panoramica editoriale</p>
          <h2>{book.title}</h2>
          <p>{book.subtitle || "Senza sottotitolo"}</p>
          <div className="book-card-badges">
            <StatusPill status={toBookStatus(book)} />
            <BookVisibilityBadge visibility={book.visibility} />
          </div>
        </div>
        <div className="book-overview-actions">
          {contentMode === "editorial" ? <Link className="button" href={`/libri/${book.id}/stampa`}>Stampa definitiva</Link> : null}
          <Link className="button" href={`/libri/${book.id}/contenuti`}>Apri contenuti</Link>
          <Link className="secondary-button" href={`/libri/${book.id}/kdp`}>Dati KDP</Link>
        </div>
      </section>

      <section className="publishing-path" aria-labelledby="publishing-path-title">
        <div><p className="eyebrow">Percorso di pubblicazione</p><h2 id="publishing-path-title">Stato verificabile</h2></div>
        <ol>
          <li className={sections.length > 0 ? "is-done" : ""}><span>1</span><div><strong>Manoscritto</strong><small>{sections.length > 0 ? `${sections.length} sezioni disponibili` : "Da completare"}</small></div></li>
          <li><span>2</span><div><strong>Revisione editoriale</strong><small>Da completare</small></div></li>
          <li className={hasImages ? "is-done" : ""}><span>3</span><div><strong>Immagini e impaginazione</strong><small>{hasImages ? "Asset editoriali disponibili" : "Da completare"}</small></div></li>
          <li><span>4</span><div><strong>Copertina</strong><small><Link href={`/libri/${book.id}/copertina`}>Verifica copertina</Link></small></div></li>
          <li><span>5</span><div><strong>SEO e metadati</strong><small><Link href={`/libri/${book.id}/kdp`}>Verifica metadati</Link></small></div></li>
          <li className={contentMode !== "editorial" && exportReadiness.status === "ready" ? "is-done" : ""}><span>6</span><div><strong>Validazione dei file</strong><small>{contentMode === "editorial" ? <Link href={`/libri/${book.id}/stampa`}>Verifica in Stampa definitiva</Link> : exportReadiness.status === "ready" ? "Verifiche disponibili superate" : "Da completare"}</small></div></li>
          <li><span>7</span><div><strong>Pubblicazione Amazon</strong><small><Link href={`/libri/${book.id}/pubblicazione`}>Apri centro pubblicazione</Link></small></div></li>
        </ol>
      </section>

      <div className="grid two">
        <Card>
          <div className="book-card-badges">
            <StatusPill status={toBookStatus(book)} />
            <BookVisibilityBadge visibility={book.visibility} />
          </div>
          <h2>Dati principali</h2>
          <ul className="panel-list">
            <FieldRow label="Autore" value={book.author_name} />
            <FieldRow label="Lingua" value={book.language.toUpperCase()} />
            <FieldRow label="Tipo" value={formatBookType(book.book_type)} />
            <FieldRow
              label="Uso AI"
              value={formatAiUsage(book.ai_usage_type)}
            />
            <FieldRow label="Sezioni" value={sections.length} />
            {archived ? (
              <FieldRow
                label="Archiviato da"
                value={formatInternalOwner(book.archived_by_email)}
              />
            ) : null}
            <FieldRow
              label="Creato da"
              value={formatInternalOwner(book.created_by_email)}
            />
            <FieldRow
              label="Ultima modifica"
              value={formatInternalOwner(book.updated_by_email)}
            />
          </ul>
        </Card>

        <Card title="Formato V1">
          {settings ? (
            <ul className="panel-list">
              <FieldRow
                label="Trim size"
                value={formatTrimSize(settings.trim_size)}
              />
              <FieldRow label="Bleed" value={formatBoolean(settings.bleed)} />
              <FieldRow
                label="Interior"
                value={formatInteriorType(settings.interior_type)}
              />
              <FieldRow
                label="Paper"
                value={formatPaperType(settings.paper_type)}
              />
              <FieldRow label="Body font" value={settings.body_font} />
              <FieldRow label="Heading font" value={settings.heading_font} />
              <FieldRow label="Font size" value={settings.body_font_size} />
              <FieldRow label="Line height" value={settings.line_height} />
              <FieldRow
                label="Margini"
                value={`${settings.margin_top}/${settings.margin_bottom}/${settings.margin_inner}/${settings.margin_outer}`}
              />
            </ul>
          ) : (
            <p className="form-note form-note-error">
              Impostazioni KDP non trovate per questo libretto.
            </p>
          )}
        </Card>

        {showImportedPagesCard ? (
          <Card title="Pagine importate">
            <p className="page-copy">
              {importedPagesSummary
                ? `${importedPagesSummary.pageCount} pagine generate dalla bozza.`
                : "Pagine importate non disponibili in questo momento."}
            </p>
            <ul className="panel-list">
              <FieldRow
                label="Sezioni"
                value={importedPagesSummary?.sectionCount ?? sections.length}
              />
              <FieldRow
                label="Template"
                value={importedPagesSummary?.templateCount ?? "n/d"}
              />
              <FieldRow
                label="Senza sezione"
                value={importedPagesSummary?.unassignedPageCount ?? "n/d"}
              />
            </ul>
            {importedPagesResult.data === null ? (
              <p className="form-note form-note-warning">
                {importedPagesResult.error}
              </p>
            ) : null}
            <Link
              className="button"
              href={`/libri/${book.id}/pagine-importate`}
            >
              Apri pagine importate
            </Link>
          </Card>
        ) : null}

        <Card title="Sezioni">
          {sections.length === 0 ? (
            <p className="form-note form-note-warning">
              Nessuna sezione ancora creata.
            </p>
          ) : (
            <ul className="panel-list">
              {sections.map((section) => (
                <FieldRow
                  key={section.id}
                  label={`${section.sort_order}. ${formatSectionType(
                    section.section_type,
                  )}`}
                  value={section.title || "Senza titolo"}
                />
              ))}
            </ul>
          )}
        </Card>

        <Card title="Flusso guidato">
          <ol className="workflow-list">
            <li className="workflow-item">
              <span className="workflow-index">1</span>
              <div className="workflow-content">
                <h3>Impostazioni KDP</h3>
                <p>Formato, carta, font e margini del libretto.</p>
                <Link
                  className="secondary-button"
                  href={`/libri/${book.id}/impostazioni`}
                >
                  Impostazioni KDP
                </Link>
              </div>
            </li>
            <li className="workflow-item">
              <span className="workflow-index">2</span>
              <div className="workflow-content">
                <h3>Contenuti</h3>
                <p>Sezioni e testi che finiranno nel futuro PDF.</p>
                <Link
                  className="secondary-button"
                  href={`/libri/${book.id}/contenuti`}
                >
                  Contenuti
                </Link>
              </div>
            </li>
            <li className="workflow-item">
              <span className="workflow-index">3</span>
              <div className="workflow-content">
                <h3>Anteprima libretto</h3>
                <p>Indice automatico e contenuto ordinato senza note interne.</p>
                <Link
                  className="secondary-button"
                  href={`/libri/${book.id}/anteprima`}
                >
                  Anteprima libretto
                </Link>
              </div>
            </li>
            <li className="workflow-item">
              <span className="workflow-index">4</span>
              <div className="workflow-content">
                <h3>Validazione pre-export</h3>
                <p>Controlli su contenuti, indice e coerenza prima del PDF.</p>
                <Link
                  className="secondary-button"
                  href={`/libri/${book.id}/validazione`}
                >
                  Validazione pre-export
                </Link>
              </div>
            </li>
            <li className="workflow-item">
              <span className="workflow-index">5</span>
              <div className="workflow-content">
                <h3>Dati KDP copiabili</h3>
                <p>Campi editoriali e paperback da copiare in Amazon KDP.</p>
                <Link
                  className="secondary-button"
                  href={`/libri/${book.id}/kdp`}
                >
                  Dati KDP copiabili
                </Link>
              </div>
            </li>
              {contentMode === "editorial" ? (
                <li className="workflow-item">
                  <span className="workflow-index">6</span>
                  <div className="workflow-content">
                    <h3>File di stampa</h3>
                    <p>PDF interno e copertina con preflight e storico delle versioni.</p>
                    <Link className="button" href={`/libri/${book.id}/stampa`}>Apri stampa definitiva</Link>
                    <Link className="secondary-button" href={`/libri/${book.id}/export/pdf?mode=technical`}>PDF tecnico diagnostico</Link>
                  </div>
                </li>
              ) : <li className={`workflow-item workflow-item-${exportReadiness.status}`}>
              <span className="workflow-index">6</span>
              <div className="workflow-content">
                <h3>Export PDF</h3>
                <span
                  className={`validation-status validation-status-${pdfExportGate.statusClass}`}
                >
                  {pdfExportGate.statusLabel}
                </span>
                <p>{pdfExportGate.description}</p>
                <Link
                  className={
                    exportReadiness.status === "ready"
                      ? "button"
                      : "secondary-button"
                  }
                  href={`/libri/${book.id}/${pdfExportGate.hrefSuffix}`}
                >
                  {pdfExportGate.buttonLabel}
                </Link>
                <Link
                  className="secondary-button"
                  href={`/libri/${book.id}/validazione`}
                >
                  {exportReadiness.status === "blocked"
                    ? "Validazione pre-export"
                    : "Controlla validazione"}
                </Link>
                <p
                  className={`form-note form-note-${
                    pdfExportGate.statusClass === "failed"
                      ? "error"
                      : pdfExportGate.statusClass === "warning"
                        ? "warning"
                        : "success"
                  }`}
                >
                  {pdfExportGate.note}
                </p>
              </div>
              </li>}
          </ol>
        </Card>
      </div>
    </AppShell>
  );
}
