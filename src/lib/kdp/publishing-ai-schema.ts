import { amazonUrl, sanitizeKdpDescription, validateMetadata, keywordKeys, categoryKeys } from "./publishing-fields";

type Schema = { type: "string"; enum?: readonly string[]; limit: number }
  | { type: "number"; min: number; max: number }
  | { type: "array"; items: Schema; count: number }
  | { type: "object"; properties: Record<string, Schema> };
const str = (limit = 350, values?: readonly string[]): Schema => ({ type: "string", limit, enum: values });
const num = (min: number, max: number): Schema => ({ type: "number", min, max });
const list = (items: Schema, count: number): Schema => ({ type: "array", items, count });
const obj = (properties: Record<string, Schema>): Schema => ({ type: "object", properties });

// The web tool sees only these generic, predefined topics, never model-generated text from a manuscript.
export const niches = {
  astrology: "astrology, zodiac signs and individual horoscope book guides",
  crystals: "crystal guides and journals",
  spirituality: "spirituality, symbolism and self-reflection books",
  journaling: "guided journaling and self-reflection workbooks",
  wellness: "general wellness and habits books",
  fiction: "fiction and short story books",
  education: "educational and practical learning workbooks",
  hobbies: "hobbies, crafts and practical guides",
  business: "business and personal productivity books",
  other: "",
} as const;
type Niche = keyof typeof niches;
export const manuscriptSchema = obj({
  niche: str(30, Object.keys(niches)), subject: str(), secondary: list(str(), 12), audience: str(),
  needs: list(str(), 12), distinctions: list(str(), 12), benefits: list(str(), 12),
  intents: list(str(), 12), positioning: str(600), risks: list(str(), 12),
});
export const marketSchema = obj({
  limitation: str(550),
  competitors: list(obj({
    title: str(250), subtitle: str(250), url: str(1000), formats: str(160), price: str(100),
    rating: str(100), reviews: str(100), rank: str(180), category: str(230), evidence: str(400),
  }), 10),
  signals: list(obj({ observation: str(450), url: str(1000) }), 8),
});
export const proposalSchema = obj({
  title: str(200), subtitle: str(200), description: str(4000), blurb: str(1800), positioning: str(600), audience: str(200),
  keywords: list(obj({ phrase: str(50), intent: str(), relevance: str(), rationale: str(), evidenceUrl: str(1000),
    competition: str(), score: num(0, 100), limitations: str() }), 20),
  finalKeywords: list(str(50), 7),
  categories: list(obj({ path: str(200), evidenceUrl: str(1000), rationale: str() }), 3),
  price: num(0, 999), priceRationale: str(800), differentiation: list(str(), 10),
});
export const connectionSchema = obj({ ok: str(8, ["ok"]) });

export type ManuscriptInsight = {
  niche: Niche; subject: string; secondary: string[]; audience: string; needs: string[];
  distinctions: string[]; benefits: string[]; intents: string[]; positioning: string; risks: string[];
};
export type MarketSource = { url: string; title: string };
export type MarketReport = {
  limitation: string; sources: MarketSource[]; observedAt: string; marketplace: string; covered: boolean;
  competitors: { title: string; subtitle: string; url: string; formats: string; price: string; rating: string; reviews: string; rank: string; category: string; evidence: string }[];
  signals: { observation: string; url: string }[];
};
export type Proposal = {
  title: string; subtitle: string; description: string; blurb: string; positioning: string; audience: string;
  keywords: { phrase: string; intent: string; relevance: string; rationale: string; evidenceUrl: string; competition: string; score: number; limitations: string }[];
  finalKeywords: string[]; categories: { path: string; evidenceUrl: string; rationale: string }[];
  price: number; priceRationale: string; differentiation: string[];
};

export function toStructuredSchema(schema: Schema): Record<string, unknown> {
  // Deliberately use the common strict subset. Length and cross-field validation run on our server.
  if (schema.type === "object") return { type: "object", required: Object.keys(schema.properties), additionalProperties: false,
    properties: Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, toStructuredSchema(value)])) };
  if (schema.type === "array") return { type: "array", items: toStructuredSchema(schema.items) };
  if (schema.type === "string" && schema.enum) return { type: "string", enum: schema.enum };
  return { type: schema.type };
}

export function checkStructured(schema: Schema, value: unknown, key = "risposta"): void {
  const fail = () => { throw new Error(`Structured Output non valido (${key}).`); };
  switch (schema.type) {
    case "string":
      if (typeof value !== "string" || value.length > schema.limit || (schema.enum && !schema.enum.includes(value))) fail();
      break;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value) || value < schema.min || value > schema.max) fail();
      break;
    case "array":
      if (!Array.isArray(value) || value.length > schema.count) return fail();
      value.forEach(item => checkStructured(schema.items, item, key));
      break;
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return fail();
      const record = value as Record<string, unknown>;
      if (Object.keys(record).length !== Object.keys(schema.properties).length) return fail();
      for (const [name, sub] of Object.entries(schema.properties)) checkStructured(sub, record[name], name);
      break;
    }
  }
}

export function sourceUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 1000) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.includes(".")) return "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) if (/^(utm_.+|ref|tag|linkCode|sr)$/i.test(key)) url.searchParams.delete(key);
    if (amazonUrl(url.href)) {
      const item = url.pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/i);
      if (item) return `https://${url.hostname.replace(/^www\./, "")}/dp/${item[1].toUpperCase()}`;
    }
    return url.href;
  } catch {
    return "";
  }
}

export function groundMarket(raw: unknown, sources: MarketSource[], marketplace: string, date: string): MarketReport {
  checkStructured(marketSchema, raw);
  const result = raw as Pick<MarketReport, "limitation" | "competitors" | "signals">;
  const evidence = new Set(sources.map(source => source.url));
  const seen = new Set<string>();
  const competitors = result.competitors.flatMap(item => {
    const url = sourceUrl(item.url);
    if (!evidence.has(url) || !url.startsWith(`https://${marketplace.toLowerCase()}/dp/`) || seen.has(url) || !item.title.trim() || !item.evidence.trim()) return [];
    seen.add(url);
    return [{ ...item, url }];
  });
  const signals = result.signals.map(item => ({ ...item, url: sourceUrl(item.url) })).filter(item => evidence.has(item.url));
  const limitation = !sources.length ? "Il provider non ha restituito fonti consultabili." :
    !competitors.length ? "Nessuna scheda prodotto del marketplace è stata corroborata da una fonte." :
    competitors.length < 10 ? "Copertura parziale. Le schede o i dati non verificabili sono omessi." : "";
  return { limitation: [limitation, result.limitation].filter(Boolean).join(" "), competitors, signals, sources,
    covered: competitors.length > 0, observedAt: date, marketplace };
}

export function groundProposal(raw: unknown, sources: MarketSource[]): Proposal {
  checkStructured(proposalSchema, raw);
  const result = raw as Proposal;
  const evidence = new Set(sources.map(source => source.url));
  const keywords = result.keywords.map(item => {
    const url = sourceUrl(item.evidenceUrl);
    return { ...item, evidenceUrl: evidence.has(url) ? url : "", competition: evidence.has(url) ? item.competition : "" };
  });
  const categories = result.categories.map(item => {
    const url = sourceUrl(item.evidenceUrl);
    return { ...item, evidenceUrl: evidence.has(url) ? url : "" };
  });
  if (result.finalKeywords.length !== 7 || result.finalKeywords.some(key => !keywords.some(option => option.phrase === key))) {
    throw new Error("La proposta non contiene sette keyword distinte e motivate.");
  }
  for (const { phrase } of keywords) {
    if (!phrase.trim()) throw new Error("Keyword candidata vuota.");
    validateMetadata({ values: { keyword1: phrase }, approved: [] });
  }
  const description = sanitizeKdpDescription(result.description);
  if (!result.title.trim() || !description.replace(/<[^>]*>/g, "").trim()) throw new Error("Proposta editoriale incompleta.");
  const price = Math.round(result.price * 100) / 100;
  validateMetadata({ approved: [], values: {
    title: result.title, subtitle: result.subtitle, description, blurb: result.blurb, positioning: result.positioning,
    audience: result.audience, price: price > 0 ? price.toFixed(2) : "",
    ...Object.fromEntries(keywordKeys.map((key, i) => [key, result.finalKeywords[i] ?? ""])),
    ...Object.fromEntries(categoryKeys.map((key, i) => [key, categories[i]?.path ?? ""])),
  } });
  return { ...result, price, description, keywords, categories };
}
