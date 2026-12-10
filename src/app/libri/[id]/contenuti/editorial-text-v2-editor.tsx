"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import { useRouter } from "next/navigation";
import { editorialTextV2Extensions } from "@/lib/kdp/editorial-text-v2-schema";
import { documentLiteralText, parseLiteralDocument, sameEditorialJson, type EditorialTextGroupV2, type LiteralDocument } from "@/lib/kdp/editorial-text-v2";
import { acknowledgeEditorialTextV2, createEditorialTextDraftV2, readEditorialTextDraftV2, textDraftV2Dirty, textDraftV2Stale } from "@/lib/kdp/editorial-text-v2-draft";
import { useEditorialTextV2DraftCache } from "./editorial-disclosure";
import { saveEditorialTextV2Action, type EditorialTextV2SaveState } from "./editorial-actions";
import { EditorialGroupV2View } from "./editorial-text-v2-render";
import { EditorialImageNode } from "./editorial-image-forms";
import { EditorialSaveBar } from "./editorial-controls";
import { readImagePlacement } from "@/lib/kdp/editorial-image-placement";
import type { ImageDestination } from "./editorial-images-v2";

export function TextSegment({ doc, readOnly, onChange, onFocus, allowBold = true }: {
  doc: LiteralDocument; readOnly: boolean; onChange: (doc: LiteralDocument) => void; onFocus?: (editor: Editor) => void;
  allowBold?: boolean;
}) {
  const callbacks = useRef({ onChange, onFocus }); callbacks.current = { onChange, onFocus };
  const editor = useEditor({
    extensions: editorialTextV2Extensions(allowBold), content: doc as JSONContent, immediatelyRender: false,
    enableInputRules: false, enablePasteRules: false,
    parseOptions: { preserveWhitespace: "full" },
    editorProps: { attributes: { role: "textbox", "aria-multiline": "true", "aria-label": "Testo continuo", spellcheck: "false" } },
    onUpdate({ editor }) {
      const json = editor.getJSON();
      callbacks.current.onChange(parseLiteralDocument({ ...json, content: json.content ?? [] }));
    },
    onFocus({ editor }) { callbacks.current.onFocus?.(editor); },
  });
  // Toggling editability must not emit an update with the pre-restore document.
  useEffect(() => { editor?.setEditable(!readOnly, false); }, [editor, readOnly]);
  useEffect(() => {
    if (!editor) return;
    const current = editor.getJSON();
    const literal = parseLiteralDocument({ ...current, content: current.content ?? [] });
    if (allowBold ? !sameEditorialJson(literal, doc) : documentLiteralText(literal) !== documentLiteralText(doc)) {
      editor.commands.setContent(doc as JSONContent, { emitUpdate: false, parseOptions: { preserveWhitespace: "full" } });
    }
  }, [editor, doc, allowBold]);
  return <EditorContent editor={editor} className="editorial-v2-segment" />;
}

const initial: EditorialTextV2SaveState = { status: "idle", message: null };
export function EditorialTextV2Editor({ bookId, sectionId, revision, group, images = {}, children, imageDestinations = [] }: {
  bookId: string; sectionId: string; revision: number; group: EditorialTextGroupV2;
  images?: Record<string, { url?: string; alt?: string }>; children?: ReactNode;
  imageDestinations?: ImageDestination[];
}) {
  const cache = useEditorialTextV2DraftCache();
  const key = `editorial-text-v2:${bookId}:${sectionId}:${group.subsection_id ?? "opening"}`;
  const [draft, setDraft] = useState(() => cache?.get(key) ?? createEditorialTextDraftV2(group, revision));
  const [restored, setRestored] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [state, action, pending] = useActionState(saveEditorialTextV2Action, initial);
  const router = useRouter();
  const dirty = textDraftV2Dirty(draft);
  const stale = textDraftV2Stale(draft, group, revision);
  const textNodes = draft.group.nodes.filter(n => n.kind === "text");
  const hasText = textNodes.some(n => n.source_ids.length || n.doc.content.length);
  const firstAfterImage = draft.group.nodes.findIndex(n => n.kind === "block" &&
    readImagePlacement(draft.group.source.blocks.find(b => b.id === n.id)?.editor_notes ?? null)?.edge === "after");
  const emptyTextId = firstAfterImage > 0 ? draft.group.nodes[firstAfterImage - 1].id : textNodes.at(-1)?.id;
  useEffect(() => {
    let saved = cache?.get(key);
    try { saved ??= readEditorialTextDraftV2(sessionStorage.getItem(key)) ?? undefined; } catch { setStorageFailed(true); }
    if (saved) setDraft(saved);
    setRestored(true);
  }, [cache, key]);
  useEffect(() => {
    if (!restored) return;
    cache?.set(key, draft);
    try {
      if (dirty) sessionStorage.setItem(key, JSON.stringify(draft)); else sessionStorage.removeItem(key);
    } catch { setStorageFailed(true); }
  }, [cache, key, restored, dirty, draft]);
  useEffect(() => {
    if (state.status === "saved" && state.expected && state.saved && state.revision !== undefined) {
      setDraft(current => acknowledgeEditorialTextV2(current, state.expected!, state.saved!, state.revision!));
    }
  }, [state]);
  useEffect(() => {
    if (restored && !dirty && stale && revision >= draft.revision) setDraft(createEditorialTextDraftV2(group, revision));
  }, [restored, dirty, stale, revision, draft.revision, group]);

  return <section id={group.subsection_id === null ? `editor-${sectionId}` : undefined}
    className="editorial-text-editor editorial-text-v2-editor scroll-target" aria-label="Editor del testo">
    <div className="editorial-writing-surface">
      {draft.group.nodes.map(node => node.kind === "text" ? (!node.source_ids.length && !node.doc.content.length && (hasText || node.id !== emptyTextId) ? null : <TextSegment key={node.id} doc={node.doc} readOnly={pending || !restored}
        onChange={doc => setDraft(current => ({ ...current, group: { ...current.group, nodes: current.group.nodes.map(n => n.id === node.id && n.kind === "text" ? { ...n, doc } : n) } }))} />) :
        (() => {
          const block = draft.group.source.blocks.find(b => b.id === node.id)!;
          if (block.block_type !== "image") return <EditorialGroupV2View key={node.id} group={{ ...draft.group, nodes: [node] }} images={images} />;
          if (readImagePlacement(block.editor_notes)?.scope === "chapter") return null;
          return <div key={node.id}>
            <EditorialImageNode block={block} {...images[block.asset_id ?? ""]} canMoveUp={false} canMoveDown={false} v2 destinations={[
              ...imageDestinations,
              ...draft.group.source.blocks.filter(b => b.block_type === "image" && b.id !== block.id && readImagePlacement(b.editor_notes)).map((b, i) => ({ value: `image|${b.id}|before`, title: `Prima dell’immagine ${i + 1}` })),
            ]} />
          </div>;
        })())}
    </div>
    <form action={action} onSubmit={e => { if (!dirty || stale || !restored) e.preventDefault(); }}>
      <input type="hidden" name="book_id" value={bookId} /><input type="hidden" name="section_id" value={sectionId} />
      <input type="hidden" name="subsection_id" value={group.subsection_id ?? ""} /><input type="hidden" name="revision" value={draft.revision} />
      <input type="hidden" name="expected_group" value={JSON.stringify(draft.base)} /><input type="hidden" name="group" value={JSON.stringify(draft.group)} />
      <EditorialSaveBar dirty={dirty} stale={stale && dirty} pending={pending} restored={restored} subsectionId={group.subsection_id}
        error={dirty && state.status === "error" ? state.message : null} storageFailed={storageFailed}
        draft={draft} onRefresh={() => router.refresh()} onDiscard={() => {
          if (confirm("Scartare la bozza e usare la versione salvata?")) setDraft(createEditorialTextDraftV2(group, revision));
        }} />
    </form>
    <div className="editorial-text-operations" data-editorial-operation>{children}</div>
  </section>;
}
