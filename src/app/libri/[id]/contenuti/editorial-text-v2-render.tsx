import { editorialParagraphFormat, type EditorialTextGroupV2, type LiteralDocument, type LiteralParagraph } from "@/lib/kdp/editorial-text-v2";
import { EditorialImagePreview } from "./editorial-image-forms";

export function EditorialDocumentV2({ doc, print = false }: { doc: LiteralDocument; print?: boolean }) {
  const paragraphs = doc.content.filter(p => !print || p.attrs.visibility === "print");
  const groups: { format: ReturnType<typeof editorialParagraphFormat>; paragraphs: LiteralParagraph[] }[] = [];
  for (const paragraph of paragraphs) {
    const format = editorialParagraphFormat(paragraph);
    const previous = groups.at(-1);
    if ((format === "bullet" || format === "numbered") && previous?.format === format) previous.paragraphs.push(paragraph);
    else groups.push({ format, paragraphs: [paragraph] });
  }
  function content(p: LiteralParagraph) {
    if (!p.content?.length) return <br />;
    return p.content.map((node, i) => {
      if (node.type === "hardBreak") return <br key={i} />;
      const text = node.marks?.some(mark => mark.type === "italic") ? <em>{node.text}</em> : node.text;
      return node.marks?.some(mark => mark.type === "bold") ? <strong key={i}>{text}</strong> : <span key={i}>{text}</span>;
    });
  }
  return <div className="editorial-v2-document">{groups.map(({ format, paragraphs }, index) => {
    if (format === "heading") return <h4 key={index}>{content(paragraphs[0])}</h4>;
    if (format === "body") return <p key={index}>{content(paragraphs[0])}</p>;
    const List = format === "bullet" ? "ul" : "ol";
    return <List key={index}>{paragraphs.map((p, i) => <li key={i}>{content(p)}</li>)}</List>;
  })}</div>;
}

export function EditorialGroupV2View({ group, images = {}, print = false }: {
  group: EditorialTextGroupV2; images?: Record<string, { url?: string; alt?: string }>; print?: boolean;
}) {
  const blocks = new Map(group.source.blocks.map(block => [block.id, block]));
  return <>{group.nodes.map(node => {
    if (node.kind === "text") return <EditorialDocumentV2 key={node.id} doc={node.doc} print={print} />;
    const block = blocks.get(node.id)!;
    if (print && block.print_visibility !== "print") return null;
    if (["image", "image_prompt"].includes(block.block_type)) return <div key={block.id} id={`block-${block.id}`} contentEditable={false} className="editorial-writing-image">
      <EditorialImagePreview notes={block.editor_notes} {...images[block.asset_id ?? ""]} />
    </div>;
    if (block.block_type === "internal_note" || block.block_type === "page_break") return null;
    return <div key={block.id} id={`block-${block.id}`}><h4>{block.title}</h4>{block.body !== null && <p className="editorial-prose">{block.body}</p>}</div>;
  })}</>;
}
