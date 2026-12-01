"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArchiveBookForm, RestoreBookForm } from "@/app/libri/book-archive-actions";
import { BookVisibilityBadge } from "@/components/kdp/book-visibility-badge";
import { StatusPill } from "@/components/ui/status-pill";
import { BOOK_STATUS_OPTIONS, BOOK_STATUSES, type BookStatus } from "@/lib/kdp/constants";
import type { Tables } from "@/types/database";

type KdpBook = Tables<"kdp_books">;
type BooksLibraryProps = { books: KdpBook[]; archived: boolean };
type Sort = "updated" | "title";
type View = "grid" | "list";

const formatter = new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", year: "numeric" });

function toStatus(book: KdpBook): BookStatus {
  if (isArchived(book)) return "archived";
  return BOOK_STATUSES.includes(book.status as BookStatus) ? book.status as BookStatus : "draft";
}

function isArchived(book: Pick<KdpBook, "archived_at" | "status">) {
  return Boolean(book.archived_at) || book.status === "archived";
}

export function BookLibrary({ books, archived }: BooksLibraryProps) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<BookStatus | "all">("all");
  const [sort, setSort] = useState<Sort>("updated");
  const [view, setView] = useState<View>("grid");
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("it-IT");
    return [...books]
      .filter((book) => status === "all" || toStatus(book) === status)
      .filter((book) => !needle || [book.title, book.subtitle, book.author_name].filter(Boolean).some((value) => value!.toLocaleLowerCase("it-IT").includes(needle)))
      .sort((left, right) => sort === "title" ? left.title.localeCompare(right.title, "it") : new Date(right.updated_at).getTime() - new Date(left.updated_at).getTime());
  }, [books, query, sort, status]);

  return (
    <>
      <div className="library-controls">
        <label className="library-search"><span className="sr-only">Cerca libri</span><input onChange={(event) => setQuery(event.target.value)} placeholder="Cerca per titolo, sottotitolo o autore" type="search" value={query} /></label>
        <label className="library-select"><span>Stato</span><select onChange={(event) => setStatus(event.target.value as BookStatus | "all")} value={status}><option value="all">Tutti gli stati</option>{BOOK_STATUS_OPTIONS.filter((option) => archived ? option.value === "archived" : option.value !== "archived").map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <label className="library-select"><span>Ordina</span><select onChange={(event) => setSort(event.target.value as Sort)} value={sort}><option value="updated">Ultima modifica</option><option value="title">Titolo</option></select></label>
        <div aria-label="Visualizzazione" className="view-toggle" role="group"><button aria-pressed={view === "grid"} className={view === "grid" ? "is-active" : ""} onClick={() => setView("grid")} type="button">▦ <span>Griglia</span></button><button aria-pressed={view === "list"} className={view === "list" ? "is-active" : ""} onClick={() => setView("list")} type="button">☷ <span>Elenco</span></button></div>
      </div>
      <p className="library-result-count">{filtered.length} {filtered.length === 1 ? "libro" : "libri"} visualizzati</p>
      {filtered.length === 0 ? <div className="empty-state"><h2>Nessun risultato</h2><p>Modifica la ricerca o i filtri per visualizzare altri libri.</p></div> : <div className={`books-library books-library-${view}`}>{filtered.map((book) => <article className={`book-library-card ${isArchived(book) ? "is-archived" : ""}`} key={book.id}><div className="book-cover-placeholder" aria-hidden="true"><span>{book.title.slice(0, 1).toUpperCase()}</span><small>KDP</small></div><div className="book-library-main"><div className="book-card-badges"><StatusPill status={toStatus(book)} /><BookVisibilityBadge visibility={book.visibility} /></div><div><h2>{book.title}</h2><p>{book.subtitle || "Senza sottotitolo"}</p></div><dl><div><dt>Autore</dt><dd>{book.author_name}</dd></div><div><dt>Lingua</dt><dd>{book.language.toUpperCase()}</dd></div><div><dt>Ultima modifica</dt><dd>{formatter.format(new Date(book.updated_at))}</dd></div></dl></div><div className="book-library-actions"><Link className="button" href={`/libri/${book.id}`}>Apri libro</Link><Link className="secondary-button" href={`/libri/${book.id}/kdp`}>Pagina KDP</Link>{isArchived(book) ? <RestoreBookForm bookId={book.id} /> : <ArchiveBookForm bookId={book.id} title={book.title} />}</div></article>)}</div>}
    </>
  );
}
