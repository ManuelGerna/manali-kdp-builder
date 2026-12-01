"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { calculatePaperback, costOfPrint, KDP_RATES_CHECKED, kdpPricingLinks } from "@/lib/kdp/publishing-pricing";
import type { PublishingEdition } from "@/lib/kdp/publishing-repository";

export function PricingCalculator({ edition, market, listPrice, suggestion, override = "" }: {
  edition?: PublishingEdition; market: string; listPrice: string; suggestion?: number; override?: string;
}) {
  const [inputs, setInputs] = useState({ list: listPrice.replace(",", "."), copies: "", ads: "", costs: "", override: override.replace(",", "."), vat: "" });
  const number = (name: keyof typeof inputs) => Number(inputs[name] || 0);
  const estimated = edition ? costOfPrint(market, edition.config, edition.pages) : null;
  const actual = inputs.override ? number("override") : estimated;
  const result = actual !== null && edition && inputs.list ? calculatePaperback(market, actual, number("list"), number("copies"),
    number("ads"), number("costs"), inputs.vat ? number("vat") : undefined) : null;
  const money = (amount: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: result?.currency ?? ("Amazon.co.uk" === market ? "GBP" : "Amazon.com" === market ? "USD" : "EUR") }).format(amount);
  const fields = [
    ["list", "Prezzo di listino KDP al netto IVA"], ["vat", "IVA (%) per stimare il prezzo al pubblico"],
    ["override", "Costo stampa effettivo mostrato da KDP"], ["copies", "Copie mensili simulate"],
    ["ads", "Budget pubblicitario mensile"], ["costs", "Altri costi mensili"],
  ] as const;
  return (
    <Card title="Prezzo e redditività">
      <p className="page-copy">Simulazione paperback · {market || "seleziona il marketplace"} · tariffe verificate il {KDP_RATES_CHECKED}. {edition ? `${edition.pages} pagine fisiche · ${edition.config.trim_size} · ${edition.config.interior_type} · ${edition.config.paper_type}` : "Genera l’interno per ottenere il numero effettivo di pagine."}</p>
      {suggestion ? <p>Prezzo suggerito dall’IA, al netto IVA · <strong>{money(suggestion)}</strong></p> : null}
      {estimated !== null && !inputs.list ? <p>Costo stampa stimato · <strong>{money(estimated)}</strong></p> : null}
      <div className="publishing-fields-grid">
        {fields.map(([key, label]) => <label className="field" key={key}><span>{label}</span>
          <input type="number" min={0} max={key === "vat" ? 100 : undefined} step={key === "copies" ? 1 : .01}
            value={inputs[key]} onChange={event => setInputs(previous => ({ ...previous, [key]: event.target.value }))} />
        </label>)}
      </div>
      {result && <dl className="publishing-economics">
        {[
          ["Costo stampa stimato", estimated === null ? "Non disponibile" : money(estimated)],
          ["Costo usato nella simulazione", money(actual!)], ["Prezzo al pubblico IVA inclusa", result.gross === null ? "Inserisci l’aliquota" : money(result.gross)],
          ["Listino minimo stimato", money(result.minimum)], ["Royalty a copia", money(result.royalty)],
          ["Aliquota royalty", `${result.share * 100}%`], ["Margine sul listino", result.margin === null ? "—" : `${(result.margin * 100).toFixed(1)}%`],
          ["Royalty mensili simulate", money(result.monthly)], ["Utile operativo prima delle imposte", money(result.profit)],
          ["Copie per il pareggio", result.breakEven ?? "Non raggiungibile"], ["Massimo pubblicitario per vendita a pareggio", money(result.maxAd)],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      {edition && <div className="publishing-stack"><strong>Confronto inchiostri a parità di pagine</strong>
        {([["black_and_white", "Bianco e nero"], ["standard_color", "Colore standard"], ["premium_color", "Colore Premium"]] as const).map(([ink, label]) => {
          const config = { ...edition.config, interior_type: ink, paper_type: ink === "black_and_white" ? edition.config.paper_type : "white" };
          const cost = costOfPrint(market, config, edition.pages);
          if (cost === null) return null;
          const comparison = calculatePaperback(market, cost, number("list"));
          return <span key={ink}>{label} · carta {config.paper_type === "white" ? "bianca" : "crema"} · {money(cost)} di stampa
            {comparison && number("list") > 0 ? ` · ${money(comparison.royalty)} di royalty a copia` : ""}</span>;
        })}
      </div>}
      <p className="page-copy">Il costo stampa è già sottratto dalla royalty. La stima riguarda il canale Amazon ordinario. Controlla prezzo minimo, IVA e costo effettivo nella schermata KDP.</p>
      <div className="card-actions"><a href={kdpPricingLinks.cost} target="_blank" rel="noreferrer">Tariffe stampa</a>
        <a href={kdpPricingLinks.royalty} target="_blank" rel="noreferrer">Royalty KDP</a>
        <a href={kdpPricingLinks.calculator} target="_blank" rel="noreferrer">Calcolatore Amazon</a></div>
    </Card>
  );
}
