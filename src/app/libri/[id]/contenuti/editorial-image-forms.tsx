"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { EditorialRevisionInput } from "./editorial-disclosure";
import { updateEditorialImageInPlaceAction, uploadEditorialImageAction } from "./editorial-actions";
import { editorialImagePageBreak, editorialImageStyle } from "@/lib/kdp/editorial-images";
import type { KdpSectionBlock } from "@/lib/kdp/section-blocks";
import { readImagePlacement } from "@/lib/kdp/editorial-image-placement";
import { EditorialMenu, useEditorialImageFeedback } from "./editorial-controls";

type ImageBlock = Pick<KdpSectionBlock, "id" | "book_id" | "section_id" | "editor_notes">;
type ImageDestination = { id: string; title: string };
const PAGE_BREAK_OPTIONS = [
  { value: "inherit", label: "Segui impostazione generale" },
  { value: "next", label: "Nuova pagina" },
  { value: "same", label: "Stessa pagina" },
] as const;

function Submit({ children, primary = false, pending = false, destructive = false }: { children: React.ReactNode; primary?: boolean; pending?: boolean; destructive?: boolean }) {
  return <button className={primary ? "button editorial-image-submit" : destructive ? "danger-button" : "ghost-button"} disabled={pending}>{pending ? "Attendi…" : children}</button>;
}
function Identity({ bookId, sectionId, blockId, subsectionId }: { bookId: string; sectionId: string; blockId?: string; subsectionId?: string | null }) {
  return <><EditorialRevisionInput /><input type="hidden" name="book_id" value={bookId} /><input type="hidden" name="section_id" value={sectionId} />
    <input type="hidden" name="block_id" value={blockId ?? ""} />
    {subsectionId !== null && <input type="hidden" name="subsection_id" value={subsectionId ?? ""} />}</>;
}
function useImageSubmission() {
  const feedback = useEditorialImageFeedback();
  const [pending, start] = useTransition();
  function submit(event: FormEvent<HTMLFormElement>, resetOnSuccess = false) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const source = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(form, source);
    const operation = data.get("operation");
    if (operation === "delete_image" && !confirm("Eliminare questa immagine?")) return;
    const group = form.closest(".editorial-subsection-node")?.id.slice("block-".length) ?? null;
    const upload = operation === "add_image" || operation === "replace_image";
    feedback?.({ group, state: "pending", message: "Salvataggio in corso" });
    start(async () => {
      try {
        const result = await (upload ? uploadEditorialImageAction(data) : updateEditorialImageInPlaceAction(data));
        if (result.error) {
          feedback?.({ group, state: "error", message: result.error });
          return;
        }
        if (resetOnSuccess) form.reset();
        feedback?.({ group, state: "saved", message: result.warning ??
          (operation === "delete_image" ? "Immagine eliminata." : "Immagine salvata.") });
      } catch {
        feedback?.({ group, state: "error", message: "Salvataggio non confermato. Verifica l’immagine prima di riprovare." });
      }
    });
  }
  return { pending, submit };
}

export function EditorialImageForm({ bookId, sectionId, subsectionId, block, styleOnly = false, v2 = false, chapterPositions, textPositions }: {
  bookId: string; sectionId: string; subsectionId?: string; block?: ImageBlock; styleOnly?: boolean; v2?: boolean;
  chapterPositions?: ImageDestination[]; textPositions?: ImageDestination[];
}) {
  const style = editorialImageStyle(block?.editor_notes ?? null);
  const pageBreak = editorialImagePageBreak(block?.editor_notes ?? null);
  const placement = readImagePlacement(block?.editor_notes ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const { pending, submit } = useImageSubmission();
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <form onSubmit={event => submit(event, !styleOnly)} method="post" className="form-grid editorial-image-form" onReset={() => { setFile(null); setError(""); }}>
    <Identity bookId={bookId} sectionId={sectionId} subsectionId={chapterPositions ? null : subsectionId} blockId={block?.id} />
    {v2 && <><input type="hidden" name="image_v2" value="true" /><input type="hidden" name="scope" value={chapterPositions ? "chapter" : placement?.scope ?? "group"} /></>}
    <input type="hidden" name="operation" value={styleOnly ? "style_image" : block ? "replace_image" : "add_image"} />
    {!styleOnly && <><label className="editorial-image-picker">Seleziona immagine<input name="image" type="file" accept="image/png,image/jpeg" required disabled={pending} onChange={event => {
      const input = event.currentTarget;
      const selected = input.files?.[0];
      const message = selected && (!selected.size || selected.size > 3 * 1024 * 1024 || !["image/png", "image/jpeg"].includes(selected.type)) ? "Scegli un PNG/JPG fino a 3 MB." : "";
      input.setCustomValidity(message); setError(message); setFile(!message && selected ? selected : null);
      input.reportValidity();
    }} /><span className="editorial-image-help">PNG o JPG · massimo 3 MB</span></label>
      {error && <p role="alert">{error}</p>}
      {preview && <figure className="editorial-image-upload-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={preview} alt="Anteprima prima del caricamento" /><figcaption>{file?.name}</figcaption></figure>}
      <label className="editorial-image-description">Descrizione immagine (facoltativa)<input name="alt_text" maxLength={500} placeholder="Descrivi brevemente l’immagine" /></label></>}
    {chapterPositions && <label className="editorial-image-destination">Posizione nel capitolo
      <select name="subsection_id" defaultValue="">
        <option value="">Dopo l’apertura</option>
        {chapterPositions.map(({ id, title }) => <option key={id} value={id}>Dopo «{title}»</option>)}
      </select>
    </label>}
    {v2 && !block && !chapterPositions && <label>Posizione<select name="edge" defaultValue={textPositions?.at(-1)?.id ?? "after"}>
      <option value="before">Prima del testo</option><option value="after">Dopo il testo</option>
      {textPositions?.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
    </select></label>}
    {v2 && (block || chapterPositions) && <input type="hidden" name="edge" value={placement?.edge ?? "after"} />}
    {!block || styleOnly ? <>
      <label>Dimensione<select name="size" defaultValue={style.size}><option value="small">Piccola</option><option value="medium">Media</option><option value="text">Larghezza testo</option></select></label>
      <label>Allineamento<select name="align" defaultValue={style.align}><option value="left">Sinistra</option><option value="center">Centro</option><option value="right">Destra</option></select></label>
    </> : <><input type="hidden" name="size" value={style.size} /><input type="hidden" name="align" value={style.align} /></>}
    {styleOnly && <fieldset className="editorial-image-pagination" disabled={pending}>
      <legend>Interruzione di pagina dopo l’immagine</legend>
      <div>
        {PAGE_BREAK_OPTIONS.map(({ value, label }) => <label key={value}>
          <input type="radio" name="page_break_after" value={value}
            checked={pageBreak === value}
            onChange={event => event.currentTarget.form?.requestSubmit()} />
          <span>{label}</span>
        </label>)}
      </div>
    </fieldset>}
    <Submit primary pending={pending}>{styleOnly ? "Salva formato" : block ? "Sostituisci immagine" : "Carica immagine"}</Submit>
  </form>;
}
export function EditorialImageNode({ block, url, alt, canMoveUp, canMoveDown, anchorPrefix = "", v2 = false, onAddText, textPositions }: {
  block: ImageBlock; url?: string; alt?: string; canMoveUp: boolean; canMoveDown: boolean; anchorPrefix?: string; v2?: boolean;
  onAddText?: (edge: "above" | "below") => void;
  textPositions?: ImageDestination[];
}) {
  const identity = { bookId: block.book_id, sectionId: block.section_id, blockId: block.id };
  const preservePlacement = v2 || readImagePlacement(block.editor_notes) !== null;
  const { pending, submit } = useImageSubmission();
  const submitCommand = (event: FormEvent<HTMLFormElement>) => submit(event);
  return <div id={`${anchorPrefix}block-${block.id}`} className="editorial-image-node scroll-target">
    <EditorialMenu label={alt ? `Azioni immagine: ${alt}` : "Azioni immagine"}>
    <div className="editorial-menu-options" data-editorial-operation>
      <form onSubmit={submitCommand} method="post" className="editorial-menu-options">
        <Identity {...identity} /><input type="hidden" name="operation" value="move_image" />
        <button className="ghost-button" name="direction" value="first" disabled={pending || !canMoveUp}>Sposta all’inizio</button>
        <button className="ghost-button" name="direction" value="last" disabled={pending || !canMoveDown}>Sposta alla fine</button>
        <button className="ghost-button" name="direction" value="up" disabled={pending || !canMoveUp}>Sposta sopra</button>
        <button className="ghost-button" name="direction" value="down" disabled={pending || !canMoveDown}>Sposta sotto</button>
        {textPositions?.map(({ id, title }) => <button key={id} className="ghost-button" name="direction" value={`boundary:${id}`}
          disabled={pending}>Sposta {title.toLowerCase()}</button>)}
      </form>
      {onAddText && (["above", "below"] as const).map(edge => <button key={edge} type="button" className="ghost-button" onClick={event => {
        event.currentTarget.closest("details")?.removeAttribute("open");
        onAddText(edge);
      }}>{edge === "above" ? "Aggiungi testo sopra" : "Aggiungi testo sotto"}</button>)}
      <details><summary data-editorial-operation>Dimensione e allineamento</summary><EditorialImageForm {...identity} block={block} styleOnly v2={preservePlacement} /></details>
      <details><summary data-editorial-operation>Sostituisci immagine</summary><EditorialImageForm {...identity} block={block} v2={preservePlacement} /></details>
      <form onSubmit={submitCommand} method="post"><Identity {...identity} />{v2 && <input type="hidden" name="image_v2" value="true" />}<input type="hidden" name="operation" value="delete_image" /><Submit destructive pending={pending}>Elimina immagine</Submit></form>
    </div>
    </EditorialMenu>
    <EditorialImagePreview notes={block.editor_notes} url={url} alt={alt} />
  </div>;
}

export function EditorialImagePreview({ notes, url, alt }: { notes: string | null; url?: string; alt?: string }) {
  const style = editorialImageStyle(notes);
  const [unavailable, setUnavailable] = useState<string>();
  return (
    <div style={{ width: style.size === "small" ? "33%" : style.size === "medium" ? "66%" : "100%", marginLeft: style.align === "left" ? 0 : "auto", marginRight: style.align === "right" ? 0 : "auto" }}>
      {/* Signed private Storage URL; intrinsic proportions, no cropping. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && unavailable !== url ? <img src={url} alt={alt || "Immagine del capitolo"}
        onError={() => setUnavailable(url)} style={{ display: "block", width: "100%", height: "auto" }} /> :
        <p>Immagine non disponibile. <button className="ghost-button" type="button" onClick={() => window.location.reload()}>Ricarica la pagina</button></p>}
    </div>
  );
}
