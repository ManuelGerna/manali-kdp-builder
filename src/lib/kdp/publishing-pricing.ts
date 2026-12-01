import { physicalPageCount, printSpecs, type PrintConfig } from "./print-specs";

export const KDP_RATES_CHECKED = "2026-11-30";
export const kdpPricingLinks = {
  royalty: "https://kdp.amazon.com/it_IT/help/topic/G201834330",
  cost: "https://kdp.amazon.com/it_IT/help/topic/G201834340",
  calculator: "https://kdp.amazon.com/it_IT/royalty-calculator",
};
type Rate = {
  currency: string; threshold: number;
  blackShort: readonly number[]; black: readonly number[];
  premiumShort: readonly number[]; premium: readonly number[]; standard: readonly number[];
};
const euro: Rate = { currency: "EUR", threshold: 9.99, blackShort: [2.05, 2.48], black: [.75, .012, .016],
  premiumShort: [2.85, 3.61], premium: [.75, .0525, .0715], standard: [.75, .024, .035] };
const uk: Rate = { currency: "GBP", threshold: 7.99, blackShort: [1.93, 2.15], black: [.85, .01, .012],
  premiumShort: [2.59, 3.24], premium: [.85, .0435, .0598], standard: [.85, .02, .027] };
const usa: Rate = { currency: "USD", threshold: 9.99, blackShort: [2.30, 2.84], black: [1, .012, .017],
  premiumShort: [3.60, 4.20], premium: [1, .065, .08], standard: [1, .0255, .0402] };
const rates: Record<string, Rate> = { "Amazon.it": euro, "Amazon.de": euro, "Amazon.fr": euro, "Amazon.es": euro, "Amazon.co.uk": uk, "Amazon.com": usa };
const round = (number: number) => Math.round((number + Number.EPSILON) * 100) / 100;
const ceilCent = (number: number) => Math.ceil(number * 100 - 0.0000001) / 100;

export function kdpCurrency(market: string) { return rates[market]?.currency ?? null; }

export function costOfPrint(market: string, config: PrintConfig, pages: number): number | null {
  const rate = rates[market];
  if (!rate || !Number.isInteger(pages) || physicalPageCount(pages) !== pages) return null;
  let spec;
  try { spec = printSpecs(config); } catch { return null; }
  if (pages < spec.minPages || pages > spec.maxPages) return null;
  const wide = spec.trim[0] > 6.12 || spec.trim[1] > 9 ? 1 : 0;
  switch (config.interior_type) {
    case "black_and_white": return pages <= 108 ? rate.blackShort[wide] : round(rate.black[0] + rate.black[1 + wide] * pages);
    case "standard_color": return round(rate.standard[0] + rate.standard[1 + wide] * pages);
    case "premium_color": return pages <= 40 ? rate.premiumShort[wide] : round(rate.premium[0] + rate.premium[1 + wide] * pages);
    default: return null;
  }
}

export function calculatePaperback(market: string, printCost: number, list: number, copies = 0, ads = 0, other = 0, vat?: number) {
  const rate = rates[market];
  if (!rate || ![printCost, list, copies, ads, other].every(value => Number.isFinite(value) && value >= 0)) return null;
  const share = list >= rate.threshold ? .6 : .5;
  const minimum50 = ceilCent(printCost / .5);
  const minimum = minimum50 < rate.threshold ? minimum50 : Math.max(rate.threshold, ceilCent(printCost / .6));
  const royalty = round(list * share - printCost);
  const monthly = round(royalty * copies);
  return { share, royalty, minimum, monthly, profit: round(monthly - ads - other), margin: list > 0 ? royalty / list : null,
    breakEven: royalty > 0 ? Math.ceil((ads + other) / royalty) : ads + other === 0 && royalty >= 0 ? 0 : null,
    maxAd: Math.max(0, royalty), gross: vat !== undefined && Number.isFinite(vat) && vat >= 0 && vat <= 100 ? round(list * (1 + vat / 100)) : null,
    currency: rate.currency };
}
