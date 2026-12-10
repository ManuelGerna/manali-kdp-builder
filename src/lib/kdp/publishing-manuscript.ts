import { hashFile } from "./print-editions";
import { buildPrintSource, type PrintSnapshot } from "./print-source";

export const CHUNK_BYTES = 72_000;
export const MAX_CHUNKS = 8;

export function manuscriptForAnalysis(snapshot: PrintSnapshot) {
  const source = buildPrintSource(snapshot);
  const segments = [...source.front, ...source.items].flatMap(item => {
    if (item.kind === "heading") return [item.text];
    if (item.kind !== "text" && item.kind !== "label") return [];
    return [item.content.map(node => node.type === "text" ? node.text : node.attrs.ending).join("")];
  });
  const fullText = segments.join("\n\n");
  return { segments, hash: hashFile(fullText), characters: fullText.length };
}

export function splitManuscript(segments: string[]) {
  const groups: string[] = [];
  let group = "";
  let size = 0;
  const push = () => {
    if (group.length) groups.push(group);
    group = "";
    size = 0;
    if (groups.length > MAX_CHUNKS) throw new Error("Il manoscritto supera il limite integrale di questa analisi. Il flusso manuale resta disponibile.");
  };
  for (const [index, segment] of segments.entries()) {
    const value = (index ? "\n\n" : "") + segment;
    const bytes = Buffer.byteLength(value);
    if (bytes <= CHUNK_BYTES) {
      if (size + bytes > CHUNK_BYTES) push();
      group += value;
      size += bytes;
    } else {
      for (const character of value) {
        const bytes = Buffer.byteLength(character);
        if (size + bytes > CHUNK_BYTES) push();
        group += character;
        size += bytes;
      }
    }
  }
  push();
  return groups;
}
