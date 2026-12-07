import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getBookDetail, isBookArchived } from "@/lib/kdp/books";
import { createClient } from "@/lib/supabase/server";
import { BookIdentityForm } from "../impostazioni/book-identity-form";

export default async function EditorialIdentityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const client = await createClient().catch(() => null);
  if (!client) return <AppShell title="Dati editoriali">
    <EmptyState title="Supabase non disponibile" description="Ricarica la pagina per riprovare." />
  </AppShell>;

  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) redirect("/login");

  const result = await getBookDetail(client, id);
  if (!result.data) return <AppShell title="Dati editoriali">
    <EmptyState title={result.notFound ? "Libretto non trovato" : "Errore"} description={result.error} />
  </AppShell>;

  const { book } = result.data;
  const metadata = await client.from("kdp_publishing_metadata").select("revision").eq("book_id", id).maybeSingle();
  return <AppShell title="Dati editoriali" eyebrow={book.title}>
    <Card title="Titolo e autore">
      {isBookArchived(book) ? <p>Ripristina il libro per modificarne i dati.</p> :
        metadata.error ? <p role="alert">Metadati non disponibili. Ricarica la pagina.</p> :
          <BookIdentityForm book={book} metadataRevision={metadata.data?.revision ?? 0} />}
    </Card>
  </AppShell>;
}
