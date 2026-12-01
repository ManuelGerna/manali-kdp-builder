import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { ConnectionTest } from "@/components/publishing/analysis-controls";
import { publishingDate } from "@/components/publishing/publishing-workspace";
import { aiService, publishingSession } from "@/lib/kdp/publishing-repository";
import { readAIConfig, type CallReceipt } from "@/lib/kdp/publishing-openai";

const dollars = (micros: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(micros / 1_000_000);

export default async function OpenAISettingsPage() {
  const { client, user } = await publishingSession();
  if (!user) redirect("/login");
  const config = readAIConfig();
  const service = aiService();
  const [month, history] = await Promise.all([
    service ? service.rpc("kdp_ai_month") : Promise.resolve({ data: null, error: null }),
    client.from("kdp_ai_runs").select("id,kind,status,calls,error_code,started_at,spent_micros,lease_until")
      .order("started_at", { ascending: false }).limit(50),
  ]);
  const usage = month.data as { spent: number; reserved: number; analyses: number } | null;
  return <AppShell title="Configurazione OpenAI" eyebrow="Sistema" description="Connessione, budget applicativo e registro delle richieste del centro pubblicazione."
    actions={<Link href="/impostazioni" className="secondary-button">Impostazioni</Link>}>
    <div className="publishing-stack">
      <Card title="Connessione e consumo">
        <p><strong>{config.config ? "Configurata · verifica con un test esplicito" : config.notice}</strong> · {config.model}</p>
        <dl className="publishing-economics">
          <div><dt>Budget mensile interno</dt><dd>{dollars(config.budget)}</dd></div>
          <div><dt>Consumo stimato del mese</dt><dd>{usage ? dollars(usage.spent) : "Non disponibile"}</dd></div>
          <div><dt>Prenotazioni e consumi senza riscontro</dt><dd>{usage ? dollars(usage.reserved) : "Non disponibile"}</dd></div>
          <div><dt>Analisi completate nel mese</dt><dd>{usage ? usage.analyses : "Non disponibile"}</dd></div>
        </dl>
        <p className="page-copy">Il budget in USD si configura sul server. Il conteggio interno stima l’uso di KDP Builder e include le prenotazioni delle analisi in corso. Fatture e saldo crediti si consultano nel proprio account OpenAI.</p>
        <p><a href="https://platform.openai.com/usage" target="_blank" rel="noreferrer">Utilizzo e fatturazione OpenAI</a> · <a href="https://developers.openai.com/api/docs/guides/chatgpt-api-credits" target="_blank" rel="noreferrer">Crediti ChatGPT idonei</a></p>
        <p className="page-copy">Il test avvia una richiesta minima senza contenuti editoriali e la registra a budget.</p>
        <ConnectionTest enabled={Boolean(config.config && service && !month.error)} />
      </Card>
      <Card title="Cronologia chiamate ed errori">
        {history.error ? <p role="alert">Cronologia non disponibile. Verifica la migrazione del TASK 03.</p> :
          history.data.length ? history.data.map(run => {
            const calls = (run.calls ?? []) as unknown as CallReceipt[];
            return <details key={run.id}><summary>{publishingDate(run.started_at)} · {run.kind === "connection" ? "Test connessione" : "Analisi"}
              {" · "}{run.status === "complete" ? "Completata" : run.status === "failed" ? "Fallita" : Date.parse(run.lease_until) > Date.now() ? "In corso" : "Interrotta"}
              {run.spent_micros === null ? " · costo da riconciliare" : ` · ${dollars(run.spent_micros)}`}</summary>
              {run.error_code && <p>Errore · {run.error_code}</p>}
              {calls.length ? <ul>{calls.map((call, index) => <li key={index}>{publishingDate(call.startedAt)} · {call.stage} · {call.status}
                {call.usage && ` · ${call.usage.input} token input, ${call.usage.cached} da cache, ${call.usage.output} output, ${call.usage.searches} tool web`}
                {call.costMicros !== null && ` · ${dollars(call.costMicros)}`}</li>)}</ul> : <p>Nessuna chiamata confermata.</p>}
            </details>;
          }) : <p>Nessuna chiamata registrata per i libri accessibili.</p>}
      </Card>
    </div>
  </AppShell>;
}
