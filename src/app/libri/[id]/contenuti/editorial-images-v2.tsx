"use client";

import type { KdpSectionBlock } from "@/lib/kdp/section-blocks";
import { EditorialImageForm, EditorialImageNode } from "./editorial-image-forms";

export function EditorialImagesV2({ blocks, images }: {
  blocks: KdpSectionBlock[]; images: Record<string, { url?: string; alt?: string }>;
}) {
  return <>{blocks.map((block, index) => <EditorialImageNode key={block.id} block={block} {...images[block.asset_id ?? ""]}
    canMoveUp={index > 0} canMoveDown={index < blocks.length - 1} v2 />)}</>;
}

export function AddImageV2({ bookId, sectionId, subsectionId, chapterPositions, textPositions }: {
  bookId: string; sectionId: string; subsectionId?: string; chapterPositions?: { id: string; title: string }[]; textPositions?: { id: string; title: string }[];
}) {
  return <details className="editorial-image-add" data-editorial-operation><summary className="ghost-button" data-editorial-operation>{chapterPositions ? "+ Immagine tra sottosezioni" : "+ Aggiungi immagine al testo"}</summary>
    <EditorialImageForm bookId={bookId} sectionId={sectionId} subsectionId={subsectionId} chapterPositions={chapterPositions} textPositions={textPositions} v2 />
  </details>;
}
