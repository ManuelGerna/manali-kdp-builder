import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BookVisibilityBadge } from "@/components/kdp/book-visibility-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill } from "@/components/ui/status-pill";
import { BOOK_STATUSES, type BookStatus } from "@/lib/kdp/constants";
import { isBookArchived, listBooks, type KdpBook } from "@/lib/kdp/books";
import { createClient, hasSupabaseServerConfig } from "@/lib/supabase/server";

const formatter = new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", year: "numeric" });

function bookStatus(book: KdpBook): BookStatus {
  if (isBookArchived(book)) return "archived";
  return BOOK_STATUSES.includes(book.status as BookStatus) ? book.status as BookStatus : "draft";
}

export default async function DashboardPage() {
  if (!hasSupabaseServerConfig()) {
    return <AppShell title="Dashboard" description="Il tuo spazio operativo editoriale." eyebrow="Studio editoriale"><EmptyState title="Supabase non configurato" description="Configura le variabili dedicate a KDP Builder per visualizzare i dati reali." /></AppShell>;
  }

  const supabase = await createClient().catch(() => null);
  if (!supabase) return <AppShell title="Dashboard" description="Il tuo spazio operativo editoriale." eyebrow="Studio editoriale"><EmptyState title="Supabase non disponibile" description="Non riesco a inizializzare il collegamento ai dati editoriali." /></AppShell>;
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) redirect("/login");
  const result = await listBooks(supabase, "active");
  if (!result.data) return <AppShell title="Dashboard" description="Il tuo spazio operativo editoriale." eyebrow="Studio editoriale"><EmptyState title="Errore caricamento" description={result.error} /></AppShell>;

  const books = result.data;
  const count = (status: BookStatus) => books.filter((book) => bookStatus(book) === status).length;
  const stats = [
    ["Libri attivi", books.length, "Accessibili al tuo account"],
    ["In bozza", count("draft"), "Da completare"],
    ["In revisione", count("in_review"), "In lavorazione editoriale"],
    ["Pronti per l'esportazione", count("ready_for_export"), "Stato dichiarato nel libro"],
    ["Pubblicati", count("published"), "Stato dichiarato nel libro"],
  ];

  return (
    <AppShell actions={<Link className="button" href="/libri/nuovo">Nuovo libretto</Link>} description="Una vista reale sul lavoro editoriale accessibile al tuo account." eyebrow="Studio editoriale" title="Dashboard">
      <section aria-label="Riepilogo editoriale" className="dashboard-stats">
        {stats.map(([label, value, note]) => <article className="dashboard-stat" key={label as string}><span>{label}</span><strong>{value}</strong><small>{note}</small></article>)}
      </section>
      <section className="dashboard-grid">
        <article className="dashboard-panel recent-books"><div className="section-heading"><div><p className="eyebrow">Riprendi il lavoro</p><h2>Libri modificati di recente</h2></div><Link href="/libri">Vedi tutti</Link></div>
          {books.length === 0 ? <p className="empty-inline">Non ci sono ancora libri attivi.</p> : <div className="recent-book-list">{books.slice(0, 5).map((book) => <Link className="recent-book" href={`/libri/${book.id}`} key={book.id}><span className="book-cover-placeholder" aria-hidden="true">{book.title.slice(0, 1).toUpperCase()}</span><span><strong>{book.title}</strong><small>{book.subtitle || "Senza sottotitolo"}</small><em>Modificato {formatter.format(new Date(book.updated_at))}</em></span><span className="recent-book-status"><StatusPill status={bookStatus(book)} /><BookVisibilityBadge visibility={book.visibility} /></span></Link>)}</div>}
        </article>
        <article className="dashboard-panel"><p className="eyebrow">Stato workspace</p><h2>Funzionalità disponibili</h2><ul className="availability-list">
          <li><span>✓</span><div><strong>Gestione libri</strong><small>Disponibile</small></div></li>
          <li><span>✓</span><div><strong>Contenuti e impaginazione</strong><small>Disponibile nel workspace del libro</small></div></li>
          <li><span>✓</span><div><strong>Copertina e centro pubblicazione</strong><small><Link href="/pubblicazioni">Apri il registro delle edizioni</Link></small></div></li>
          <li><span>◌</span><div><strong>Analytics e business intelligence</strong><small>In arrivo nella roadmap</small></div></li>
        </ul></article>
      </section>
      <section aria-label="Dati commerciali futuri" className="dashboard-future"><article><span>Royalty</span><strong>Dati non disponibili</strong><small>Nessun report KDP importato</small></article><article><span>Copie vendute</span><strong>Dati non disponibili</strong><small>Nessun report KDP importato</small></article><article><span>Spesa pubblicitaria</span><strong>Dati non disponibili</strong><small>Nessun dato marketing importato</small></article><article><span>Utile operativo</span><strong>Dati non disponibili</strong><small>Nessun report KDP importato</small></article></section>
    </AppShell>
  );
}
