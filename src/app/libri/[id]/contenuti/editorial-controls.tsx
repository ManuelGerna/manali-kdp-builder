"use client";

import { createContext, useContext, useRef, useState, type MouseEvent, type FormEvent, type ReactNode } from "react";
import { changedSubsectionTexts, readSubsectionTextDraft } from "@/lib/kdp/editorial-text-editor";
import { readEditorialTextDraftV2, textDraftV2Dirty } from "@/lib/kdp/editorial-text-v2-draft";
import { EditorialDisclosure, useEditorialTextDraftCache, useEditorialTextV2DraftCache } from "./editorial-disclosure";

type EditorialFeedback = { group: string | null | undefined; message: string; state: "pending" | "saved" | "error" };
const ImageFeedbackContext = createContext<{
  feedback?: EditorialFeedback; setFeedback: (feedback: EditorialFeedback) => void;
} | null>(null);
export const EditorialDraftTitles = createContext({ book: "Libro", chapter: "", subsection: "" });
export function editorialDraftDate(date?: string) {
  if (!date || !Number.isFinite(Date.parse(date))) return null;
  return new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeStyle: "medium", timeZone: "Europe/Rome" }).format(new Date(date));
}

export function EditorialDraftDownload({ text, date, label = "Scarica bozza" }: { text: string; date?: string; label?: string }) {
  const { book, chapter, subsection } = useContext(EditorialDraftTitles);
  const titles = [book, chapter, subsection].filter(Boolean);
  const when = editorialDraftDate(date);
  const filename = titles.join(" - ").replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").slice(0, 160) + " - Bozza.txt";
  const document = [...titles, when ? `Bozza del ${when}` : "Data di salvataggio della bozza non disponibile", "", text].join("\n");
  return <a download={filename} href={`data:text/plain;charset=utf-8,${encodeURIComponent(document)}`}>{label}</a>;
}

export function useEditorialImageFeedback() {
  return useContext(ImageFeedbackContext)?.setFeedback;
}
export const useEditorialOperationFeedback = useEditorialImageFeedback;

export function EditorialMenu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  return <div ref={ref} className="editorial-menu" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) ref.current?.querySelector("details")?.removeAttribute("open");
  }} onKeyDown={event => {
    const details = ref.current?.querySelector("details");
    if (event.key === "Escape" && details?.open) {
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }
  }}>
    <EditorialDisclosure className="editorial-menu-disclosure">
      <summary className="editorial-icon-button" aria-label={label}><span aria-hidden="true">⋯</span></summary>
      <div className="editorial-menu-panel">{children}</div>
    </EditorialDisclosure>
  </div>;
}

export function EditorialPencil() {
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z" />
  </svg>;
}

export function EditorialSectionGuard({ bookId, sectionId, groups, children }: {
  bookId: string; sectionId: string; groups: string[]; children: ReactNode;
}) {
  const v1Cache = useEditorialTextDraftCache();
  const v2Cache = useEditorialTextV2DraftCache();
  const [blocked, setBlocked] = useState<string>();
  const [feedback, setFeedback] = useState<EditorialFeedback>();
  const notice = useRef<HTMLParagraphElement>(null);
  function check(event: FormEvent | MouseEvent) {
    if (!(event.target instanceof Element) || !event.target.closest("[data-editorial-operation]")) return;
    for (const group of groups) {
      const suffix = `${bookId}:${sectionId}:${group}`;
      const v1 = `editorial-text-v1:${suffix}`;
      const v2 = `editorial-text-v2:${suffix}`;
      let legacy = v1Cache?.get(v1);
      let modern = v2Cache?.get(v2);
      try {
        legacy ??= readSubsectionTextDraft(sessionStorage.getItem(v1)) ?? undefined;
        modern ??= readEditorialTextDraftV2(sessionStorage.getItem(v2)) ?? undefined;
      } catch { /* The in-memory draft still takes precedence. */ }
      if ((!legacy || !changedSubsectionTexts(legacy).length) && (!modern || !textDraftV2Dirty(modern))) continue;
      event.preventDefault();
      event.stopPropagation();
      setBlocked(group === "opening" ? `editor-${sectionId}` : `block-${group}`);
      requestAnimationFrame(() => notice.current?.focus());
      return;
    }
    if (blocked) setBlocked(undefined);
  }
  return <div className="editorial-section-content" onClickCapture={event => {
    if (event.target instanceof Element && event.target.closest("summary[data-editorial-operation], button[type=submit], button:not([type])")) check(event);
  }} onSubmitCapture={check}>
    {blocked && <p className="editorial-save-notice" ref={notice} tabIndex={-1} role="status">
      Salva il testo prima di continuare. <a href={`#${blocked}`} onClick={() => setBlocked(undefined)}>Vai alle modifiche</a>
    </p>}
    {feedback && feedback.group === undefined && <p className={feedback.state === "saved" ? "editorial-save-ok" : undefined}
      role={feedback.state === "error" ? "alert" : "status"}>{feedback.message}</p>}
    <ImageFeedbackContext.Provider value={{ feedback, setFeedback }}>{children}</ImageFeedbackContext.Provider>
  </div>;
}

export function EditorialSaveBar({ dirty, stale, pending, restored, error, storageFailed, draftText, draftDate, onRefresh, onDiscard, subsectionId, conflict }: {
  dirty: boolean; stale: boolean; pending: boolean; restored: boolean; error?: string | null; storageFailed: boolean;
  draftText: string; draftDate?: string; onRefresh?: () => void; onDiscard?: () => void; subsectionId: string | null;
  conflict?: { draft: ReactNode; saved: ReactNode; confirmReplace: () => boolean };
}) {
  const image = useContext(ImageFeedbackContext)?.feedback;
  const imageStatus = !dirty && !stale && !pending && !error && image?.group === subsectionId ? image : undefined;
  const message = pending || !restored ? (pending ? "Salvataggio in corso" : "") : stale
    ? "Il testo salvato contiene altre modifiche. Il tuo testo è ancora nell’editor."
    : error ? "Errore di salvataggio" : dirty ? "Modifiche da salvare" : "Tutte le modifiche salvate";
  return <div className="editorial-save-bar">
    <button className="button" disabled={!dirty || stale || pending || !restored}>Salva modifiche</button>
    <span className={!dirty && !stale && !pending && !error && (!imageStatus || imageStatus.state === "saved") ? "editorial-save-ok" : undefined}
      role={stale || error || imageStatus?.state === "error" ? "alert" : "status"}>{imageStatus?.message ?? message}</span>
    {dirty && (stale || error || storageFailed) && <details className="editorial-draft-recovery" open={stale || storageFailed || undefined}>
      <summary>Recupera la bozza</summary>
      {error && <p>{error}</p>}
      {storageFailed && <p>Scarica una copia prima di ricaricare la pagina.</p>}
      <div className="editorial-inline-actions">
        {conflict ? <>
          <button type="submit" name="replace" value="yes" disabled={pending} className="button"
            onClick={event => { if (!conflict.confirmReplace()) event.preventDefault(); }}>Salva il mio testo</button>
          <button type="button" disabled={pending} className="ghost-button" onClick={onDiscard}>Carica il testo salvato</button>
        </> : stale && onRefresh && <button type="button" disabled={pending} className="ghost-button" onClick={onRefresh}>Aggiorna il testo salvato</button>}
        <EditorialDraftDownload text={draftText} date={draftDate} />
      </div>
      {conflict && <details>
        <summary>Confronta le versioni</summary>
        <h4>Il mio testo</h4><div className="editorial-draft-comparison">{conflict.draft}</div>
        <h4>Testo salvato</h4><div className="editorial-draft-comparison">{conflict.saved}</div>
      </details>}
    </details>}
  </div>;
}
