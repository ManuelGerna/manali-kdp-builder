import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { publishingSession } from "@/lib/kdp/publishing-repository";
import { amazonUrl, publicationStatuses, type PublicationStatus } from "@/lib/kdp/publishing-fields";
import { readCompleteCollection } from "@/lib/kdp/complete-collection";

export default async function PublicationsPage() {
  const { client, user } = await publishingSession();
  if (!user) redirect("/login");
  let error = "";
  const rows = await readCompleteCollection((from, to) => client.from("kdp_publications")
    .select("*", { count: "exact" }).order("updated_at", { ascending: false }).order("id").range(from, to))
    .catch(() => { error = "Registro non disponibile. Verifica la migrazione del TASK 03."; return []; });
  const titles = new Map<string, string>();
  const ids = [...new Set(rows.map(row => row.book_id))];
  for (let i = 0; i < ids.length; i += 100) {
    const result = await client.from("kdp_books").select("id,title").in("id", ids.slice(i, i + 100));
    if (result.error) error = "Dettagli di alcuni libri non disponibili.";
    result.data?.forEach(book => titles.set(book.id, book.title));
  }
  return <AppShell title="Pubblicazioni" eyebrow="Studio editoriale" description="Registro delle edizioni e degli stati aggiornati manualmente." actions={<Link className="secondary-button" href="/libri">Apri libri</Link>}>
    <div className="publishing-stack">
      {error && <p className="form-note" role="alert">{error}</p>}
      {!error && !rows.length && <Card title="Nessuna pubblicazione registrata"><p className="page-copy">Apri un libro e salva una prima registrazione nel Centro pubblicazione.</p></Card>}
      {rows.map(row => <Card title={titles.get(row.book_id) ?? "Libro"} key={row.id}>
        <p><strong>{publicationStatuses[row.status as PublicationStatus]}</strong> · {row.format} · {row.marketplace}
          {row.edition_label && ` · Edizione ${row.edition_label}`}</p>
        <dl className="publishing-economics">
          {[
            ["ISBN", row.isbn], ["ASIN", row.asin], ["Listino netto", row.list_price ? `${row.list_price} ${row.currency}` : ""],
            ["Invio", row.submitted_on], ["Pubblicazione", row.published_on], ["File stampa", row.print_edition_id?.slice(0, 8)],
            ["Revisione metadati", row.metadata_revision],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || "Da registrare"}</dd></div>)}
        </dl>
        <div className="card-actions"><Link className="secondary-button" href={`/libri/${row.book_id}/pubblicazione?edizione=${row.id}`}>Apri registrazione</Link>
          {amazonUrl(row.amazon_url) && <a href={row.amazon_url} target="_blank" rel="noreferrer">Scheda Amazon</a>}</div>
      </Card>)}
    </div>
  </AppShell>;
}
