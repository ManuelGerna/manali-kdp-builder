import "server-only";
import { checkStructured, sourceUrl, toStructuredSchema, type MarketSource } from "./publishing-ai-schema";

export const DEFAULT_AI_MODEL = "gpt-5.4-mini";
export const PROMPT_VERSION = "kdp-publishing-2026-11-v1";
const prices = {
  "gpt-5.4-mini": { input: .75, cached: .075, output: 4.5 },
  "gpt-6.1-terra": { input: .5, cached: .025, output: 2.5 },
} as const;
type Model = keyof typeof prices;
export const WEB_CALLS = 5;
export const WEB_USD_MICROS = 10_000;
export const RESPONSE_TIMEOUT_MS = 50_000;
export type AIConfig = { key: string; model: Model; budget: number };
export type CallUsage = { input: number; cached: number; output: number; searches: number };
export type CallReceipt = { stage: string; startedAt: string; status: string; usage: CallUsage | null; costMicros: number | null; responseId?: string };

export function readAIConfig(env: NodeJS.ProcessEnv = process.env) {
  const model = env.OPENAI_MODEL?.trim() || DEFAULT_AI_MODEL;
  const validModel = Object.hasOwn(prices, model);
  const dollars = env.KDP_AI_MONTHLY_BUDGET_USD ?? "5";
  const budget = /^\d{1,4}(?:\.\d{1,6})?$/.test(dollars) ? Math.round(Number(dollars) * 1_000_000) : 0;
  const key = env.OPENAI_API_KEY?.trim();
  const service = Boolean(env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const notice = !key ? "Chiave OpenAI assente." : !validModel ? "Il modello non è nell’elenco con tariffe verificate." :
    !budget ? "Budget mensile disattivato o non valido." : !service ? "Autorizzazione server Supabase assente." : "";
  const config: AIConfig | null = key && validModel && budget && service ? { key, model: model as Model, budget } : null;
  return { model, budget, config, notice };
}

export function estimateMicros(model: Model, usage: CallUsage) {
  const rate = prices[model];
  // One USD per million tokens equals one micro-dollar per token.
  const long = model === "gpt-6.1-terra" && usage.input > 272_000;
  return Math.ceil(((usage.input - usage.cached) * rate.input + usage.cached * rate.cached) * (long ? 2 : 1) +
    usage.output * rate.output * (long ? 1.5 : 1) + usage.searches * WEB_USD_MICROS);
}

export class PublishingAIError extends Error {
  constructor(readonly code: string, message: string, readonly receipt?: CallReceipt) { super(message); }
}

type ResponseShape = {
  id?: string;
  status?: string;
  output?: {
    type?: string; status?: string;
    action?: { sources?: { url?: string; title?: string }[] };
    content?: { type?: string; text?: string; annotations?: { type?: string; url?: string; title?: string }[] }[];
  }[];
  usage?: { input_tokens: number; output_tokens: number; input_tokens_details?: { cached_tokens?: number } };
};

export function decodeResponse(body: ResponseShape, stage: string, startedAt: string, model: Model, schema: Parameters<typeof checkStructured>[0]) {
  const output = Array.isArray(body?.output) ? body.output : [];
  const searches = output.filter(item => item?.type === "web_search_call").length;
  const input = body?.usage?.input_tokens;
  const outputTokens = body?.usage?.output_tokens;
  const cached = body?.usage?.input_tokens_details?.cached_tokens ?? 0;
  const usage = typeof input === "number" && typeof outputTokens === "number" &&
    [input, cached, outputTokens].every(value => Number.isSafeInteger(value) && value >= 0) && cached <= input
    ? { input, cached, output: outputTokens, searches } : null;
  const receipt: CallReceipt = { stage, startedAt, status: "complete", usage, costMicros: usage ? estimateMicros(model, usage) : null,
    responseId: typeof body?.id === "string" && /^resp_[a-zA-Z0-9]+$/.test(body.id) ? body.id : undefined };
  const invalid = (code: string, message: string): never => {
    throw new PublishingAIError(code, message, { ...receipt, status: code });
  };
  if (body?.status !== "completed") return invalid("incomplete", "OpenAI ha restituito una risposta incompleta.");
  const content = output.filter(item => item?.type === "message").flatMap(item => Array.isArray(item.content) ? item.content : []);
  if (content.some(item => item?.type === "refusal")) return invalid("refusal", "OpenAI non ha potuto completare la richiesta.");
  const strings = content.filter(item => item?.type === "output_text" && typeof item.text === "string");
  const text = strings.map(item => item.text).join("");
  if (!text || text.length > 100_000) return invalid("invalid_output", "Output strutturato vuoto o troppo grande.");
  let value: unknown;
  try { value = JSON.parse(text); checkStructured(schema, value); }
  catch { return invalid("invalid_output", "La risposta OpenAI non rispetta lo schema previsto."); }
  const sources = new Map<string, MarketSource>();
  const found = [
    ...output.filter(item => item?.type === "web_search_call" && item.status === "completed")
      .flatMap(item => Array.isArray(item.action?.sources) ? item.action.sources : []),
    ...strings.flatMap(item => Array.isArray(item.annotations) ? item.annotations.filter(value => value?.type === "url_citation") : []),
  ];
  for (const item of found) {
    const url = sourceUrl(item?.url);
    if (url && !sources.has(url) && sources.size < 250) {
      sources.set(url, { url, title: typeof item.title === "string" ? item.title.slice(0, 250) : "" });
    }
  }
  return { value, sources: [...sources.values()], receipt };
}

export async function requestStructured(args: {
  config: AIConfig; stage: string; instructions: string; data: string;
  schema: Parameters<typeof checkStructured>[0]; maxOutput: number; domains?: string[]; timeout?: number;
}, fetcher: typeof fetch = fetch) {
  const { config, stage, instructions, data, schema, maxOutput, domains } = args;
  const startedAt = new Date().toISOString();
  try {
    const signal = AbortSignal.timeout(Math.max(1, Math.min(RESPONSE_TIMEOUT_MS, args.timeout ?? RESPONSE_TIMEOUT_MS)));
    const response = await fetcher("https://api.openai.com/v1/responses", {
      method: "POST", cache: "no-store", signal,
      headers: { authorization: `Bearer ${config.key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model, store: false, truncation: "disabled",
        instructions, input: data, max_output_tokens: maxOutput, reasoning: { effort: "low" },
        text: { format: { type: "json_schema", name: stage, strict: true, schema: toStructuredSchema(schema) } },
        ...(domains ? { tools: [{ type: "web_search", search_context_size: "low", filters: { allowed_domains: domains } }],
          tool_choice: "required", max_tool_calls: WEB_CALLS, include: ["web_search_call.action.sources"] } : {}),
      }),
    });
    if (!response.ok) {
      const code = response.status === 429 ? "rate_or_quota" : response.status === 401 || response.status === 403 ? "authentication" : `http_${response.status}`;
      const message = code === "rate_or_quota" ? "OpenAI ha segnalato un limite di frequenza o quota/crediti insufficienti." :
        code === "authentication" ? "OpenAI ha rifiutato le credenziali o l’accesso al modello." : `OpenAI ha risposto con HTTP ${response.status}.`;
      // A rejected client request normally has no model usage. A 5xx is uncertain.
      throw new PublishingAIError(code, message, { stage, startedAt, status: code, usage: null,
        costMicros: response.status < 500 && response.status !== 408 ? 0 : null });
    }
    return decodeResponse(await response.json(), stage, startedAt, config.model, schema);
  } catch (error) {
    if (error instanceof PublishingAIError) throw error;
    const timeout = error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name);
    const code = timeout ? "timeout" : "transport";
    throw new PublishingAIError(code, timeout ? "Tempo limite OpenAI superato." : "Connessione OpenAI interrotta o risposta illeggibile.",
      { stage, startedAt, status: code, usage: null, costMicros: null });
  }
}
