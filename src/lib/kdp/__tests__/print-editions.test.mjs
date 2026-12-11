import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { before, after, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { unzipSync } from "fflate";
import { editorialTestRuntime } from "../../../../scripts/editorial-test-runtime.mjs";
import { ariesFixture, attachMaps, fixtureId, fixtureBookId, fixtureUserId } from "../__fixtures__/editorial-fixture.ts";
import { bootstrapEditorialMaps } from "../editorial-hierarchy.ts";
import { literalParagraph, readEditorialSectionText, paragraphLiteralText } from "../editorial-text-v2.ts";

const load = editorialTestRuntime();
const { generatePrintInterior, mirroredLeft } = load("src/lib/kdp/print-interior.ts");
const { generatePrintCover, validateCoverDimensions } = load("src/lib/kdp/print-cover.ts");
const { buildPrintSource } = load("src/lib/kdp/print-source.ts");
const { coverGeometry, gutterMinimum, physicalPageCount, printSpecs } = load("src/lib/kdp/print-specs.ts");
const { snapshotVersion, coverCopyVersion, hashFile, isCurrentEdition, PRINT_ENGINE_VERSION, savePrintEdition } = load("src/lib/kdp/print-editions.ts");

const updatedAt = "2026-01-01T00:00:00.000Z";
const openingLine = "Più luce, l’acqua e le parole “vicine” — sì.";
const fixture = ariesFixture();
const maps = bootstrapEditorialMaps(fixture.sections, fixture.blocks, fixture.project);
const sections = attachMaps(fixture.sections, maps);
sections[0].body = "Prologo conservato in V1.";
const chapter = sections.find(section => section.section_type === "chapter");
const baseBlock = fixture.blocks.find(block => block.section_id === chapter.id);
const assetId = fixtureId(88000);
const imageBlock = { ...baseBlock, id: fixtureId(88001), block_type: "image", sort_order: -2, title: null, body: null,
  asset_id: assetId, editor_notes: JSON.stringify({ size: "medium", align: "right" }) };
const hiddenBlock = { ...baseBlock, id: fixtureId(88002), print_visibility: "hidden", sort_order: -1, title: null, body: "INVISIBILE-NEL-PDF" };
const prompt = { ...baseBlock, id: fixtureId(88003), block_type: "image_prompt", sort_order: -1, body: "PROMPT-DA-ESCLUDERE" };
const blocks = [...fixture.blocks, imageBlock, hiddenBlock, prompt];
const snapshot = {
  book: { id: fixtureBookId, title: "ARIETE • prova editoriale", subtitle: "Fixture strutturale", author_name: "Manali Corporate", language: "it", status: "draft" },
  settings: {
    trim_size: "6x9", bleed: false, interior_type: "black_and_white", paper_type: "white",
    body_font: "Lora", heading_font: "Cormorant Garamond", body_font_size: 11, line_height: 1.35,
    margin_top: 0.75, margin_bottom: 0.75, margin_inner: 0.83, margin_outer: 0.62,
    page_numbering: true, header_enabled: true, footer_enabled: true, updated_at: updatedAt,
  },
  sections, blocks, assets: [{ id: assetId, file_path: "fixture/art.png", status: "uploaded", title: "Illustrazione di prova" }],
};
const read = readEditorialSectionText(chapter, blocks.filter(block => block.section_id === chapter.id));
const group = read.opening.group;
group.nodes.find(node => node.kind === "text" && node.doc.content.length).doc.content.unshift(
  literalParagraph(openingLine + "\r\nSeconda riga.", null, "title"),
  literalParagraph("⸻"),
  literalParagraph("🔴 Rosso · 🟠 Arancione · 🟤 Marrone"),
);
chapter.settings.editorial_text_v2 = { version: 2, groups: { opening: group } };
let raster;
let interior;
let cover;
let extraction;

before(async () => {
  raster = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600">
    <rect width="900" height="600" fill="#352341"/><circle cx="450" cy="300" r="192" fill="#ae8baf"/>
    <path d="M180 460 377 192 510 368 609 227 760 460Z" fill="#ede4d4"/></svg>`)).png().toBuffer();
});
const loadImage = async () => ({ bytes: raster, hash: hashFile(raster) });

test("canonical mixed V1/V2 source preserves breaks and bold, hides prompts and keeps editorial image order", () => {
  const original = snapshotVersion(snapshot);
  const source = buildPrintSource(snapshot);
  const text = source.items.filter(item => item.kind === "text" || item.kind === "label");
  assert.equal(text.filter(item => paragraphLiteralText({ content: item.content }).includes(openingLine)).length, 1);
  const edited = text.find(item => item.content[0]?.text === openingLine);
  assert.equal(edited.content[1].attrs.ending, "\r\n");
  assert.equal(edited.content[0].marks[0].type, "bold");
  assert.equal(text.filter(item => item.content[0]?.text === "Prologo conservato in V1.").length, 1);
  assert(source.items.some(item => item.kind === "separator"));
  assert(!JSON.stringify(source).includes("INVISIBILE-NEL-PDF"));
  assert(!JSON.stringify(source).includes("PROMPT-DA-ESCLUDERE"));
  const image = source.items.find(item => item.id === imageBlock.id);
  assert.deepEqual([image.fraction, image.align], [0.7, "right"]);
  assert(source.items.indexOf(image) < source.items.indexOf(edited));
  assert.equal(snapshotVersion(snapshot), original);
  const untouched = { ...snapshot, sections: fixture.sections, blocks: fixture.blocks, importProject: fixture.project };
  const restored = buildPrintSource(untouched);
  assert.equal(restored.items.filter(item => item.kind === "heading" && item.level === 2).length, 53);
  assert.equal(fixture.sections[0].settings.editorial_builder_v1, undefined);
});

test("interior PDF writes embedded fonts, real image, valid page boxes, and a converged multipage index", async () => {
  interior = await generatePrintInterior(snapshot, loadImage);
  const pdf = await PDFDocument.load(interior.bytes);
  assert.equal(pdf.getPageCount(), interior.count);
  assert.equal(pdf.getTitle(), `${snapshot.book.title} · ${snapshot.book.subtitle}`);
  assert.equal(pdf.getAuthor(), snapshot.book.author_name);
  assert.equal(interior.count % 2, 0);
  assert.deepEqual(pdf.getPage(0).getSize(), { width: 432, height: 648 });
  assert(interior.manuscriptStart >= 4);
  assert.equal(interior.manuscriptStart % 2, 1);
  assert(interior.toc.length > 50);
  assert(interior.toc.every(item => Number(item.label) === item.physical - interior.manuscriptStart + 1));
  assert.equal(mirroredLeft(1, 60, 45), 60);
  assert.equal(mirroredLeft(2, 60, 45), 45);
  const dicts = pdf.context.enumerateIndirectObjects().filter(([, value]) => value instanceof PDFDict).map(([, value]) => value);
  const descriptors = dicts.filter(value => value.has(PDFName.of("FontFile2")) || value.has(PDFName.of("FontFile3")));
  assert(descriptors.some(value => String(value.get(PDFName.of("FontName"))).includes("Lora")));
  assert(descriptors.some(value => String(value.get(PDFName.of("FontName"))).includes("Cormorant")));
  assert(pdf.context.enumerateIndirectObjects().some(([, value]) => value instanceof PDFRawStream &&
    String(value.dict.get(PDFName.of("Subtype"))) === "/Image"));
  assert.equal(interior.imageHashes[assetId], hashFile(raster));
  assert(interior.checks.some(check => check.name === "Risoluzione immagine" && check.detail.includes("282 DPI")));
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loading = getDocument({ data: Uint8Array.from(interior.bytes), isEvalSupported: false, useSystemFonts: false });
  try {
    const document = await loading.promise;
    extraction = [];
    for (let n = interior.manuscriptStart; n <= document.numPages; n++) {
      const page = await document.getPage(n);
      extraction.push((await page.getTextContent()).items.map(item => item.str ?? "").join(""));
    }
    assert.equal(extraction.join("").split(openingLine).length - 1, 1);
    assert(!extraction.join("").includes("INVISIBILE-NEL-PDF"));
    assert(extraction.join("").includes("Prologo conservato in V1."));
  } finally {
    await loading.destroy();
  }
});

test("the automatic title is centered and every enabled index entry resolves to the printed heading", async () => {
  const sample = structuredClone(snapshot);
  const introduction = sample.sections.find(section => section.section_type === "introduction");
  assert(introduction);
  introduction.include_in_toc = true;
  const headings = new Map(buildPrintSource(sample).items
    .filter(item => item.kind === "heading")
    .map(item => [item.id, item.text]));
  const edition = await generatePrintInterior(sample, loadImage);
  assert(edition.toc.some(item => item.id === introduction.id));
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: Uint8Array.from(edition.bytes), useSystemFonts: false, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const first = (await (await pdf.getPage(1)).getTextContent()).items;
    const title = first.find(item => "str" in item && item.str.includes("ARIETE"));
    assert(title && title.transform[4] > 72 && title.transform[5] < 480, "title positioned in the central area of the page");
    const printedLabels = [];
    for (let physical = 2; physical < edition.manuscriptStart; physical++) {
      const page = await pdf.getPage(physical);
      const rightColumn = page.getViewport({ scale: 1 }).width * 0.75;
      const content = await page.getTextContent();
      printedLabels.push(...content.items
        .filter(item => "str" in item && item.transform[4] > rightColumn && /^\d+$/.test(item.str))
        .map(item => item.str));
    }
    assert.deepEqual(printedLabels, edition.toc.map(entry => entry.label));
    const normalize = text => text.replace(/\s+/gu, "");
    const pageText = new Map();
    for (const entry of edition.toc) {
      if (!pageText.has(entry.physical)) {
        const page = await pdf.getPage(entry.physical);
        pageText.set(entry.physical, normalize((await page.getTextContent()).items.map(item => item.str ?? "").join("")));
      }
      assert(pageText.get(entry.physical).includes(normalize(headings.get(entry.id))), `heading on physical page ${entry.physical}`);
      assert.equal(Number(entry.label), entry.physical - edition.manuscriptStart + 1);
    }
    if (process.env.KDP_RELEASE_B_PDF === "1") {
      const dir = join(process.cwd(), "output", "pdf");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "release-b-prova-editoriale.pdf"), edition.bytes);
    }
  } finally { await task.destroy(); }
});

test("editorial preliminaries and recto chapters print from one snapshot, while cover-only copy leaves the interior current", async () => {
  const sample = structuredClone(snapshot);
  sample.book.editorial_print = { hidden:["subtitle"], symbol:assetId, copyright:"Testo dimostrativo copyright",
    dedication:"Dedica tecnica", chaptersOnNewPage:true, recto:true };
  sample.editorial = { fields:{ volume:"2",brand:"Marchio dimostrativo",publicationYear:"2026",edition:"1" },
    seriesName:"Collana di prova",seriesLogo:`data:image/png;base64,${raster.toString("base64")}`,approvedBlurb:"Prima quarta" };
  const edition = await generatePrintInterior(sample,loadImage);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({data:Uint8Array.from(edition.bytes),useSystemFonts:false,isEvalSupported:false});
  try {
    const pdf = await task.promise;
    const text = async physical => (await (await pdf.getPage(physical)).getTextContent()).items.map(item => item.str ?? "").join(" ").replace(/\s+/gu," ").trim();
    const titlePage = await text(1);
    for (const fragment of ["Collana di prova","Volume 2","Marchio dimostrativo","2026"]) assert(titlePage.includes(fragment),titlePage);
    assert(!titlePage.includes(sample.book.subtitle));
    assert((await text(2)).includes("Testo dimostrativo copyright"));
    assert((await text(3)).includes("Dedica tecnica"));
    const chapterIds = new Set(sample.sections.filter(section=>section.section_type==="chapter" && section.include_in_toc).map(section=>section.id));
    assert(edition.toc.filter(entry=>chapterIds.has(entry.id)).every(entry=>entry.physical%2===1));
  } finally { await task.destroy(); }
  const changed = structuredClone(sample);
  changed.editorial.approvedBlurb = "Quarta aggiornata";
  assert.equal(snapshotVersion(changed),snapshotVersion(sample));
  assert.notEqual(coverCopyVersion(changed),coverCopyVersion(sample));
  changed.editorial.fields.brand = "Marchio aggiornato";
  assert.notEqual(snapshotVersion(changed),snapshotVersion(sample));
});

test("presets reflow actual content, newer snapshot invalidates edition, unsupported glyphs and missing images block", async () => {
  const version = snapshotVersion(snapshot);
  const report = { snapshot: version, engine: PRINT_ENGINE_VERSION };
  const changed = structuredClone(snapshot);
  changed.sections[0].body = "Testo aggiunto alla revisione. ".repeat(2800);
  assert(isCurrentEdition(report, version));
  assert(!isCurrentEdition(report, snapshotVersion(changed)));
  changed.settings.print_options = { preset: "ornamental", ornaments: true, tocLevel: 2 };
  const longer = await generatePrintInterior(changed, loadImage);
  assert(longer.count > interior.count);
  assert(longer.toc.at(-1).physical > interior.toc.at(-1).physical);
  const essential = structuredClone(snapshot);
  essential.settings.print_options = { preset: "essential", ornaments: false, tocLevel: 1 };
  assert((await generatePrintInterior(essential, loadImage)).toc.length < interior.toc.length);
  await assert.rejects(generatePrintInterior({ ...snapshot, assets: [] }, loadImage), /Immagine stampabile mancante/);
  changed.sections[0].body = "Carattere di prova 🐑";
  await assert.rejects(generatePrintInterior(changed, loadImage), /U\+1F411/);
});

test("illustrated openings, title whitespace and section starts are reflected in the actual PDF and index", async () => {
  const sample = structuredClone(snapshot);
  const intro = sample.sections[0];
  const nextChapter = sample.sections.filter(section => section.section_type === "chapter")[1];
  const special = sample.sections.find(section => section.section_type === "chapter_text");
  const keepId = fixtureId(88023);
  intro.include_in_toc = true;
  intro.title = "Introduzione di prova";
  intro.subtitle = " \t ";
  intro.body = "Il testo comincia qui.";
  intro.settings.print_layout = { pageStart: "recto" };
  nextChapter.title = " \t2.\t   Un capitolo dal titolo abbastanza lungo da essere composto su più righe nel PDF ";
  nextChapter.subtitle = "Un sottotitolo effettivo";
  special.settings.print_layout = { pageStart: "recto", illustratedOpening: true };
  sample.blocks.push({ ...imageBlock, id: fixtureId(88022), section_id: intro.id,
    editor_notes: JSON.stringify({ size:"medium",align:"center",placement:{scope:"group",subsection_id:null,edge:"before"} }) });
  sample.sections.push({ ...special, id: keepId, sort_order: 999, title: null, subtitle: null, include_in_toc: false,
    settings: { print_layout: { pageStart: "new" } }, body: Array.from({ length: 34 }, (_, index) => `Riga di prova ${index + 1}`).join("\n") });
  sample.blocks.push({ ...baseBlock, id: fixtureId(88024), section_id: keepId, sort_order: 0,
    block_type: "text", title: "Piccolo rito di prova", body: "Sequenza associata.\nSeconda riga del rito.\nTerza riga del rito." });
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const separated of [false, true]) {
    sample.settings.print_options = { preset: "classic", ornaments: separated, tocLevel: 1, illustratedOpening: separated };
    // Override the book default for the later chapter, which also has an image.
    sample.sections.find(section => section.id === chapter.id).settings.print_layout = { illustratedOpening: false, pageStart: "new" };
    const source = buildPrintSource(sample).items;
    assert.equal(source.find(item => item.id === nextChapter.id).text,
      "2. Un capitolo dal titolo abbastanza lungo da essere composto su più righe nel PDF");
    const edition = await generatePrintInterior(sample, loadImage);
    const task = getDocument({ data: Uint8Array.from(edition.bytes), isEvalSupported: false });
    try {
      const pdf = await task.promise;
      const physical = id => edition.toc.find(entry => entry.id === id).physical;
      const text = async n => (await (await pdf.getPage(n)).getTextContent()).items.map(item => item.str ?? "").join(" ").replace(/\s+/gu, " ");
      assert.equal(physical(intro.id) % 2, 1);
      assert.equal(physical(special.id) % 2, 1);
      assert.equal((await text(physical(intro.id))).includes(intro.body), !separated);
      if (separated) assert((await text(physical(intro.id) + 1)).includes(intro.body));
      const operations = (await (await pdf.getPage(physical(intro.id))).getOperatorList()).fnArray;
      assert(operations.includes(OPS.paintImageXObject));
      assert.equal(operations.includes(OPS.stroke) || operations.includes(OPS.constructPath), separated);
      assert((await text(physical(nextChapter.id))).includes(nextChapter.subtitle));
      assert(edition.toc.every(entry => Number(entry.label) === entry.physical - edition.manuscriptStart + 1));
      const finalPages = await Promise.all([edition.count - 2, edition.count - 1, edition.count].map(text));
      const kept = finalPages.findIndex(page => page.includes("Piccolo rito di prova"));
      assert(kept > 0 && finalPages[kept].includes("Sequenza associata.") && finalPages[kept].includes("Terza riga del rito."));
      assert(finalPages[kept - 1].includes("Riga di prova 34"));
      if (process.env.KDP_OPENING_PDF === "1") {
        const out = join(process.cwd(), "output", "ariete-candidato", "impaginazione");
        await mkdir(out, { recursive: true });
        await writeFile(join(out, separated ? "apertura-separata.pdf" : "apertura-con-testo.pdf"), edition.bytes);
        await writeFile(join(out, separated ? "indice-separata.json" : "indice-con-testo.json"),
          JSON.stringify({ pages: edition.count, introduction: physical(intro.id), manuscriptStart: edition.manuscriptStart, toc: edition.toc }, null, 2));
      }
    } finally { await task.destroy(); }
  }
});

test("per-image overrides paginate real PDF images, subsection text and the index", async () => {
  const sample = structuredClone(snapshot);
  const intro = { ...sample.sections[0], title: "Capitolo illustrato", section_type: "chapter", include_in_toc: true,
    body: "Testo dopo l’apertura.", settings: { print_layout: { pageStart: "recto" } } };
  const part = { ...intro, id: fixtureId(88030), title: "Secondo capitolo", sort_order: intro.sort_order + 1,
    body: "Fine del testo precedente.", settings: { print_layout: { pageStart: "new" } } };
  const preceding = Array.from({ length: 20 }, (_, i) => ({
    ...part, id: fixtureId(88100 + i), title: `Pagina di preparazione ${i + 1}`, section_type: "chapter_text",
    sort_order: intro.sort_order - 20 + i, include_in_toc: false, body: "Contenuto di prova.",
  }));
  sample.sections = [...preceding, intro, part];
  const picture = (section, id, order, pageBreak, opening = false) => ({ ...imageBlock, id: fixtureId(id), section_id: section.id,
    sort_order: order, layout_preset: "default", print_visibility: "print", editor_notes: JSON.stringify({
      size: "small", align: "center", pageBreakAfter: pageBreak,
      ...(opening ? { placement: { scope: "group", subsection_id: null, edge: "before" } } : {}),
    }) });
  const row = (id, order, props) => ({ ...baseBlock, id: fixtureId(id), section_id: part.id, sort_order: order,
    title: null, body: null, asset_id: null, print_visibility: "print", ...props });
  const crowded = preceding.at(-1);
  crowded.include_in_toc = true;
  crowded.body = Array.from({ length: 31 }, (_, i) => `Riga di verifica ${i + 1}`).join("\n");
  const marker = row(88032, 0, { block_type: "heading", title: "Ombra di prova", layout_preset: "section_heading" });
  const mixed = [
    marker, picture(part, 88033, 1, "same"),
    row(88034, 2, { block_type: "text", body: "Testo sotto Ombra." }),
    picture(part, 88035, 3, "next"),
    row(88036, 4, { block_type: "page_break" }),
    row(88037, 5, { block_type: "text", body: "Testo dopo la seconda immagine." }),
    picture(part, 88038, 6, "next"),
  ];
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const general of [false, true]) {
    for (const individual of [undefined, "next", "same"]) {
      sample.settings.print_options = { preset: "essential", tocLevel: 2, illustratedOpening: general };
      sample.blocks = [
        picture(crowded, 88039, 0, "same"),
        { ...row(88040, 1, { block_type: "text", body: "Testo dopo l’immagine a fondo pagina." }), section_id: crowded.id },
        picture(intro, 88031, 0, individual, true), ...mixed,
      ];
      const edition = await generatePrintInterior(sample, loadImage);
      const task = getDocument({ data: Uint8Array.from(edition.bytes), isEvalSupported: false });
      try {
        const pdf = await task.promise;
        const physical = id => edition.toc.find(entry => entry.id === id).physical;
        const page = async n => {
          const sheet = await pdf.getPage(n);
          const text = (await sheet.getTextContent()).items.map(item => item.str ?? "").join(" ").replace(/\s+/gu, " ");
          const images = (await sheet.getOperatorList()).fnArray.filter(op => op === OPS.paintImageXObject).length;
          return { text, images };
        };
        const opening = physical(intro.id);
        const next = individual === "next" || (!individual && general);
        const crowdedPage = physical(crowded.id);
        assert.equal((await page(crowdedPage)).images, 0);
        assert.equal((await page(crowdedPage + 1)).images, 1);
        assert.match((await page(crowdedPage + 1)).text, /Testo dopo l’immagine a fondo pagina/);
        assert.equal(opening % 2, 1);
        assert.equal((await page(opening)).images, 1);
        assert.match((await page(opening + Number(next))).text, /Testo dopo l[’']apertura/);
        assert.equal((await page(opening)).text.includes("Testo dopo"), !next);
        const subsection = physical(marker.id);
        assert.equal(subsection, physical(part.id));
        const lines = (await (await pdf.getPage(subsection)).getTextContent()).items;
        const precedingY = lines.find(run => run.str?.startsWith("Fine")).transform[5];
        const subsectionY = lines.find(run => run.str?.startsWith("Ombra")).transform[5];
        assert.ok(precedingY - subsectionY >= 38, "subsection has extra space above without introducing a page break");
        assert.match((await page(subsection)).text, /Ombra di prova.*Testo sotto Ombra/);
        assert.equal((await page(subsection)).images, 2);
        assert.match((await page(subsection + 1)).text, /Testo dopo la seconda immagine/);
        assert.equal((await page(subsection + 1)).images, 1);
        assert.ok(edition.count <= subsection + 2, "only even-page padding can follow the last image");
        assert(edition.toc.every(entry => Number(entry.label) === entry.physical - edition.manuscriptStart + 1));
      } finally { await task.destroy(); }
    }
  }
});

test("the exported PDF prints editorial lists, embedded italics and a titoletto outside the table of contents", async () => {
  const sample = structuredClone(snapshot);
  const section = sample.sections.find(row => row.id === chapter.id);
  const node = section.settings.editorial_text_v2.groups.opening.nodes.find(item => item.kind === "text" && item.doc.content.length);
  const label = literalParagraph("Rito tipografico di prova");
  label.attrs.format = "heading";
  const prose = literalParagraph("Corsivo persistente nel PDF");
  prose.content[0].marks = [{ type: "bold" }, { type: "italic" }];
  const list = ["Voce puntata", "Prima numerata", "Seconda numerata"].map((text, index) => {
    const paragraph = literalParagraph(text);
    paragraph.attrs.format = index === 0 ? "bullet" : "numbered";
    return paragraph;
  });
  node.doc.content.unshift(label, prose, ...list);
  const edition = await generatePrintInterior(sample, loadImage);
  const source = buildPrintSource(sample).items;
  assert(source.some(item => item.kind === "label" && item.content[0]?.text === "Rito tipografico di prova"));
  assert(!source.some(item => item.kind === "heading" && item.text === "Rito tipografico di prova"));
  const document = await PDFDocument.load(edition.bytes);
  const fonts = document.context.enumerateIndirectObjects()
    .map(([, object]) => object instanceof PDFDict ? object.get(PDFName.of("BaseFont"))?.toString() : null);
  assert(fonts.some(name => /Lora.*BoldItalic/i.test(name ?? "")));
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: Uint8Array.from(edition.bytes) });
  try {
    const pdf = await task.promise;
    const lines = [];
    for (let n = 1; n <= pdf.numPages; n++) lines.push(...(await (await pdf.getPage(n)).getTextContent()).items.map(item => item.str ?? ""));
    assert.match(lines.join(" ").replace(/\s+/gu, " "), /Rito tipografico di prova.*Corsivo persistente nel PDF.*•\s+Voce puntata.*1\.\s+Prima numerata.*2\.\s+Seconda numerata/);
  } finally { await task.destroy(); }
});

test("print ranges, spine coefficients, external PDF validation and printable cover geometry", async () => {
  for (const [interior_type, paper_type, min, max, multiplier] of [
    ["black_and_white", "white", 24, 828, 0.002252], ["black_and_white", "cream", 24, 776, 0.0025],
    ["standard_color", "white", 72, 600, 0.002252], ["premium_color", "white", 24, 828, 0.002347],
  ]) {
    const config = { ...snapshot.settings, interior_type, paper_type };
    const { minPages, maxPages } = printSpecs(config);
    assert.deepEqual([minPages, maxPages], [min, max]);
    assert.equal(coverGeometry(config, 120).spine, 120 * multiplier);
    assert.throws(() => coverGeometry(config, max + 2), /limiti KDP/);
  }
  assert.equal(physicalPageCount(79), 80);
  assert.equal(coverGeometry(snapshot.settings, 78).spineTextAllowed, false);
  assert.equal(coverGeometry(snapshot.settings, 80).spineTextAllowed, true);
  assert.deepEqual([150, 151, 301, 501, 701].map(gutterMinimum), [0.375, 0.5, 0.625, 0.75, 0.875]);
  assert.throws(() => printSpecs({ ...snapshot.settings, bleed: true }), /smarginatura/);
  assert.throws(() => printSpecs({ ...snapshot.settings, interior_type: "standard_color", paper_type: "cream" }), /carta/);
  const panel = async (front) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1838" height="2775" viewBox="0 0 460 694">
    <rect width="460" height="694" fill="#302038"/>
    <circle cx="230" cy="330" r="${front ? 132 : 94}" fill="#654d70" />
    <path d="M98 420 230 187 362 420Z" fill="#a87d9d" opacity=".77"/>
    <text x="230" y="150" text-anchor="middle" fill="#f7eee6" font-family="Georgia" font-size="54">${front ? "ARIETE" : "EDIZIONE"}</text>
    <text x="230" y="520" text-anchor="middle" fill="#f7eee6" font-family="Georgia" font-size="19">${front ? "PROVA EDITORIALE" : "MANALI CORPORATE"}</text>
    </svg>`)).jpeg({ quality: 90 }).toBuffer();
  const coverArt = { mode: "compose", front: await panel(true), back: await panel(false), background: "#302038", ink: "#ffffff" };
  cover = await generatePrintCover(snapshot.settings, interior.count, { ...coverArt, spine: "", author: "", blurb: "" });
  const { width, height } = cover.geometry;
  const document = await validateCoverDimensions(cover.bytes, width * 72, height * 72);
  assert.equal(document.getPageCount(), 1);
  const imported = await generatePrintCover(snapshot.settings, interior.count, { mode: "import", bytes: cover.bytes, reviewed: true });
  assert.equal(hashFile(imported.bytes), hashFile(cover.bytes));
  assert(imported.checks.some(check => check.state === "not_checked"));
  await assert.rejects(generatePrintCover(snapshot.settings, interior.count, { ...coverArt, spine: "ARIETE", author: "", blurb: "" }), /80 pagine/);
  const withSpine = await generatePrintCover(snapshot.settings, 144, { ...coverArt, spine: "ARIETE", author: "Manali", blurb: "Edizione di prova." });
  assert(withSpine.checks.some(check => check.name === "Dorso, guide e barcode" && check.state === "passed"));
  const unembedded = await PDFDocument.create();
  unembedded.addPage([width * 72, height * 72]).drawText("Font non incorporato", { font: await unembedded.embedFont(StandardFonts.Helvetica) });
  await assert.rejects(generatePrintCover(snapshot.settings, interior.count, { mode: "import", bytes: await unembedded.save(), reviewed: true }), /font non incorporato/);
  await assert.rejects(validateCoverDimensions(cover.bytes, (width + 1) * 72, height * 72), /fuori misura/);
  document.addPage([width * 72, height * 72]);
  await assert.rejects(validateCoverDimensions(await document.save(), width * 72, height * 72), /sola pagina/);
});

test("archive version hashes all files and reuses the exact interior, rejects changed assets and cleans unregistered upload", async () => {
  const objects = new Map();
  const rows = [];
  let live = snapshot;
  let image = raster;
  let race = false;
  const client = {
    rpc: async () => ({ data: live }),
    storage: { from: bucket => ({
      download: async name => ({ data: bucket === "kdp-assets" ? new Blob([image]) : new Blob([objects.get(name)]) }),
      upload: async (name, bytes) => {
        objects.set(name, bytes);
        if (race) live = { ...snapshot, book: { ...snapshot.book, title: "Titolo aggiornato" } };
        return { error: null };
      },
      remove: async names => { names.forEach(name => objects.delete(name)); },
    }) },
    from: () => ({
      insert: async row => { rows.push(row); return { error: null }; },
      select: () => {
        let id;
        const chain = { eq: (name, value) => { if (name === "id") id = value; return chain; },
          maybeSingle: async () => ({ data: rows.find(row => row.id === id) }) };
        return chain;
      },
    }),
  };
  const first = await savePrintEdition(client, fixtureUserId, snapshot);
  const input = { mode: "import", bytes: cover.bytes, reviewed: true };
  const full = await savePrintEdition(client, fixtureUserId, snapshot, { sourceEdition: first.version, input });
  const files = unzipSync(objects.get(rows[1].file_path));
  assert.equal(full.hashes["interno.pdf"], first.hashes["interno.pdf"]);
  for (const file of Object.keys(files)) assert.equal(hashFile(files[file]), full.hashes[file]);
  image = Buffer.from("asset modified");
  await assert.rejects(savePrintEdition(client, fixtureUserId, snapshot, { sourceEdition: first.version, input }), /immagine è cambiata/);
  image = raster;
  race = true;
  await assert.rejects(savePrintEdition(client, fixtureUserId, snapshot, { sourceEdition: first.version, input }), /libro è cambiato/);
  assert.equal(objects.size, 2);
  assert.equal(rows.length, 2);
  if (process.env.KDP_PRINT_FIXTURE_OUTPUT === "1") {
    const dir = join(process.cwd(), "output", "pdf");
    await mkdir(dir, { recursive: true });
    await Promise.all([
      writeFile(join(dir, "ariete-fixture-interno.pdf"), files["interno.pdf"]),
      writeFile(join(dir, "ariete-fixture-copertina.pdf"), files["copertina.pdf"]),
      writeFile(join(dir, "ariete-fixture-validazione.json"), files["validazione.json"]),
      writeFile(join(dir, "ariete-fixture-pacchetto.zip"), objects.get(rows[1].file_path)),
    ]);
  }
});

const db = new PGlite();
after(async () => db.close());
test("real migration enforces private files, shared books, append-only versions and a snapshot over 1,000 rows", async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub',auth.uid(),'email','test@example.invalid') $$;
    grant usage on schema auth to authenticated,anon;
    create schema storage; create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text);
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated,anon;
    grant select,insert,update,delete on storage.objects to authenticated,anon;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;`);
  const dir = new URL("../../../../supabase/migrations/", import.meta.url);
  for (const name of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(name, dir), "utf8");
    await db.exec(sql.replace("create extension if not exists pgcrypto;", ""));
  }
  const other = fixtureId(3);
  const edition = fixtureId(90200);
  const object = `${fixtureBookId}/${fixtureUserId}/${edition}.zip`;
  await db.query("insert into auth.users values ($1),($2)", [fixtureUserId, other]);
  await db.query("insert into public.kdp_books(id,title,author_name,book_type,created_by) values ($1,'Fixture','Manali','generic_kdp_book',$2)", [fixtureBookId, fixtureUserId]);
  await db.query("insert into public.kdp_book_settings(book_id) values ($1)", [fixtureBookId]);
  await db.query("insert into public.kdp_import_runs(book_id,import_token,draft_hash,import_kind) values ($1,$2,'test','editorial_draft_v1')", [fixtureBookId, fixtureId(77)]);
  const section = fixtureId(100);
  await db.query("insert into public.kdp_sections(id,book_id,title,section_type) values ($1,$2,'Manoscritto','chapter')", [section, fixtureBookId]);
  await db.query("insert into public.kdp_section_blocks(book_id,section_id,sort_order,block_type,body) select $1,$2,n,'text','Testo' from generate_series(1,1167) n", [fixtureBookId, section]);
  async function role(user) {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user ?? ""]);
    await db.exec(user ? "set role authenticated" : "set role anon");
  }
  const inspect = async () => (await db.query("select public.kdp_print_snapshot($1) result", [fixtureBookId])).rows[0]?.result;
  await role(fixtureUserId);
  assert.equal((await inspect()).blocks.length, 1167);
  await db.query("insert into storage.objects(bucket_id,name) values ('kdp-print-editions',$1)", [object]);
  await db.query("insert into public.kdp_exports(id,book_id,export_type,file_path,print_created_by) values ($1,$2,'print_edition',$3,$4)", [edition, fixtureBookId, object, fixtureUserId]);
  assert.equal((await db.query("delete from storage.objects returning name")).rows.length, 0);
  await assert.rejects(db.query("delete from public.kdp_exports returning id"), /permission denied/);
  await assert.rejects(db.query("update public.kdp_exports set page_count=99 returning id"), /permission denied/);
  await role(other);
  assert.equal(await inspect(), null);
  assert.equal((await db.query("select name from storage.objects")).rows.length, 0);
  await assert.rejects(db.query("insert into storage.objects(bucket_id,name) values ('kdp-print-editions',$1)", [`${fixtureBookId}/${other}/${edition}.zip`]), /row-level/);
  await db.exec("reset role; update public.kdp_books set visibility='public'");
  await role(other);
  assert.equal((await inspect()).blocks.length, 1167);
  assert.equal((await db.query("select name from storage.objects")).rows[0].name, object);
  await role(null);
  await assert.rejects(inspect(), /permission denied/);
  assert.equal((await db.query("select name from storage.objects")).rows.length, 0);
});
