import type { Json } from "@/types/database";

export const titleElements = [
  ["series","Collana"], ["volume","Numero volume"], ["title","Titolo"], ["subtitle","Sottotitolo"],
  ["author","Autore"], ["brand","Marchio editoriale"], ["symbol","Simbolo o illustrazione"], ["logo","Logo della collana"], ["year","Anno"],
] as const;
export type TitleElement = typeof titleElements[number][0];
export type EditorialPrint = {
  hidden: TitleElement[];
  copyright: string;
  dedication: string;
  symbol: string;
  recto: boolean;
  chaptersOnNewPage: boolean;
};

export function readEditorialPrint(value: Json | undefined): EditorialPrint {
  const record = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const hidden = Array.isArray(record.hidden) ? record.hidden : [];
  return {
    hidden: titleElements.map(([key]) => key).filter(key => hidden.includes(key)),
    copyright: typeof record.copyright === "string" ? record.copyright : "",
    dedication: typeof record.dedication === "string" ? record.dedication : "",
    symbol: typeof record.symbol === "string" ? record.symbol : "",
    recto: record.recto === true,
    chaptersOnNewPage: record.chaptersOnNewPage === true,
  };
}

export function publicationYear(fields: Record<string, string>) {
  return fields.publicationYear || fields.publicationDate?.slice(0,4) || "";
}
