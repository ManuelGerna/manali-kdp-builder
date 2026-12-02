import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { editorialTestRuntime } from "../../../../scripts/editorial-test-runtime.mjs";
import { ariesFixture, attachMaps, fixtureId, fixtureBookId, fixtureUserId } from "../__fixtures__/editorial-fixture.ts";
import { bootstrapEditorialMaps } from "../editorial-hierarchy.ts";
import { literalParagraph, readEditorialSectionText } from "../editorial-text-v2.ts";

const load = editorialTestRuntime({ "server-only": {} });
const { manuscriptForAnalysis, splitManuscript, CHUNK_BYTES } = load("src/lib/kdp/publishing-manuscript.ts");
const { requestStructured, decodeResponse, readAIConfig, estimateMicros } = load("src/lib/kdp/publishing-openai.ts");
const { connectionSchema, groundMarket, groundProposal, manuscriptSchema, marketSchema, proposalSchema } = load("src/lib/kdp/publishing-ai-schema.ts");
const { reusableAnalysis, marketRequest } = load("src/lib/kdp/publishing-pipeline.ts");
const { validateMetadata, missingMetadata, sanitizeKdpDescription } = load("src/lib/kdp/publishing-fields.ts");
const { costOfPrint, calculatePaperback } = load("src/lib/kdp/publishing-pricing.ts");
const { publishingGaps, qualifyEdition, defaultMetadata } = load("src/lib/kdp/publishing-repository.ts");
const sample = ariesFixture();
const sections = attachMaps(sample.sections, bootstrapEditorialMaps(sample.sections, sample.blocks, sample.project));
const book = { id: fixtureBookId, title: "ARIETE", subtitle: null, author_name: "Manali", language: "it", status: "draft", archived_at: null };
const settings = { trim_size: "6x9", bleed: false, interior_type: "black_and_white", paper_type: "white" };
const snapshot = { book, settings, sections, blocks: sample.blocks, assets: [] };
const fixed = "2026-11-30T14:00:00.000Z";
const marketData = { limitation: "", competitors: [], signals: [] };
const insight = {
  niche: "astrology", subject: "Astrologia", secondary: ["Segni"], audience: "Lettori interessati allo zodiaco",
  needs: [], distinctions: [], benefits: [], intents: [], positioning: "Guida", risks: [],
};
const finalKeywords = ["guida ai segni", "astrologia pratica", "simboli zodiacali", "comprendere lo zodiaco",
  "diario astrologico", "tratti del segno", "riflessione personale"];
const proposal = { title: "ARIETE", subtitle: "Una guida al segno", description: "<p>Una guida al segno dell’Ariete.</p>", blurb: "",
  positioning: "Guida", audience: "Lettori interessati all’astrologia", categories: [{ path: "Libri > Astrologia", evidenceUrl: "https://invalid.example/path", rationale: "Pertinente" }],
  keywords: finalKeywords.map(phrase => ({ phrase, intent: "Informativo", relevance: "Alta", rationale: "Rispecchia il testo",
    evidenceUrl: "https://invalid.example/path", competition: "Non verificata", score: 70, limitations: "Qualitativo" })),
  finalKeywords, price: 9.99, priceRationale: "Stima per il formato", differentiation: [],
};

test("analisi integrale su fixture editoriale oltre 1.000 blocchi, contenuto V1/V2 e raggruppamento senza perdite", () => {
  const original = manuscriptForAnalysis(snapshot);
  assert(sample.blocks.length > 1000);
  assert(original.segments.length > 1000);
  const altered = structuredClone(snapshot);
  const section = altered.sections[1];
  const source = readEditorialSectionText(section, altered.blocks.filter(block => block.section_id === section.id));
  const group = source.opening.group;
  group.nodes.find(node => node.kind === "text").doc.content.push(literalParagraph("Testo V2 – più luce\r\ncon seconda riga.", null, "title"));
  section.settings.editorial_text_v2 = { version: 2, groups: { opening: group } };
  const merged = manuscriptForAnalysis(altered);
  assert(merged.segments.includes("Testo V2 – più luce\r\ncon seconda riga."));
  assert.notEqual(merged.hash, original.hash);
  assert.equal(merged.segments.length, original.segments.length + 1);
  const input = [...merged.segments, "é".repeat(CHUNK_BYTES)];
  const chunks = splitManuscript(input);
  assert(chunks.length > 1);
  assert(chunks.every(chunk => Buffer.byteLength(chunk) <= CHUNK_BYTES));
  assert.equal(chunks.join(""), input.join("\n\n"));
  assert.throws(() => splitManuscript(["x".repeat(9 * CHUNK_BYTES)]), /supera il limite/);
});

function provider(value, options = {}) {
  return { id: "resp_valid", status: "completed", usage: { input_tokens: 2500, output_tokens: 500, input_tokens_details: { cached_tokens: 500 } },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }], ...options };
}

test("Responses API usa schema strict, store false, modelli verificati e classifica rifiuti, quota e output incompleti", async () => {
  const cfg = { key: "test-secret", model: "gpt-5.4-mini", budget: 500_000 };
  const response = await requestStructured({ config: cfg, stage: "connection", data: "ok", instructions: "JSON", schema: connectionSchema, maxOutput: 100 }, async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(init.body);
    assert.equal(body.store, false);
    assert.equal(body.truncation, "disabled");
    assert.equal(body.text.format.strict, true);
    assert.equal(body.tools, undefined);
    assert(!init.body.includes("test-secret"));
    return Response.json(provider({ ok: "ok" }));
  });
  assert.deepEqual(response.value, { ok: "ok" });
  assert.equal(response.receipt.costMicros, estimateMicros(cfg.model, { input: 2500, cached: 500, output: 500, searches: 0 }));
  const decode = body => decodeResponse(body, "connection", fixed, cfg.model, connectionSchema);
  assert.throws(() => decode(provider({ ok: "ok" }, { status: "incomplete" })), error => error.code === "incomplete" && error.receipt.costMicros > 0);
  assert.throws(() => decode(provider({ invalid: true })), error => error.code === "invalid_output");
  assert.throws(() => decode(provider({}, { output: [{ type: "message", content: [{ type: "refusal" }] }] })), error => error.code === "refusal");
  await assert.rejects(requestStructured({ config: cfg, stage: "connection", data: "", instructions: "", schema: connectionSchema, maxOutput: 100 },
    async () => new Response(null, { status: 429 })), error => error.code === "rate_or_quota");
  await assert.rejects(requestStructured({ config: cfg, stage: "connection", data: "", instructions: "", schema: connectionSchema, maxOutput: 100 },
    async () => { throw new DOMException("timeout", "TimeoutError"); }), error => error.code === "timeout" && error.receipt.costMicros === null);
});

test("ricerca web riceve solo argomenti pubblici predefiniti e mantiene esclusivamente concorrenti con fonti", () => {
  const request = marketRequest(["astrology", "Nome Alice e manoscritto riservato"], "Amazon.it");
  assert.match(request.data, /zodiac signs/);
  assert(!request.data.includes("Alice"));
  const candidate = { subtitle: "", formats: "paperback", price: "12,90 EUR", rating: "", reviews: "", rank: "", category: "",
    evidence: "Il prezzo è visibile sulla scheda", title: "Un titolo", url: "https://www.amazon.it/example/dp/B012345678?tag=ignored" };
  assert.equal(groundMarket({ ...marketData, competitors: [candidate] }, [], "Amazon.it", fixed).competitors.length, 0);
  const evidence = [{ url: "https://amazon.it/dp/B012345678", title: "Scheda" }];
  assert.equal(groundMarket({ ...marketData, competitors: [candidate, candidate] }, evidence, "Amazon.it", fixed).competitors.length, 1);
  const grounded = groundProposal(proposal, []);
  assert.equal(grounded.keywords[0].evidenceUrl, "");
  assert.equal(grounded.keywords[0].competition, "");
  assert.equal(grounded.categories[0].evidenceUrl, "");
  assert.throws(() => groundProposal({ ...proposal, finalKeywords: ["non candidata"] }, []), /sette keyword/);
});

test("metadati e approvazioni manuali funzionano senza OpenAI e rispettano i limiti KDP", () => {
  assert.equal(readAIConfig({}).config, null);
  assert.equal(readAIConfig({ OPENAI_API_KEY: "fixture", SUPABASE_SERVICE_ROLE_KEY: "fixture" }).config.model, "gpt-5.4-mini");
  assert.equal(readAIConfig({ OPENAI_API_KEY: "fixture", SUPABASE_SERVICE_ROLE_KEY: "fixture", OPENAI_MODEL: "unknown" }).config, null);
  const draft = defaultMetadata(book);
  assert.equal(draft.values.title, "ARIETE");
  const metadata = validateMetadata({ values: { ...draft.values, description: '<p onclick="anything">Descrizione</p><script>elimina()</script>' }, approved: ["title", "description", "author"] });
  assert.equal(metadata.values.description, "<p>Descrizione</p>");
  assert.deepEqual(metadata.approved, ["title"]);
  assert(missingMetadata(metadata).includes("Approva Descrizione Amazon (testo o HTML KDP)"));
  assert.equal(sanitizeKdpDescription("<h1>Titolo</h1><h4 id='a'>Sottotitolo</h4><a href='x'>testo</a>"), "Titolo<h4>Sottotitolo</h4>testo");
  assert.throws(() => validateMetadata({ values: { title: "a".repeat(190), subtitle: "b".repeat(11) }, approved: [] }), /200/);
  assert.throws(() => validateMetadata({ values: { description: "x".repeat(4001) }, approved: [] }), /4000/);
  assert.throws(() => validateMetadata({ values: { keyword1: "astrologia", keyword2: "Astrologia" }, approved: [] }), /distinte/);
  assert.throws(() => validateMetadata({ values: { category4: "Non ammessa" }, approved: [] }), /non ammessi/);
  assert.throws(() => validateMetadata({ values: { description: "Acquista ora a 9 EUR" }, approved: [] }), /promozionali/);
  assert.throws(() => validateMetadata({ values: { isbn: "9781234567890" }, approved: [] }), /ISBN/);
  assert.equal(validateMetadata({ values: { isbn: "9780306406157", price: "9,99" }, approved: [] }).values.price, "9,99");
});

test("royalty Amazon.it alla soglia, costi fisici, IVA, pareggio e filtro colore standard", () => {
  assert.equal(costOfPrint("Amazon.it", settings, 56), 2.05);
  assert.equal(costOfPrint("Amazon.it", { ...settings, paper_type: "cream" }, 120), 2.19);
  assert.equal(costOfPrint("Amazon.it", { ...settings, trim_size: "8.5x11" }, 56), 2.48);
  assert.equal(costOfPrint("Amazon.it", { ...settings, interior_type: "standard_color" }, 70), null);
  assert.equal(costOfPrint("Amazon.it", { ...settings, interior_type: "standard_color" }, 72), 2.48);
  assert.equal(costOfPrint("Amazon.it", { ...settings, interior_type: "premium_color" }, 40), 2.85);
  assert.equal(costOfPrint("Amazon.it", { ...settings, interior_type: "premium_color" }, 42), 2.96);
  const below = calculatePaperback("Amazon.it", 2.05, 9.98);
  const above = calculatePaperback("Amazon.it", 2.05, 9.99, 100, 100, 25, 4);
  assert.deepEqual([below.share, below.royalty, above.share, above.royalty], [.5, 2.94, .6, 3.94]);
  assert.equal(above.gross, 10.39);
  assert.equal(above.monthly, 394);
  assert.equal(above.profit, 269);
  assert.equal(above.breakEven, 32);
  assert.equal(calculatePaperback("Amazon.it", 5.2, 9.99).minimum, 9.99);
  assert.equal(calculatePaperback("Amazon.it", 6.5, 9.99).minimum, 10.84);
});

test("il centro esclude file tecnici, obsoleti o con errori; cache incompleta scade prima", () => {
  assert(!qualifyEdition({ coverMode: "import", checks: [] }, false, "passed"));
  assert(!qualifyEdition({ coverMode: null, checks: [] }, true, "passed"));
  assert(!qualifyEdition({ coverMode: "compose", checks: [{ state: "failed" }] }, true, "warning"));
  assert(qualifyEdition({ coverMode: "compose", checks: [{ state: "warning" }] }, true, "warning"));
  assert(publishingGaps(defaultMetadata(book), 0, undefined).some(item => item.includes("pacchetto")));
  assert(reusableAnalysis({ result: proposal, market: null, started_at: fixed }, Date.parse(fixed) + 3600));
  assert(!reusableAnalysis({ result: proposal, market: null, started_at: fixed }, Date.parse(fixed) + 90_000_000));
  assert(reusableAnalysis({ result: proposal, market: { covered: true }, started_at: fixed }, Date.parse(fixed) + 90_000_000));
  const disabled = editorialTestRuntime({
    "server-only": {},
    "./publishing-openai": { PublishingAIError: load("src/lib/kdp/publishing-openai.ts").PublishingAIError, readAIConfig: () => readAIConfig({}) },
    "./publishing-repository": { aiService: () => null },
  })("src/lib/kdp/publishing-pipeline.ts");
  return assert.rejects(disabled.runPublishingAnalysis({ userId: fixtureUserId, book, snapshot, marketplace: "Amazon.it", operation: "full",
    pages: 56, progress() {} }), /Chiave OpenAI assente/);
});

test("pipeline con mock completa il libro e mercato senza fonti, riusa cache, limita chiamate e registra i costi", async () => {
  const rows = [];
  const service = {
    async rpc(name, payload) {
      assert.equal(name, "kdp_ai_reserve");
      assert(payload.p_reserved > 0 && payload.p_budget >= payload.p_reserved);
      const row = { id: fixtureId(rows.length + 10), book_id: book.id, cache_key: payload.p_key, status: "running",
        started_at: new Date().toISOString(), context: payload.p_context };
      rows.push(row);
      return { data: row.id };
    },
    from() {
      const predicates = [];
      let values;
      const query = {
        select: () => query, update: data => { values = data; return query; },
        eq: (key, value) => { predicates.push(row => row[key] === value); return query; },
        not: key => { predicates.push(row => row[key] != null); return query; },
        gte: (key, value) => { predicates.push(row => row[key] >= value); return query; },
        order: () => query, limit: () => query,
        maybeSingle: async () => ({ data: rows.findLast(row => predicates.every(test => test(row))) ?? null }),
        then: resolve => { for (const row of rows.filter(row => predicates.every(test => test(row)))) Object.assign(row, values); resolve({ error: null }); },
      };
      return query;
    },
  };
  const received = [];
  const mocked = editorialTestRuntime({
    "server-only": {},
    "./publishing-repository": { aiService: () => service, asJson: value => value },
    "./publishing-openai": {
      PROMPT_VERSION: "test", WEB_CALLS: 5,
      readAIConfig: () => ({ config: { key: "fake", model: "gpt-5.4-mini", budget: 5_000_000 } }),
      estimateMicros, PublishingAIError: load("src/lib/kdp/publishing-openai.ts").PublishingAIError,
      requestStructured: async input => {
        received.push(input);
        const value = input.stage === "manuscript" ? insight : input.stage === "market" ? marketData : proposal;
        const schema = input.stage === "manuscript" ? manuscriptSchema : input.stage === "market" ? marketSchema : proposalSchema;
        return decodeResponse(provider(value), input.stage, fixed, input.config.model, schema);
      },
    },
  });
  const { runPublishingAnalysis: run } = mocked("src/lib/kdp/publishing-pipeline.ts");
  const phases = [];
  const args = { userId: fixtureUserId, book, snapshot, marketplace: "Amazon.it", operation: "full", pages: 56, progress: phase => phases.push(phase) };
  const runId = await run(args);
  assert.equal(rows[0].status, "complete");
  assert(rows[0].spent_micros > 0);
  assert.equal(rows[0].market.covered, false);
  assert.equal(rows[0].result.finalKeywords.length, 7);
  assert(phases.some(phase => phase.includes("Consolidamento")));
  assert(received.some(item => item.stage === "manuscript" && item.data.includes("editorial-block-1114")));
  assert(!received.find(item => item.stage === "market").data.includes("editorial-block"));
  const count = received.length;
  assert.equal(await run(args), runId);
  assert.equal(received.length, count);
  await run({ ...args, operation: "metadata" });
  assert(received.slice(count).every(item => item.stage !== "manuscript"));
});

test("migrazioni locali applicano RLS, cronologia immutabile, conflitti e prenotazione globale atomica", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub',auth.uid()) $$;
      grant usage on schema auth to authenticated,anon,service_role;
      create schema storage; create table storage.objects(id uuid, bucket_id text, name text);
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;`);
    const dir = new URL("../../../../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(dir)).filter(file => file.endsWith(".sql")).sort()) {
      await db.exec((await readFile(new URL(name, dir), "utf8")).replace("create extension if not exists pgcrypto;", ""));
    }
    const other = fixtureId(3);
    const shared = fixtureId(66);
    await db.query("insert into auth.users values ($1),($2)", [fixtureUserId, other]);
    await db.query("insert into public.kdp_books(id,title,author_name,created_by,visibility) values ($1,'Privato','Manali',$3,'private'),($2,'Condiviso','Manali',$3,'public')",
      [book.id, shared, fixtureUserId]);
    async function as(role, actor = "") {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
      await db.exec("set role " + role);
    }
    await as("authenticated", fixtureUserId);
    const document = JSON.stringify({ values: { title: "Approvato manualmente" }, approved: ["title"] });
    await db.query("insert into public.kdp_publishing_metadata(book_id,document) values ($1,$3),($2,$3)", [book.id, shared, document]);
    await assert.rejects(db.query("update public.kdp_publishing_metadata set revision=4 where book_id=$1", [book.id]), /metadata_revision_conflict/);
    await as("authenticated", other);
    assert.equal((await db.query("select book_id from public.kdp_publishing_versions")).rows[0].book_id, shared);
    assert.equal((await db.query("update public.kdp_publishing_metadata set revision=2 where book_id=$1 returning revision", [shared])).rows[0].revision, 2);
    assert.equal((await db.query("update public.kdp_publishing_metadata set revision=2 where revision=1 and book_id=$1 returning revision", [shared])).rows.length, 0);
    const stamp = (await db.query("select updated_at from public.kdp_books where id=$1", [shared])).rows[0].updated_at;
    const identity = (id, time, revision, title) => db.query("select public.kdp_update_book_identity($1,$2,$3,$4,$5,$6) result", [id,time,revision,title,"Sottotitolo","Autore"]);
    await assert.rejects(identity(book.id, stamp, 1, "Vietato"), /identity_access_denied/);
    const receipt = (await identity(shared, stamp, 2, "Nuovo titolo")).rows[0].result;
    assert.equal(receipt.metadata_revision, 3);
    const head = (await db.query("select revision,document from public.kdp_publishing_metadata where book_id=$1", [shared])).rows[0];
    assert.equal(head.document.values.title, "Nuovo titolo");
    assert.deepEqual(head.document.approved, []);
    assert.equal((await db.query("select document from public.kdp_publishing_versions where book_id=$1 and revision=2", [shared])).rows[0].document.values.title, "Approvato manualmente");
    await assert.rejects(identity(shared, stamp, 2, "Modifica concorrente"), /identity_conflict/);
    assert.equal((await db.query("select title from public.kdp_books where id=$1", [shared])).rows[0].title, "Nuovo titolo");
    await assert.rejects(db.query("insert into public.kdp_publishing_versions(book_id,revision,document,created_at) values($1,9,'{}',now())", [shared]), /permission denied/);
    const reserve = (actor, id, micros, budget, context = {}) =>
      db.query("select public.kdp_ai_reserve($1,$2,'analysis','test',$3,$4,$5) id", [actor, id, micros, budget, JSON.stringify(context)]);
    await assert.rejects(reserve(other, shared, 100, 500), /permission denied/);
    await as("service_role");
    await assert.rejects(reserve(other, book.id, 100, 500), /book_not_available/);
    const [one, two] = await Promise.allSettled([reserve(fixtureUserId, book.id, 300, 500), reserve(fixtureUserId, book.id, 300, 500)]);
    assert.equal([one, two].filter(result => result.status === "fulfilled").length, 1);
    assert.match(String([one, two].find(result => result.status === "rejected").reason), /analysis_running/);
    await assert.rejects(reserve(other, shared, 300, 500), /monthly_budget/);
    await db.query("update public.kdp_ai_runs set status='complete', result='{}', spent_micros=50 where book_id=$1", [book.id]);
    await assert.rejects(reserve(fixtureUserId, book.id, 100, 500, { operation: "full" }), /analysis_cached/);
    await reserve(other, shared, 300, 500);
    await as("authenticated", other);
    assert.deepEqual((await db.query("select book_id from public.kdp_ai_runs")).rows, [{ book_id: shared }]);
    await assert.rejects(db.query("update public.kdp_ai_runs set spent_micros=0"), /permission denied/);
    await db.query("insert into public.kdp_publications(book_id,metadata_revision,marketplace,currency,submitted_on) values ($1,2,'Amazon.it','EUR',current_date)", [shared]);
    await assert.rejects(db.query("update public.kdp_publications set metadata_revision=1,revision=2 where book_id=$1", [shared]), /published_version_immutable/);
    assert.equal((await db.query("update public.kdp_publications set status='review',revision=2 where book_id=$1 returning status", [shared])).rows[0].status, "review");
    await as("anon");
    await assert.rejects(db.query("select * from public.kdp_publications"), /permission denied/);
  } finally { await db.close(); }
});
