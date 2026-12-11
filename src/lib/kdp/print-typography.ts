import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import type { PDFDocument, PDFFont } from "pdf-lib";
import type { LiteralInline } from "@/lib/kdp/editorial-text-v2";

type Face = { font: PDFFont; chars: Set<number> };
export type FontFamily = Face[];
const editorialMarkers: Record<string, readonly [number, number, number]> = {
  "🔴": [0.76, 0.13, 0.16],
  "🟠": [0.9, 0.41, 0.09],
  "🟤": [0.46, 0.27, 0.16],
};
export type PrintSpan = { text: string; font: PDFFont; width: number; marker?: readonly [number, number, number] };
export type PrintLine = { spans: PrintSpan[]; width: number };

const files = new Map<string, Promise<Buffer>>();

export async function embedPrintFamily(pdf: PDFDocument, family: string, weight: number, style = "normal"): Promise<FontFamily> {
  pdf.registerFontkit(fontkit);
  return Promise.all(["latin", "latin-ext"].map(async subset => {
    const file = join(process.cwd(), "node_modules", "@fontsource", family, "files", `${family}-${subset}-${weight}-${style}.woff`);
    if (!files.has(file)) files.set(file, readFile(file));
    const font = await pdf.embedFont(await files.get(file)!, { subset: true });
    return { font, chars: new Set(font.getCharacterSet()) };
  }));
}

export function printText(text: string): LiteralInline[] {
  return text.split(/(\r\n|\r|\n)/).filter(Boolean).map(part =>
    part === "\r\n" || part === "\r" || part === "\n"
      ? { type: "hardBreak", attrs: { ending: part } }
      : { type: "text", text: part },
  );
}

export function wrapPrintText(
  content: LiteralInline[],
  regular: FontFamily,
  bold: FontFamily,
  size: number,
  maxWidth: number,
  drawEditorialMarkers = false,
  slanted?: { italic: FontFamily; boldItalic: FontFamily },
): PrintLine[] {
  const lines: PrintLine[] = [];
  let line: PrintLine = { spans: [], width: 0 };
  function endLine() {
    lines.push(line);
    line = { spans: [], width: 0 };
  }
  function createSpans(value: string, family: FontFamily) {
    const runs: Omit<PrintSpan, "width">[] = [];
    for (const character of value) {
      const code = character.codePointAt(0)!;
      const face = family.find(candidate => candidate.chars.has(code));
      const marker = drawEditorialMarkers ? editorialMarkers[character] : undefined;
      if (!face && marker) {
        runs.push({ text: character, font: family[0].font, marker });
        continue;
      }
      if (!face) throw new Error(`Carattere non disponibile nel font incorporato: U+${code.toString(16).toUpperCase().padStart(4, "0")} (${character}).`);
      const previous = runs.at(-1);
      if (previous?.font === face.font && !previous.marker) previous.text += character;
      else runs.push({ text: character, font: face.font });
    }
    return runs.map(run => ({ ...run, width: run.marker ? size : run.font.widthOfTextAtSize(run.text, size) }));
  }
  function append(spans: PrintSpan[]) {
    for (const span of spans) {
      line.spans.push(span);
      line.width += span.width;
    }
  }
  let literal = "";
  for (const run of content) {
    if (run.type === "hardBreak") {
      endLine();
      continue;
    }
    const strong = run.marks?.some(mark => mark.type === "bold");
    const italic = run.marks?.some(mark => mark.type === "italic");
    const family = italic && slanted ? (strong ? slanted.boldItalic : slanted.italic) : strong ? bold : regular;
    for (const token of run.text.match(/[^ \t]+|[ \t]+/gu) ?? []) {
      // Tabs retain their position as four printable spaces. Soft wrapping only changes line geometry.
      const printable = token.replaceAll("\t", "    ");
      literal += printable;
      const spans = createSpans(printable, family);
      const width = spans.reduce((sum, span) => sum + span.width, 0);
      if (width <= maxWidth) {
        if (line.width + width > maxWidth) endLine();
        append(spans);
      } else {
        for (const char of printable) {
          const glyph = createSpans(char, family);
          if (glyph[0].width > maxWidth) throw new Error("Gabbia troppo stretta per il testo.");
          if (line.width + glyph[0].width > maxWidth) endLine();
          append(glyph);
        }
      }
    }
  }
  endLine();
  if (lines.flatMap(row => row.spans).map(span => span.text).join("") !== literal) {
    throw new Error("Il controllo di integrità del testo impaginato è fallito.");
  }
  return lines;
}
