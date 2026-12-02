"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { coverGeometry } from "@/lib/kdp/print-specs";
import { COVER_BLEED, SPINE_SAFE } from "@/lib/kdp/print-specs";

type Geometry = ReturnType<typeof coverGeometry>;

function CoverGuides({ geometry }: { geometry: Geometry }) {
  const { width, height, spineLeft, spineRight, barcode } = geometry;
  return (
    <div aria-hidden="true" className="print-cover-guides">
      <div className="print-trim-guide" style={{ inset: `${COVER_BLEED / height * 100}% ${COVER_BLEED / width * 100}%` }} />
      <div className="print-trim-guide print-safe-guide" style={{ inset: `${2 * COVER_BLEED / height * 100}% ${2 * COVER_BLEED / width * 100}%` }} />
      {[spineLeft, spineRight].map(x => <div className="print-spine-guide" key={x} style={{ left: `${x / width * 100}%` }} />)}
      {[spineLeft + SPINE_SAFE, spineRight - SPINE_SAFE, spineLeft - COVER_BLEED, spineRight + COVER_BLEED].map((x, index) =>
        <div className="print-spine-guide print-safe-guide" key={index} style={{ left: `${x / width * 100}%` }} />)}
      <div className="print-barcode-guide" style={{ left: `${barcode.x / width * 100}%`, bottom: `${barcode.y / height * 100}%`,
        width: `${barcode.width / width * 100}%`, height: `${barcode.height / height * 100}%` }}>Barcode</div>
    </div>
  );
}

function PdfPage({ pdf, number, zoom, guides }: { pdf: PDFDocumentProxy; number: number; zoom: number; guides?: Geometry }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    setError(false);
    let cancelled = false;
    let cancel: (() => void) | undefined;
    pdf.getPage(number).then(page => {
      if (cancelled || !canvas.current) return;
      const viewport = page.getViewport({ scale: zoom * devicePixelRatio });
      canvas.current.width = viewport.width;
      canvas.current.height = viewport.height;
      canvas.current.style.width = `${viewport.width / devicePixelRatio}px`;
      const task = page.render({ canvas: canvas.current, viewport });
      cancel = () => task.cancel();
      return task.promise;
    }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; cancel?.(); };
  }, [pdf, number, zoom]);
  return (
    <figure className="print-pdf-page">
      <div className="print-pdf-sheet">
        <canvas aria-label={`Pagina PDF ${number}`} ref={canvas} role="img" />
        {guides && !error ? <CoverGuides geometry={guides} /> : null}
      </div>
      <figcaption>{error ? "Impossibile renderizzare la pagina." : `Pagina fisica ${number}`}</figcaption>
    </figure>
  );
}

export function PdfPreview({ src, geometry }: { src: string; geometry?: Geometry }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [error, setError] = useState(false);
  const [page, setPage] = useState(1);
  const [spread, setSpread] = useState(false);
  const [guides, setGuides] = useState(true);
  const [zoom, setZoom] = useState(geometry ? 0.72 : 0.9);
  useEffect(() => {
    let active = true;
    let destroy: (() => void) | undefined;
    // PDF.js ships a bundled ES module. Load it as an asset to avoid wrapping
    // its internal Webpack runtime in the application's Webpack runtime.
    const moduleUrl = new URL("pdfjs-dist/legacy/build/pdf.mjs", import.meta.url).toString();
    const loadPdf = import(/* webpackIgnore: true */ moduleUrl) as Promise<typeof import("pdfjs-dist")>;
    loadPdf.then(module => {
      if (!active) return;
      module.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const task = module.getDocument({ url: src, isEvalSupported: false, useSystemFonts: false, disableFontFace: false });
      destroy = () => { void task.destroy().catch(() => undefined); };
      return task.promise.then(document => { if (active) setPdf(document); });
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; destroy?.(); };
  }, [src]);
  if (error) return <p role="alert">Anteprima non disponibile. Scarica il PDF per aprirlo nel tuo lettore.</p>;
  if (!pdf) return <p role="status">Apertura PDF…</p>;
  const step = spread && page > 1 ? 2 : 1;
  return (
    <div className="print-preview">
      <div className="toolbar print-preview-controls">
        <button className="secondary-button" disabled={page <= 1} onClick={() => setPage(Math.max(1, page - (spread ? 2 : 1)))} type="button">Indietro</button>
        <label>Pagina <input aria-label="Pagina fisica" type="number" min={1} max={pdf.numPages} value={page}
          onChange={event => {
            const target = Math.min(pdf.numPages, Math.max(1, Math.trunc(Number(event.target.value) || 1)));
            setPage(spread && target > 1 ? target - target % 2 : target);
          }} /></label>
        <span>di {pdf.numPages}</span>
        <button className="secondary-button" type="button" disabled={page + step > pdf.numPages} onClick={() => setPage(page + step)}>Avanti</button>
        <label>Zoom <select value={zoom} onChange={event => setZoom(Number(event.target.value))}>
          {[0.5, 0.72, 0.9, 1.25, 1.75].map(value => <option value={value} key={value}>{Math.round(value * 100)}%</option>)}
        </select></label>
        {geometry ? <label><input checked={guides} type="checkbox" onChange={event => setGuides(event.target.checked)} /> Guide di stampa</label> :
          <label><input checked={spread} type="checkbox" onChange={event => {
            setSpread(event.target.checked);
            if (event.target.checked && page > 1) setPage(page - page % 2);
          }} /> Doppia pagina</label>}
      </div>
      <div className="print-preview-scroll">
        <PdfPage key={page} pdf={pdf} number={page} zoom={zoom} guides={guides ? geometry : undefined} />
        {step === 2 && page < pdf.numPages ? <PdfPage key={page + 1} pdf={pdf} number={page + 1} zoom={zoom} /> : null}
      </div>
    </div>
  );
}
