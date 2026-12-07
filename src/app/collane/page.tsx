import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { INTERIOR_TYPE_LABELS, TRIM_SIZES } from "@/lib/kdp/constants";
import type { Json, Tables } from "@/types/database";
import { createSeriesBook, saveSeries } from "./actions";

function object(value: Json | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function SeriesForm({ series, canSetVisibility }: { series?: Tables<"kdp_series">; canSetVisibility: boolean }) {
  const defaults = object(series?.defaults);
  const options = object(defaults.print_options);
  return <form className="form-grid" action={saveSeries}>
    {series && <><input type="hidden" name="id" value={series.id} /><input type="hidden" name="updated_at" value={series.updated_at} /></>}
    <label className="field">Nome<input name="name" required maxLength={200} defaultValue={series?.name} /></label>
    <label className="field">Sottotitolo<input name="subtitle" maxLength={200} defaultValue={series?.subtitle} /></label>
    <label className="field">Descrizione<textarea name="description" maxLength={2000} defaultValue={series?.description} /></label>
    <label className="field">Autore predefinito<input name="default_author" maxLength={200} defaultValue={series?.default_author} /></label>
    <label className="field">Marchio editoriale predefinito<input name="default_brand" maxLength={200} defaultValue={series?.default_brand} /></label>
    {canSetVisibility ? <label className="field">Visibilità<select name="visibility" defaultValue={series?.visibility ?? "private"}>
      <option value="private">Privata</option><option value="public">Condivisa</option>
    </select></label> : <input name="visibility" type="hidden" value={series?.visibility} />}
    {series?.logo && <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={series.logo} alt="Logo della collana" width={80} style={{ maxHeight: 80, objectFit: "contain" }} />
      <label className="checkbox-field"><input type="checkbox" name="remove_logo" /> Rimuovi logo</label>
    </>}
    <label className="field">Logo facoltativo<input name="logo" type="file" accept="image/png,image/jpeg" /><small>PNG o JPEG, massimo 512 KiB</small></label>
    <fieldset className="form-grid">
      <legend>Impostazioni dei nuovi volumi</legend>
      <label className="field">Formato<select name="trim_size" defaultValue={String(defaults.trim_size ?? "6x9")}>
        {TRIM_SIZES.map(size => <option key={size}>{size}</option>)}
      </select></label>
      <label className="field">Interno<select name="interior_type" defaultValue={String(defaults.interior_type ?? "black_and_white")}>
        {Object.entries(INTERIOR_TYPE_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label className="field">Carta<select name="paper_type" defaultValue={String(defaults.paper_type ?? "white")}>
        <option value="white">Bianca</option><option value="cream">Crema</option>
      </select></label>
      <label className="field">Preset<select name="preset" defaultValue={String(options.preset ?? "classic")}>
        <option value="classic">Classico</option><option value="ornamental">Ornamentale</option><option value="essential">Essenziale</option>
      </select></label>
      <label className="field">Livelli indice<select name="toc_level" defaultValue={String(options.tocLevel ?? 2)}>
        <option value="1">Sezioni</option><option value="2">Sezioni e sottosezioni</option>
      </select></label>
    </fieldset>
    <button className="button">{series ? "Salva collana" : "Crea collana"}</button>
  </form>;
}

export default async function CollectionsPage({ searchParams }: { searchParams: Promise<{ id?: string; error?: string; saved?: string }> }) {
  const { id, error, saved } = await searchParams;
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/login");
  const list = await client.from("kdp_series").select("id,name,subtitle,visibility").order("name");
  const selected = id && list.data?.some(row => row.id === id)
    ? await client.from("kdp_series").select("*").eq("id", id).single() : null;
  const series = selected?.data ?? undefined;
  const books = series ? await client.from("kdp_books").select("id,title").eq("series_id", series.id).is("archived_at", null) : null;
  const ids = books?.data?.map(book => book.id) ?? [];
  const metadata = ids.length ? await client.from("kdp_publishing_metadata").select("book_id,document").in("book_id", ids) : null;
  const volumes = new Map(metadata?.data?.map(row => [row.book_id, String(object(object(row.document).values).volume ?? "")]));
  const members = [...(books?.data ?? [])].sort((a,b) => {
    const av = volumes.get(a.id) || "", bv = volumes.get(b.id) || "";
    return Number(!av) - Number(!bv) || av.localeCompare(bv, "it", { numeric:true }) || a.title.localeCompare(b.title,"it");
  });
  return <AppShell title="Collane" actions={<Link className="secondary-button" href="/collane">Nuova collana</Link>}>
    {error && <p role="alert" className="form-note form-note-error">{error}</p>}
    {saved && <p role="status">Collana salvata.</p>}
    {(list.error || selected?.error || books?.error || metadata?.error) && <p role="alert">Alcuni dati delle collane non sono disponibili.</p>}
    <div className="grid two">
      <Card title="Catalogo">
        {list.data?.length ? <ul className="panel-list">{list.data.map(row => <li key={row.id}>
          <Link href={`/collane?id=${row.id}`} aria-current={row.id === series?.id ? "page" : undefined}>{row.name}</Link>
          {row.subtitle && <p>{row.subtitle}</p>}<small>{row.visibility === "private" ? "Privata" : "Condivisa"}</small>
        </li>)}</ul> : <p>Nessuna collana.</p>}
        <Link href="/libri/nuovo">Crea un libro indipendente</Link>
      </Card>
      <Card title={series?.name ?? "Nuova collana"}>
        <SeriesForm key={series?.updated_at ?? "new"} series={series} canSetVisibility={!series || series.owner_id === user.id} />
      </Card>
      {series && <Card title="Volumi">
        {members.length ? <ul className="panel-list">{members.map(book => <li key={book.id}>
          <Link href={`/libri/${book.id}`}>{volumes.get(book.id) ? `Vol. ${volumes.get(book.id)} · ` : ""}{book.title}</Link>{" "}
          <Link href={`/libri/${book.id}/dati-editoriali`}>Dati editoriali</Link>
        </li>)}</ul> : <p>Nessun volume visibile in questa collana.</p>}
        <p>Per associare o disassociare un libro esistente, apri i suoi Dati editoriali.</p>
        <form className="form-grid" action={createSeriesBook}>
          <input type="hidden" name="series_id" value={series.id} />
          <label className="field">Titolo<input name="title" required maxLength={200} /></label>
          <label className="field">Autore<input name="author" defaultValue={series.default_author} required maxLength={200} /></label>
          <label className="field">Numero volume<input name="volume" type="number" min={1} max={999999} /></label>
          <label className="field">Visibilità del libro<select name="book_visibility" defaultValue="private"><option value="private">Privato</option>
            {series.visibility === "public" && <option value="public">Condiviso</option>}</select></label>
          <button className="button">Crea volume</button>
        </form>
      </Card>}
    </div>
  </AppShell>;
}
