# Release candidata unica del KDP Builder

Base di produzione `1605ba63`. Il ramo `codex/ariete-release-b` include `82bd526a`, `29b85bec` e la preparazione `a2cb4d65`. La vecchia preview A non è un passaggio di accettazione. La release unificata va collaudata e approvata una volta prima della promozione.

## Checklist cumulativa

| Area | Esito e perimetro |
|---|---|
| 1. Strategia | Ramo unico candidato. Nessuna promozione o migrazione di produzione in questo intervento. |
| 2. Collane | Creazione, modifica, logo JPEG/PNG, predefiniti e ordinamento numerico dei volumi. La creazione copia i predefiniti in una transazione. L’associazione usa Dati editoriali e il libro indipendente resta disponibile. Le policy distinguono collane e libri privati e condivisi. |
| 3. Dati editoriali | Salvataggio atomico a partire dal lock esistente. Campi commerciali condivisi in sola lettura in SEO e Pubblicazione. Nome della collana risolto dalla relazione e conservato come valore nella registrazione. Imprint ufficiale e marchio interno distinti. |
| 4. Navigazione | Panoramica, Dati editoriali, Contenuti, Impaginazione, Copertina, SEO e metadati, Pubblicazione. Controllo di visibilità in Dati editoriali. |
| 5. Frontespizio | Composizione centrata per preset, con serie, volume, titolo, sottotitolo, autore, marchio, anno, simbolo del libro e logo di collana. Elementi selezionabili. Il frontespizio esplicito scritto nel manoscritto resta nel proprio flusso. Il motore definitivo incorpora Lora e Cormorant Garamond. |
| 6. Pagine iniziali | Copyright con testo dell’utente e soli dati disponibili, dedica opzionale, indice e introduzione. Il motore separa le pagine preliminari dalla numerazione del manoscritto. |
| 7. Indice | Impaginazione multipagina, allineamento e livelli verificati confrontando i numeri stampati e le intestazioni effettive del PDF. L’inclusione dell’introduzione e delle sezioni finali usa il campo di sezione esistente. |
| 8. Immagini | Integrate le correzioni A. In V1 l’utente può portare un’immagine all’inizio e alla fine del gruppo o spostarla di una posizione. L’anteprima propone il refresh quando l’immagine fallisce. Il test locale usa token a scadenza reale breve nel gateway tecnico. La scadenza di un token emesso dal Supabase distribuito richiede il collaudo finale. |
| 9. Tipografia | Apertura di capitolo su nuova pagina o recto, sottotitoli, separatori, regole di mantenimento del titolo e controllo delle righe, margini speculari e font incorporati. Indentazione per citazioni e blocchi editoriali riconosciuti come tali, senza riclassificare il manoscritto di ARIETE. Risoluzione effettiva nel report. |
| 10. Copertina | Importazione e composizione, guide, barcode e geometria presenti. I valori sul dorso derivano dal libro se il testo entra realmente a 7 pt con i margini. La quarta approvata è il valore iniziale della composizione. Le sorgenti vengono conservate nello ZIP privato di stampa. Un cambio della quarta approvata segnala la copertina precedente e conserva la validità dell’interno. |
| 11. SEO e IA | Modalità manuale disponibile. Metadati, approvazioni, storico, analisi, consenso e budget mantengono il flusso esistente. Nessuna chiamata OpenAI reale senza configurazione autorizzata. |
| 12. Redditività | Riutilizzato il simulatore. Tariffe e soglie ufficiali ricontrollate il 7 dicembre 2026. Calcolo su pagine fisiche, confronto inchiostri, IVA facoltativa, costi e copie come stime modificabili. |
| 13. Centro pubblicazione | File e revisione dei metadati restano associati alla registrazione. Readiness e checklist restano soggette alle conferme umane. Le conferme KDP e Amazon Print Previewer non vengono anticipate dai test. |
| 14. Esportazione | ZIP della registrazione con PDF interno, PDF copertina, report, metadati, identificativi e checklist. Controllo hash dei file archiviati. Le registrazioni inviate mantengono il proprio snapshot commerciale. Il pacchetto da collaudo conserva gli stati non confermati. |
| 15. Panoramica | Identità, collegamento collana e numero volume. Avanzamento, azioni successive e segnalazione delle edizioni superate continuano a usare i risultati di verifica. L’introduzione senza titolo editoriale conserva il testo originale e usa la dicitura Introduzione nell’interfaccia. |
| 16. Dati | Scritture di collaudo sulla copia PostgreSQL tecnica. La migrazione aggiunge tabelle, colonne e funzioni senza riscrivere i dati storici. |
| 17. PDF di prova | Artefatti dimostrativi nella cartella locale `output/ariete-candidato`. Il contenuto e i dati editoriali di prova sono distinti dai contenuti cloud. |
| 18. Test | Suite automatica, integrazione della migrazione PostgreSQL, Chromium e WebKit, inclusi i percorsi disponibili sulla copia tecnica. Le sessioni reali appartengono al collaudo unico. |
| 19. Esclusioni | BI avanzata, Ads, Keepa, analisi vendite, marketing automatico, generazione immagini e editor grafico non fanno parte del diff. |
| 20. Rilascio | Promozione solo dopo l’approvazione finale. La produzione attuale resta il punto di ripristino fino alla fine degli smoke test del nuovo deploy. |

## Limiti verificati

- Interno PNG/JPEG fino a 3 MiB. Copertina PDF o coppia fronte/retro entro 4 MiB complessivi, incluso l’ingombro della richiesta multipart. Su Vercel il limite di base è 4,5 MB. Il limite desiderato del PDF da 30 MiB richiede un flusso diverso anche rispetto all’opzione beta da 20 MiB. Il bucket privato `kdp-assets` ha limite 10 MiB e il bucket privato dello ZIP 50 MiB. La dimensione più grande configurata sul bucket non cambia il limite della richiesta applicativa. I limiti stabili restano quelli del flusso verificato. [Limiti Vercel](https://vercel.com/docs/functions/limitations) · [Upload Supabase](https://supabase.com/docs/guides/storage/uploads/resumable-uploads)
- Le tariffe cartacee documentate da Amazon alimentano il simulatore. I risultati restano stime e vanno confermati nel marketplace effettivo. [Costi ufficiali](https://kdp.amazon.com/it_IT/help/topic/G201834340) · [Royalty ufficiali](https://kdp.amazon.com/it_IT/help/topic/G201834330)
- Per attivare IA, impostare `OPENAI_API_KEY` come segreto server in Vercel. Verificare anche la presenza del segreto server `SUPABASE_SERVICE_ROLE_KEY`, usato dalla contabilità delle prenotazioni. Configurare `OPENAI_MODEL` solo tra quelli tariffati nella lista del codice e `KDP_AI_MONTHLY_BUDGET_USD` in dollari. Le chiavi non vanno inserite nelle variabili `NEXT_PUBLIC_*`. Dopo il rilascio, usare l’azione di verifica configurazione dell’app prima di inviare un manoscritto.

## Evidenze tecniche

- 283 test automatici, lint, typecheck e build ottimizzata superati. Il test di migrazione ha verificato la copia dei predefiniti e l’isolamento delle collane private. Due sessioni PostgreSQL realmente concorrenti hanno ottenuto un salvataggio e un conflitto di revisione. Il volume tecnico usato per la prova è stato ripristinato.
- Chromium e WebKit hanno superato la matrice a 320, 360, 390, 412, 768, 1024 e 1440 px, con le anteprime di stampa e copertina caricate. I file `responsive/after/*/misure.json` registrano misure e anomalie. La prova Chromium attraverso i controlli grafici ha creato una collana, creato e ricollegato un volume e posizionato l’immagine all’inizio dell’Introduzione sulla copia.
- La copia tecnica ha prodotto un interno 6 × 9″ da 92 pagine, in colore standard. Il manoscritto parte a pagina fisica 7 con immagine e testo dell’Introduzione sulla stessa pagina. Nel PDF di prova l’illustrazione dell’Introduzione ha 451 DPI effettivi. Il ZIP comprende i due PDF, i metadati commerciali, il report, le versioni e la checklist. La prova ha verificato il rifiuto dello stato Pronto per invio in presenza di conferme mancanti, poi ha esportato la selezione con stato In preparazione e ha confrontato gli hash dei PDF.
- Nella modalità manuale sono state salvate tre categorie, sette keyword e una quarta approvata dimostrativa, usata sulla copertina. Le conferme sulla piattaforma Amazon fanno parte del lavoro editoriale reale.

I file modificati riguardano il catalogo Collane, i moduli Dati editoriali e Impaginazione, la navigazione e la panoramica, i servizi editoriali e di stampa, la verifica delle immagini e il download della registrazione di pubblicazione. Il diff comprende una migrazione e i test tecnici. Gli artefatti PDF e gli screenshot restano fuori dal repository.

## Collaudo finale, produzione e rollback

1. Verificare il commit candidato e il punto di ripristino `1605ba63`. Prima di migrare il cloud, produrre un dump nuovo con SHA-256, un inventario e una copia verificabile dei bucket privati. Ripristinare il dump in una destinazione isolata e verificare conteggi, vincoli e lettura dei file. Il ripristino tecnico di questo intervento parte dal backup precedente già conservato, non da una cattura nuova di produzione.
2. Registrare le migrazioni già applicate e applicare `20261207180000_kdp_editorial_series.sql` alla destinazione autorizzata solo dopo la verifica della base. `scripts/test-editorial-release-sql.sql` esercita creazione, predefiniti, autorizzazioni e concorrenza dentro una transazione che termina con rollback.
3. Eseguire il collaudo unico con le sessioni reali sulla versione completa. Verificare privato/condiviso, immagini da smartphone, apertura dei capitoli, collana, Dati editoriali, interno, copertina e ZIP. Fare prove di scrittura su un libro sintetico. Salvare un URL firmato appena generato, attendere almeno 65 minuti, richiederlo con cache disabilitata e verificare che una ricarica del workspace restituisca un URL nuovo. Tenere privato l’URL.
4. Dopo l’approvazione eseguire il rilascio e lo smoke test sul dominio di produzione, inclusi login, libreria, un libro di prova, download di interno e pacchetto. Verificare il commit servito dal dominio tramite Vercel.
5. Se occorre ripristinare il servizio, ripromuovere il deployment noto `dpl_7oboeKmFdQcy986AE12DkJCHNWaD`. Conservare le nuove tabelle e le scritture valide. Usare il wrapper seguente per restituire al codice ripristinato la forma precedente dello snapshot, escludendo anche le nuove colonne del libro. Verificare su una copia la lettura delle edizioni esistenti prima dell’operazione.

```sql
begin;
alter function public.kdp_print_snapshot(uuid) rename to kdp_print_snapshot_release_b;
create function public.kdp_print_snapshot(p_book_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select snapshot || jsonb_build_object('book', (snapshot->'book') - array['series_id','editorial_print'])
  from (select public.kdp_print_snapshot_content(p_book_id) as snapshot) data
  where snapshot is not null;
$$;
revoke all on function public.kdp_print_snapshot(uuid) from public, anon;
grant execute on function public.kdp_print_snapshot(uuid) to authenticated;
commit;
```

Il passaggio conserva le collane, le revisioni e i file. Per tornare alla nuova versione, verificare prima l’accesso e ripristinare il nome originale della funzione della Release B in una transazione.
