import type { KdpSectionBlock } from "./section-blocks.ts";
import type { KdpSection } from "./sections.ts";
import { buildEditorialBlockHierarchy, orderEditorialBlocks, readEditorialMap } from "./editorial-hierarchy.ts";
import { convertEditorialGroupV2, readEditorialSectionText, type EditorialTextGroupV2 } from "./editorial-text-v2.ts";

export type ImagePlacement = { scope: "group" | "chapter"; subsection_id: string | null; edge: "before" | "after" };
export type ImageMoveDirection = "up" | "down" | "first" | "last";
type MoveUnit = { id: string; rows: string[]; text?: true };
export function readImagePlacement(notes: string | null): ImagePlacement | null {
  try {
    const p = JSON.parse(notes ?? "{}").placement;
    return p && ["group", "chapter"].includes(p.scope) && ["before", "after"].includes(p.edge) &&
      (p.subsection_id === null || typeof p.subsection_id === "string") ? p : null;
  } catch { return null; }
}

export function leadingEditorialImages(blocks: { block_type: string; editor_notes: string | null }[]) {
  const firstText = blocks.findIndex(block => {
    const placement = readImagePlacement(block.editor_notes);
    return block.block_type !== "image" || placement?.scope !== "group" || placement.edge !== "before";
  });
  return firstText === -1 ? blocks.length : firstText;
}

function isChapterImage(block: { block_type: string; editor_notes: string | null }) {
  return block.block_type === "image" && readImagePlacement(block.editor_notes)?.scope === "chapter";
}

export function imageMoveUnitsV2(group: EditorialTextGroupV2): MoveUnit[] {
  const chapterIds = new Set(group.source.blocks.filter(isChapterImage).map(block => block.id));
  return group.nodes.flatMap((node): MoveUnit[] => {
    if (node.kind === "block") return chapterIds.has(node.id) ? [] : [{ id: node.id, rows: [node.id] }];
    return node.source_ids.length || node.doc.content.length ? [{ id: node.id, rows: node.source_ids, text: true }] : [];
  });
}

export function planEditorialImageMove(section: KdpSection, blocks: KdpSectionBlock[], image: KdpSectionBlock, direction: ImageMoveDirection) {
  const read = readEditorialSectionText(section, blocks);
  const owner = [read.opening, ...read.subsections.map(item => item.text)]
    .find(item => item.group.source.blocks.some(block => block.id === image.id));
  if (!owner) throw new Error("Immagine non disponibile.");
  const { group } = owner;
  const existing = readImagePlacement(image.editor_notes);
  const scope = existing?.scope === "chapter" ? "chapter" : "group";
  const container = group.source.blocks;
  const rows = container.filter(block => isChapterImage(block) === (scope === "chapter"));
  const units: MoveUnit[] = scope === "group" && owner.format === "v2"
    ? imageMoveUnitsV2(group) : rows.map(block => ({ id: block.id, rows: [block.id] }));
  if (scope === "group" && owner.format === "v1" && (group.source.section_body?.value || group.source.marker_body?.value)) {
    units.splice(leadingEditorialImages(rows), 0, { id: "opening-text", rows: [], text: true });
  }
  const index = units.findIndex(unit => unit.id === image.id);
  if (index < 0) throw new Error("Immagine non disponibile.");
  const target = direction === "first" ? 0 : direction === "last" ? units.length - 1 : index + (direction === "up" ? -1 : 1);
  if (target === index || !units[target]) return null;
  units.splice(target, 0, ...units.splice(index, 1));
  const after = units.slice(target + 1);
  const before = after.find(unit => unit.rows.length)?.rows[0] ??
    (scope === "group" ? container.find(isChapterImage)?.id : undefined) ?? null;
  const virtual = units.findIndex(unit => unit.text && !unit.rows.length);
  const placement: ImagePlacement = { scope, subsection_id: group.subsection_id,
    edge: scope === "chapter" ? existing!.edge : (virtual < 0 ? target === 0 : target < virtual) ? "before" : "after" };
  const anchors = new Map<string, string>();
  if (scope === "group" && owner.format === "v2") {
    let anchor = "start";
    for (const unit of units) {
      if (!unit.text) anchor = unit.id;
      else if (!unit.rows.length) anchors.set(unit.id, anchor);
    }
  }
  return { placement, ...planEditorialImagePlacement(section, blocks, image, placement, before, anchors) };
}

// Only images move. Text rows, structural markers and semantic identifiers keep their order.
export function planEditorialImagePlacement(section: KdpSection, blocks: KdpSectionBlock[], image: KdpSectionBlock, placement: ImagePlacement | null,
  beforeBlockId?: string | null, virtualAnchors?: ReadonlyMap<string, string>) {
  const map = readEditorialMap(section.settings, blocks);
  const current = readEditorialSectionText(section, blocks);
  const remaining = blocks.filter(b => b.id !== image.id);
  const hierarchy = buildEditorialBlockHierarchy(remaining, map);
  if (placement) {
    if (placement.scope === "chapter" && section.section_type !== "chapter") throw new Error("Posizione disponibile solo nei capitoli.");
    const rows = placement.subsection_id === null ? hierarchy.openingBlocks : hierarchy.subsections.find(s => s.marker.id === placement.subsection_id)?.blocks;
    if (!rows) throw new Error("Destinazione immagine non disponibile.");
    // Chapter images live at the end of the preceding group, without becoming a subsection.
    if (beforeBlockId !== undefined) {
      const index = beforeBlockId === null ? rows.length : rows.findIndex(b => b.id === beforeBlockId);
      if (index < 0) throw new Error("Destinazione immagine non disponibile.");
      rows.splice(index, 0, image);
    } else if (placement.scope === "group" && placement.edge === "after") {
      const chapterStart = rows.findIndex(b => readImagePlacement(b.editor_notes)?.scope === "chapter");
      rows.splice(chapterStart < 0 ? rows.length : chapterStart, 0, image);
    } else if (placement.scope === "chapter") rows.push(image); else rows.unshift(image);
  }
  const ordered = [...hierarchy.openingBlocks, ...hierarchy.subsections.flatMap(s => [s.marker, ...s.blocks])];
  const next = buildEditorialBlockHierarchy(ordered.map((b, i) => ({ ...b, sort_order: i + 1 })), map);
  const groups: Record<string, EditorialTextGroupV2> = {};
  for (const item of [current.opening, ...current.subsections.map(s => s.text)]) {
    if (item.format !== "v2") continue;
    const old = item.group;
    const rows = old.subsection_id === null ? next.openingBlocks : next.subsections.find(s => s.marker.id === old.subsection_id)!.blocks;
    const template = convertEditorialGroupV2(section.id, old.subsection_id, rows, section.body, old.source.marker_body);
    const targets = template.nodes.filter(n => n.kind === "text");
    for (const target of targets) target.doc = { type: "doc", content: [] };
    for (const node of old.nodes) {
      if (node.kind !== "text" || !node.doc.content.length) continue;
      const insertedBefore = placement?.scope === "group" && placement.edge === "before" &&
        placement.subsection_id === old.subsection_id && rows[0]?.id === image.id;
      const virtualAnchor = virtualAnchors?.get(node.id);
      const target = node.source_ids.length ? targets.find(t => node.source_ids.every(id => t.source_ids.includes(id))) :
        (virtualAnchor !== undefined ? targets.find(t => t.id.endsWith(`:${virtualAnchor}`)) :
          insertedBefore && node.id.endsWith(":start") ? targets.find(t => t.id.endsWith(`:${image.id}`)) : targets.find(t => t.id === node.id)) ??
        targets.find(t => t.source_ids.length) ?? targets[0];
      if (!target) throw new Error("Questo spostamento dividerebbe il documento. Scegli prima o dopo il testo.");
      target.doc.content.push(...structuredClone(node.doc.content));
    }
    groups[old.subsection_id ?? "opening"] = template;
  }
  return { order: ordered.map(b => b.id), groups };
}

export function chapterImages(blocks: KdpSectionBlock[], after: string | null) {
  return orderEditorialBlocks(blocks).filter(b => {
    const p = readImagePlacement(b.editor_notes);
    return b.block_type === "image" && p?.scope === "chapter" && p.subsection_id === after;
  });
}
