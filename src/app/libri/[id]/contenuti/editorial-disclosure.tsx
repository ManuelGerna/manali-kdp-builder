"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type ChangeEvent } from "react";
import type { SubsectionTextDraft } from "@/lib/kdp/editorial-text-editor";
import type { EditorialTextDraftV2 } from "@/lib/kdp/editorial-text-v2-draft";

type Drafts = Map<string, Record<string, string>>;
const DraftContext = createContext<Drafts | null>(null);
const TextDraftContext = createContext<Map<string, SubsectionTextDraft> | null>(null);
const TextDraftV2Context = createContext<Map<string, EditorialTextDraftV2> | null>(null);
export function useEditorialTextV2DraftCache() { return useContext(TextDraftV2Context); }
export const EditorialTextV2Context = createContext(false);
export function useEditorialTextDraftCache() { return useContext(TextDraftContext); }
export function EditorialDraftProvider({ children }: { children: ReactNode }) {
  const drafts = useRef<Drafts>(new Map());
  const textDrafts = useRef(new Map<string, SubsectionTextDraft>());
  const v2Drafts = useRef(new Map<string, EditorialTextDraftV2>());
  return <DraftContext.Provider value={drafts.current}><TextDraftContext.Provider value={textDrafts.current}><TextDraftV2Context.Provider value={v2Drafts.current}>{children}</TextDraftV2Context.Provider></TextDraftContext.Provider></DraftContext.Provider>;
}

// Keep unsaved inputs in memory when a lazy ancestor unmounts them. This is not
// persistence; successful edits invalidate the draft through the map revision.
export function useEditorialDraftForm(id: string) {
  const drafts = useContext(DraftContext);
  const revision = useContext(EditorialRevisionContext);
  const key = `${id}:${revision}`;
  return {
    ref: (form: HTMLFormElement | null) => {
      if (!form) return;
      for (const [name, value] of Object.entries(drafts?.get(key) ?? {})) {
        const field = form.elements.namedItem(name);
        if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = value === "true";
        else if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) field.value = value;
      }
    },
    onChange: (event: ChangeEvent<HTMLFormElement>) => {
      const field = event.target;
      if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) && field.type !== "hidden" && field.name) {
        const value = field instanceof HTMLInputElement && field.type === "checkbox" ? String(field.checked) : field.value;
        drafts?.set(key, { ...drafts.get(key), [field.name]: value });
      }
    },
    onReset: () => { drafts?.delete(key); },
  };
}

export const EditorialRevisionContext = createContext(-1);
export function EditorialRevisionInput() {
  return <input type="hidden" name="revision" value={useContext(EditorialRevisionContext)} />;
}

export function EditorialDisclosure({ children, className, id, open = false, targets = [] }: {
  children: ReactNode[]; className?: string; id?: string; open?: boolean; targets?: string[];
}) {
  const [expanded, setExpanded] = useState(open);
  const targetKey = targets.join("|");
  useEffect(() => {
    function followAnchor() {
      const target = window.location.hash.slice(1);
      if (target && (target === id || targetKey.split("|").includes(target))) setExpanded(true);
    }
    followAnchor(); window.addEventListener("hashchange", followAnchor);
    return () => window.removeEventListener("hashchange", followAnchor);
  }, [id, targetKey]);
  return (
    <details className={className} id={id} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      {children[0]}
      {expanded ? children.slice(1) : null}
    </details>
  );
}
