"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import type { KdpBook } from "@/lib/kdp/books";
import { updateBookIdentityAction } from "./book-identity-action";

function Submit() {
  const { pending } = useFormStatus();
  return <button className="button" disabled={pending}>{pending ? "Salvataggio..." : "Salva titolo e autore"}</button>;
}

export function BookIdentityForm({ book, metadataRevision }: { book: KdpBook; metadataRevision: number }) {
  const [state, action] = useActionState(updateBookIdentityAction, { message: "", success: false, updatedAt: book.updated_at, metadataRevision });
  const [title, setTitle] = useState(book.title);
  const [subtitle, setSubtitle] = useState(book.subtitle ?? "");
  const [author, setAuthor] = useState(book.author_name);
  return <form action={action} className="form-grid">
    <input type="hidden" name="book_id" value={book.id} />
    <input type="hidden" name="updated_at" value={state.updatedAt ?? book.updated_at} />
    <input type="hidden" name="metadata_revision" value={state.metadataRevision ?? metadataRevision} />
    <label className="field">Titolo<input name="title" required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label className="field">Sottotitolo<input name="subtitle" maxLength={200} value={subtitle} onChange={event => setSubtitle(event.target.value)} /></label>
    <label className="field">Autore<input name="author_name" required maxLength={200} value={author} onChange={event => setAuthor(event.target.value)} /></label>
    {state.message && <p role={state.success ? "status" : "alert"}>{state.message}</p>}
    <Submit />
  </form>;
}
