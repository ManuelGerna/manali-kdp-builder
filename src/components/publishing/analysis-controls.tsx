"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { marketplaces } from "@/lib/kdp/publishing-fields";
import type { AnalysisOperation } from "@/lib/kdp/publishing-pipeline";

export function AnalysisControls({ bookId, initialMarket, availability }: {
  bookId: string; initialMarket: string; availability: string;
}) {
  const [market, setMarket] = useState(initialMarket || "Amazon.it");
  const [consent, setConsent] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string[]>([]);
  const [error, setError] = useState("");
  const router = useRouter();
  async function analyze(operation: AnalysisOperation) {
    if (running || !consent || availability) return;
    setRunning(true); setError(""); setProgress([]);
    try {
      const response = await fetch(`/libri/${bookId}/kdp/analizza`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ marketplace: market, consent, operation }),
      });
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Analisi non disponibile.");
      }
      const read = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let run = "";
      while (true) {
        const chunk = await read.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.error) throw new Error(event.error);
          if (event.progress) setProgress(previous => [...previous, event.progress]);
          if (event.run) run = event.run;
        }
      }
      if (!run) throw new Error("Esito non confermato. Controlla lo storico prima di riprovare.");
      router.replace(`/libri/${bookId}/kdp?analisi=${encodeURIComponent(run)}`, { scroll: false });
      router.refresh();
    } catch (error) {
      setError((error as Error).message);
      router.refresh();
    } finally { setRunning(false); }
  }
  return <div className="publishing-stack">
    <label className="field"><span>Marketplace della ricerca</span><select disabled={running} value={market} onChange={event => setMarket(event.target.value)}>
      {marketplaces.map(value => <option key={value}>{value}</option>)}
    </select></label>
    <label className="publishing-check"><input type="checkbox" disabled={running || Boolean(availability)} checked={consent} onChange={event => setConsent(event.target.checked)} />
      Autorizzo l’invio del testo necessario alle API OpenAI per questa analisi. La ricerca web usa solo argomenti generici predefiniti e il marketplace.
    </label>
    {availability && <p className="form-note">{availability} Puoi compilare e approvare i metadati manualmente.</p>}
    <div className="card-actions">
      <button className="button" type="button" disabled={running || !consent || Boolean(availability)} onClick={() => analyze("full")}>{running ? "Analisi in corso…" : "Analizza libro e mercato"}</button>
      {([["market", "Aggiorna mercato"], ["keywords", "Rigenera keyword"], ["metadata", "Rigenera metadati"], ["pricing", "Rigenera prezzo"]] as const)
        .map(([operation, label]) => <button className="secondary-button" key={operation} type="button" disabled={running || !consent || Boolean(availability)} onClick={() => analyze(operation)}>{label}</button>)}
    </div>
    {progress.length > 0 && <ol className="publishing-progress" aria-live="polite">{progress.map((step, index) => <li key={index}>{step}</li>)}</ol>}
    {error && <p className="form-note form-note-error" role="alert">{error}</p>}
  </div>;
}

export function ConnectionTest({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  return <div className="publishing-stack">
    <button className="button" type="button" disabled={!enabled || pending} onClick={async () => {
      setPending(true); setMessage(""); setError(false);
      try {
        const response = await fetch("/impostazioni/openai/test", { method: "POST", headers: { "x-kdp-connection-test": "1" } });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Connessione non verificata.");
        setMessage("Connessione verificata. Richiesta registrata nel consumo stimato.");
      } catch (error) { setError(true); setMessage((error as Error).message); }
      finally { setPending(false); router.refresh(); }
    }}>{pending ? "Verifica in corso…" : "Test di connessione OpenAI"}</button>
    {message && <p role={error ? "alert" : "status"} className={error ? "form-note form-note-error" : "form-note form-note-success"}>{message}</p>}
  </div>;
}
