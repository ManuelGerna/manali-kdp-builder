import { convertEditorialGroupV2, editorialParagraphFormat, paragraphLiteralText, parseEditorialGroupV2, sameEditorialJson, type EditorialTextGroupV2 } from "./editorial-text-v2.ts";
import { readTextBoundary, type EditorialTextBoundary } from "./editorial-text-boundary.ts";

const segments = (group: EditorialTextGroupV2) => group.nodes.filter(node => node.kind === "text");
const paragraphs = (group: EditorialTextGroupV2) => segments(group).flatMap(node => node.doc.content);
export const sameEditorialText = (a: EditorialTextGroupV2, b: EditorialTextGroupV2) =>
  a.subsection_id === b.subsection_id && sameEditorialJson(paragraphs(a), paragraphs(b));

export function rebaseEditorialText(base: EditorialTextGroupV2, draft: EditorialTextGroupV2, current: EditorialTextGroupV2, replace = false) {
  const result = structuredClone(current);
  const targets = segments(result), edited = segments(draft), original = segments(base);
  if (!targets.length || edited.map(node => node.id).join() !== original.map(node => node.id).join()) return null;
  if (!sameEditorialText(base, current)) {
    if (!replace) return null;
    if (targets.length === original.length && targets.every((node, i) =>
      node.id === original[i].id && node.doc.content.length === original[i].doc.content.length)) {
      targets.forEach((node, i) => { node.doc = structuredClone(edited[i].doc); });
    } else {
      const text = paragraphs(draft);
      let offset = 0;
      targets.forEach((node, i) => {
        const end = i === targets.length - 1 ? text.length : offset + node.doc.content.length;
        node.doc.content = text.slice(offset, end);
        offset = end;
      });
    }
    return result;
  }
  if (sameEditorialJson(base, current)) return structuredClone(draft);

  // Image operations may move the same paragraphs into different segment IDs.
  // Work backwards through the original paragraph offsets to keep the new image positions.
  let end = paragraphs(base).length;
  for (let i = original.length - 1; i >= 0; i--) {
    const before = original[i].doc.content, after = edited[i].doc.content;
    const start = end - before.length;
    end = start;
    if (sameEditorialJson(before, after)) continue;
    let prefix = 0, suffix = 0;
    while (prefix < Math.min(before.length, after.length) && sameEditorialJson(before[prefix], after[prefix])) prefix++;
    while (suffix < Math.min(before.length, after.length) - prefix &&
      sameEditorialJson(before[before.length - suffix - 1], after[after.length - suffix - 1])) suffix++;
    const from = start + prefix, to = start + before.length - suffix;
    const replacement = after.slice(prefix, after.length - suffix);
    let offset = 0;
    const ranges = targets.map(node => {
      const first = offset;
      offset += node.doc.content.length;
      return { node, first, last: offset };
    });
    const insertion = ranges.find(r => r.node.id === original[i].id && from >= r.first && from <= r.last &&
      (from === to || from < r.last)) ??
      ranges.find(r => from >= r.first && from < r.last) ?? ranges.at(-1)!;
    let remaining = 0;
    for (const range of ranges) {
      const first = Math.max(0, from - range.first);
      const remove = Math.max(0, Math.min(to, range.last) - Math.max(from, range.first));
      if (!remove && (from !== to || range !== insertion)) continue;
      const last = range.last >= to ? replacement.length : remaining + remove;
      range.node.doc.content.splice(first, remove, ...replacement.slice(remaining, last));
      remaining = last;
    }
  }
  return result;
}

export function editorialDraftPlainText(group: EditorialTextGroupV2) {
  let nextNumber = 0;
  let previous = "";
  return segments(group).map(node => {
    nextNumber = 0;
    previous = "";
    return node.doc.content.map((p, index) => {
      const format = editorialParagraphFormat(p);
      nextNumber = format === "numbered" ? nextNumber + 1 : 0;
      const list = format === "numbered" || format === "bullet";
      const separator = index === 0 ? "" : list && format === previous ? "\n" : "\n\n";
      previous = format;
      return separator + (format === "numbered" ? `${nextNumber}. ` : format === "bullet" ? "• " : "") + paragraphLiteralText(p);
    }).join("");
  }).filter(Boolean).join("\n\n");
}

export type EditorialTextDraftV2 = { version: 2; revision: number; base: EditorialTextGroupV2; group: EditorialTextGroupV2; editedAt?: string; recovery?: true; boundary?: EditorialTextBoundary };
export function createEditorialTextDraftV2(group: EditorialTextGroupV2, revision: number): EditorialTextDraftV2 {
  return { version: 2, revision, base: structuredClone(group), group: structuredClone(group) };
}
export function textDraftV2Dirty(draft: EditorialTextDraftV2) { return !!draft.boundary || !sameEditorialJson(draft.base, draft.group); }
export function textDraftV2Stale(draft: EditorialTextDraftV2, group: EditorialTextGroupV2, revision: number) {
  return draft.revision !== revision || !sameEditorialJson(draft.base, group);
}
export function readEditorialTextDraftV2(json: string | null): EditorialTextDraftV2 | null {
  try {
    const value = JSON.parse(json ?? "null") as EditorialTextDraftV2;
    if (!value || value.version !== 2 || !Number.isSafeInteger(value.revision) || value.revision < 0) return null;
    const source = value.base.source;
    const original = convertEditorialGroupV2(source.section_body?.id ?? "", value.base.subsection_id, source.blocks, source.section_body?.value ?? null, source.marker_body);
    const boundary = readTextBoundary(value.boundary);
    return { version: 2, revision: value.revision, base: parseEditorialGroupV2(value.base, original), group: parseEditorialGroupV2(value.group, original),
      ...(boundary ? { boundary } : {}),
      ...(typeof value.editedAt === "string" && Number.isFinite(Date.parse(value.editedAt)) ? { editedAt: value.editedAt } : {}),
      ...(value.recovery === true ? { recovery: true as const } : {}) };
  } catch { return null; }
}
export function acknowledgeEditorialTextV2(draft: EditorialTextDraftV2, expected: EditorialTextGroupV2, saved: EditorialTextGroupV2, revision: number) {
  return sameEditorialJson(draft.base, expected) ? { ...draft, revision, base: structuredClone(saved) } : draft;
}
