"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { joinBackward, joinForward } from "@tiptap/pm/commands";
import { useRouter } from "next/navigation";
import { editorialTextV2Extensions, fromWritingDocument, toWritingDocument } from "@/lib/kdp/editorial-text-v2-schema";
import { documentLiteralText, sameEditorialJson, type EditorialTextGroupV2, type LiteralDocument } from "@/lib/kdp/editorial-text-v2";
import { acknowledgeEditorialTextV2, createEditorialTextDraftV2, readEditorialTextDraftV2, textDraftV2Dirty, textDraftV2Stale } from "@/lib/kdp/editorial-text-v2-draft";
import { useEditorialTextV2DraftCache } from "./editorial-disclosure";
import { saveEditorialTextV2Action, type EditorialTextV2SaveState } from "./editorial-actions";
import { EditorialGroupV2View } from "./editorial-text-v2-render";
import { EditorialImageNode } from "./editorial-image-forms";
import { EditorialSaveBar } from "./editorial-controls";
import { imageMoveUnitsV2, readImagePlacement } from "@/lib/kdp/editorial-image-placement";

function TextFormatTools({ editor, readOnly }: { editor: Editor | null; readOnly: boolean }) {
  const active = useEditorState({ editor, selector: ({ editor }) => ({
    bold: editor?.isActive("bold"),
    italic: editor?.isActive("italic"),
    bullet: editor?.isActive("bulletList"),
    numbered: editor?.isActive("orderedList"),
    heading: editor?.isActive("paragraph", { format: "heading" }) ||
      editor?.isActive("paragraph", { format: null, field: "title" }),
  }) });
  if (!editor || !active) return null;
  const paragraph = (format: "heading" | "body") => {
    const chain = editor.chain().focus();
    if (editor.isActive("listItem")) chain.liftListItem("listItem");
    chain.command(({ tr, state }) => {
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
        if (node.type.name !== "paragraph") return;
        if (format === "body" && node.attrs.field === "title" && !node.attrs.format) {
          tr.removeMark(pos + 1, pos + node.nodeSize - 1, state.schema.marks.bold);
        }
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, format });
      });
      return true;
    }).run();
  };
  const icon = (outline: ReactNode) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{outline}</svg>;
  const actions = [
    { label: "Grassetto", icon: <strong>G</strong>, pressed: active.bold, run: () => editor.chain().focus().toggleBold().run() },
    { label: "Corsivo", icon: <em>C</em>, pressed: active.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { label: "Elenco puntato", icon: icon(<><path d="M9 5h11M9 12h11M9 19h11" /><circle cx="4" cy="5" r=".75" /><circle cx="4" cy="12" r=".75" /><circle cx="4" cy="19" r=".75" /></>), pressed: active.bullet, run: () => editor.chain().focus().toggleBulletList().run() },
    { label: "Elenco numerato", icon: icon(<path d="M10 6h10M10 12h10M10 18h10M3 5l2-1v6M3 14c0-3 5-2 4 .5-.4 1-3 2-4 4.5h4" />), pressed: active.numbered, run: () => editor.chain().focus().toggleOrderedList().run() },
    { label: "Titoletto interno", icon: icon(<path d="M5 5v14M15 5v14M5 12h10M18 10h2M18 14h2" />), caption: "Titoletto", pressed: active.heading, run: () => paragraph(active.heading ? "body" : "heading") },
    { label: "Rimuovi formattazione", icon: icon(<path d="M19 19H9l-5-5a2 2 0 0 1 0-3l7-7a2 2 0 0 1 3 0l6 6a2 2 0 0 1 0 3l-6 6M8 8l9 9" />), caption: "Rimuovi stile", run: () => {
      editor.chain().focus().unsetAllMarks().run();
      paragraph("body");
    } },
  ];
  return <div className="editorial-format-tools" role="group" aria-label="Formattazione del testo">
    {actions.map(({ label, icon, caption, pressed, run }) => <button key={label} type="button" className="editorial-format-button"
      aria-label={label} title={label} aria-pressed={pressed} disabled={readOnly}
      onMouseDown={event => event.preventDefault()} onClick={run}>
      <span className="editorial-format-icon" aria-hidden="true">{icon}</span>{caption && <span>{caption}</span>}
    </button>)}
  </div>;
}

export function TextSegment({ doc, readOnly, onChange, onFocus, showTools = true, allowBold = true }: {
  doc: LiteralDocument; readOnly: boolean; onChange: (doc: LiteralDocument) => void; onFocus?: (editor: Editor) => void;
  allowBold?: boolean;
  showTools?: boolean;
}) {
  const callbacks = useRef({ onChange, onFocus }); callbacks.current = { onChange, onFocus };
  const editor = useEditor({
    extensions: editorialTextV2Extensions(allowBold), content: toWritingDocument(doc), immediatelyRender: false,
    enableInputRules: false, enablePasteRules: false,
    parseOptions: { preserveWhitespace: "full" },
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": "Testo continuo", spellcheck: "false" },
      handleKeyDown(view, event) {
        const { empty, $from } = view.state.selection;
        if (!empty || !$from.depth || $from.parent.type.name !== "paragraph") return false;
        const backwards = event.key === "Backspace" && !$from.parentOffset;
        const forwards = event.key === "Delete" && $from.parentOffset === $from.parent.content.size;
        if (!backwards && !forwards) return false;
        const adjacent = backwards ? view.state.doc.resolve($from.before()).nodeBefore : view.state.doc.resolve($from.after()).nodeAfter;
        if (adjacent?.type.name !== "paragraph") return false;
        if (adjacent.attrs.visibility !== $from.parent.attrs.visibility || adjacent.attrs.layout !== $from.parent.attrs.layout) return true;
        return (backwards ? joinBackward : joinForward)(view.state, view.dispatch);
      },
    },
    onUpdate({ editor }) {
      callbacks.current.onChange(fromWritingDocument(editor.getJSON()));
    },
    onFocus({ editor }) { callbacks.current.onFocus?.(editor); },
  });
  // Toggling editability must not emit an update with the pre-restore document.
  useEffect(() => { editor?.setEditable(!readOnly, false); }, [editor, readOnly]);
  useEffect(() => {
    if (!editor) return;
    const literal = fromWritingDocument(editor.getJSON());
    if (allowBold ? !sameEditorialJson(literal, doc) : documentLiteralText(literal) !== documentLiteralText(doc)) {
      editor.commands.setContent(toWritingDocument(doc), { emitUpdate: false, parseOptions: { preserveWhitespace: "full" } });
    }
  }, [editor, doc, allowBold]);
  return <div className="editorial-v2-segment">
    {allowBold && showTools && <TextFormatTools editor={editor} readOnly={readOnly} />}
    <EditorContent editor={editor} />
  </div>;
}

const initial: EditorialTextV2SaveState = { status: "idle", message: null };
export function EditorialTextV2Editor({ bookId, sectionId, revision, group, images = {}, children }: {
  bookId: string; sectionId: string; revision: number; group: EditorialTextGroupV2;
  images?: Record<string, { url?: string; alt?: string }>; children?: ReactNode;
}) {
  const cache = useEditorialTextV2DraftCache();
  const key = `editorial-text-v2:${bookId}:${sectionId}:${group.subsection_id ?? "opening"}`;
  const [draft, setDraft] = useState(() => cache?.get(key) ?? createEditorialTextDraftV2(group, revision));
  const [restored, setRestored] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [activeSegment, setActiveSegment] = useState<string>();
  const [state, action, pending] = useActionState(saveEditorialTextV2Action, initial);
  const router = useRouter();
  const dirty = textDraftV2Dirty(draft);
  const stale = textDraftV2Stale(draft, group, revision);
  const textNodes = draft.group.nodes.filter(n => n.kind === "text");
  const moveUnits = imageMoveUnitsV2(draft.group);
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
        showTools={activeSegment === node.id} onFocus={() => setActiveSegment(node.id)}
        onChange={doc => setDraft(current => ({ ...current, group: { ...current.group, nodes: current.group.nodes.map(n => n.id === node.id && n.kind === "text" ? { ...n, doc } : n) } }))} />) :
        (() => {
          const block = draft.group.source.blocks.find(b => b.id === node.id)!;
          if (block.block_type !== "image") return <EditorialGroupV2View key={node.id} group={{ ...draft.group, nodes: [node] }} images={images} />;
          if (readImagePlacement(block.editor_notes)?.scope === "chapter") return null;
          const position = moveUnits.findIndex(unit => unit.id === block.id);
          return <div key={node.id}>
            <EditorialImageNode block={block} {...images[block.asset_id ?? ""]} canMoveUp={position > 0}
              canMoveDown={position >= 0 && position < moveUnits.length - 1} v2 />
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
