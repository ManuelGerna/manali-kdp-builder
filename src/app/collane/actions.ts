"use server";

import sharp from "sharp";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { TRIM_SIZES } from "@/lib/kdp/constants";
import type { Json } from "@/types/database";

const field = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function saveSeries(form: FormData) {
  const id = field(form, "id");
  const url = id ? `/collane?${new URLSearchParams({ id })}` : "/collane";
  const errorUrl = (error: string) => `${url}${id ? "&" : "?"}${new URLSearchParams({ error })}`;
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/login");

  const values = {
    name: field(form, "name"), subtitle: field(form, "subtitle"), description: field(form, "description"),
    default_author: field(form, "default_author"), default_brand: field(form, "default_brand"), visibility: field(form, "visibility"),
  };
  const trim = field(form, "trim_size");
  const interior = field(form, "interior_type");
  const paper = field(form, "paper_type");
  const preset = field(form, "preset");
  if (!values.name || [values.name, values.subtitle, values.default_author, values.default_brand].some(value => value.length > 200)
    || values.description.length > 2000 || !["private","public"].includes(values.visibility) || !TRIM_SIZES.some(value => value === trim)
    || !["black_and_white","standard_color","premium_color"].includes(interior) || !["white","cream"].includes(paper)
    || !["classic","ornamental","essential"].includes(preset) || (interior !== "black_and_white" && paper === "cream")) {
    redirect(errorUrl("Controlla i dati e i predefiniti. La stampa a colori richiede carta bianca."));
  }
  const defaults: Json = { trim_size: trim, interior_type: interior, paper_type: paper, body_font: "Lora", heading_font: "Cormorant Garamond",
    print_options: { preset, ornaments: preset !== "essential", tocLevel: Number(field(form, "toc_level")) === 1 ? 1 : 2 } };
  let logo: string | null | undefined = form.has("remove_logo") ? null : undefined;
  const upload = form.get("logo");
  if (upload instanceof File && upload.size) {
    if (upload.size > 512 * 1024) redirect(errorUrl("Il logo deve pesare al massimo 512 KiB."));
    try {
      const bytes = Buffer.from(await upload.arrayBuffer());
      const metadata = await sharp(bytes, { limitInputPixels: 4_000_000 }).metadata();
      if (metadata.format === "jpeg" || metadata.format === "png") logo = `data:image/${metadata.format};base64,${bytes.toString("base64")}`;
    } catch { /* Invalid file. */ }
    if (!logo) redirect(errorUrl("Seleziona un logo JPEG o PNG valido da massimo 2.000 × 2.000 pixel complessivi."));
  }
  const payload = { ...values, defaults, ...(logo !== undefined ? { logo } : {}) };
  const result = id
    ? await client.from("kdp_series").update(payload).eq("id", id).eq("updated_at", field(form, "updated_at")).select("id").maybeSingle()
    : await client.from("kdp_series").insert({ ...payload, owner_id: user.id }).select("id").single();
  if (result.error || !result.data) {
    redirect(errorUrl(result.error?.message.includes("series_contains_shared_books")
      ? "La collana contiene volumi condivisi. Verifica le associazioni prima di renderla privata."
      : "Salvataggio non confermato. Aggiorna la pagina e verifica i permessi della collana."));
  }
  revalidatePath("/collane");
  revalidatePath("/libri/[id]", "layout");
  redirect(`/collane?id=${result.data.id}&saved=1`);
}

export async function createSeriesBook(form: FormData) {
  const id = field(form, "series_id");
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/login");
  const result = await client.rpc("kdp_create_series_book", {
    p_series_id: id, p_title: field(form, "title"), p_author: field(form, "author"),
    p_visibility: field(form, "book_visibility"), p_volume: field(form, "volume"),
  });
  if (result.error || !result.data) redirect(`/collane?${new URLSearchParams({
    id, error: "Creazione non riuscita. Controlla autore, numero del volume e visibilità." })}`);
  revalidatePath("/collane");
  revalidatePath("/libri");
  redirect(`/libri/${result.data}/dati-editoriali`);
}
