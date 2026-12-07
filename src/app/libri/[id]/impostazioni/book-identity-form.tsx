"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import type { KdpBook } from "@/lib/kdp/books";
import { readEditorialPrint, titleElements } from "@/lib/kdp/editorial-details";
import { allFields, editorialMetadataFields } from "@/lib/kdp/publishing-fields";
import { updateBookIdentityAction } from "./book-identity-action";

function Submit() {
  const { pending } = useFormStatus();
  return <button className="button" disabled={pending}>{pending ? "Salvataggio..." : "Salva dati editoriali"}</button>;
}

export function BookIdentityForm({ book, metadataRevision, fields, series, assets }: {
  book: KdpBook; metadataRevision: number; fields: Record<string,string>;
  series: { id: string; name: string }[]; assets: { id: string; title: string | null }[];
}) {
  const [state, action] = useActionState(updateBookIdentityAction, { message: "", success: false, updatedAt: book.updated_at, metadataRevision });
  const [title, setTitle] = useState(book.title);
  const [subtitle, setSubtitle] = useState(book.subtitle ?? "");
  const [author, setAuthor] = useState(book.author_name);
  const [selectedSeries, setSelectedSeries] = useState(book.series_id ?? "");
  const print = readEditorialPrint(book.editorial_print);
  return <form action={action} className="form-grid">
    <input type="hidden" name="book_id" value={book.id} />
    <input type="hidden" name="updated_at" value={state.updatedAt ?? book.updated_at} />
    <input type="hidden" name="metadata_revision" value={state.metadataRevision ?? metadataRevision} />
    <label className="field">Titolo<input name="title" required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label className="field">Sottotitolo<input name="subtitle" maxLength={200} value={subtitle} onChange={event => setSubtitle(event.target.value)} /></label>
    <label className="field">Autore<input name="author_name" required maxLength={200} value={author} onChange={event => setAuthor(event.target.value)} /></label>
    <label className="field">Lingua<input name="language" required maxLength={5} defaultValue={book.language} placeholder="it" /><small>Codice ISO, ad esempio it o en</small></label>
    <label className="field">Visibilità<select name="visibility" defaultValue={book.visibility}>
      <option value="private">Privato</option><option value="public">Condiviso</option>
    </select></label>
    <label className="field">Collana<select name="series_id" value={selectedSeries} onChange={event => setSelectedSeries(event.target.value)}>
      <option value="">Libro indipendente</option>
      {series.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
    </select></label>
    {!selectedSeries && !book.series_id && fields.series && <label className="field">Nome collana già registrato in KDP
      <input name="series" maxLength={200} defaultValue={fields.series} />
    </label>}
    {editorialMetadataFields.filter(key => key !== "series").map(key => {
      const spec = allFields.find(field => field.key === key)!;
      return <label className="field" key={key}>{spec.label}
        {spec.options ? <select name={key} defaultValue={fields[key] ?? ""}>
          <option value="">Da compilare</option>{spec.options.map(option => <option key={option}>{option}</option>)}
        </select> : <input name={key} maxLength={spec.max} defaultValue={fields[key] ?? ""} />}
      </label>;
    })}
    <fieldset className="form-grid">
      <legend>Frontespizio automatico</legend>
      {titleElements.map(([key,label]) => <label key={key} className="checkbox-field">
        <input type="checkbox" name={`display_${key}`} defaultChecked={!print.hidden.includes(key)} /> {label}
      </label>)}
      <label className="field">Simbolo o illustrazione<select name="symbol" defaultValue={print.symbol}>
        <option value="">Nessuna illustrazione</option>
        {assets.map(asset => <option key={asset.id} value={asset.id}>{asset.title || "Immagine"}</option>)}
      </select><small>Scegli tra le immagini già caricate per il libro.</small></label>
    </fieldset>
    <label className="field">Testo della pagina copyright<textarea name="copyright" maxLength={2000} defaultValue={print.copyright} />
      <small>Lascia vuoto per omettere la pagina. La pagina usa anche i dati editoriali compilati.</small></label>
    <label className="field">Dedica<textarea name="dedication" maxLength={800} defaultValue={print.dedication} /></label>
    <label className="checkbox-field"><input name="chaptersOnNewPage" type="checkbox" defaultChecked={print.chaptersOnNewPage} /> Inizia i capitoli su una nuova pagina</label>
    <label className="checkbox-field"><input name="recto" type="checkbox" defaultChecked={print.recto} /> Inizia i capitoli su una pagina dispari</label>
    {state.message && <p role={state.success ? "status" : "alert"}>{state.message}</p>}
    <Submit />
  </form>;
}
