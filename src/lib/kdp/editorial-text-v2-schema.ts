import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import HardBreak from "@tiptap/extension-hard-break";
import Bold from "@tiptap/extension-bold";
import Italic from "@tiptap/extension-italic";
import { BulletList, ListItem, OrderedList } from "@tiptap/extension-list";
import { UndoRedo } from "@tiptap/extensions";
import type { JSONContent } from "@tiptap/core";
import { parseLiteralDocument, type LiteralDocument } from "./editorial-text-v2.ts";

const LiteralParagraph = Paragraph.extend({
  addAttributes() {
    return {
      sourceId: { default: null, rendered: false, keepOnSplit: false },
      field: { default: null, rendered: false, keepOnSplit: false },
      visibility: { default: "print", rendered: false },
      layout: { default: "default", rendered: false },
      format: { default: null, keepOnSplit: false, renderHTML: attrs => attrs.format ? { "data-editorial-format": attrs.format } : {} },
    };
  },
});
const LiteralHardBreak = HardBreak.extend({
  addAttributes() { return { ending: { default: "\n", rendered: false } }; },
});

export function editorialTextV2Extensions(allowBold = true) {
  // Empty groups/runs are empty documents, not invented source paragraphs.
  return [Document.extend({ content: allowBold ? "(paragraph | bulletList | orderedList)*" : "paragraph*" }), LiteralParagraph, Text, LiteralHardBreak,
    ...(allowBold ? [Bold, Italic, BulletList, OrderedList, ListItem] : []), UndoRedo];
}

// Keep list items in the same flat storage format as all other editorial paragraphs.
export function toWritingDocument(doc: LiteralDocument): JSONContent {
  const content: JSONContent[] = [];
  for (const paragraph of doc.content) {
    const format = paragraph.attrs.format;
    if (format !== "numbered" && format !== "bullet") {
      content.push(paragraph);
      continue;
    }
    const type = format === "bullet" ? "bulletList" : "orderedList";
    const item = { type: "listItem", content: [{ ...paragraph, attrs: { ...paragraph.attrs, format: "body" } }] };
    const previous = content.at(-1);
    if (previous?.type === type) previous.content!.push(item);
    else content.push({ type, content: [item] });
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

export function fromWritingDocument(doc: JSONContent): LiteralDocument {
  const content: JSONContent[] = [];
  function collect(node: JSONContent, list?: "bullet" | "numbered") {
    if (node.type === "paragraph") {
      const { format, ...attrs } = node.attrs ?? {};
      content.push({ ...node, attrs: { ...attrs, ...(list || format ? { format: list ?? format } : {}) } });
      return;
    }
    const next = node.type === "bulletList" ? "bullet" : node.type === "orderedList" ? "numbered" : list;
    node.content?.forEach(child => collect(child, next));
  }
  collect(doc);
  const first = content[0];
  if (content.length === 1 && !first.content?.length && first.attrs?.sourceId === null &&
      first.attrs.field === null && !first.attrs.format) return { type: "doc", content: [] };
  return parseLiteralDocument({ type: "doc", content });
}
