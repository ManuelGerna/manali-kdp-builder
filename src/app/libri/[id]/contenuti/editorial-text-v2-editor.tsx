"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { joinBackward, joinForward } from "@tiptap/pm/commands";
import { editorialTextV2Extensions, fromWritingDocument, toWritingDocument } from "@/lib/kdp/editorial-text-v2-schema";
import { documentLiteralText, sameEditorialJson, type EditorialTextGroupV2, type EditorialTextSegmentV2, type LiteralDocument } from "@/lib/kdp/editorial-text-v2";
import { isTextBoundary, joinTextDocuments } from "@/lib/kdp/editorial-text-boundary";
import { createEditorialTextDraftV2, editorialDraftPlainText, readEditorialTextDraftV2, rebaseEditorialText, sameEditorialText, textDraftV2Dirty, textDraftV2Stale, type EditorialTextDraftV2 } from "@/lib/kdp/editorial-text-v2-draft";
import { useEditorialTextV2DraftCache } from "./editorial-disclosure";
import { saveEditorialTextV2Action, type EditorialTextV2SaveState } from "./editorial-actions";
import { EditorialDocumentV2, EditorialGroupV2View } from "./editorial-text-v2-render";
import { EditorialImageNode } from "./editorial-image-forms";
import { AddImageV2 } from "./editorial-images-v2";
import { editorialDraftDate, EditorialDraftDownload, EditorialSaveBar } from "./editorial-controls";
import { imageMoveUnitsV2, readImagePlacement } from "@/lib/kdp/editorial-image-placement";

function TextFormatTools({ editor, readOnly, onSplit }: { editor: Editor | null; readOnly: boolean; onSplit?: (editor: Editor) => void }) {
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
    {onSplit && <button type="button" className="editorial-format-button" aria-label="Dividi testo qui" title="Dividi testo qui"
      disabled={readOnly} onMouseDown={event => event.preventDefault()} onClick={() => onSplit(editor)}>
      <span className="editorial-format-icon" aria-hidden="true">{icon(<path d="M5 6h14M5 10h10M4 13h3m2 0h3m2 0h3m2 0h1M5 17h14M5 21h10" />)}</span><span>Dividi</span>
    </button>}
  </div>;
}

export function TextSegment({ doc, readOnly, onChange, onFocus, onSplit, focus, showTools = true, allowBold = true }: {
  doc: LiteralDocument; readOnly: boolean; onChange: (doc: LiteralDocument) => void; onFocus?: (editor: Editor) => void;
  onSplit?: (editor: Editor) => void; focus?: "start" | "end";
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
  useEffect(() => {
    if (editor && focus && !readOnly) editor.commands.focus(focus, { scrollIntoView: false });
  }, [editor, focus, readOnly]);
  return <div className="editorial-v2-segment">
    {allowBold && showTools && <TextFormatTools editor={editor} readOnly={readOnly} onSplit={onSplit} />}
    <EditorContent editor={editor} />
  </div>;
}

const initial: EditorialTextV2SaveState = { status: "idle", message: null };
function splitAtCursor(editor: Editor) {
  const { $head } = editor.state.selection;
  if ($head.parent.type.name !== "paragraph") return;
  const doc = fromWritingDocument(editor.getJSON());
  let index = 0;
  editor.state.doc.nodesBetween(0, $head.before(), node => { if (node.type.name === "paragraph") index++; });
  const paragraph = doc.content[index];
  if (!paragraph) return;
  const offset = $head.parentOffset, length = $head.parent.content.size;
  if (offset > 0 && offset < length) {
    const side = (from: number, to: number) => fromWritingDocument({
      type: "doc", content: [$head.parent.cut(from, to).toJSON()],
    }).content[0].content;
    doc.content.splice(index, 1, { ...paragraph, content: side(0, offset) }, { ...paragraph, content: side(offset, length) });
    return { doc, index: index + 1, inline: true };
  }
  const boundary = index + (offset > 0 ? 1 : 0);
  if (boundary > 0 && boundary < doc.content.length) return { doc, index: boundary, inline: false };
}
function comparison(group: EditorialTextGroupV2) {
  return group.nodes.map(node => node.kind === "text" && node.doc.content.length > 0
    ? <EditorialDocumentV2 key={node.id} doc={node.doc} /> : null);
}
export function EditorialTextV2Editor({ bookId, sectionId, revision, group, images = {}, recoveries = [], children, allowImageInsertion = false }: {
  bookId: string; sectionId: string; revision: number; group: EditorialTextGroupV2;
  images?: Record<string, { url?: string; alt?: string }>; children?: ReactNode;
  allowImageInsertion?: boolean;
  recoveries?: { id: string; saved_at: string; group: EditorialTextGroupV2 }[];
}) {
  const cache = useEditorialTextV2DraftCache();
  const key = `editorial-text-v2:${bookId}:${sectionId}:${group.subsection_id ?? "opening"}`;
  const [draft, setDraft] = useState(() => cache?.get(key) ?? createEditorialTextDraftV2(group, revision));
  const [restored, setRestored] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [activeSegment, setActiveSegment] = useState<string>();
  const [focus, setFocus] = useState<{ id: string; edge: "start" | "end" }>();
  const [notice, setNotice] = useState("");
  const [displaced, setDisplaced] = useState<EditorialTextDraftV2[]>([]);
  const [state, action, pending] = useActionState(saveEditorialTextV2Action, initial);
  const latestGroup = state.status === "conflict" && state.current && state.revision! >= revision ? state.current : group;
  const latestRevision = latestGroup === state.current ? state.revision! : revision;
  const dirty = textDraftV2Dirty(draft);
  const conflict = dirty && latestRevision >= draft.revision && !sameEditorialText(draft.base, latestGroup);
  const textNodes = draft.group.nodes.filter(n => n.kind === "text");
  const moveUnits = imageMoveUnitsV2(draft.group);
  const textPositions = group.source.blocks.filter(isTextBoundary).map((block, index) => ({ id: block.id, title: `Al punto di divisione ${index + 1}` }));
  const hasText = textNodes.some(n => n.source_ids.length || n.doc.content.length);
  const firstAfterImage = draft.group.nodes.findIndex(n => n.kind === "block" &&
    readImagePlacement(draft.group.source.blocks.find(b => b.id === n.id)?.editor_notes ?? null)?.edge === "after");
  const emptyTextId = firstAfterImage > 0 ? draft.group.nodes[firstAfterImage - 1].id : textNodes.at(-1)?.id;
  useEffect(() => {
    let saved = cache?.get(key);
    try {
      saved ??= readEditorialTextDraftV2(sessionStorage.getItem(key)) ?? undefined;
      const entries: unknown[] = JSON.parse(sessionStorage.getItem(`${key}:recovery`) ?? "[]");
      setDisplaced(entries.flatMap(entry => {
        const parsed = readEditorialTextDraftV2(JSON.stringify(entry));
        return parsed ? [parsed] : [];
      }));
    } catch { setStorageFailed(true); }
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
    if (state.status === "saved" && state.submitted && state.saved && state.revision !== undefined) {
      const { submitted, saved, revision } = state;
      setDraft(current => {
        if (current.revision > revision) return current;
        if (sameEditorialText(current.group, submitted)) return createEditorialTextDraftV2(saved, revision);
        const rebased = rebaseEditorialText(submitted, current.group, saved);
        return rebased ? { ...current, base: saved, group: rebased, revision } : current;
      });
    }
  }, [state]);
  useEffect(() => {
    if (!restored) return;
    setDraft(current => {
      if (latestRevision < current.revision || !textDraftV2Stale(current, latestGroup, latestRevision)) return current;
      if (!textDraftV2Dirty(current) || (!current.boundary && sameEditorialText(current.group, latestGroup))) return createEditorialTextDraftV2(latestGroup, latestRevision);
      const rebased = rebaseEditorialText(current.base, current.group, latestGroup);
      const segment = current.boundary?.kind === "split" ? current.boundary.segment : undefined;
      if (segment && rebased && !sameEditorialJson(rebased.nodes.find(node => node.id === segment),
        current.group.nodes.find(node => node.id === segment))) return current;
      return rebased ? { ...current, base: latestGroup, group: rebased, revision: latestRevision } : current;
    });
  }, [restored, latestGroup, latestRevision]);

  function loadSaved() {
    if (!confirm("Caricare il testo salvato? Puoi ritrovare la tua bozza nelle versioni recuperabili.")) return;
    const entries = [...displaced, draft];
    try {
      sessionStorage.setItem(`${key}:recovery`, JSON.stringify(entries));
    } catch { setStorageFailed(true); return; }
    setDisplaced(entries);
    setDraft(createEditorialTextDraftV2(latestGroup, latestRevision));
  }

  function recover(text: EditorialTextGroupV2) {
    if (dirty || pending) return;
    const rebased = rebaseEditorialText(text, text, draft.base, true);
    if (rebased) setDraft({ ...draft, group: rebased, recovery: true, editedAt: new Date().toISOString() });
  }
  function renderText(node: EditorialTextSegmentV2) {
    const split = draft.boundary?.kind === "split" && draft.boundary.segment === node.id ? draft.boundary : undefined;
    function update(doc: LiteralDocument, side?: "left" | "right") {
      setDraft(current => {
        const segment = current.group.nodes.find(item => item.id === node.id);
        if (segment?.kind !== "text") return current;
        const boundary = current.boundary;
        const index = boundary?.kind === "split" ? boundary.index : 0;
        const content = side === "left" ? [...doc.content, ...segment.doc.content.slice(index)] :
          side === "right" ? [...segment.doc.content.slice(0, index), ...doc.content] : doc.content;
        return { ...current, editedAt: new Date().toISOString(),
          boundary: side === "left" && boundary?.kind === "split" ? { ...boundary, index: doc.content.length } : boundary,
          group: { ...current.group, nodes: current.group.nodes.map(item => item.id === node.id ? { ...segment, doc: { type: "doc", content } } : item) } };
      });
    }
    const surface = (id: string, doc: LiteralDocument, side?: "left" | "right") => <TextSegment key={id} doc={doc}
      readOnly={pending || !restored} showTools={activeSegment === id} focus={focus?.id === id ? focus.edge : undefined}
      onFocus={() => { setActiveSegment(id); setFocus(undefined); }} onChange={value => update(value, side)}
      onSplit={!draft.boundary ? editor => {
        const division = splitAtCursor(editor);
        if (!division) { setNotice("Posiziona il cursore tra due paragrafi o all’interno del testo."); return; }
        setNotice("Salva modifiche per usare il punto di divisione con un’immagine.");
        setDraft(current => ({ ...current, editedAt: new Date().toISOString(),
          boundary: { kind: "split", id: crypto.randomUUID(), segment: node.id, index: division.index, inline: division.inline },
          group: { ...current.group, nodes: current.group.nodes.map(item => item.id === node.id ? { ...node, doc: division.doc } : item) } }));
      } : undefined} />;
    return split ? <div key={node.id}>
      {surface(node.id, { type: "doc", content: node.doc.content.slice(0, split.index) }, "left")}
      <div className="editorial-text-boundary"><span>Divisione da salvare</span> <button type="button" className="ghost-button" onClick={() => {
        const doc = joinTextDocuments({ type: "doc", content: node.doc.content.slice(0, split.index) },
          { type: "doc", content: node.doc.content.slice(split.index) }, split.inline);
        update(doc);
        setDraft(current => ({ ...current, boundary: undefined })); setNotice("");
      }}>Annulla divisione</button></div>
      {surface(`${node.id}-continuazione`, { type: "doc", content: node.doc.content.slice(split.index) }, "right")}
    </div> : surface(node.id, node.doc);
  }

  return <section id={group.subsection_id === null ? `editor-${sectionId}` : undefined}
    className="editorial-text-editor editorial-text-v2-editor scroll-target" aria-label="Editor del testo">
    <div className="editorial-writing-surface">
      {draft.group.nodes.map((node, index) => node.kind === "text" ?
        (!node.source_ids.length && !node.doc.content.length && (hasText || node.id !== emptyTextId) && activeSegment !== node.id && focus?.id !== node.id ? null : renderText(node)) :
        (() => {
          const block = draft.group.source.blocks.find(b => b.id === node.id)!;
          if (isTextBoundary(block)) return <div key={node.id} className="editorial-text-boundary">
            <span>{draft.boundary?.kind === "join" && draft.boundary.id === node.id ? "Unione da salvare" : "Divisione del testo"}</span>
            <button type="button" className="ghost-button" disabled={pending || (!!draft.boundary && draft.boundary.id !== node.id)}
              onClick={() => setDraft(current => ({ ...current, boundary: current.boundary ? undefined : { kind: "join", id: node.id } }))}>
              {draft.boundary?.id === node.id ? "Annulla unione" : "Unisci testo"}
            </button>
          </div>;
          if (block.block_type !== "image") return <EditorialGroupV2View key={node.id} group={{ ...draft.group, nodes: [node] }} images={images} />;
          if (readImagePlacement(block.editor_notes)?.scope === "chapter") return null;
          const position = moveUnits.findIndex(unit => unit.id === block.id);
          return <div key={node.id}>
            <EditorialImageNode block={block} {...images[block.asset_id ?? ""]} canMoveUp={position > 0}
              canMoveDown={position >= 0 && position < moveUnits.length - 1} v2
              textPositions={textPositions.filter(destination => moveUnits[position + 1]?.id !== destination.id)}
              onAddText={edge => {
                const step = edge === "above" ? -1 : 1;
                const adjacent = draft.group.nodes[index + step];
                const separator = draft.group.nodes[index + step * 2];
                const other = draft.group.nodes[index + step * 3];
                const reusable = adjacent?.kind === "text" && !adjacent.doc.content.length && separator?.kind === "block" &&
                  isTextBoundary(draft.group.source.blocks.find(row => row.id === separator.id)) && other?.kind === "text" && other.doc.content.length;
                if (adjacent?.kind === "text") setFocus({ id: reusable ? other.id : adjacent.id, edge: edge === "above" ? "end" : "start" });
              }} />
          </div>;
        })())}
    </div>
    {notice && draft.boundary && <p role="status">{notice}</p>}
    <form action={action} onSubmit={e => {
      const replacing = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.name === "replace";
      if (!dirty || conflict !== replacing || !restored) e.preventDefault();
      else if (!conflict && draft.recovery && !confirm("Salvare la versione recuperata? Il testo attualmente salvato resterà recuperabile.")) e.preventDefault();
    }}>
      <input type="hidden" name="book_id" value={bookId} /><input type="hidden" name="section_id" value={sectionId} />
      <input type="hidden" name="subsection_id" value={group.subsection_id ?? ""} /><input type="hidden" name="revision" value={draft.revision} />
      <input type="hidden" name="expected_group" value={JSON.stringify(draft.base)} /><input type="hidden" name="group" value={JSON.stringify(draft.group)} />
      {draft.boundary && <input type="hidden" name="text_boundary" value={JSON.stringify(draft.boundary)} />}
      {(conflict || draft.recovery) && <input type="hidden" name="confirmed_group" value={JSON.stringify(conflict ? latestGroup : draft.base)} />}
      {draft.recovery && !conflict && <input type="hidden" name="restore_recovery" value="yes" />}
      <EditorialSaveBar dirty={dirty} stale={conflict} pending={pending} restored={restored} subsectionId={group.subsection_id}
        error={dirty && state.status === "error" ? state.message : null} storageFailed={storageFailed}
        draftText={editorialDraftPlainText(draft.group)} draftDate={draft.editedAt}
        onDiscard={loadSaved}
        conflict={conflict ? { draft: comparison(draft.group), saved: comparison(latestGroup),
          confirmReplace: () => confirm("Sostituire il testo salvato con il tuo? La versione precedente resterà recuperabile.") } : undefined} />
    </form>
    {(displaced.length > 0 || recoveries.length > 0) && <details className="editorial-draft-recovery">
      <summary>Versioni recuperabili</summary>
      {[...displaced.map((entry, i) => ({ id: `local-${i}`, label: "La mia bozza", date: entry.editedAt, text: entry.group })),
        ...recoveries.map(entry => ({ id: entry.id, label: "Testo salvato", date: entry.saved_at, text: entry.group }))].map(entry =>
        <div className="editorial-inline-actions" key={entry.id}>
          <span>{entry.label}{entry.date && ` · ${editorialDraftDate(entry.date)}`}</span>
          <EditorialDraftDownload text={editorialDraftPlainText(entry.text)} date={entry.date} label="Scarica versione" />
          <button type="button" className="ghost-button" disabled={dirty || pending} onClick={() => recover(entry.text)}>Riprendi come bozza</button>
        </div>)}
    </details>}
    <div className="editorial-text-operations" data-editorial-operation>
      {allowImageInsertion && <AddImageV2 bookId={bookId} sectionId={sectionId} subsectionId={group.subsection_id ?? undefined}
        textPositions={textPositions} />}
      {children}
    </div>
  </section>;
}
