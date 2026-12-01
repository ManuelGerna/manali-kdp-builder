import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { EmptyState } from "@/components/ui/empty-state";
import { BookLibrary } from "@/app/libri/book-library";
import { listBooks } from "@/lib/kdp/books";
import {
  createClient,
  hasSupabaseServerConfig,
} from "@/lib/supabase/server";

type BooksPageProps = {
  searchParams: Promise<{
    error?: string;
    status?: string;
    view?: string;
  }>;
};

const STATUS_MESSAGES: Record<string, string> = {
  book_archived: "Libretto archiviato. Lo trovi nella vista Archiviati.",
  book_restored: "Libretto ripristinato nel flusso di lavoro.",
};

function getPageMessage(searchParams: { error?: string; status?: string }) {
  if (searchParams.error) {
    return {
      tone: "error" as const,
      text: searchParams.error,
    };
  }

  if (searchParams.status && STATUS_MESSAGES[searchParams.status]) {
    return {
      tone: "status" as const,
      text: STATUS_MESSAGES[searchParams.status],
    };
  }

  return null;
}

export default async function BooksPage({ searchParams }: BooksPageProps) {
  const resolvedSearchParams = await searchParams;
  const isArchivedView = resolvedSearchParams.view === "archived";
  const pageMessage = getPageMessage(resolvedSearchParams);

  if (!hasSupabaseServerConfig()) {
    return (
      <AppShell
        title="Libri"
        description="Dashboard operativa per i libretti KDP interni."
      >
        <EmptyState
          title="Supabase non configurato"
          description="Configura le variabili dedicate a KDP Builder per leggere i libretti reali."
        />
      </AppShell>
    );
  }

  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    return (
      <AppShell
        title="Libri"
        description="Dashboard operativa per i libretti KDP interni."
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

  const booksResult = await listBooks(
    supabase,
    isArchivedView ? "archived" : "active",
  );

  return (
    <AppShell
      title="Libri"
      description={
        isArchivedView
          ? "Libretti archiviati, esclusi dal flusso quotidiano."
          : "Cerca, organizza e riprendi i libri accessibili al tuo account."
      }
      actions={
        <Link className="button" href="/libri/nuovo">
          Nuovo libretto
        </Link>
      }
    >
      {pageMessage ? (
        <p
          className={`form-note form-note-${
            pageMessage.tone === "error" ? "error" : "success"
          } page-message`}
          role={pageMessage.tone === "error" ? "alert" : "status"}
        >
          {pageMessage.text}
        </p>
      ) : null}

      <div className="library-view-tabs" aria-label="Vista libri"><Link className={!isArchivedView ? "is-active" : ""} href="/libri">Libri attivi</Link><Link className={isArchivedView ? "is-active" : ""} href="/libri?view=archived">Archiviati</Link></div>

      {booksResult.data === null ? (
        <EmptyState
          title="Errore caricamento"
          description={booksResult.error}
          action={
            <Link className="button" href="/libri/nuovo">
              Nuovo libretto
            </Link>
          }
        />
      ) : booksResult.data.length === 0 ? (
        <EmptyState
          title={isArchivedView ? "Archivio vuoto" : "Nessun libretto"}
          description={
            isArchivedView
              ? "I libretti archiviati compariranno qui senza essere cancellati dal database."
              : "Crea il primo libretto per iniziare a popolare la dashboard reale."
          }
          action={
            isArchivedView ? (
              <Link className="secondary-button" href="/libri">
                Torna agli attivi
              </Link>
            ) : (
              <Link className="button" href="/libri/nuovo">
                Nuovo libretto
              </Link>
            )
          }
        />
      ) : (
        <BookLibrary archived={isArchivedView} books={booksResult.data} />
      )}
    </AppShell>
  );
}
