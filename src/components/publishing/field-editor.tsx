"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { DownloadTextButton } from "@/components/ui/download-text-button";
import { allFields, bookIdentityFields, categoryKeys, commercialKeys, detailFields, keywordKeys, priceFields, printFields, supplementalFields,
  type Metadata } from "@/lib/kdp/publishing-fields";
import type { Proposal } from "@/lib/kdp/publishing-ai-schema";

type InputField = { key: string; label: string; max: number; multiline?: boolean; options?: readonly string[] };

export function PublishingField({ spec, value, change, notice, disabled }: {
  spec: InputField; value: string; change: (value: string) => void; notice?: string; disabled?: boolean;
}) {
  const [status, setStatus] = useState("");
  const props = { value, disabled, onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => change(event.target.value) };
  return (
    <div className="publishing-field">
      <label className="field">
        <span>{spec.label} {notice && <small className="field-note">· {notice}</small>}</span>
        {spec.options ? <select {...props}><option value="">Da compilare</option>{spec.options.map(option => <option key={option}>{option}</option>)}</select> :
          spec.multiline ? <textarea {...props} maxLength={spec.max} /> : <input {...props} maxLength={spec.max} />}
      </label>
      <div className="publishing-field-tools">
        <small>{spec.options ? (value ? "Opzione da selezionare in KDP" : "Da confermare") : `${value.length}/${spec.max}`}</small>
        {value && <button className="ghost-button" type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(value); setStatus("Copiato"); }
          catch { setStatus("Seleziona e copia il valore manualmente."); }
        }}>{status === "Copiato" ? "Copiato ✓" : "Copia"}</button>}
        {!spec.options && !disabled && <button className="ghost-button" type="button" onClick={async () => {
          try {
            const text = await navigator.clipboard.readText();
            if (text.length > spec.max) { setStatus("Gli appunti superano il limite del campo."); return; }
            change(text);
            setStatus("Incollato");
          } catch { setStatus("Puoi incollare direttamente nel campo."); }
        }}>Incolla</button>}
        <span className="sr-only" role="status">{status}</span>
        {status && !["Copiato", "Incollato"].includes(status) && <small>{status}</small>}
      </div>
    </div>
  );
}

export async function savePublishingPayload(bookId: string, body: unknown) {
  const response = await fetch(`/libri/${bookId}/pubblicazione/salva`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Salvataggio non disponibile.");
  return payload;
}

function suggestedValue(proposal: Proposal | null, key: string) {
  if (!proposal) return "";
  if (key === "price") return proposal.price ? proposal.price.toFixed(2) : "";
  const keyword = keywordKeys.findIndex(item => item === key);
  if (keyword >= 0) return proposal.finalKeywords[keyword] ?? "";
  const category = categoryKeys.findIndex(item => item === key);
  if (category >= 0) return proposal.categories[category]?.path ?? "";
  return ["title", "subtitle", "description", "blurb", "positioning", "audience"].includes(key) ?
    String(proposal[key as keyof Proposal] ?? "") : "";
}

export function MetadataEditor({ bookId, bookUpdatedAt, original, revision, proposal, mode, archived = false }: {
  bookId: string; bookUpdatedAt: string; original: Metadata; revision: number; proposal: Proposal | null;
  mode: "seo" | "publishing"; archived?: boolean;
}) {
  const router = useRouter();
  const [metadata, setMetadata] = useState(original);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [dirty, setDirty] = useState(false);
  const locked = archived || pending;
  const setField = (key: string, value: string) => {
    setDirty(true);
    setMetadata(previous => ({ values: { ...previous.values, [key]: value }, approved: previous.approved.filter(item => item !== key) }));
  };
  async function save() {
    setPending(true); setProblem(""); setMessage("");
    try {
      const result = await savePublishingPayload(bookId, { operation: "metadata", revision, metadata, bookUpdatedAt });
      setMetadata(result.metadata);
      setDirty(false);
      setMessage("Metadati salvati.");
      router.refresh();
    } catch (error) { setProblem((error as Error).message); }
    finally { setPending(false); }
  }
  const groups = mode === "seo" ? [{ title: "Metadati Amazon", fields: allFields.filter(spec => commercialKeys.includes(spec.key) || ["marketplace", "marketNotes"].includes(spec.key)) }] :
    [{ title: "1. Dettagli libro", fields: detailFields }, { title: "2. Contenuti e dichiarazioni IA", fields: printFields },
      { title: "3. Diritti e prezzi", fields: priceFields }, { title: "Testi editoriali di supporto", fields: supplementalFields }];
  const exportText = allFields.filter(spec => spec.key !== "marketNotes").map(spec => {
    const approved = original.approved.includes(spec.key);
    const draft = commercialKeys.includes(spec.key) && !approved;
    const text = original.values[spec.key];
    return `${spec.label}\n${text && !draft ? text : draft && text ? "[Da approvare]" : "[Da compilare]"}`;
  }).join("\n\n");
  return (
    <div className="publishing-stack">
      {groups.map(group => <Card title={group.title} key={group.title}>
        {group.fields === printFields && <p className="page-copy">Conferma separatamente testo, immagini e traduzioni. KDP richiede di dichiarare i contenuti generati, anche se poi modificati. La sola assistenza o revisione segue regole diverse.</p>}
        <div className="publishing-fields-grid">
          {group.fields.map(spec => {
            const value = metadata.values[spec.key] ?? "";
            const identity = bookIdentityFields.some(key => key === spec.key);
            const suggestion = identity ? "" : suggestedValue(proposal, spec.key);
            const approvable = commercialKeys.includes(spec.key);
            const approved = metadata.approved.includes(spec.key);
            return <div className={spec.multiline ? "publishing-field-wide" : ""} key={spec.key}>
              <PublishingField spec={spec} value={value} change={value => setField(spec.key, value)} disabled={locked || identity}
                notice={approvable ? approved ? "Approvato" : "Da approvare" : undefined} />
              {approvable && value && <label className="publishing-check"><input type="checkbox" checked={approved} disabled={locked}
                onChange={event => {
                  setDirty(true);
                  const on = event.target.checked;
                  setMetadata(previous => ({ ...previous, approved: on ? [...previous.approved, spec.key] : previous.approved.filter(key => key !== spec.key) }));
                }} /> Approva questo valore</label>}
              {mode === "seo" && suggestion && suggestion !== value && <details className="publishing-proposal">
                <summary>Proposta IA {categoryKeys.some(key => key === spec.key) ? "· da confermare in KDP" : ""}</summary>
                <p>{suggestion}</p>
                <button className="secondary-button" type="button" disabled={locked} onClick={() => setField(spec.key, suggestion)}>Usa come bozza</button>
              </details>}
              {mode === "seo" && proposal && keywordKeys.some(key => key === spec.key) && <label className="field publishing-alternative">
                <span>Sostituisci con una candidata</span>
                <select value="" disabled={locked} onChange={event => event.target.value && setField(spec.key, event.target.value)}>
                  <option value="">Scegli alternativa</option>
                  {proposal.keywords.map((keyword, index) => <option key={index} value={keyword.phrase}>{keyword.phrase}</option>)}
                </select>
              </label>}
            </div>;
          })}
        </div>
        {group.fields.some(spec => spec.key === "subtitle") && !archived && <Link href={`/libri/${bookId}/impostazioni#dati-libro`}>Modifica titolo, sottotitolo e autore</Link>}
      </Card>)}
      <div className="publishing-save">
        <button className="button" type="button" disabled={locked || (!dirty && revision > 0)} onClick={save}>{pending ? "Salvataggio…" : "Salva revisione metadati"}</button>
        {revision > 0 && <DownloadTextButton content={exportText} filename={`metadati-kdp-r${revision}.txt`} label="Esporta tutti i metadati salvati" />}
        <small>{dirty ? "Modifiche da salvare" : revision ? `Revisione ${revision}` : "Prima revisione"}</small>
        {message && <span role="status">{message}</span>}
        {problem && <p className="form-note form-note-error" role="alert">{problem}</p>}
      </div>
    </div>
  );
}
