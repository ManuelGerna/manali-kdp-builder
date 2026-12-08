"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useEditorialTextDraftCache } from "./editorial-disclosure";
import { saveEditorialSubsectionTextAction, type EditorialTextSaveState } from "./editorial-actions";
import { EditorialImageNode, EditorialImagePreview } from "./editorial-image-forms";
import { TextSegment } from "./editorial-text-v2-editor";
import { acknowledgeTextDraft, bodyRunDocument, changedSubsectionTexts, createSubsectionTextDraft, editBodyRun, editSubsectionTextDraft,
  isEditableTextBlock, readSubsectionTextDraft, textDraftIsStale, textOperationsBlocked, type TextSnapshot } from "@/lib/kdp/editorial-text-editor";

function LiteralText({ value, title, label, readOnly, onChange }: {
  value: string; title?: boolean; label: string; readOnly: boolean; onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  function resize() {
    if (!ref.current) return;
    ref.current.style.height = "0px";
    ref.current.style.height = `${ref.current.scrollHeight}px`;
  }
  useEffect(resize, [value]);
  return <textarea ref={ref} className={`editorial-literal-text${title ? " editorial-literal-title" : ""}`}
    aria-label={label} value={value} rows={Math.max(1, value.split(/\r\n|\r|\n/).length)} readOnly={readOnly}
    spellCheck={false} autoCorrect="off" autoCapitalize="off" onChange={event => onChange(event.target.value)} />;
}

const INITIAL_STATE: EditorialTextSaveState = { status: "idle", message: null };

type WritingBlock = TextSnapshot & { print_visibility?: string; layout_preset?: string };
function writingUnits(blocks: WritingBlock[]) {
  const units: WritingBlock[][] = [];
  const canJoin = (block: WritingBlock) => ["section_body", "text"].includes(block.block_type) && block.title === null;
  for (const block of blocks) {
    const latest = units.at(-1);
    const previous = latest?.at(-1);
    if (latest && previous && canJoin(previous) && canJoin(block) &&
      (previous.print_visibility ?? "print") === (block.print_visibility ?? "print") &&
      (previous.layout_preset ?? "default") === (block.layout_preset ?? "default")) latest.push(block);
    else units.push([block]);
  }
  return units;
}

export function EditorialSubsectionTextEditor({ bookId, sectionId, subsectionId, revision, blocks, images = {}, children }: {
  bookId: string; sectionId: string; subsectionId: string | null; revision: number; blocks: WritingBlock[];
  images?: Record<string, { url?: string; alt?: string }>; children?: ReactNode;
}) {
  const cache = useEditorialTextDraftCache();
  const opening = subsectionId === null;
  const storageKey = `editorial-text-v1:${bookId}:${sectionId}:${subsectionId ?? "opening"}`;
  const [draft, setDraft] = useState(() => cache?.get(storageKey) ?? createSubsectionTextDraft(blocks, revision));
  const [restored, setRestored] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [state, formAction, pending] = useActionState(saveEditorialSubsectionTextAction, INITIAL_STATE);
  const router = useRouter();
  const formId = useId();
  const changes = changedSubsectionTexts(draft);
  const dirty = changes.length > 0;
  const stale = textDraftIsStale(draft, blocks, revision);
  const liveBlocks = new Map(blocks.map(block => [block.id, block]));
  const units = writingUnits(draft.blocks.map(block => ({ ...liveBlocks.get(block.id), ...block })));
  const blocked = textOperationsBlocked(dirty, stale, pending, restored);

  useEffect(() => {
    let saved = cache?.get(storageKey);
    try { saved ??= readSubsectionTextDraft(sessionStorage.getItem(storageKey)) ?? undefined; }
    catch { setStorageFailed(true); }
    if (saved) setDraft(saved);
    setRestored(true);
  }, [cache, storageKey]);

  useEffect(() => {
    if (!restored) return;
    cache?.set(storageKey, draft);
    try {
      if (changedSubsectionTexts(draft).length) sessionStorage.setItem(storageKey, JSON.stringify(draft));
      else sessionStorage.removeItem(storageKey);
    } catch { setStorageFailed(true); }
  }, [cache, storageKey, draft, restored]);

  useEffect(() => {
    if ((state.status === "saved" || state.status === "unchanged") && state.revision !== undefined && state.saved) {
      setDraft(current => current.revision === state.expectedRevision
        ? acknowledgeTextDraft(current, state.revision!, state.saved!) : current);
    }
  }, [state]);

  useEffect(() => {
    if (!restored || !stale || revision < draft.revision) return;
    const savedById = new Map(blocks.map(block => [block.id, block]));
    const editsAlreadySaved = changedSubsectionTexts(draft).every(change => {
      const saved = savedById.get(change.block_id);
      return saved && saved.title === change.title && saved.body === change.body;
    });
    if (editsAlreadySaved) setDraft(createSubsectionTextDraft(blocks, revision));
  }, [restored, stale, revision, draft, blocks]);

  return <section className="editorial-text-editor" aria-label={opening ? "Editor testo introduttivo" : "Editor testo della sottosezione"}>
    <div className="editorial-writing-surface" role="group" aria-label="Testo e immagini">
      {units.map((unit, index) => {
        const block = unit[0];
        return <div key={block.id} id={`block-${block.id}`} data-editorial-block={block.id} className="editorial-writing-node scroll-target">
        {unit.slice(1).map(row => <span key={row.id} id={`block-${row.id}`} data-editorial-block={row.id} className="scroll-target" />)}
        {isEditableTextBlock(block) ? <>
          {draft.values[block.id].title !== null && <LiteralText title value={draft.values[block.id].title!}
            label={`Titoletto ${index + 1}`} readOnly={pending || !restored}
            onChange={value => setDraft(current => editSubsectionTextDraft(current, block.id, "title", value))} />}
          {(draft.values[block.id].body !== null || draft.values[block.id].title === null) && <TextSegment allowBold={false}
            doc={bodyRunDocument(unit, draft.values)} readOnly={pending || !restored}
            onChange={doc => setDraft(current => editBodyRun(current, unit, doc))} />}
        </> : block.block_type === "image" ? <fieldset className="editorial-v2-image-tools" disabled={blocked} contentEditable={false}>
          <EditorialImageNode block={{ ...block, book_id: bookId, section_id: sectionId }}
            {...images[block.asset_id ?? ""]} canMoveUp={index > 0} canMoveDown={index < units.length - 1} anchorPrefix="image-" />
        </fieldset> : block.block_type === "image_prompt" ? <EditorialImagePreview notes={block.editor_notes}
          {...images[block.asset_id ?? ""]} /> : <p className="editorial-prose">{block.title}{block.title && block.body ? "\n" : ""}{block.body}</p>}
      </div>; })}
    </div>
    {stale && <p className="form-note form-note-error" role="alert">La versione salvata è cambiata. La tua bozza è conservata e non verrà sovrascritta.</p>}
    {state.message && <p role={state.status === "error" ? "alert" : "status"}>{state.message}</p>}
    {storageFailed && <p role="status">Il browser non consente la copia di sessione. Conserva la bozza scaricandola prima di ricaricare la pagina.</p>}
    <form id={formId} action={formAction} onSubmit={event => { if (!dirty || stale || !restored) event.preventDefault(); }}>
      <input type="hidden" name="book_id" value={bookId} /><input type="hidden" name="section_id" value={sectionId} />
      <input type="hidden" name="subsection_id" value={subsectionId ?? ""} /><input type="hidden" name="revision" value={draft.revision} />
      <input type="hidden" name="changes" value={JSON.stringify(changes)} />
      <button className="button" disabled={!dirty || pending || stale || !restored}>{opening ? "Salva testo" : "Salva sottosezione"}</button>
    </form>
    {(dirty || stale) && <div className="editorial-inline-actions">
      <a className="ghost-button" download="bozza-sottosezione.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(draft))}`}>Scarica bozza</a>
      <button type="button" className="ghost-button" disabled={pending} onClick={() => router.refresh()}>Aggiorna versione salvata</button>
      <button type="button" className="ghost-button" disabled={pending} onClick={() => {
        if (confirm("Scartare la bozza e usare la versione salvata attualmente visualizzata?")) setDraft(createSubsectionTextDraft(blocks, revision));
      }}>Scarta bozza</button>
    </div>}
    <fieldset className="editorial-text-operations" disabled={blocked}>
      {(dirty || stale) && <p className="field-note">Salva il testo o risolvi il conflitto prima di modificare titoli e immagini.</p>}
      {children}
    </fieldset>
  </section>;
}
