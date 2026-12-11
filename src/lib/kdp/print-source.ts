import type { KdpAsset } from "@/lib/kdp/assets";
import type { KdpBook, KdpBookSettings, KdpSection } from "@/lib/kdp/books";
import { editorialImagePageBreak, editorialImageStyle, imageBreakAfter, type ImagePageBreak } from "@/lib/kdp/editorial-images";
import { EDITORIAL_MAP_KEY, bootstrapEditorialMaps, buildEditorialBlockHierarchy, getEditorialSectionTitle, normalizeEditorialHeading, orderEditorialBlocks } from "@/lib/kdp/editorial-hierarchy";
import { EDITORIAL_TEXT_V2_KEY, editorialParagraphFormat, literalParagraph, readEditorialSectionText, splitEditorialParagraphs } from "@/lib/kdp/editorial-text-v2";
import { leadingEditorialImages } from "@/lib/kdp/editorial-image-placement";
import type { EditorialTextGroupRead, LiteralInline } from "@/lib/kdp/editorial-text-v2";
import type { KdpSectionBlock } from "@/lib/kdp/section-blocks";
import type { Json } from "@/types/database";
import { readEditorialPrint, sectionPrintSettings } from "./editorial-details";

export type PrintOptions = { preset: "classic" | "ornamental" | "essential"; ornaments: boolean; tocLevel: 0 | 1 | 2; illustratedOpening: boolean };
export type PrintSnapshot = {
  book: KdpBook;
  settings: KdpBookSettings & { print_options?: Json };
  sections: KdpSection[];
  blocks: KdpSectionBlock[];
  assets: KdpAsset[];
  importProject?: Parameters<typeof bootstrapEditorialMaps>[2] | null;
  editorial?: { fields: Record<string,string>; seriesName: string | null; seriesLogo: string | null; approvedBlurb?: string | null };
};

export type PrintItem =
  | { kind: "heading"; id: string; level: 1 | 2; text: string; toc: boolean; subsection?: true }
  | { kind: "label"; content: LiteralInline[]; subtitle?: true }
  | { kind: "text"; content: LiteralInline[]; style?: "quote" | "editorial"; marker?: string }
  | { kind: "separator" }
  | { kind: "break"; blank?: boolean; recto?: boolean }
  | { kind: "image"; id: string; assetId: string | null; fraction: number; align: string; fullPage: boolean; pageBreak?: ImagePageBreak; illustratedOpening?: boolean };

export function printOptions(value: unknown): PrintOptions {
  const options = value as Partial<PrintOptions> | null;
  const preset = options?.preset;
  return {
    preset: preset === "ornamental" || preset === "essential" ? preset : "classic",
    ornaments: options?.ornaments === true,
    tocLevel: options?.tocLevel === 0 || options?.tocLevel === 1 ? options.tocLevel : 2,
    illustratedOpening: options?.illustratedOpening === true,
  };
}

export function buildPrintSource(snapshot: PrintSnapshot) {
  const editorialPrint = readEditorialPrint(snapshot.book.editorial_print);
  const defaultIllustratedOpening = printOptions(snapshot.settings.print_options).illustratedOpening;
  const sections = [...snapshot.sections].sort((a, b) => a.sort_order - b.sort_order ||
    a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const rowsBySection = new Map<string, KdpSectionBlock[]>();
  for (const block of snapshot.blocks) {
    const rows = rowsBySection.get(block.section_id) ?? [];
    rows.push(block);
    rowsBySection.set(block.section_id, rows);
  }
  const importedSections = sections.filter(section => {
    const metadata = section.settings as Record<string, unknown> | null;
    return section.section_status !== "archived" && metadata?.editorialImporter && !(EDITORIAL_MAP_KEY in metadata);
  });
  if (importedSections.length && !snapshot.importProject?.sections) {
    throw new Error("Struttura originale delle sottosezioni non verificabile. Apri Contenuti per verificare il manoscritto.");
  }
  // On untouched V1 imports validate the original structure in memory. No maps are persisted here.
  const importedMaps = snapshot.importProject ? bootstrapEditorialMaps(importedSections, snapshot.blocks, snapshot.importProject) : null;
  const items: PrintItem[] = [];
  const front: PrintItem[] = [];
  const printableAssets = new Set(snapshot.assets.filter(asset => ["uploaded", "approved"].includes(asset.status)).map(asset => asset.id));
  let output = items;
  const appendParagraph = (content: LiteralInline[], style?: "quote" | "editorial") => {
    // The manuscript uses U+2E3B as a standalone rule. The print fonts lack
    // this glyph, so draw it as a rule while keeping the source text intact.
    const literal = content.map(run => run.type === "text" ? run.text : "\n").join("").trim();
    output.push(literal === "⸻" ? { kind: "separator" } : { kind: "text", content, ...(style ? { style } : {}) });
  };
  const paragraph = (value: string | null, bold = false, style?: "quote" | "editorial") => {
    if (value !== null && value !== "") {
      appendParagraph(literalParagraph(value, null, bold ? "title" : "body").content ?? [], style);
    }
  };
  const prose = (value: string | null, style?: "quote" | "editorial") => {
    if (value) for (const part of splitEditorialParagraphs(value)) paragraph(part, false, style);
  };
  const heading = (id: string, text: string | null, level: 1 | 2, toc: boolean, subsection?: true) => {
    const label = normalizeEditorialHeading(text);
    if (label) output.push({ kind: "heading", id, level, text: label, toc, ...(subsection ? { subsection } : {}) });
  };
  const label = (value: string | null, subtitle?: true) => {
    const text = normalizeEditorialHeading(value);
    if (text) output.push({ kind: "label", content: literalParagraph(text, null, "title").content ?? [], ...(subtitle ? { subtitle } : {}) });
  };
  const blockStyle = (block?: KdpSectionBlock) => block?.block_type === "quote" ? "quote" :
    block && (["ritual","manifestation","crystal_profile"].includes(block.block_type) || block.layout_preset === "crystal_profile") ? "editorial" : undefined;
  function appendBlock(block: KdpSectionBlock) {
    if (block.print_visibility !== "print") return;
    switch (block.block_type) {
      case "internal_note": return;
      case "image_prompt":
        if (!block.asset_id || !printableAssets.has(block.asset_id)) return;
        // Some older editorial rows link a finished illustration from a prompt.
        appendBlock({ ...block, block_type: "image" });
        return;
      case "page_break": output.push({ kind: "break" }); return;
      case "image": {
        const style = editorialImageStyle(block.editor_notes);
        const pageBreak = editorialImagePageBreak(block.editor_notes);
        const fraction = block.layout_preset === "crystal_profile" || style.size === "small" ? 0.42 :
          block.layout_preset === "journal" || style.size === "medium" ? 0.7 : 1;
        output.push({
          kind: "image", id: block.id, assetId: block.asset_id, fraction, align: style.align,
          fullPage: block.layout_preset === "title_page" && pageBreak !== "same", pageBreak,
        });
        return;
      }
      case "heading":
        heading(block.id, block.title ?? block.body, 2, false);
        if (block.title !== null) paragraph(block.body);
        return;
      default:
        label(block.title);
        prose(block.body, blockStyle(block));
    }
  }
  function appendGroup(group: EditorialTextGroupRead, fallbackBody: string | null, rows: KdpSectionBlock[]) {
    if (group.format === "v1") {
      const leading = leadingEditorialImages(rows);
      rows.slice(0, leading).forEach(appendBlock);
      prose(fallbackBody);
      rows.slice(leading).forEach(appendBlock);
      return;
    }
    const source = new Map(rows.map(row => [row.id, row]));
    for (const node of group.group.nodes) {
      if (node.kind === "block") {
        const row = source.get(node.id);
        if (!row) throw new Error("Blocco editoriale V2 mancante.");
        appendBlock(row);
      } else {
        let listNumber = 0;
        for (const p of node.doc.content) {
          const row = p.attrs.sourceId ? source.get(p.attrs.sourceId) : undefined;
          if (p.attrs.visibility === "print" && (!row || row.print_visibility === "print")) {
            const content = p.content ?? [];
            const format = editorialParagraphFormat(p);
            listNumber = format === "numbered" ? listNumber + 1 : 0;
            if (format === "heading") {
              if (content.some(run => run.type === "text" && run.text.trim())) output.push({ kind: "label", content });
            } else if (format === "bullet" || format === "numbered") {
              output.push({ kind: "text", content, marker: format === "bullet" ? "•" : `${listNumber}.` });
            } else appendParagraph(content, blockStyle(row));
          }
        }
      }
    }
  }
  let chapterNumber = 0;
  for (const section of sections) {
    if (section.section_status === "archived") continue;
    const isFront = !items.length && section.section_type === "title_page";
    output = isFront ? front : items;
    const rows = orderEditorialBlocks(rowsBySection.get(section.id) ?? []);
    if (section.section_type === "blank_page") {
      output.push({ kind: "break", blank: true });
      continue;
    }
    const chapter = section.section_type === "chapter";
    if (chapter) chapterNumber++;
    const layout = sectionPrintSettings(section.settings);
    const start = layout.pageStart ?? (chapter && editorialPrint.recto ? "recto" :
      section.page_break_before || (chapter && editorialPrint.chaptersOnNewPage) ? "new" : "current");
    const sectionStart = output.length;
    if (start !== "current") output.push({ kind: "break", recto: start === "recto" });
    if (normalizeEditorialHeading(section.title) || section.section_type === "introduction") {
      heading(section.id, getEditorialSectionTitle(section, chapter ? chapterNumber : null), 1, !isFront && section.include_in_toc);
    }
    label(section.subtitle, true);
    const openingIndex = output.length;
    const originalMap = importedMaps?.get(section.id);
    const canonicalSection = originalMap
      ? { ...section, settings: { ...section.settings as object, [EDITORIAL_MAP_KEY]: originalMap } as Json }
      : section;
    const metadata = canonicalSection.settings as Record<string, unknown> | null;
    if (metadata && (EDITORIAL_MAP_KEY in metadata || EDITORIAL_TEXT_V2_KEY in metadata)) {
      const read = readEditorialSectionText(canonicalSection, rows);
      appendGroup(read.opening, section.body, read.opening.group.source.blocks);
      for (const { marker, text, blocks } of read.subsections) {
        if (marker.print_visibility === "print") {
          heading(marker.id, marker.title ?? (text.format === "v1" ? marker.body : null), 2, section.include_in_toc, true);
        }
        appendGroup(text, marker.print_visibility === "print" && marker.title !== null ? marker.body : null, blocks);
      }
    } else {
      const hierarchy = buildEditorialBlockHierarchy(rows);
      const leading = leadingEditorialImages(hierarchy.openingBlocks);
      hierarchy.openingBlocks.slice(0, leading).forEach(appendBlock);
      prose(section.body);
      hierarchy.openingBlocks.slice(leading).forEach(appendBlock);
      for (const { marker, blocks } of hierarchy.subsections) {
        if (marker.print_visibility === "print") {
          heading(marker.id, marker.title ?? marker.body, 2, section.include_in_toc, true);
          if (marker.title !== null) paragraph(marker.body);
        }
        blocks.forEach(appendBlock);
      }
    }
    const opening = output[openingIndex];
    if (!isFront && (layout.illustratedOpening ?? defaultIllustratedOpening) && opening?.kind === "image" &&
        imageBreakAfter(opening.pageBreak ?? "inherit", true)) {
      opening.illustratedOpening = true;
      output.splice(openingIndex + 1, 0, { kind: "break" });
      if (start === "current") output.splice(sectionStart, 0, { kind: "break" });
    }
  }
  return { front, items };
}
