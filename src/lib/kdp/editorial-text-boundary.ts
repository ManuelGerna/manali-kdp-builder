import { convertEditorialGroupV2, sameEditorialJson, textGroupKey, type EditorialTextGroupV2, type LiteralDocument } from "./editorial-text-v2.ts";
import type { KdpSectionBlock } from "./section-blocks.ts";

const boundaryNote = "editorial-text-boundary-v1";
const inlineNote = "editorial-text-boundary-v1:inline";
export const isTextBoundary = (row?: Pick<KdpSectionBlock, "block_type" | "editor_notes">) =>
  row?.block_type === "internal_note" && (row.editor_notes === boundaryNote || row.editor_notes === inlineNote);

export type EditorialTextBoundary = { kind: "split"; id: string; segment: string; index: number; inline: boolean } |
  { kind: "join"; id: string };

export function readTextBoundary(value: unknown): EditorialTextBoundary | undefined {
  if (!value || typeof value !== "object") return;
  const entry = value as EditorialTextBoundary;
  if (typeof entry.id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(entry.id)) return;
  if (entry.kind === "join") return { kind: "join", id: entry.id };
  if (entry.kind === "split" && typeof entry.segment === "string" && Number.isSafeInteger(entry.index) && entry.index >= 0 && typeof entry.inline === "boolean") {
    return { kind: "split", id: entry.id, segment: entry.segment, index: entry.index, inline: entry.inline };
  }
}

export function joinBoundaryDocuments(left: LiteralDocument, right: LiteralDocument, row: KdpSectionBlock): LiteralDocument {
  return joinTextDocuments(left, right, row.editor_notes === inlineNote);
}

export function joinTextDocuments(left: LiteralDocument, right: LiteralDocument, inline: boolean): LiteralDocument {
  const before = left.content.at(-1), after = right.content[0];
  if (!inline || !before || !after || !sameEditorialJson(before.attrs, after.attrs)) {
    return { type: "doc", content: [...left.content, ...right.content] };
  }
  const first = before.content ?? [], next = after.content ?? [];
  const tail = first.at(-1), head = next[0];
  const content = tail?.type === "text" && head?.type === "text" && sameEditorialJson(tail.marks ?? [], head.marks ?? [])
    ? [...first.slice(0, -1), { ...tail, text: tail.text + head.text }, ...next.slice(1)]
    : [...first, ...next];
  return { type: "doc", content: [...left.content.slice(0, -1), { ...before, content }, ...right.content.slice(1)] };
}

export function planTextBoundary(sectionId: string, group: EditorialTextGroupV2, edit: EditorialTextBoundary) {
  const rows = [...group.source.blocks];
  const documents = new Map(group.nodes.flatMap(node => node.kind === "text" ? [[node.id,node.doc] as const] : []));
  const continuation = `segment:${textGroupKey(group.subsection_id)}:${edit.id}`;
  let after = group.subsection_id;
  if (edit.kind === "split") {
    const position = group.nodes.findIndex(node => node.id === edit.segment);
    const segment = group.nodes[position];
    if (segment?.kind !== "text" || edit.index > segment.doc.content.length || rows.some(row => row.id === edit.id)) throw new Error("Il punto di divisione è cambiato.");
    const previous = group.nodes[position - 1];
    after = segment.source_ids.at(-1) ?? (previous?.kind === "block" ? previous.id : group.subsection_id);
    const offset = after === group.subsection_id ? 0 : rows.findIndex(row => row.id === after) + 1;
    rows.splice(offset, 0, { id: edit.id, block_type: "internal_note", editor_notes: edit.inline ? inlineNote : boundaryNote } as KdpSectionBlock);
    documents.set(segment.id, { type: "doc", content: segment.doc.content.slice(0, edit.index) });
    documents.set(continuation, { type: "doc", content: segment.doc.content.slice(edit.index) });
  } else {
    const rowIndex = rows.findIndex(row => row.id === edit.id && isTextBoundary(row));
    const position = group.nodes.findIndex(node => node.id === edit.id);
    const left = group.nodes[position - 1], right = group.nodes[position + 1];
    if (rowIndex < 0 || left?.kind !== "text" || right?.kind !== "text") throw new Error("La divisione non è più disponibile.");
    rows.splice(rowIndex, 1);
    documents.set(left.id, { type: "doc", content: [...left.doc.content, ...right.doc.content] });
  }
  const result = convertEditorialGroupV2(sectionId, group.subsection_id, rows, group.source.section_body?.value, group.source.marker_body);
  for (const node of result.nodes) if (node.kind === "text") node.doc = documents.get(node.id) ?? node.doc;
  return { after, nodes: result.nodes, note: edit.kind === "split" ? (edit.inline ? inlineNote : boundaryNote) : undefined };
}
