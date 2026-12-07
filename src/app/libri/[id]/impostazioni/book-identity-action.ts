"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function updateBookIdentityAction(state: { message: string; success: boolean; updatedAt?: string; metadataRevision?: number }, form: FormData) {
  const value = (name: string) => String(form.get(name) ?? "").trim();
  const id = value("book_id"), title = value("title"), subtitle = value("subtitle"), author = value("author_name"), updatedAt = value("updated_at");
  if (!id || !updatedAt || !title || !author || title.length + subtitle.length > 200 || author.length > 200 || /[<>]/.test(title + subtitle + author)) {
    return { ...state, success: false, message: "Compila titolo e autore in testo semplice. Titolo e sottotitolo possono contenere fino a 200 caratteri complessivi, così come l’autore." };
  }
  try {
    const client = await createClient();
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) return { ...state, success: false, message: "Sessione scaduta. Accedi nuovamente." };
    const rawRevision = value("metadata_revision");
    const revision = Number(rawRevision);
    if (!rawRevision || !Number.isSafeInteger(revision) || revision < 0) return { ...state, success: false, message: "Revisione non valida. Ricarica la pagina." };
    const result = await client.rpc("kdp_update_book_identity", { p_book_id: id, p_expected_updated_at: updatedAt,
      p_expected_metadata_revision: revision, p_title: title, p_subtitle: subtitle, p_author: author });
    if (result.error || !result.data) {
      const code = result.error?.code;
      const message = code === "40001" ? "Libro o metadati aggiornati nel frattempo. Ricarica e riprova."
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
    for (const path of ["/libri", "/dashboard", "/pubblicazioni", bookPath, ...bookPages.map(page => `${bookPath}/${page}`)]) {
      revalidatePath(path);
    }
    return { success: true, updatedAt: receipt.updated_at, metadataRevision: receipt.metadata_revision, message: "Dati del libro salvati." };
  } catch { return { ...state, success: false, message: "Salvataggio non confermato. Ricarica la pagina e verifica prima di riprovare." }; }
}
