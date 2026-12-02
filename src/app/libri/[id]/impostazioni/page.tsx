import Link from "next/link";
import { getBookContentMode } from "@/lib/kdp/editorial-book-mode";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FieldRow } from "@/components/ui/field-row";
import { getBookDetail, isBookArchived } from "@/lib/kdp/books";
import {
  DEFAULT_BOOK_SETTINGS,
  INTERIOR_TYPE_LABELS,
  PAPER_TYPE_LABELS,
  type InteriorType,
  type PaperType,
} from "@/lib/kdp/constants";
import {
  createClient,
  hasSupabaseServerConfig,
} from "@/lib/supabase/server";
import { SettingsForm } from "@/app/libri/[id]/impostazioni/settings-form";
import { BookIdentityForm } from "./book-identity-form";

type BookSettingsPageProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{
    status?: string;
  }>;
};

function formatInteriorType(interiorType: string) {
  return (
    INTERIOR_TYPE_LABELS[interiorType as InteriorType] ??
    interiorType.replaceAll("_", " ")
  );
}

function formatPaperType(paperType: string) {
  return PAPER_TYPE_LABELS[paperType as PaperType] ?? paperType;
}

export default async function BookSettingsPage({
  params,
  searchParams,
}: BookSettingsPageProps) {
  const { id } = await params;
  const { status } = await searchParams;

  if (!hasSupabaseServerConfig()) {
    return (
      <AppShell
        title="Impostazioni KDP"
        eyebrow="Formato libretto"
        description="Supabase non configurato."
        actions={
          <Link className="secondary-button" href={`/libri/${id}`}>
            Torna al libretto
          </Link>
        }
      >
        <EmptyState
          title="Supabase non configurato"
          description="Configura le variabili dedicate a KDP Builder per modificare le impostazioni del libretto."
        />
      </AppShell>
    );
  }

  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    return (
      <AppShell
        title="Impostazioni KDP"
        eyebrow="Formato libretto"
        description="Supabase non disponibile."
        actions={
          <Link className="secondary-button" href={`/libri/${id}`}>
            Torna al libretto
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
        eyebrow="Impostazioni KDP"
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

  const { book, settings } = detailResult.data;
  const identityMetadata = await supabase.from("kdp_publishing_metadata").select("revision").eq("book_id", id).maybeSingle();
  const editorial = await getBookContentMode(supabase, book.id).catch(() => null) === "editorial";

  return (
    <AppShell
      title="Design e impaginazione"
      eyebrow={book.title}
      description="Formato, carta, font e margini."
      actions={
        <>
          {editorial ? <Link className="button" href={`/libri/${book.id}/stampa`}>Preset e anteprima PDF</Link> : null}
        </>
      }
    >
      <div className="grid two settings-page-grid">
        <Card>
          <h2 id="dati-libro">Dati del libro</h2>
          {isBookArchived(book) ? <p>Ripristina il libro per modificarne i dati.</p> :
            identityMetadata.error ? <p role="alert">Metadati non disponibili. Ricarica la pagina.</p> :
            <BookIdentityForm book={book} metadataRevision={identityMetadata.data?.revision ?? 0} />}
        </Card>
        <Card title="Formato guidato">
          {status === "saved" ? (
            <p className="form-note form-note-success" role="status">
              Impostazioni KDP salvate.
            </p>
          ) : null}

          {settings ? (
            <SettingsForm
              bookId={book.id}
              bookVisibility={book.visibility}
              settings={settings}
            />
          ) : (
            <EmptyState
              title="Impostazioni KDP mancanti"
              description="Questo libretto non ha ancora il record settings collegato. Creane uno prima di modificare il formato."
            />
          )}
        </Card>

        <Card title="Default V1">
          <ul className="panel-list">
            <FieldRow
              label="Trim size"
              value={DEFAULT_BOOK_SETTINGS.trimSize}
            />
            <FieldRow
              label="Interno"
              value={formatInteriorType(DEFAULT_BOOK_SETTINGS.interiorType)}
            />
            <FieldRow
              label="Carta"
              value={formatPaperType(DEFAULT_BOOK_SETTINGS.paperType)}
            />
            <FieldRow
              label="Font corpo"
              value={`${DEFAULT_BOOK_SETTINGS.bodyFont} ${DEFAULT_BOOK_SETTINGS.bodyFontSize} pt`}
            />
            <FieldRow
              label="Line height"
              value={DEFAULT_BOOK_SETTINGS.lineHeight}
            />
            <FieldRow
              label="Margini"
              value={`${DEFAULT_BOOK_SETTINGS.marginTop}/${DEFAULT_BOOK_SETTINGS.marginBottom}/${DEFAULT_BOOK_SETTINGS.marginInner}/${DEFAULT_BOOK_SETTINGS.marginOuter}`}
            />
          </ul>
        </Card>
      </div>
    </AppShell>
  );
}
