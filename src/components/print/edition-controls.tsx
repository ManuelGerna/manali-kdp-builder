"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { PdfPreview } from "./pdf-preview";
import type { coverGeometry } from "@/lib/kdp/print-specs";

export function EditionForm({ bookId, mode, label, children, disabled = false }: {
  bookId: string; mode: string; label: string; children?: ReactNode; disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setMessage("");
    setPending(true);
    try {
      const response = await fetch(`/libri/${bookId}/stampa/genera`, { method: "POST", body: form });
      const result = await response.json().catch(() => ({ error: "Richiesta interrotta o troppo grande. Verifica il limite dei file." }));
      if (!response.ok) throw new Error(result.error);
      setMessage(mode === "settings" ? "Impostazioni salvate." : "Versione salvata nello storico.");
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Operazione non riuscita.");
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="form-grid" onSubmit={submit}>
      <input type="hidden" name="mode" value={mode} />
      <fieldset className="print-fieldset" disabled={pending || disabled}>
        {children}
        <button className="button" type="submit">{pending ? "Elaborazione…" : label}</button>
      </fieldset>
      {error ? <p className="form-note form-note-error" role="alert"><strong>Errore bloccante.</strong> {error}</p> : null}
      {message ? <p className="form-note form-note-success" role="status">{message}</p> : null}
    </form>
  );
}

export function ExternalCoverInput({ geometry }: { geometry: ReturnType<typeof coverGeometry> }) {
  const [file, setFile] = useState<File>();
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) return;
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  return (
    <>
      <label className="field"><span>Copertina completa PDF</span>
        <input accept="application/pdf,.pdf" name="pdf" required type="file" onChange={event => setFile(event.target.files?.[0])} />
      </label>
      {file && url ? <PdfPreview geometry={geometry} key={url} src={url} /> : null}
      <label><input name="reviewed" key={url} required type="checkbox" /> Ho controllato dorso, guide e area barcode sul PDF.</label>
    </>
  );
}
