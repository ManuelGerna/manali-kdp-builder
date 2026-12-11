import { grayscale, PDFDict, PDFDocument, PDFName, rgb, type PDFImage } from "pdf-lib";
import sharp from "sharp";
import type { LiteralInline } from "@/lib/kdp/editorial-text-v2";
import { buildPrintSource, printOptions, type PrintItem, type PrintSnapshot } from "./print-source";
import { gutterMinimum, physicalPageCount, printSpecs } from "./print-specs";
import { embedPrintFamily, printText, wrapPrintText, type FontFamily, type PrintLine } from "./print-typography";
import { publicationYear, readEditorialPrint, type TitleElement } from "./editorial-details";

export type PrintCheck = { name: string; state: "passed" | "warning" | "failed" | "not_checked"; detail: string };
export type LoadedImage = { bytes: Uint8Array; hash: string };
type Image = { pdf: PDFImage; color: boolean };
type Picture = { image: Image; width: number; height: number };
type Text = { lines: PrintLine[]; size: number; step: number; gap: number; indent?: number; marker?: PrintLine };
type Page = { commands: Command[]; blank?: boolean };
type Command =
  | { kind: "line"; line: PrintLine; size: number; x: number; y: number }
  | { kind: "image"; picture: Picture; x: number; y: number }
  | { kind: "rule"; x: number; y: number; width: number };

export async function prepareRaster(pdf: PDFDocument, bytes: Uint8Array): Promise<Image> {
  const source = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "error" });
  const info = await source.metadata();
  if (!["jpeg", "png"].includes(info.format ?? "") || (info.pages ?? 1) !== 1 || !info.width || !info.height) {
    throw new Error("Sono supportati PNG e JPEG statici.");
  }
  const color = info.space !== "b-w";
  if (info.format === "jpeg" && (info.orientation ?? 1) === 1) return { pdf: await pdf.embedJpg(bytes), color };
  const flat = await source.autoOrient().flatten({ background: "#ffffff" }).png().toBuffer();
  return { pdf: await pdf.embedPng(flat), color };
}

export function mirroredLeft(physical: number, inner: number, outer: number) {
  return physical % 2 === 1 ? inner : outer;
}

export async function generatePrintInterior(snapshot: PrintSnapshot, loadImage: (path: string) => Promise<LoadedImage>) {
  const { book, settings } = snapshot;
  const spec = printSpecs(settings);
  const options = printOptions(settings.print_options);
  const [width, height] = spec.trim.map(inches => inches * 72);
  const [inner, outer, top, bottom] = [settings.margin_inner, settings.margin_outer, settings.margin_top, settings.margin_bottom].map(inches => inches * 72);
  const usableWidth = width - inner - outer;
  const usableHeight = height - top - bottom;
  if (![inner, outer, top, bottom].every(value => Number.isFinite(value) && value >= 18) ||
      usableWidth < 90 || usableHeight < 100 || settings.body_font_size < 8 || settings.line_height < 1.2) {
    throw new Error("Margini o impostazioni tipografiche incompatibili con la gabbia di stampa.");
  }
  if (settings.body_font !== "Lora" || settings.heading_font !== "Cormorant Garamond") {
    throw new Error("Font non disponibile per il PDF definitivo. Seleziona Lora e Cormorant Garamond in Impostazioni KDP.");
  }
  if ((settings.header_enabled && top < 34) || (settings.page_numbering && bottom < 34)) {
    throw new Error("Aumenta i margini superiore o inferiore per intestazioni e numeri di pagina.");
  }
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setLanguage(book.language);
  pdf.setTitle([book.title, book.subtitle].filter(Boolean).join(" · "));
  pdf.setAuthor(book.author_name);
  const [regular, bold, heading] = await Promise.all([
    embedPrintFamily(pdf, "lora", 400),
    embedPrintFamily(pdf, "lora", 700),
    embedPrintFamily(pdf, "cormorant-garamond", 700),
  ]);
  const { front, items } = buildPrintSource(snapshot);
  const usesItalic = [...front, ...items].some(item => "content" in item &&
    item.content.some(run => run.type === "text" && run.marks?.some(mark => mark.type === "italic")));
  const [italic, boldItalic] = usesItalic ? await Promise.all([
    embedPrintFamily(pdf, "lora", 400, "italic"),
    embedPrintFamily(pdf, "lora", 700, "italic"),
  ]) : [];
  const editorial = readEditorialPrint(book.editorial_print);
  const fields = snapshot.editorial?.fields ?? {};
  const shows = (element: TitleElement) => !editorial.hidden.includes(element);
  if (!items.some(item => item.kind === "text" && item.content.some(run => run.type === "text" && run.text.trim()))) {
    throw new Error("Nessun testo stampabile nel manoscritto.");
  }
  const automaticTitle = !front.length;
  const titleAsset: PrintItem[] = automaticTitle && shows("symbol") && editorial.symbol
    ? [{kind:"image", id:"automatic-title-symbol", assetId:editorial.symbol, fraction:0.36, align:"center", fullPage:false}] : [];
  const checks: PrintCheck[] = [];
  const imageHashes: Record<string, string> = {};
  const pictures = new Map<string, Picture>();
  const imageTitles = new Map<string, string>();
  const drawnOpenings = new Map<string, number>();
  const assetById = new Map(snapshot.assets.map(asset => [asset.id, asset]));
  const loadedImages = new Map<string, Image>();
  let color = false;
  for (const item of [...front, ...items, ...titleAsset]) {
    if (item.kind !== "image") continue;
    const asset = item.assetId ? assetById.get(item.assetId) : undefined;
    if (!asset?.file_path || !["uploaded", "approved"].includes(asset.status)) {
      throw new Error(`Immagine stampabile mancante o non disponibile (${item.id}).`);
    }
    try {
      let image = loadedImages.get(asset.id);
      if (!image) {
        const { bytes, hash } = await loadImage(asset.file_path);
        image = await prepareRaster(pdf, bytes);
        loadedImages.set(asset.id, image);
        imageHashes[asset.id] = hash;
      }
      const maxHeight = item.id === "automatic-title-symbol" ? usableHeight * 0.21 : usableHeight - 15;
      const scale = Math.min(usableWidth * item.fraction / image.pdf.width, maxHeight / image.pdf.height, 1);
      const picture = { image, width: image.pdf.width * scale, height: image.pdf.height * scale };
      pictures.set(item.id, picture);
      imageTitles.set(item.id, asset.title || item.id);
      color ||= image.color;
    } catch {
      throw new Error(`Immagine stampabile illeggibile o non accessibile (${item.id}).`);
    }
  }
  const logo = automaticTitle && shows("logo") ? snapshot.editorial?.seriesLogo : null;
  if (logo) {
    const data = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(logo);
    if (!data || logo.length > 699100) throw new Error("Logo della collana non valido.");
    const image = await prepareRaster(pdf, Buffer.from(data[1], "base64"));
    const scale = Math.min(usableWidth * .25 / image.pdf.width, 48 / image.pdf.height, 1);
    pictures.set("automatic-title-logo", {image,width:image.pdf.width*scale,height:image.pdf.height*scale});
    const dpi = Math.floor(72 / scale);
    checks.push({name:"Risoluzione immagine",state:dpi<300?"warning":"passed",detail:`Logo della collana: ${dpi} DPI effettivi`});
    color ||= image.color;
  }
  if (color && settings.interior_type === "black_and_white") {
    checks.push({ name: "Immagini a colori", state: "warning", detail: "Sono presenti immagini con spazio colore. KDP le stamperà in bianco e nero." });
  }

  const bodySize = settings.body_font_size;
  const bodyStep = bodySize * settings.line_height;
  const subsectionSpaceAbove = 13;
  const subsectionSpaceBelow = 5;
  const style = { classic: [26, 17, 11], ornamental: [31, 19, 19], essential: [22, 15, 8] }[options.preset];
  const ornament = options.ornaments && options.preset !== "essential";
  const makeText = (content: LiteralInline[], number: number, family: FontFamily, strong: FontFamily, step: number, gap: number, lineWidth = usableWidth): Text =>
    ({ lines: wrapPrintText(content, family, strong, number, lineWidth, true,
      italic && boldItalic ? { italic: family === bold ? boldItalic : italic, boldItalic } : undefined), size: number, step, gap });
  const prepared = new Map<PrintItem, Text>();
  for (const item of [...front, ...items]) {
    if (item.kind === "text") {
      const marker = item.marker ? wrapPrintText(printText(item.marker), regular, bold, bodySize, usableWidth)[0] : undefined;
      const indent = marker ? Math.max(19, marker.width + 9) : item.style === "quote" ? 16 : item.style === "editorial" ? 10 : 0;
      prepared.set(item, { ...makeText(item.content, bodySize, regular, bold, bodyStep, bodyStep * (marker ? .1 : indent ? .6 : .42),
        usableWidth - indent * 2), indent, marker });
    }
    if (item.kind === "heading") {
      const size = style[item.level - 1];
      prepared.set(item, makeText(printText(item.text), size, heading, heading, size * 1.22,
        style[2] + (item.subsection ? subsectionSpaceBelow : 0)));
    }
    if (item.kind === "label") {
      prepared.set(item, makeText(item.content, bodySize, bold, bold, bodyStep, bodyStep * .42));
    }
  }
  const toc = items.filter((item): item is Extract<PrintItem, { kind: "heading" }> =>
    item.kind === "heading" && item.toc && item.level <= options.tocLevel);
  const emptyPage = (): Page => ({ commands: [] });
  const pages: Page[] = [];
  let cursor = height - top;
  const page = () => pages[pages.length - 1];
  const left = () => mirroredLeft(pages.length, inner, outer);
  function addPage() {
    if (pages.length >= spec.maxPages + 1) throw new Error("Superato il numero massimo di pagine KDP.");
    pages.push(emptyPage());
    cursor = height - top;
  }
  function drawLine(line: PrintLine, size: number, step: number, offset = 0) {
    if (cursor - step < bottom - 0.001 || offset + line.width > usableWidth + 0.001) throw new Error("Testo fuori gabbia.");
    page().commands.push({ kind: "line", line, size, x: left() + offset, y: cursor - size });
    cursor -= step;
  }
  function paragraph(text: Text) {
    let position = 0;
    while (position < text.lines.length) {
      const room = Math.floor((cursor - bottom + 0.001) / text.step);
      const remaining = text.lines.length - position;
      let count = Math.min(room, remaining);
      if (count === remaining - 1 && count > 1) count--;
      if (!count || (remaining > 1 && count < 2)) { addPage(); continue; }
      if (position === 0 && text.marker) {
        page().commands.push({ kind: "line", line: text.marker, size: text.size, x: left(), y: cursor - text.size });
      }
      for (const line of text.lines.slice(position, position + count)) drawLine(line, text.size, text.step, text.indent);
      position += count;
    }
    cursor = Math.max(bottom, cursor - text.gap);
  }
  function hasOrnament(sequence: PrintItem[], index: number) {
    const item = sequence[index];
    const next = sequence[index + 1];
    const previous = sequence[index - 1];
    return ornament && ((item.kind === "heading" && item.level === 1 && !(next?.kind === "label" && next.subtitle)) ||
      (item.kind === "label" && item.subtitle && previous?.kind === "heading" && previous.level === 1));
  }
  function keepSpace(sequence: PrintItem[], start: number): number {
    let total = 0;
    for (let index = start; index < sequence.length; index++) {
      const next = sequence[index];
      if (next.kind === "break") break;
      if (next.kind === "separator") {
        total += bodyStep;
        continue;
      }
      if (next.kind === "image") {
        total += next.illustratedOpening ? bodyStep : pictures.get(next.id)!.height;
        break;
      }
      const content = prepared.get(next)!;
      if (next.kind === "text") {
        const lines = content.lines.length;
        total += (lines === 3 ? 3 : Math.min(2, lines)) * content.step;
        break;
      }
      total += content.lines.length * content.step + content.gap +
        (next.kind === "heading" && next.subsection ? subsectionSpaceAbove : 0) +
        (hasOrnament(sequence, index) ? 8 : 0);
    }
    return total;
  }
  const destinations = new Map<string, number>();
  function flow(sequence: PrintItem[]) {
    for (const [index, item] of sequence.entries()) {
      switch (item.kind) {
        case "break":
          if (page().commands.length) addPage();
          if (item.recto && pages.length % 2 === 0) { page().blank = true; addPage(); }
          if (item.blank) { page().blank = true; addPage(); }
          break;
        case "image": {
          let picture = pictures.get(item.id)!;
          if (item.illustratedOpening) {
            const available = cursor - bottom;
            if (available < 1) throw new Error("Titolo e immagine di apertura superano la gabbia.");
            const scale = Math.min(1, available / picture.height);
            picture = { ...picture, width: picture.width * scale, height: picture.height * scale };
            drawnOpenings.set(item.id, picture.width);
            const space = usableWidth - picture.width;
            const offset = item.align === "left" ? 0 : item.align === "right" ? space : space / 2;
            page().commands.push({ kind: "image", picture, x: left() + offset, y: bottom + (available - picture.height) / 2 });
            cursor = bottom;
            break;
          }
          if (item.fullPage && page().commands.length || cursor - picture.height < bottom) addPage();
          const free = usableWidth - picture.width;
          const offset = item.align === "left" ? 0 : item.align === "right" ? free : free / 2;
          page().commands.push({ kind: "image", picture, x: left() + offset, y: cursor - picture.height });
          cursor = Math.max(bottom, cursor - picture.height - 10);
          if (item.fullPage || item.pageBreak === "next") addPage();
          break;
        }
        case "separator":
          if (cursor - bodyStep < bottom) addPage();
          page().commands.push({ kind: "rule", x: left(), y: cursor - bodyStep / 2, width: bodySize * 3 });
          cursor -= bodyStep;
          break;
        case "heading":
        case "label": {
          const text = prepared.get(item)!;
          const rule = hasOrnament(sequence, index);
          const heightNeeded = text.lines.length * text.step + text.gap + (rule ? 8 : 0);
          if (heightNeeded > usableHeight) throw new Error("Un titolo supera l’altezza della gabbia.");
          const before = item.kind === "heading" && item.subsection ? subsectionSpaceAbove : 0;
          const space = Math.min(usableHeight, before + heightNeeded + keepSpace(sequence, index + 1));
          if (page().commands.length && cursor - bottom + 0.001 < space) addPage();
          if (page().commands.length) cursor -= before;
          if (item.kind === "heading") destinations.set(item.id, pages.length);
          paragraph(text);
          if (rule) {
            page().commands.push({ kind: "rule", x: left(), y: cursor - 2, width: options.preset === "ornamental" ? 66 : 28 });
            cursor -= 8;
          }
          break;
        }
        case "text": paragraph(prepared.get(item)!); break;
      }
    }
  }
  addPage();
  function renderAutomaticTitle() {
    const measure = usableWidth * 0.84;
    const titleSize = { classic: 39, ornamental: 45, essential: 35 }[options.preset];
    const group: ({text:Text} | {picture:Picture} | {rule:number})[] = [];
    function addText(key:TitleElement, value: string | null | undefined, size: number, family: FontFamily) {
      if (shows(key) && value?.trim()) group.push({ text:makeText(printText(value.trim()),size,family,family,size*1.22,0,measure) });
    }
    function addPicture(key:string) {
      const picture = pictures.get(key);
      if (picture) group.push({picture});
    }
    addText("series",snapshot.editorial?.seriesName || fields.series,13,bold);
    addText("volume",fields.volume ? `Volume ${fields.volume}` : "",12,regular);
    addPicture("automatic-title-symbol");
    addText("title",book.title,titleSize,heading);
    addText("subtitle",book.subtitle,15,regular);
    if (ornament && group.length && shows("author") && book.author_name) group.push({rule:options.preset === "ornamental" ? 64 : 36});
    addText("author",book.author_name,14,regular);
    addPicture("automatic-title-logo");
    addText("brand",fields.brand,12,regular);
    addText("year",publicationYear(fields),11,regular);
    const gap = 9;
    const total = group.reduce((sum,node) => sum + ("text" in node ? node.text.lines.length*node.text.step :
      "picture" in node ? node.picture.height : 3), Math.max(0,group.length - 1)*gap);
    if (total > usableHeight) throw new Error("Il frontespizio supera la gabbia. Riduci il testo o nascondi alcuni elementi.");
    cursor -= (usableHeight - total)*0.43;
    for (const node of group) {
      if ("text" in node) {
        for (const line of node.text.lines) drawLine(line,node.text.size,node.text.step,(usableWidth-line.width)/2);
      } else if ("picture" in node) {
        page().commands.push({kind:"image",picture:node.picture,x:left()+(usableWidth-node.picture.width)/2,y:cursor-node.picture.height});
        cursor -= node.picture.height;
      } else {
        page().commands.push({kind:"rule",x:left()+(usableWidth-node.rule)/2,y:cursor-1.5,width:node.rule});
        cursor -= 3;
      }
      cursor -= gap;
    }
  }
  if (automaticTitle) renderAutomaticTitle();
  else flow(front);
  if (editorial.copyright) {
    if (page().commands.length || page().blank) addPage();
    paragraph(makeText(printText("Copyright"),21,heading,heading,25,12));
    for (const value of [book.title,book.author_name,fields.contributors,fields.brand,fields.imprint,publicationYear(fields),
      fields.edition && `Edizione ${fields.edition}`,fields.isbn && `ISBN ${fields.isbn}`,editorial.copyright].filter(Boolean)) {
      paragraph(makeText(printText(value),bodySize,regular,bold,bodyStep,7));
    }
  }
  if (editorial.dedication) {
    if (page().commands.length || page().blank) addPage();
    const dedication = makeText(printText(editorial.dedication),bodySize,regular,bold,bodyStep,0,usableWidth*.8);
    const needed = dedication.lines.length * dedication.step;
    if (needed > usableHeight) throw new Error("La dedica supera la gabbia di una pagina.");
    cursor -= (usableHeight - needed)*.43;
    for (const line of dedication.lines) drawLine(line,dedication.size,dedication.step,(usableWidth-line.width)/2);
  }
  if (!page().commands.length && !page().blank && pages.length > 1) pages.pop();
  const frontMatter = pages.filter(plan => plan.blank || plan.commands.length);
  const tocName = makeText(printText("Indice"), 25, heading, heading, 31, 14);
  function renderIndex(labels: string[]) {
    if (!toc.length) return;
    addPage();
    paragraph(tocName);
    for (const [index, item] of toc.entries()) {
      const indent = item.level === 2 ? 14 : 0;
      // Reserve the same column on all passes, independent of the current page number.
      const text = item.text.replace(/\s+/gu, " ").trim();
      const entry = makeText(printText(text), bodySize, regular, bold, bodyStep, item.level === 1 ? 6 : 3, usableWidth - 42 - indent);
      if (entry.lines.length * entry.step > usableHeight) throw new Error("Una voce dell’indice supera una pagina.");
      if (cursor - entry.lines.length * entry.step < bottom) addPage();
      for (const [lineIndex, line] of entry.lines.entries()) {
        if (lineIndex === 0) {
          const label = makeText(printText(labels[index]), bodySize, regular, bold, bodyStep, 0).lines[0];
          page().commands.push({ kind: "line", line: label, size: bodySize, x: left() + usableWidth - label.width, y: cursor - bodySize });
          const ruleStart = indent + line.width + 8;
          const ruleEnd = usableWidth - label.width - 8;
          if (ornament && entry.lines.length === 1 && ruleEnd - ruleStart >= 12) {
            page().commands.push({ kind: "rule", x: left() + ruleStart, y: cursor - bodySize + 2, width: ruleEnd - ruleStart });
          }
        }
        drawLine(line, entry.size, entry.step, indent);
      }
      cursor = Math.max(bottom, cursor - entry.gap);
    }
  }
  let labels = toc.map(() => "1");
  let manuscriptStart = 0;
  let converged = false;
  for (let pass = 0; pass < 8; pass++) {
    pages.splice(0, pages.length, ...frontMatter);
    destinations.clear();
    renderIndex(labels);
    // Editorial number 1 starts on a recto, keeping even/odd folios on the correct side.
    if (settings.page_numbering && (pages.length + 1) % 2 === 0) {
      addPage();
      page().blank = true;
    }
    manuscriptStart = pages.length + 1;
    addPage();
    flow(items);
    if (!page().commands.length && !page().blank && pages.length > manuscriptStart) pages.pop();
    const actual = toc.map(item => {
      const target = destinations.get(item.id);
      if (!target) throw new Error("Destinazione dell’indice mancante.");
      return String(settings.page_numbering ? target - manuscriptStart + 1 : target);
    });
    if (actual.every((value, index) => value === labels[index])) { converged = true; break; }
    labels = actual;
  }
  if (!converged) throw new Error("L’indice non ha raggiunto un layout stabile.");
  for (const [id, title] of imageTitles) {
    const picture = pictures.get(id)!;
    const dpi = Math.floor(72 * picture.image.pdf.width / (drawnOpenings.get(id) ?? picture.width));
    checks.push({ name: "Risoluzione immagine", state: dpi < 300 ? "warning" : "passed", detail: `${title}: ${dpi} DPI effettivi` });
  }

  const blankPages = physicalPageCount(pages.length) - pages.length;
  if (blankPages) pages.push({ commands: [], blank: true });
  const count = pages.length;
  if (count < spec.minPages || count > spec.maxPages) throw new Error(`Conteggio fuori limite: ${count} pagine, KDP richiede ${spec.minPages}–${spec.maxPages}.`);
  if (inner < gutterMinimum(count) * 72) {
    throw new Error(`Margine interno insufficiente per ${count} pagine. Minimo KDP: ${gutterMinimum(count)}″.`);
  }
  for (const [index, plan] of pages.entries()) {
    const sheet = pdf.addPage([width, height]);
    const physical = index + 1;
    const pageLeft = mirroredLeft(physical, inner, outer);
    const draw = (line: PrintLine, size: number, x: number, y: number) => {
      for (const span of line.spans) {
        if (span.marker) {
          const [red, green, blue] = span.marker;
          const color = settings.interior_type === "black_and_white"
            ? grayscale(red * 0.2126 + green * 0.7152 + blue * 0.0722)
            : rgb(red, green, blue);
          sheet.drawCircle({ x: x + size / 2, y: y + size * 0.34, size: size * 0.29, color });
        } else {
          sheet.drawText(span.text, { x, y, size, font: span.font, color: rgb(0, 0, 0) });
        }
        x += span.width;
      }
    };
    for (const command of plan.commands) {
      if (command.kind === "line") draw(command.line, command.size, command.x, command.y);
      else if (command.kind === "image") sheet.drawImage(command.picture.image.pdf, { x: command.x, y: command.y, width: command.picture.width, height: command.picture.height });
      else sheet.drawLine({ start: { x: command.x, y: command.y }, end: { x: command.x + command.width, y: command.y }, thickness: 0.6 });
    }
    if (physical >= manuscriptStart && !plan.blank && plan.commands.length) {
      if (settings.header_enabled) {
        const header = makeText(printText(book.title), 8, regular, bold, 10, 0);
        if (header.lines.length !== 1) throw new Error("Il titolo è troppo lungo per l’intestazione selezionata.");
        draw(header.lines[0], 8, pageLeft, height - top + 7);
      }
      if (settings.page_numbering) {
        const number = makeText(printText(String(physical - manuscriptStart + 1)), 9, regular, bold, 11, 0).lines[0];
        const numberX = settings.footer_enabled
          ? (physical % 2 === 1 ? pageLeft + usableWidth - number.width : pageLeft)
          : pageLeft + (usableWidth - number.width) / 2;
        draw(number, 9, numberX, bottom - 12);
      }
    }
  }
  const bytes = await pdf.save();
  const saved = await PDFDocument.load(bytes);
  const fontFiles = saved.context.enumerateIndirectObjects().filter(([, object]) =>
    object instanceof PDFDict && ["FontFile", "FontFile2", "FontFile3"].some(key => object.has(PDFName.of(key))));
  if (fontFiles.length < 3 || saved.getPageCount() !== count || saved.getPages().some(sheet => sheet.getWidth() !== width || sheet.getHeight() !== height)) {
    throw new Error("Verifica del PDF scritto fallita: font, dimensioni o conteggio non corrispondono al layout.");
  }
  const explicitBlanks = pages.filter(plan => plan.blank).length - blankPages;
  if (explicitBlanks > 0) checks.push({
    name: "Pagine bianche", state: "warning",
    detail: `${explicitBlanks} pagine bianche nel corpo o nei preliminari. Verifica che le interruzioni siano intenzionali.`,
  });
  checks.unshift(
    { name: "Gabbia, margini e rilegatura", state: "passed", detail: `${spec.trim.join(" × ")}″, margini speculari e minimo interno verificato sul conteggio fisico.` },
    { name: "Numero di pagine e carta/inchiostro", state: "passed", detail: `${count} pagine fisiche, ${blankPages} bianca finale aggiunta; limiti ${spec.minPages}–${spec.maxPages}.` },
    { name: "Font e caratteri", state: "passed", detail: "Lora regolare/grassetto e Cormorant Garamond incorporati. Copertura dei caratteri verificata durante la composizione." },
    { name: "Integrità del testo", state: "passed", detail: "Il flusso canonico mantiene tutti i caratteri impaginabili. Le tabulazioni occupano quattro spazi tipografici." },
    { name: "Indice", state: toc.length ? "passed" : "not_checked", detail: toc.length ? `${toc.length} riferimenti verificati dopo la paginazione.` : "Indice disattivato o nessuna voce inclusa." },
    { name: "Immagini e fuori pagina", state: "passed", detail: `${pictures.size} immagini stampabili inserite entro la gabbia.` },
  );
  return { bytes, count, checks, imageHashes, manuscriptStart, blankPages, toc: toc.map((item, index) => ({ id: item.id, label: labels[index], physical: destinations.get(item.id)! })) };
}
