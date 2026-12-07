"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { editorialMetadataFields, validateMetadata } from "@/lib/kdp/publishing-fields";
import { titleElements } from "@/lib/kdp/editorial-details";

export async function updateBookIdentityAction(state: { message: string; success: boolean; updatedAt?: string; metadataRevision?: number }, form: FormData) {
  const value = (name: string) => String(form.get(name) ?? "").trim();
  const id = value("book_id"), title = value("title"), subtitle = value("subtitle"), author = value("author_name"), updatedAt = value("updated_at");
  if (!id || !updatedAt || !title || !author || title.length + subtitle.length > 200 || author.length > 200 || /[<>]/.test(title + subtitle + author)) {
    return { ...state, success: false, message: "Compila titolo e autore in testo semplice. Titolo e sottotitolo possono contenere fino a 200 caratteri complessivi, così come l’autore." };
  }
  const language = value("language");
  const visibility = value("visibility");
  const series = value("series_id");
  const copyright = value("copyright");
  const dedication = value("dedication");
  const symbol = value("symbol");
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(language) || !["private","public"].includes(visibility) || (series && !uuid.test(series)) || (symbol && !uuid.test(symbol)) ||
    copyright.length > 2000 || dedication.length > 800 || (value("volume") && !/^[1-9]\d{0,5}$/.test(value("volume")))) {
    return { ...state, success: false, message: "Controlla lingua, numero di volume e lunghezza dei testi iniziali." };
  }
  const fields = Object.fromEntries(editorialMetadataFields.map(key => [key, value(key)]));
  try { validateMetadata({ values: fields, approved: [] }); }
  catch (error) { return { ...state, success: false, message: error instanceof Error ? error.message : "Dati editoriali non validi." }; }
  try {
    const client = await createClient();
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) return { ...state, success: false, message: "Sessione scaduta. Accedi nuovamente." };
    const rawRevision = value("metadata_revision");
    const revision = Number(rawRevision);
    if (!rawRevision || !Number.isSafeInteger(revision) || revision < 0) return { ...state, success: false, message: "Revisione non valida. Ricarica la pagina." };
    const result = await client.rpc("kdp_save_editorial_details", { p_book_id: id, p_expected_updated_at: updatedAt,
      p_expected_metadata_revision: revision, p_title: title, p_subtitle: subtitle, p_author: author,
      p_language: language, p_series_id: series || null, p_fields: fields, p_visibility: visibility,
      p_print: { hidden: titleElements.map(([key]) => key).filter(key => !form.has(`display_${key}`)),
        copyright, dedication, symbol, recto: form.has("recto"), chaptersOnNewPage: form.has("chaptersOnNewPage") } });
    if (result.error || !result.data) {
      const code = result.error?.code;
      const message = code === "40001" ? "Libro o metadati aggiornati nel frattempo. Ricarica e riprova."
        : result.error?.message === "series_visibility_mismatch" ? "La visibilità del libro e della collana non è compatibile."
        : code === "42501" ? "Il tuo account non può modificare questo libro."
        : code === "PGRST202" ? "La funzione di salvataggio dei dati del libro non è disponibile in questo ambiente."
        : result.error?.message === "identity_archived" ? "Ripristina il libro per modificarne i dati."
        : "Salvataggio non confermato. Ricarica la pagina e riprova.";
      return { ...state, success: false, message };
    }
    const receipt = result.data as { updated_at?: string; metadata_revision?: number };
    if (!receipt.updated_at || !Number.isInteger(receipt.metadata_revision)) return { ...state, success: false, message: "Salvataggio non confermato. Ricarica e verifica." };
    const bookPath = `/libri/${id}`;
    const bookPages = ["dati-editoriali", "impostazioni", "contenuti", "anteprima", "copertina", "stampa", "kdp", "pubblicazione", "validazione"];
    for (const path of ["/libri", "/dashboard", "/collane", "/pubblicazioni", bookPath, ...bookPages.map(page => `${bookPath}/${page}`)]) {
      revalidatePath(path);
    }
  } catch { return { ...state, success: false, message: "Salvataggio non confermato. Ricarica la pagina e verifica prima di riprovare." }; }
  redirect(`/libri/${id}/dati-editoriali?saved=1`);
}
