import { degrees, PDFDict, PDFDocument, PDFName, rgb, type RGB } from "pdf-lib";
import { prepareRaster, type PrintCheck } from "./print-interior";
import { COVER_BLEED, coverGeometry, SPINE_SAFE, type PrintConfig } from "./print-specs";
import { embedPrintFamily, printText, wrapPrintText, type FontFamily } from "./print-typography";

export type CoverInput =
  | { mode: "import"; bytes: Uint8Array; reviewed: boolean }
  | { mode: "compose"; front: Uint8Array; back: Uint8Array; background: string; ink: string; spine: string; author: string; blurb: string };

function spineTypography(spine: number, font: FontFamily) {
  const fullHeight = Math.max(...font.map(face => face.font.heightAtSize(1)));
  return { fullHeight, size: Math.min(11, (spine - 2 * SPINE_SAFE) * 72 / fullHeight) };
}

export async function coverSpineCanFitText(geometry: ReturnType<typeof coverGeometry>) {
  if (!geometry.spineTextAllowed) return false;
  const font = await embedPrintFamily(await PDFDocument.create({updateMetadata:false}),"lora",400);
  return spineTypography(geometry.spine,font).size >= 7;
}

function hexColor(value: string): RGB {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error("Colore non valido.");
  return rgb(...([1, 3, 5].map(index => Number.parseInt(value.slice(index, index + 2), 16) / 255) as [number, number, number]));
}

export async function validateCoverDimensions(bytes: Uint8Array, width: number, height: number) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  if (pdf.getPageCount() !== 1) throw new Error("La copertina completa deve contenere una sola pagina.");
  const page = pdf.getPage(0);
  const boxes = [page.getMediaBox(), page.getCropBox()];
  // A quarter point tolerates rounding on an external PDF exported in millimetres.
  if (page.getRotation().angle % 360 || page.node.has(PDFName.of("UserUnit")) || boxes.some(box =>
    Math.abs(box.width - width) > 0.25 || Math.abs(box.height - height) > 0.25 ||
    Math.abs(box.x) > 0.25 || Math.abs(box.y) > 0.25)) {
    throw new Error(`Copertina fuori misura. Dimensione richiesta: ${(width / 72).toFixed(5)} × ${(height / 72).toFixed(3)}″.`);
  }
  if (page.node.Annots()?.size() || page.node.has(PDFName.of("AA")) ||
      ["OpenAction", "AcroForm", "AA", "Names", "OCProperties"].some(key => pdf.catalog.has(PDFName.of(key)))) {
    throw new Error("Esporta un PDF statico senza moduli, annotazioni, azioni, allegati o livelli PDF.");
  }
  return pdf;
}

function verifyCoverFonts(pdf: PDFDocument) {
  let count = 0;
  for (const [, entry] of pdf.context.enumerateIndirectObjects()) {
    if (!(entry instanceof PDFDict) || String(entry.get(PDFName.of("Type"))) !== "/Font") continue;
    const kind = String(entry.get(PDFName.of("Subtype")));
    if (kind === "/Type0") continue; // The font program lives in the descendant font.
    count++;
    if (kind === "/Type3" && entry.has(PDFName.of("CharProcs"))) continue;
    const descriptorRef = entry.get(PDFName.of("FontDescriptor"));
    const descriptor = descriptorRef && pdf.context.lookupMaybe(descriptorRef, PDFDict);
    if (!descriptor || !["FontFile", "FontFile2", "FontFile3"].some(key => descriptor.has(PDFName.of(key)))) {
      throw new Error("La copertina contiene un font non incorporato. Incorpora i font nell’esportazione originale.");
    }
  }
  return count;
}

export async function generatePrintCover(config: PrintConfig, pages: number, input: CoverInput) {
  const geometry = coverGeometry(config, pages);
  const width = geometry.width * 72;
  const height = geometry.height * 72;
  const checks: PrintCheck[] = [];
  const check = (name: string, state: PrintCheck["state"], detail: string) => checks.push({ name, state, detail });
  let bytes: Uint8Array;
  if (input.mode === "import") {
    if (!input.reviewed) throw new Error("Conferma la verifica visiva di guide, dorso e area barcode prima di salvare.");
    const pdf = await validateCoverDimensions(input.bytes, width, height);
    const fonts = verifyCoverFonts(pdf);
    bytes = input.bytes;
    check("Dorso e guide della copertina importata", "not_checked", "Conferma manuale acquisita. Guide disegnate nella grafica, posizione del testo e area barcode richiedono controllo visivo.");
    check("Font della copertina importata", "passed", fonts ? `${fonts} font con programma incorporato.` : "Nessun font rilevato nel PDF.");
    check("DPI della copertina importata", "not_checked", "Verificare la risoluzione nell’applicazione d’origine e in Amazon Print Previewer.");
  } else {
    const pdf = await PDFDocument.create({ updateMetadata: false });
    const page = pdf.addPage([width, height]);
    const background = hexColor(input.background);
    const ink = hexColor(input.ink);
    page.drawRectangle({ x: 0, y: 0, width, height, color: background });
    const bleed = COVER_BLEED * 72;
    const panel = (geometry.trimWidth + COVER_BLEED) * 72;
    for (const [label, file, x] of [["Retro", input.back, 0], ["Fronte", input.front, geometry.spineRight * 72]] as const) {
      const { pdf: image } = await prepareRaster(pdf, file);
      const scale = Math.min(panel / image.width, height / image.height);
      const artWidth = image.width * scale;
      const artHeight = image.height * scale;
      page.drawImage(image, { x: x + (panel - artWidth) / 2, y: (height - artHeight) / 2, width: artWidth, height: artHeight });
      const dpi = Math.floor(72 / scale);
      check(`Grafica ${label.toLowerCase()}`, dpi < 300 ? "warning" : "passed", `${dpi} DPI effettivi. Grafica adattata mantenendo le proporzioni.`);
      if (Math.abs(artWidth - panel) > 1 || Math.abs(artHeight - height) > 1) {
        check(`Bordi della grafica ${label.toLowerCase()}`, "warning", "Le proporzioni lasciano una fascia del colore di fondo. Controllare la rifilatura in anteprima.");
      }
    }
    const barcode = geometry.barcode;
    page.drawRectangle({ x: barcode.x * 72, y: barcode.y * 72, width: barcode.width * 72, height: barcode.height * 72, color: background });
    if (input.blurb.trim() || input.spine.trim() || input.author.trim()) {
      const font = await embedPrintFamily(pdf, "lora", 400);
      if (input.blurb.trim()) {
        const x = bleed * 2;
        const bottom = (barcode.y + barcode.height + 0.25) * 72;
        const size = 11;
        const lines = wrapPrintText(printText(input.blurb), font, font, size, geometry.trimWidth * 72 - bleed * 2);
        const start = height - bleed * 3 - size;
        if (start - (lines.length - 1) * 15 - 3 < bottom) throw new Error("Il testo della quarta supera lo spazio sicuro sopra il barcode.");
        page.drawRectangle({ x, y: start - lines.length * 15 + 4, width: geometry.trimWidth * 72 - bleed * 2, height: lines.length * 15 + 8, color: background });
        lines.forEach((line, index) => {
          let cursor = x;
          for (const span of line.spans) {
            page.drawText(span.text, { font: span.font, size, x: cursor, y: start - index * 15, color: ink });
            cursor += span.width;
          }
        });
      }
      const spineText = [input.spine.trim(), input.author.trim()].filter(Boolean).join(" · ");
      if (spineText) {
        if (!geometry.spineTextAllowed) throw new Error("Il testo sul dorso richiede almeno 80 pagine.");
        const { fullHeight, size } = spineTypography(geometry.spine, font);
        const ascent = Math.max(...font.map(face => face.font.heightAtSize(1, { descender: false })));
        if (size < 7) throw new Error("Il dorso è troppo sottile per un testo di almeno 7 pt con i margini richiesti.");
        const usableLength = height - 4 * bleed;
        const lines = wrapPrintText(printText(spineText), font, font, size, usableLength);
        if (lines.length !== 1) throw new Error("Il testo supera l’area sicura del dorso.");
        let y = (height + lines[0].width) / 2;
        const x = (geometry.spineLeft + geometry.spine / 2) * 72 - size * (ascent - fullHeight / 2);
        for (const span of lines[0].spans) {
          page.drawText(span.text, { font: span.font, size, x, y, rotate: degrees(-90), color: ink });
          y -= span.width;
        }
      }
    }
    bytes = await pdf.save();
    verifyCoverFonts(await validateCoverDimensions(bytes, width, height));
    check("Dorso, guide e barcode", "passed", "Geometria calcolata dal conteggio fisico, area barcode riservata, guide escluse dal PDF.");
    check("Profilo colore", "not_checked", "L’anteprima Amazon e la prova a stampa verificano la resa cromatica.");
  }
  check("Dimensioni copertina", "passed", `Una pagina ${geometry.width.toFixed(5)} × ${geometry.height.toFixed(3)}″ con bleed esterno.`);
  return { bytes, geometry, checks };
}
