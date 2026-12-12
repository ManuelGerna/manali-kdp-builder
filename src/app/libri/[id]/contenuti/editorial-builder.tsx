"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { EditorialImageForm } from "./editorial-image-forms";
import { EditorialDraftTitles, EditorialMenu, EditorialPencil, EditorialSectionGuard } from "./editorial-controls";
import { EditorialSubsectionTextEditor } from "./editorial-text-editor";
import { changedSubsectionTexts, openingTextSnapshots, readSubsectionTextDraft } from "@/lib/kdp/editorial-text-editor";
import { readEditorialSectionText, type EditorialTextGroupRead } from "@/lib/kdp/editorial-text-v2";
import { isEditorialTextV2Canary } from "@/lib/kdp/editorial-text-v2-gate";
import { EditorialTextV2Editor } from "./editorial-text-v2-editor";
import { EditorialGroupV2View } from "./editorial-text-v2-render";
import { AddImageV2, EditorialImagesV2 } from "./editorial-images-v2";
import { chapterImages, readImagePlacement } from "@/lib/kdp/editorial-image-placement";
const ImageContext = createContext<Record<string, { url?: string; alt?: string }>>({});
const BookTitleContext = createContext("Libro");

import { EditorialDisclosure, EditorialRevisionContext, EditorialDraftProvider, EditorialTextV2Context } from "./editorial-disclosure";
import {
  buildEditorialBlockHierarchy,
  getEditorialSectionTitle,
  getEditorialSubsectionTitle,
  readEditorialMap,
} from "@/lib/kdp/editorial-hierarchy";
import type { KdpSectionBlock } from "@/lib/kdp/section-blocks";
import type { KdpSection } from "@/lib/kdp/sections";
import { SECTION_STATUS_LABELS, SECTION_TYPE_LABELS, type SectionStatus, type SectionType } from "@/lib/kdp/constants";
import {
  DeleteSectionForm,
  MoveSectionForm,
} from "./section-actions";
import {
  AddEditorialSubsectionForm,
  DeleteEditorialSubsectionForm,
  EditEditorialBlockForm,
  EditEditorialSectionForm,
  MoveEditorialSubsectionForm,
} from "./editorial-builder-forms";

type EditorialBuilderProps = {
  bookTitle?: string;
  blocksBySection: Map<string, KdpSectionBlock[]>;
  sections: KdpSection[];
  images?: Record<string, { url?: string; alt?: string }>;
  textEditorV2Enabled?: boolean;
};

function GroupEditor({ section, blocks, revision, text, images, destinations, children }: {
  section: KdpSection; blocks: KdpSectionBlock[]; revision: number; text: EditorialTextGroupRead;
  images: Record<string, { url?: string; alt?: string }>; destinations: { id: string; title: string }[]; children: ReactNode;
}) {
  const localV2 = useContext(EditorialTextV2Context);
  const [recoverLegacy, setRecoverLegacy] = useState(false);
  const draftKey = `editorial-text-v1:${section.book_id}:${section.id}:${text.group.subsection_id ?? "opening"}`;
  useEffect(() => {
    try {
      const legacy = readSubsectionTextDraft(sessionStorage.getItem(draftKey));
      setRecoverLegacy(!!legacy && !!changedSubsectionTexts(legacy).length);
    } catch { /* The legacy editor continues to handle unavailable session storage. */ }
  }, [draftKey]);
  if ((localV2 && !recoverLegacy) || (text.format === "v2" && (localV2 || isEditorialTextV2Canary(section.book_id, section.id, text.group.subsection_id)))) {
    const records = (section.settings as { editorial_text_recovery?: Parameters<typeof EditorialTextV2Editor>[0]["recoveries"] } | null)?.editorial_text_recovery;
    const recoveries = Array.isArray(records) ? records.filter(record => record?.group?.subsection_id === text.group.subsection_id) : [];
    return <EditorialTextV2Editor bookId={section.book_id} sectionId={section.id} revision={revision} group={text.group} images={images} recoveries={recoveries}>
      <AddImageV2 bookId={section.book_id} sectionId={section.id} subsectionId={text.group.subsection_id ?? undefined} />
    </EditorialTextV2Editor>;
  }
  if (text.format === "v2") return <EditorialGroupV2View group={{ ...text.group, nodes: text.group.nodes.filter(node => node.kind === "text" ||
    readImagePlacement(text.group.source.blocks.find(b => b.id === node.id)?.editor_notes ?? null)?.scope !== "chapter") }} images={images} />;
  return <EditorialSubsectionTextEditor bookId={section.book_id} sectionId={section.id} subsectionId={text.group.subsection_id}
    revision={revision} destinations={destinations} markerBody={text.group.source.marker_body?.value} blocks={text.group.subsection_id === null ? openingTextSnapshots(section.id, section.body, blocks) : blocks} images={images}>{children}</EditorialSubsectionTextEditor>;
}

export function EditorialOpeningTextEditor({ section, blocks, revision, destinations, images, text }: {
  section: KdpSection; blocks: KdpSectionBlock[]; revision: number;
  destinations: { id: string; title: string }[];
  images: Record<string, { url?: string; alt?: string }>;
  text?: EditorialTextGroupRead;
}) {
  const addImage = <AddImage bookId={section.book_id} sectionId={section.id} />;
  if (!text) return <EditorialSubsectionTextEditor bookId={section.book_id} sectionId={section.id} destinations={destinations}
    subsectionId={null} revision={revision} blocks={openingTextSnapshots(section.id, section.body, blocks)} images={images}>
    {addImage}
  </EditorialSubsectionTextEditor>;
  return <GroupEditor section={section} blocks={blocks} revision={revision} text={text} images={images} destinations={destinations}>{addImage}</GroupEditor>;
}

function AddImage(props: { bookId: string; sectionId: string; subsectionId?: string }) {
  return <EditorialDisclosure className="editorial-add-image">
    <summary className="ghost-button" data-editorial-operation>+ Aggiungi immagine</summary>
    <EditorialImageForm {...props} />
  </EditorialDisclosure>;
}

function EditorialSectionNode({ blocks, chapterNumber, index, section, sectionCount }: {
  blocks: KdpSectionBlock[]; chapterNumber: number | null; index: number; section: KdpSection; sectionCount: number;
}) {
  const images = useContext(ImageContext);
  const book = useContext(BookTitleContext);
  const map = readEditorialMap(section.settings, blocks);
  const hierarchy = buildEditorialBlockHierarchy(blocks, map);
  const text = readEditorialSectionText(section, blocks);
  const localV2 = useContext(EditorialTextV2Context);
  const v2Mode = localV2 || text.opening.format === "v2" || text.subsections.some(s => s.text.format === "v2");
  const title = getEditorialSectionTitle(section, chapterNumber);
  const destinations = hierarchy.subsections.map(({ marker }) => ({ id: marker.id, title: getEditorialSubsectionTitle(marker.title) }));
  const sectionKind = SECTION_TYPE_LABELS[section.section_type as SectionType] ?? "Sezione";
  const openingId = `editor-${section.id}`;
  const opening = <EditorialDraftTitles.Provider value={{ book, chapter: title, subsection: "" }}>
    <EditorialOpeningTextEditor section={section} blocks={hierarchy.openingBlocks} revision={map.revision}
      destinations={destinations} images={images} text={text.opening} />
  </EditorialDraftTitles.Provider>;

  return <EditorialRevisionContext.Provider value={map.revision}>
      <EditorialDisclosure className="editorial-section-node scroll-target" id={`section-${section.id}`} targets={[openingId, ...blocks.map(b => `block-${b.id}`)]}>
        <summary className="editorial-node-summary editorial-section-summary">
          <span className="editorial-node-label">{title === sectionKind ? "" : sectionKind}</span>
          <span className="editorial-section-title">{title}</span>
          <span className={`editorial-part-status is-${section.section_status}`}>
            {section.section_status === "ready" && <span aria-hidden="true">✓ </span>}
            {SECTION_STATUS_LABELS[section.section_status as SectionStatus]}
          </span>
        </summary>
        <EditorialSectionGuard bookId={section.book_id} sectionId={section.id} groups={["opening", ...destinations.map(item => item.id)]}>
          <div className="editorial-node-tools">
            <EditorialDisclosure className="editorial-title-edit">
              <summary className="ghost-button" data-editorial-operation><EditorialPencil /> Modifica titolo</summary>
              <div data-editorial-operation><EditEditorialSectionForm key={section.updated_at} section={section} mode="title" /></div>
            </EditorialDisclosure>
            <EditorialMenu label="Azioni della sezione">
              <div className="editorial-menu-options" data-editorial-operation>
                {index > 0 && <MoveSectionForm bookId={section.book_id} direction="up" sectionId={section.id} />}
                {index < sectionCount - 1 && <MoveSectionForm bookId={section.book_id} direction="down" sectionId={section.id} />}
                <EditorialDisclosure className="editorial-menu-subpanel">
                  <summary data-editorial-operation>Impostazioni editoriali</summary>
                  <EditEditorialSectionForm key={section.updated_at} section={section} mode="settings" />
                </EditorialDisclosure>
                <DeleteSectionForm bookId={section.book_id} sectionId={section.id} title={title} />
              </div>
            </EditorialMenu>
          </div>
          {section.subtitle && <p className="editorial-section-subtitle">{section.subtitle}</p>}
          {hierarchy.subsections.length === 0 ? opening : <EditorialDisclosure className="editorial-opening-node" targets={[openingId]}>
            <summary className="editorial-node-summary editorial-subsection-summary"><span>Apertura</span></summary>
            <div className="editorial-subsection-content">{opening}</div>
          </EditorialDisclosure>}

          <div className="editorial-subsection-list">
            {v2Mode && section.section_type === "chapter" &&
              <EditorialImagesV2 blocks={chapterImages(blocks, null)} images={images} />}
            {hierarchy.subsections.map((subsection, subsectionIndex) => {
              const marker = subsection.marker;
              const subsectionTitle = getEditorialSubsectionTitle(marker.title);
              const subsectionText = text.subsections.find(item => item.marker.id === marker.id)!.text;
              return <div key={marker.id} className="editorial-subsection-with-images">
                <EditorialDisclosure className="editorial-subsection-node scroll-target" id={`block-${marker.id}`} targets={subsection.blocks.map(b => `block-${b.id}`)}>
                  <summary className="editorial-node-summary editorial-subsection-summary">
                    <span className="editorial-node-label">Sottosezione</span><span>{subsectionTitle}</span>
                  </summary>
                  <div className="editorial-subsection-content">
                    <div className="editorial-node-tools">
                      <EditorialDisclosure className="editorial-title-edit">
                        <summary className="ghost-button" data-editorial-operation><EditorialPencil /> Modifica titolo</summary>
                        <div data-editorial-operation><EditEditorialBlockForm block={marker} subsection /></div>
                      </EditorialDisclosure>
                      <EditorialMenu label="Azioni della sottosezione">
                        <div className="editorial-menu-options" data-editorial-operation>
                          <MoveEditorialSubsectionForm bookId={section.book_id} direction="up" sectionId={section.id} subsectionId={marker.id} disabled={subsectionIndex === 0} />
                          <MoveEditorialSubsectionForm bookId={section.book_id} direction="down" sectionId={section.id} subsectionId={marker.id} disabled={subsectionIndex === hierarchy.subsections.length - 1} />
                          <DeleteEditorialSubsectionForm bookId={section.book_id} sectionId={section.id} subsectionId={marker.id} title={subsectionTitle} />
                        </div>
                      </EditorialMenu>
                    </div>
                    <EditorialDraftTitles.Provider value={{ book, chapter: title, subsection: subsectionTitle }}>
                      <GroupEditor section={section} revision={map.revision} blocks={subsection.blocks} images={images} text={subsectionText} destinations={destinations}>
                        <AddImage bookId={section.book_id} sectionId={section.id} subsectionId={marker.id} />
                      </GroupEditor>
                    </EditorialDraftTitles.Provider>
                  </div>
                </EditorialDisclosure>
                {v2Mode && section.section_type === "chapter" &&
                  <EditorialImagesV2 blocks={chapterImages(blocks, marker.id)} images={images} />}
              </div>;
            })}
          </div>
          {v2Mode && section.section_type === "chapter" &&
            <AddImageV2 bookId={section.book_id} sectionId={section.id} chapterPositions={destinations} />}
          <EditorialDisclosure className="editorial-add-panel">
            <summary className="secondary-button" data-editorial-operation>+ Aggiungi sottosezione</summary>
            <div data-editorial-operation><AddEditorialSubsectionForm bookId={section.book_id} sectionId={section.id} /></div>
          </EditorialDisclosure>
        </EditorialSectionGuard>
      </EditorialDisclosure>
  </EditorialRevisionContext.Provider>;
}

export function EditorialBuilder({
  blocksBySection,
  sections,
  bookTitle = "Libro",
  images = {},
  textEditorV2Enabled = false,
}: EditorialBuilderProps) {
  let chapterNumber = 0;
  const parts = sections.map(section => ({
    section,
    chapter: section.section_type === "chapter" ? ++chapterNumber : null,
  }));
  const pending = parts.filter(({ section }) => ["draft", "needs_review"].includes(section.section_status));

  return (
    <BookTitleContext.Provider value={bookTitle}><ImageContext.Provider value={images}><EditorialTextV2Context.Provider value={textEditorV2Enabled}><EditorialDraftProvider>
    <section className="editorial-builder" aria-label="Struttura editoriale del libro">
      <details className="editorial-pending">
        <summary>Attività da completare <span>{pending.length}</span></summary>
        {pending.length ? <ul>
          {pending.map(({ section, chapter }) => <li key={section.id}>
            <a href={`#section-${section.id}`}>{getEditorialSectionTitle(section, chapter)}</a>
            <span>{SECTION_STATUS_LABELS[section.section_status as SectionStatus]}</span>
          </li>)}
        </ul> : <p>Nessuna parte in bozza o da revisionare.</p>}
      </details>

      <div className="editorial-section-list">
        {parts.map(({ section, chapter }, index) => (
            <EditorialSectionNode
              blocks={blocksBySection.get(section.id) ?? []}
              chapterNumber={chapter}
              index={index}
              key={section.id}
              section={section}
              sectionCount={sections.length}
            />
        ))}
      </div>
    </section>
    </EditorialDraftProvider></EditorialTextV2Context.Provider></ImageContext.Provider></BookTitleContext.Provider>
  );
}
