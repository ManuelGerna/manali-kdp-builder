export const POINTS_PER_INCH = 72;
export const COVER_BLEED = 0.125;
export const SPINE_SAFE = 0.0625;
export const SPINE_TEXT_MINIMUM = 80;

const sizes = {
  "5x8": [5, 8],
  "6x9": [6, 9],
  "8.5x11": [8.5, 11],
} as const;

export type PrintConfig = {
  trim_size: string;
  bleed: boolean;
  interior_type: string;
  paper_type: string;
};

export function printSpecs(config: PrintConfig) {
  const trim = sizes[config.trim_size as keyof typeof sizes];
  if (!trim) throw new Error("Formato non supportato dall’impaginazione definitiva.");
  if (config.bleed) throw new Error("L’interno con smarginatura richiede ancora il renderer tecnico.");
  const large = config.trim_size === "8.5x11";
  let limits: readonly [number, number, number];
  if (config.interior_type === "black_and_white" && config.paper_type === "cream") {
    limits = [24, large ? 550 : 776, 0.0025];
  } else if (config.paper_type === "white") {
    switch (config.interior_type) {
      case "black_and_white": limits = [24, large ? 590 : 828, 0.002252]; break;
      case "standard_color": limits = [72, large ? 590 : 600, 0.002252]; break;
      case "premium_color": limits = [24, large ? 590 : 828, 0.002347]; break;
      default: throw new Error("Combinazione carta/inchiostro non supportata.");
    }
  } else {
    throw new Error("Combinazione carta/inchiostro non supportata.");
  }
  return { trim, minPages: limits[0], maxPages: limits[1], spinePerPage: limits[2] };
}

export function gutterMinimum(pages: number) {
  if (pages <= 150) return 0.375;
  if (pages <= 300) return 0.5;
  if (pages <= 500) return 0.625;
  if (pages <= 700) return 0.75;
  return 0.875;
}

export function physicalPageCount(pages: number) {
  return pages + pages % 2;
}

export function coverGeometry(config: PrintConfig, pages: number) {
  const { trim: [trimWidth, trimHeight], spinePerPage, minPages, maxPages } = printSpecs(config);
  if (!Number.isInteger(pages) || pages % 2 || pages < minPages || pages > maxPages) {
    throw new Error("Il conteggio fisico dell’interno non rispetta i limiti KDP.");
  }
  const spine = pages * spinePerPage;
  const spineLeft = COVER_BLEED + trimWidth;
  return {
    width: 2 * trimWidth + spine + 2 * COVER_BLEED,
    height: trimHeight + 2 * COVER_BLEED,
    trimWidth, trimHeight, spine, spineLeft, spineRight: spineLeft + spine,
    barcode: { x: spineLeft - 2 - 0.25, y: COVER_BLEED + 0.25, width: 2, height: 1.2 },
    spineTextAllowed: pages >= SPINE_TEXT_MINIMUM,
  };
}
