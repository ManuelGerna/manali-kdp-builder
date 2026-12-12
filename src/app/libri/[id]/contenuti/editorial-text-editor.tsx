"use client";

import { useActionState, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Fragment } from "react";
import { useEditorialTextDraftCache } from "./editorial-disclosure";
import { saveEditorialSubsectionTextAction, type EditorialTextSaveState } from "./editorial-actions";
import { EditorialImageNode, EditorialImagePreview } from "./editorial-image-forms";
import { EditorialMenu, EditorialSaveBar } from "./editorial-controls";
import { DeleteEditorialTextForm, MoveEditorialTextForm } from "./editorial-builder-forms";
import { TextSegment } from "./editorial-text-v2-editor";
import { acknowledgeTextDraft, bodyRunDocument, changedSubsectionTexts, createSubsectionTextDraft, editBodyRun, editSubsectionTextDraft,
  isEditableTextBlock, readSubsectionTextDraft, textDraftIsStale, type TextSnapshot } from "@/lib/kdp/editorial-text-editor";
import type { KdpSectionBlock } from "@/lib/kdp/section-blocks";
import { leadingEditorialImages, readImagePlacement } from "@/lib/kdp/editorial-image-placement";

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

const EMPTY_TEXT: WritingBlock = { id: "new-text", block_type: "text", title: null, body: null, asset_id: null, editor_notes: null };

export function EditorialSubsectionTextEditor({ bookId, sectionId, subsectionId, revision, blocks: persisted, images = {}, destinations = [], markerBody, children }: {
  bookId: string; sectionId: string; subsectionId: string | null; revision: number; blocks: WritingBlock[];
  images?: Record<string, { url?: string; alt?: string }>; destinations?: { id: string; title: string }[]; markerBody?: string; children?: ReactNode;
}) {
  const blocks = useMemo(() => persisted.some(isEditableTextBlock) ? persisted : [...persisted, EMPTY_TEXT], [persisted]);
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
  const markerIndex = markerBody ? leadingEditorialImages(draft.blocks) : -1;
  const chapterImages = new Set(draft.blocks.filter(block => block.block_type === "image" &&
    readImagePlacement(block.editor_notes)?.scope === "chapter").map(block => block.id));
  const moveIds = draft.blocks.filter(block => block.id !== EMPTY_TEXT.id && !chapterImages.has(block.id) &&
    (block.block_type !== "section_body" || block.body)).map(block => block.id);
  if (markerBody) moveIds.splice(markerIndex, 0, "opening-text");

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

  return <section id={opening ? `editor-${sectionId}` : undefined} className="editorial-text-editor scroll-target"
    aria-label={opening ? "Editor della sezione" : "Editor della sottosezione"}>
    <div className="editorial-writing-surface" role="group" aria-label="Testo e immagini">
      {units.map((unit, index) => {
        const block = unit[0];
        const siblings = chapterImages.has(block.id) ? [...chapterImages] : moveIds;
        const position = siblings.indexOf(block.id);
        return <Fragment key={block.id}>
        {index === markerIndex && <p className="editorial-prose">{markerBody}</p>}
        <div id={`block-${block.id}`} data-editorial-block={block.id} className="editorial-writing-node scroll-target">
        {unit.slice(1).map(row => <span key={row.id} id={`block-${row.id}`} data-editorial-block={row.id} className="scroll-target" />)}
        {isEditableTextBlock(block) ? <>
          {unit.some(row => row.id !== sectionId && row.id !== EMPTY_TEXT.id) && <div className="editorial-writing-tools">
            <EditorialMenu label="Azioni del testo">
              {unit.filter(row => row.id !== sectionId && row.id !== EMPTY_TEXT.id).map((row, rowIndex) => {
                const source = { ...row, book_id: bookId, section_id: sectionId } as KdpSectionBlock;
                const actions = <div data-editorial-operation className="editorial-menu-options">
                  {persisted.findIndex(item => item.id === row.id) > 0 && <MoveEditorialTextForm block={source} direction="up" />}
                  {persisted.findIndex(item => item.id === row.id) < persisted.length - 1 && <MoveEditorialTextForm block={source} direction="down" />}
                  {(destinations.length > 0 || !opening) && <details>
                    <summary>Sposta in un’altra sezione</summary>
                    <MoveEditorialTextForm block={source} destinations={destinations.filter(item => item.id !== subsectionId)} currentSubsectionId={subsectionId ?? undefined} />
                  </details>}
                  <DeleteEditorialTextForm block={source} subsectionId={subsectionId ?? undefined} />
                </div>;
                return unit.length === 1 ? <div key={row.id}>{actions}</div> : <details key={row.id}>
                  <summary>{(row.title || row.body || `Testo ${rowIndex + 1}`).split(/\r?\n/, 1)[0].slice(0, 60)}</summary>{actions}
                </details>;
              })}
            </EditorialMenu>
          </div>}
          {draft.values[block.id].title !== null && <LiteralText title value={draft.values[block.id].title!}
            label={`Titoletto ${index + 1}`} readOnly={pending || !restored}
            onChange={value => setDraft(current => editSubsectionTextDraft(current, block.id, "title", value))} />}
          {(draft.values[block.id].body !== null || draft.values[block.id].title === null) && <TextSegment allowBold={false}
            doc={bodyRunDocument(unit, draft.values)} readOnly={pending || !restored}
            onChange={doc => setDraft(current => editBodyRun(current, unit, doc))} />}
        </> : block.block_type === "image" ? <div contentEditable={false}>
          <EditorialImageNode block={{ ...block, book_id: bookId, section_id: sectionId }}
            {...images[block.asset_id ?? ""]} canMoveUp={position > 0} canMoveDown={position >= 0 && position < siblings.length - 1} anchorPrefix="image-" />
        </div> : block.block_type === "image_prompt" ? <EditorialImagePreview notes={block.editor_notes}
          {...images[block.asset_id ?? ""]} /> : <p className="editorial-prose">{block.title}{block.title && block.body ? "\n" : ""}{block.body}</p>}
      </div></Fragment>; })}
      {markerIndex === units.length && <p className="editorial-prose">{markerBody}</p>}
    </div>
    <form id={formId} action={formAction} onSubmit={event => { if (!dirty || stale || !restored) event.preventDefault(); }}>
      <input type="hidden" name="book_id" value={bookId} /><input type="hidden" name="section_id" value={sectionId} />
      <input type="hidden" name="subsection_id" value={subsectionId ?? ""} /><input type="hidden" name="revision" value={draft.revision} />
      <input type="hidden" name="changes" value={JSON.stringify(changes)} />
      <EditorialSaveBar dirty={dirty} stale={stale && dirty} pending={pending} restored={restored} subsectionId={subsectionId}
        error={dirty && state.status === "error" ? state.message : null} storageFailed={storageFailed}
        draftText={[markerBody, ...draft.blocks.flatMap(block => {
          const value = draft.values[block.id] ?? block;
          return isEditableTextBlock(block) ? [value.title, value.body] : [];
        })].filter(value => value != null).join("\n\n")} draftDate={draft.editedAt}
        onRefresh={() => router.refresh()} />
    </form>
    <div className="editorial-text-operations" data-editorial-operation>{children}</div>
  </section>;
}
