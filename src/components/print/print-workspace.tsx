import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { EditionForm, ExternalCoverInput } from "./edition-controls";
import { PdfPreview } from "./pdf-preview";
import { coverGeometry, printSpecs } from "@/lib/kdp/print-specs";
import { coverSpineCanFitText } from "@/lib/kdp/print-cover";
import { printOptions } from "@/lib/kdp/print-source";
import { EDITION_HISTORY_SIZE, coverCopyVersion, editionReport, isCurrentEdition, readEditions, readPrintSnapshot, snapshotVersion } from "@/lib/kdp/print-editions";
import { createClient, hasSupabaseServerConfig } from "@/lib/supabase/server";

const stateLabels = { passed: "Superato", warning: "Avviso", failed: "Errore bloccante", not_checked: "Non verificato" };

export async function PrintWorkspace({ id, cover = false, history }: { id: string; cover?: boolean; history?: string }) {
  const title = cover ? "Copertina" : "Stampa definitiva";
  if (!hasSupabaseServerConfig()) return <AppShell title={title}><Card title="Configurazione richiesta"><p>Configura Supabase per usare il motore di stampa.</p></Card></AppShell>;
  const client = await createClient();
  const { data } = await client.auth.getUser();
  if (!data.user) redirect("/login");
  const bookResult = await client.from("kdp_books").select("title").eq("id", id).maybeSingle();
  if (bookResult.error || !bookResult.data) notFound();
  const base = `/libri/${id}`;
  try {
    const snapshot = await readPrintSnapshot(client, id);
    if (!snapshot) return (
      <AppShell title={title} eyebrow={bookResult.data.title}>
        <Card title="Flusso editoriale non disponibile"><p>Questo libro usa il proprio flusso di esportazione esistente.</p>
          <Link className="secondary-button" href={`${base}/validazione`}>Apri validazione esistente</Link>
        </Card>
      </AppShell>
    );
    const key = snapshotVersion(snapshot);
    const index = /^\d{1,5}$/.test(history ?? "") ? Number(history) : 0;
    const [latestRows, olderRows] = await Promise.all([
      readEditions(client, id),
      index ? readEditions(client, id, index * EDITION_HISTORY_SIZE) : Promise.resolve(null),
    ]);
    const mapEdition = (rows: typeof latestRows) => rows.slice(0, EDITION_HISTORY_SIZE).flatMap(row => {
      const report = editionReport(row);
      return report ? [{ row, report, current: isCurrentEdition(report, key, cover ? coverCopyVersion(snapshot) : undefined) }] : [];
    });
    const editions = mapEdition(latestRows);
    const historyRows = olderRows ?? latestRows;
    const visibleHistory = olderRows ? mapEdition(olderRows) : editions;
    const historyLink = (page: number) => `${base}/${cover ? "copertina" : "stampa"}?storico=${page}#storico-stampa`;
    const latest = editions.find(entry => entry.current);
    const archived = Boolean(snapshot.book.archived_at) || snapshot.book.status === "archived";
    const coverEdition = editions.find(entry => entry.current && entry.report.coverMode);
    const previousCover = editions.find(entry => entry.report.coverMode);
    const config = snapshot.settings;
    const options = printOptions(config.print_options);
    let unsupported = "";
    try {
      printSpecs(config);
      if (config.body_font !== "Lora" || config.heading_font !== "Cormorant Garamond") {
        unsupported = "Il motore definitivo richiede Lora per il corpo e Cormorant Garamond per i titoli.";
      }
    } catch (error) { unsupported = (error as Error).message; }
    const geometry = latest && !unsupported ? coverGeometry(config, latest.report.pages) : undefined;
    const showSpine = cover && geometry ? await coverSpineCanFitText(geometry) : false;
    const file = (version: string, kind: string, preview = false) => `${base}/stampa/file?version=${version}&file=${kind}${preview ? "&preview=1" : ""}`;
    const active = cover ? coverEdition : latest;
    const previewSrc = active ? file(active.row.id, cover ? "cover" : "interior", true) : undefined;
    return (
      <AppShell title={title} eyebrow={snapshot.book.title} description={cover ?
        "Importa una copertina completa o componila da due grafiche usando le misure dell’interno archiviato." :
        "Impagina il manoscritto, visualizza il PDF effettivo e conserva una versione verificabile dei file."}
      actions={<><Link className="secondary-button" href={`${base}/${cover ? "stampa" : "impostazioni"}`}>{cover ? "Interno definitivo" : "Formato, font e margini"}</Link>
        {!cover ? <Link className="secondary-button" href={`${base}/copertina`}>Gestisci copertina</Link> : null}</>}>
        <div className="print-workspace">
          {archived ? <p className="form-note form-note-warning">Libro archiviato. Le versioni precedenti restano consultabili.</p> : null}
          {unsupported ? <p className="form-note form-note-error" role="alert">{unsupported}</p> : null}
          {!cover ? <div className="grid two">
            <Card title="Stile e impaginazione">
              <EditionForm bookId={id} mode="settings" label="Salva impostazioni di stampa" disabled={archived} key={config.updated_at}>
                <input name="settingsRevision" type="hidden" value={config.updated_at} />
                <div className="form-compact-grid">
                  <label className="field"><span>Preset</span><select name="preset" defaultValue={options.preset}>
                    <option value="classic">Classico</option><option value="ornamental">Ornamentale</option><option value="essential">Essenziale</option>
                  </select></label>
                  <label className="field"><span>Livelli indice</span><select name="tocLevel" defaultValue={options.tocLevel}>
                    <option value="0">Disattivato</option><option value="1">Sezioni</option><option value="2">Sezioni e sottosezioni</option>
                  </select></label>
                </div>
                <label><input name="pageNumbering" defaultChecked={config.page_numbering} type="checkbox" /> Numerazione editoriale</label>
                <label><input name="header" defaultChecked={config.header_enabled} type="checkbox" /> Intestazione con il titolo</label>
                <label><input name="footer" defaultChecked={config.footer_enabled} type="checkbox" /> Numero a piè di pagina sul margine esterno</label>
                <label><input name="ornaments" defaultChecked={options.ornaments} type="checkbox" /> Separatori ornamentali</label>
                <label><input name="illustratedOpening" defaultChecked={options.illustratedOpening} type="checkbox" /> Inizia il testo dalla pagina successiva all’immagine di apertura</label>
              </EditionForm>
            </Card>
            <Card title="Generazione PDF interno">
              {!latest && <span id="anteprima-stampa" />}
              <p className="page-copy">{config.trim_size}″ · {config.body_font}, {config.body_font_size} pt · Interlinea {config.line_height}</p>
              {latest ? <p>{latest.report.pages} pagine fisiche. Il testo inizia a pagina fisica {latest.report.manuscriptStart}.</p> : <p>Genera l’interno per conoscere il conteggio fisico e le misure della copertina.</p>}
              <EditionForm bookId={id} mode="interior" label={editions.length ? "Rigenera PDF e anteprima" : "Genera PDF e anteprima"} disabled={archived || Boolean(unsupported)} />
              <Link className="secondary-button" href={`${base}/export/pdf?mode=technical`}>Scarica PDF tecnico diagnostico</Link>
            </Card>
          </div> : null}
          {cover && previousCover && !coverEdition ? <p className="form-note form-note-warning">Copertina precedente da verificare. La configurazione o il contenuto dell’interno è cambiato. Il file precedente è nello storico.</p> : null}
          {cover && geometry && latest ? (
            <div className="grid two">
              <Card title="Dimensioni richieste">
                <p>{geometry.width.toFixed(5)} × {geometry.height.toFixed(3)}″ · dorso {geometry.spine.toFixed(5)}″ · {latest.report.pages} pagine fisiche</p>
                <p className="page-copy">Bleed copertina 0,125″ per lato. {showSpine ? "Dorso con spazio per il testo." : "Dorso senza spazio sufficiente per il testo."}</p>
                <a className="secondary-button" href="https://kdp.amazon.com/cover-calculator" target="_blank" rel="noreferrer">Calcolatore Amazon KDP</a>
              </Card>
              <Card title="Importa PDF completo">
                <p className="page-copy">Una pagina. Massimo 4 MiB complessivi per operazione.</p>
                <EditionForm bookId={id} mode="import" label="Verifica e archivia PDF" disabled={archived}>
                  <input name="sourceEdition" type="hidden" value={latest.row.id} />
                  <ExternalCoverInput geometry={geometry} />
                </EditionForm>
              </Card>
              <Card title="Componi fronte, retro e dorso">
                <EditionForm bookId={id} mode="compose" label="Componi e archivia copertina" disabled={archived}>
                  <label className="field"><span>Grafica fronte (PNG/JPG)</span><input name="front" required type="file" accept="image/png,image/jpeg" /></label>
                  <label className="field"><span>Grafica retro (PNG/JPG)</span><input name="back" required type="file" accept="image/png,image/jpeg" /></label>
                  <input name="sourceEdition" type="hidden" value={latest.row.id} />
                  <div className="form-compact-grid">
                    <label className="field"><span>Sfondo e dorso</span><input name="background" defaultValue="#302038" type="color" /></label>
                    <label className="field"><span>Colore del testo</span><input name="ink" defaultValue="#ffffff" type="color" /></label>
                  </div>
                  {showSpine ? <>
                    <label className="field"><span>Titolo sul dorso</span><input name="spine" maxLength={160} defaultValue={snapshot.book.title.slice(0,160)} /></label>
                    <label className="field"><span>Autore sul dorso</span><input name="author" maxLength={100} defaultValue={snapshot.book.author_name.slice(0,100)} /></label>
                  </> : null}
                  <label className="field"><span>Testo facoltativo della quarta</span><textarea name="blurb" maxLength={4000} defaultValue={snapshot.editorial?.approvedBlurb ?? ""} /></label>
                  <Link href={`${base}/kdp`}>Verifica la quarta approvata in SEO e metadati</Link>
                </EditionForm>
              </Card>
            </div>
          ) : cover ? <Card title="Interno richiesto"><Link className="button" href={`${base}/stampa`}>Genera PDF interno</Link></Card> : null}
          {previewSrc && active ? (
            <Card>
              <h2 id="anteprima-stampa">{cover ? "Anteprima della copertina" : "Anteprima del PDF interno"}</h2>
              <PdfPreview geometry={cover ? geometry : undefined} key={previewSrc} src={previewSrc} />
              <div className="card-actions">
                <a className="secondary-button" href={file(active.row.id, cover ? "cover" : "interior")}>Scarica PDF</a>
                <a className="secondary-button" href={file(active.row.id, "report")}>Scarica report</a>
                {active.report.coverMode ? <a className="button" href={file(active.row.id, "zip")}>Scarica pacchetto ZIP</a> : null}
              </div>
              <details id="validazione-stampa" open><summary>Validazione interna KDP Builder</summary>
                <ul className="validation-check-list">{active.report.checks.map((check, index) => (
                  <li className={`validation-check validation-check-${check.state}`} key={`${check.name}-${index}`}>
                    <strong>{check.name} · {stateLabels[check.state]}</strong><p>{check.detail}</p>
                  </li>
                ))}</ul>
              </details>
            </Card>
          ) : null}
          <Card>
            <h2 id="storico-stampa">Storico dei file di stampa</h2>
            {visibleHistory.length ? <ul className="panel-list">{visibleHistory.map(({ row, report, current }) => (
              <li className="print-history-item" key={row.id}>
                <span><strong>{new Intl.DateTimeFormat("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" }).format(new Date(row.created_at))}</strong>
                <small>{row.id.slice(0, 8)} · {report.pages} pagine · {current ? "Snapshot attuale" : "Versione precedente, da verificare"}</small></span>
                <div className="card-actions">
                  <a className="secondary-button" href={file(row.id, "interior")}>Interno</a>
                  {report.coverMode ? <><a className="secondary-button" href={file(row.id, "cover")}>Copertina</a><a className="secondary-button" href={file(row.id, "zip")}>ZIP</a></> : null}
                  <a className="secondary-button" href={file(row.id, "report")}>Report</a>
                </div>
              </li>
            ))}</ul> : <p className="page-copy">Nessuna versione archiviata.</p>}
            {index || historyRows.length > EDITION_HISTORY_SIZE ? <nav aria-label="Pagine dello storico" className="card-actions">
              {index > 0 ? <Link className="secondary-button" href={historyLink(index - 1)}>Versioni più recenti</Link> : null}
              {historyRows.length > EDITION_HISTORY_SIZE ? <Link className="secondary-button" href={historyLink(index + 1)}>Versioni più vecchie</Link> : null}
            </nav> : null}
          </Card>
        </div>
      </AppShell>
    );
  } catch (error) {
    return <AppShell title={title} eyebrow={bookResult.data.title}><Card title="Stampa non disponibile"><p role="alert">{(error as Error).message}</p>
      <Link className="secondary-button" href={`${base}/validazione`}>Apri validazione tecnica</Link></Card></AppShell>;
  }
}
