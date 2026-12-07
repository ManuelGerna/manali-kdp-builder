import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getBookDetail, isBookArchived } from "@/lib/kdp/books";
import { createClient } from "@/lib/supabase/server";
import { BookIdentityForm } from "../impostazioni/book-identity-form";
import { readPublishingMetadata } from "@/lib/kdp/publishing-repository";

export default async function EditorialIdentityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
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
  const [metadata, series, assets] = await Promise.all([
    readPublishingMetadata(client, book).catch(() => null),
    client.from("kdp_series").select("id,name,visibility,owner_id").order("name"),
    client.from("kdp_assets").select("id,title").eq("book_id",id).eq("asset_type","image").in("status",["uploaded","approved"]).not("file_path","is",null),
  ]);
  const available = series.data?.filter(item => item.visibility === "public" || book.created_by === item.owner_id) ?? [];
  return <AppShell title="Dati editoriali" eyebrow={book.title}>
    <Card title="Identità e pagine iniziali">
      {saved && <p role="status">Dati editoriali salvati.</p>}
      {isBookArchived(book) ? <p>Ripristina il libro per modificarne i dati.</p> :
        !metadata || series.error || assets.error ? <p role="alert">Dati editoriali non disponibili. Ricarica la pagina.</p> :
          <BookIdentityForm key={`${book.updated_at}:${metadata.revision}`} book={book} metadataRevision={metadata.revision}
            fields={metadata.metadata.values} series={available} assets={assets.data ?? []} />}
    </Card>
  </AppShell>;
}
