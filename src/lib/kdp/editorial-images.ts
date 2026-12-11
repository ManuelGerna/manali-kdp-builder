export type ImagePlacement = { scope: "group" | "chapter"; subsection_id: string | null; edge: "before" | "after" };

export function readImagePlacement(notes: string | null): ImagePlacement | null {
  try {
    const p = JSON.parse(notes ?? "{}").placement;
    return p && ["group", "chapter"].includes(p.scope) && ["before", "after"].includes(p.edge) &&
      (p.subsection_id === null || typeof p.subsection_id === "string") ? p : null;
  } catch { return null; }
}

export function leadingEditorialImages(blocks: { block_type: string; editor_notes: string | null }[]) {
  const firstText = blocks.findIndex(block => {
    const placement = readImagePlacement(block.editor_notes);
    return block.block_type !== "image" || placement?.scope !== "group" || placement.edge !== "before";
  });
  return firstText === -1 ? blocks.length : firstText;
}

export type ImagePageBreak = "inherit" | "next" | "same";

export function editorialImagePageBreak(notes: string | null): ImagePageBreak {
  try {
    const value = JSON.parse(notes ?? "{}")?.pageBreakAfter;
    if (value === "next" || value === "same") return value;
  } catch { /* Legacy notes may be plain text. */ }
  return "inherit";
}

export function imageBreakAfter(choice: ImagePageBreak, defaultBreak: boolean) {
  return choice === "next" || (choice === "inherit" && defaultBreak);
}

export function editorialImageStyle(notes: string | null) {
  let value: { size?: string; align?: string } = {};
  try { value = JSON.parse(notes ?? "{}") ?? {}; } catch { /* legacy notes */ }
  return {
    size: ["small", "medium", "text"].includes(value.size ?? "") ? value.size! : "text",
    align: ["left", "center", "right"].includes(value.align ?? "") ? value.align! : "center",
  };
}

export async function validateEditorialImage(file: File) {
  if (!file.size || file.size > 3 * 1024 * 1024) throw new Error("Scegli un PNG/JPG fino a 3 MB.");
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const png = [137,80,78,71,13,10,26,10].every((n, i) => bytes[i] === n);
  const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (png && file.type === "image/png") return { extension: "png", mimeType: "image/png" };
  if (jpg && file.type === "image/jpeg") return { extension: "jpg", mimeType: "image/jpeg" };
  throw new Error("Il file deve essere un'immagine PNG o JPG valida.");
}
