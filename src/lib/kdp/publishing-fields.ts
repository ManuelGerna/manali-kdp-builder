export const marketplaces = ["Amazon.it", "Amazon.de", "Amazon.fr", "Amazon.es", "Amazon.co.uk", "Amazon.com"] as const;
export type Marketplace = typeof marketplaces[number];
export const keywordKeys = ["keyword1", "keyword2", "keyword3", "keyword4", "keyword5", "keyword6", "keyword7"] as const;
export const categoryKeys = ["category1", "category2", "category3"] as const;
const aiChoices = ["Nessun contenuto IA", "Assistito o rivisto con IA", "Generato con IA", "Non applicabile"];

type Field = { key: string; label: string; max: number; options?: readonly string[]; multiline?: boolean };
const field = (key: string, label: string, max = 200, extra?: Partial<Field>): Field => ({ key, label, max, ...extra });
const choice = (key: string, label: string, options: readonly string[]) => field(key, label, 100, { options });

export const detailFields = [
  field("language", "Lingua", 65), field("title", "Titolo"), field("subtitle", "Sottotitolo"), field("series", "Collana"),
  field("volume", "Numero volume", 20), field("edition", "Numero edizione", 16), field("author", "Autore"),
  field("contributors", "Collaboratori e ruoli"), field("description", "Descrizione Amazon (testo o HTML KDP)", 4000, { multiline: true }),
  choice("rights", "Diritti di pubblicazione", ["Detengo i diritti necessari", "Opera di dominio pubblico"]),
  field("audience", "Pubblico principale"), choice("explicit", "Titolo o immagini sessualmente espliciti", ["No", "Sì"]),
  field("age", "Età di lettura, se pertinente", 60), choice("marketplace", "Marketplace principale", marketplaces),
  ...categoryKeys.map((key, index) => field(key, `Categoria ${index + 1}`)),
  ...keywordKeys.map((key, index) => field(key, `Keyword ${index + 1}`, 50)),
  choice("classification", "Classificazione", ["Nessuna classificazione speciale", "Libro a basso contenuto", "Caratteri grandi", "Da verificare in KDP"]),
];
export const printFields = [
  choice("isbnMode", "Opzione ISBN", ["ISBN proprio", "ISBN gratuito KDP", "Senza ISBN se consentito"]),
  field("isbn", "ISBN-13", 20), field("imprint", "Imprint o editore"),
  field("publicationDate", "Data di pubblicazione o uscita (AAAA-MM-GG)", 10),
  choice("finish", "Finitura copertina", ["Opaca", "Lucida"]),
  choice("aiText", "Testo", aiChoices), choice("aiImages", "Immagini interne e copertina", aiChoices),
  choice("aiTranslation", "Traduzioni", aiChoices),
  field("aiDetails", "Dettagli sui contenuti generati da dichiarare in KDP", 700, { multiline: true }),
];
export const priceFields = [
  choice("territories", "Territori", ["Tutti i territori in cui detengo i diritti", "Singoli territori"]),
  field("territoryList", "Elenco dei territori, se necessario"),
  field("price", "Prezzo di listino al netto IVA", 12),
  field("printCost", "Costo di stampa effettivo indicato da KDP (facoltativo)", 12),
  choice("expanded", "Distribuzione estesa", ["No", "Sì, se ammessa in KDP"]),
];
export const supplementalFields = [
  field("brand", "Marchio editoriale"), field("publicationYear", "Anno di pubblicazione", 4),
  field("blurb", "Testo della quarta", 1800, { multiline: true }),
  field("positioning", "Posizionamento commerciale", 600, { multiline: true }),
  field("marketNotes", "Note manuali su concorrenti ed evidenze", 1800, { multiline: true }),
];
export const allFields = [...detailFields, ...printFields, ...priceFields, ...supplementalFields];
export const bookIdentityFields = ["title", "subtitle", "author"] as const;
export const editorialMetadataFields = ["series", "volume", "contributors", "brand", "edition", "publicationYear", "isbnMode", "isbn", "imprint"] as const;
export const centralizedFields: readonly string[] = [...bookIdentityFields, "language", ...editorialMetadataFields];
export const commercialKeys = ["title", "subtitle", "description", "audience", "price", ...categoryKeys, ...keywordKeys, "blurb", "positioning"];
export const publicationStatuses = {
  preparing: "Da preparare", ready: "Pronto per invio", submitted: "Inviato a KDP", review: "In revisione Amazon",
  published: "Pubblicato", correction: "Da correggere", withdrawn: "Ritirato",
} as const;
export type PublicationStatus = keyof typeof publicationStatuses;

export type Metadata = { values: Record<string, string>; approved: string[] };
export const confirmations = {
  identity: "Titolo, sottotitolo, autore e collana corrispondono ai file e al manoscritto",
  categories: "Categorie e classificazione ricontrollate nel selettore KDP",
  rights: "Diritti, territori e dichiarazioni IA confermati",
  files: "Ho verificato questo pacchetto in Amazon Print Previewer",
  price: "Prezzo, costo stampa e impostazioni di vendita controllati in KDP",
};

const htmlTags = new Set(["b", "strong", "em", "i", "u", "br", "p", "h4", "h5", "h6", "ol", "ul", "li"]);

export function sanitizeKdpDescription(html: string) {
  // Strip active markup, attributes and comments. Escape stray angle brackets.
  return html.replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(script|style|iframe|object|svg|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
    .split(/(<\/?[a-z][^<>]*>)/gi)
    .map(token => {
      const tag = /^<(\/?)([a-z][a-z0-9]*)\b[^<>]*>$/i.exec(token);
      if (!tag) return token.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      const name = tag[2].toLowerCase();
      if (!htmlTags.has(name) || (name === "br" && tag[1])) return "";
      return `<${tag[1]}${name}>`;
    }).join("");
}

const textOnly = (value: string) => value.replace(/<[^>]*>/g, " ").replace(/&[a-z\d#]+;/gi, " ");
const commercialProhibited = /(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.\w{2,}|\bbest[ -]?seller\b|\b(?:acquista ora|buy now|spedizione gratuita|free shipping|offerta limitata|limited offer)\b|[€$£]\s*\d|\d\s*(?:€|eur|usd|gbp)\b)/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function kdpDecimal(value: string) {
  return /^\d{1,6}(?:[.,]\d{1,2})?$/.test(value) ? Number(value.replace(",", ".")) : null;
}

export function isIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

function validIsbn(value: string) {
  const digits = value.replace(/[ -]/g, "");
  return /^(978|979)\d{10}$/.test(digits) &&
    [...digits].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1), 0) % 10 === 0;
}

export function validateMetadata(input: unknown): Metadata {
  if (!isRecord(input) || !isRecord(input.values) || !Array.isArray(input.approved)) throw new Error("Metadati non validi.");
  if (Object.keys(input.values).some(key => !allFields.some(spec => spec.key === key))) throw new Error("Campi metadati non ammessi.");
  const fields: Record<string, string> = {};
  let descriptionChanged = false;
  for (const spec of allFields) {
    const raw = input.values[spec.key] ?? "";
    if (typeof raw !== "string" || raw.length > spec.max || (spec.options && raw && !spec.options.includes(raw))) {
      throw new Error(`${spec.label}: valore non ammesso o oltre il limite di ${spec.max} caratteri.`);
    }
    let value = raw.trim();
    if (spec.key === "description") {
      const clean = sanitizeKdpDescription(value);
      descriptionChanged = clean !== value;
      value = clean;
    }
    if (value.length > spec.max) throw new Error(`${spec.label}: limite di caratteri dopo la sanitizzazione superato.`);
    if (commercialKeys.includes(spec.key) && spec.key !== "price" && commercialProhibited.test(textOnly(value))) {
      throw new Error(`${spec.label}: rimuovi link, prezzi o affermazioni promozionali vietate.`);
    }
    if (spec.key !== "description" && /[<>]/.test(value) && !categoryKeys.some(key => key === spec.key)) {
      throw new Error(`${spec.label}: usa solo testo semplice.`);
    }
    fields[spec.key] = value;
  }
  if (fields.title.length + fields.subtitle.length > 200) throw new Error("Titolo e sottotitolo insieme superano 200 caratteri.");
  for (const keys of [keywordKeys, categoryKeys]) {
    const values = keys.map(key => fields[key].normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ")).filter(Boolean);
    if (new Set(values).size !== values.length) throw new Error("Le keyword e le categorie devono essere distinte.");
  }
  if (fields.isbn && !validIsbn(fields.isbn)) throw new Error("ISBN-13 o cifra di controllo non validi.");
  if (fields.publicationDate && !isIsoDate(fields.publicationDate)) throw new Error("Data di pubblicazione non valida.");
  if (fields.publicationYear && !/^[1-9]\d{3}$/.test(fields.publicationYear)) throw new Error("Inserisci un anno di pubblicazione di quattro cifre.");
  if (fields.price && (kdpDecimal(fields.price) ?? 0) <= 0) throw new Error("Inserisci un prezzo di listino positivo.");
  if (fields.printCost && (kdpDecimal(fields.printCost) ?? 0) <= 0) throw new Error("Inserisci un costo stampa positivo.");
  return { values: fields, approved: [...new Set(input.approved.filter((key): key is string =>
    typeof key === "string" && commercialKeys.includes(key) && Boolean(fields[key]) && (key !== "description" || !descriptionChanged)))] };
}

export function missingMetadata(metadata: Metadata) {
  const { values, approved } = metadata;
  const required = ["language", "title", "author", "description", "rights", "explicit", "marketplace", "category1",
    "classification", "isbnMode", "finish", "aiText", "aiImages", "aiTranslation", "territories", "price", "expanded"];
  if (values.isbnMode === "ISBN proprio") required.push("isbn", "imprint");
  if ([values.aiText, values.aiImages, values.aiTranslation].includes("Generato con IA")) required.push("aiDetails");
  if (values.territories === "Singoli territori") required.push("territoryList");
  const missing = allFields.filter(spec => required.includes(spec.key) && !values[spec.key]).map(spec => spec.label);
  if (values.classification === "Da verificare in KDP") missing.push("Classificazione KDP");
  if (!textOnly(values.description ?? "").trim()) missing.push("Testo della descrizione");
  for (const spec of allFields) {
    if (commercialKeys.includes(spec.key) && values[spec.key] && !supplementalFields.some(field => field.key === spec.key) && !approved.includes(spec.key)) {
      missing.push(`Approva ${spec.label}`);
    }
  }
  return [...new Set(missing)];
}

export function amazonUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      marketplaces.some(market => [market.toLowerCase(), `www.${market.toLowerCase()}`].includes(url.hostname));
  } catch { return false; }
}
