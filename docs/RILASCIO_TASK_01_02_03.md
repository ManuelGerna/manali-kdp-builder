# Rilascio KDP Builder per la prima pubblicazione di ARIETE

Questa procedura coordina il rilascio di interfaccia, motore di stampa e centro pubblicazione. Eseguila dopo l’approvazione del rilascio, partendo da uno staging isolato. Il flusso manuale richiede Supabase e resta disponibile con OpenAI disattivato.

## Preparazione e backup

1. Identifica l’ultimo deploy funzionante e conserva il suo riferimento. Confronta l’elenco delle migrazioni registrate in staging e in produzione con i file del repository. Verifica anche la presenza di eventuali migrazioni già distribuite con lo stesso contenuto e un identificativo diverso. Risolvi le divergenze prima di applicare nuovi file.
2. Crea e verifica un backup del database e un inventario recuperabile degli oggetti privati, inclusi `kdp-assets` e l’eventuale bucket `kdp-print-editions`. Il backup del database da solo copre i riferimenti agli oggetti. Verifica il ripristino in un ambiente separato. Conserva credenziali, manoscritti e backup nei canali privati già approvati.
3. Acquisisci una baseline di sola lettura per ARIETE con identificativi, conteggi per tabella e impronte di testo, gerarchie V1/V2 e asset. Registra revisioni/timestamp per distinguere le modifiche editoriali legittime di Alice da una regressione. Usa una fixture strutturale o una copia esplicitamente autorizzata per le prove di scrittura.
4. Con Node.js compatibile con il runtime dell’app, esegui `npm ci`, `git diff --check`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` e `npm audit --omit=dev`. Riproduci le migrazioni in staging. Verifica che il deploy includa i font e il worker PDF e che il runtime permetta download in streaming e la durata prevista per l’analisi.

## Migrazioni e configurazione

Il TASK 01 richiede solo il codice. Sul database già allineato alla base editoriale, applica nell’ordine:

1. `20261130174222_kdp_print_editions.sql` per snapshot, impostazioni stampa, versioni e bucket privato.
2. `20261130181226_kdp_publishing_center.sql` per metadati, revisioni, pubblicazioni e contabilità IA.

La base editoriale comprende tutte le migrazioni già previste fino a `20261026173537_editorial_images_v2_local.sql`. Mantieni l’ordine cronologico dei file e verifica la cronologia effettiva del progetto prima del rilascio. La procedura di rilascio non richiede conversioni V1/V2 o aggiornamenti dei manoscritti. Controlla il piano a secco sul progetto selezionato prima dell’applicazione. Rilascia l’app solo dopo che entrambe le migrazioni risultano applicate.

Configura `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` e `NEXT_PUBLIC_APP_URL` per l’ambiente corrispondente. Per abilitare l’IA, configura nel gestore segreti server `OPENAI_API_KEY`, `OPENAI_MODEL` (`gpt-5.4-mini` o `gpt-6.1-terra`), `KDP_AI_MONTHLY_BUDGET_USD` e `SUPABASE_SERVICE_ROLE_KEY`. La chiave Supabase privilegiata serve alla prenotazione server del budget e alla registrazione delle chiamate. Lasciala assente se il rilascio deve operare in modalità manuale. Un budget pari a zero disabilita le nuove chiamate senza incidere sul registro. Verifica separatamente fatturazione e idoneità ai crediti nel progetto OpenAI. [Prezzi API](https://developers.openai.com/api/docs/pricing) · [Crediti API ChatGPT](https://developers.openai.com/api/docs/guides/chatgpt-api-credits)

## Verifiche dopo il rilascio

1. Controlla login, dashboard, Libri, Contenuti, SEO, Stampa definitiva e Centro pubblicazione. Per un libro privato verifica che l’altro account e un utente anonimo non possano aprire analisi, metadati o file. Per un libro condiviso verifica che entrambi gli account possano leggere e salvare revisioni. Fai queste scritture in staging con un libro di prova.
2. In staging salva e riapri metadati approvati con l’IA disattivata. Verifica conflitti su una stessa revisione, storico, copia/incolla, checklist e registro. Genera un interno e una copertina, controlla gli hash e lo ZIP, poi modifica una fixture e verifica che la vecchia versione sia contrassegnata come obsoleta. Verifica che una registrazione già inviata resti legata alle versioni storiche.
3. Riconfronta la baseline di ARIETE e i permessi dei file di produzione in sola lettura. Riconcilia eventuali differenze con le revisioni editoriali intervenute. Con l’IA abilitata e l’uso della chiave autorizzato, esegui al massimo un test economico di connessione nelle Impostazioni. Verifica che sia registrato come stima applicativa.

## Rollback

Ripristina l’ultimo deploy funzionante e, se necessario, disabilita le chiamate con `KDP_AI_MONTHLY_BUDGET_USD=0`. Le due migrazioni sono additive per il flusso precedente. Conserva tabelle, righe e bucket durante il rollback applicativo. Se un intervento sui dati diventa necessario, confronta le modifiche successive al backup e prepara una correzione mirata con approvazione esplicita. Un ripristino indiscriminato potrebbe perdere il lavoro editoriale svolto dopo la baseline.

## Prima pubblicazione di ARIETE

1. Concorda con Alice lo snapshot dell’edizione da inviare. In **Stampa definitiva** conferma formato, carta, bleed e inchiostro. Genera l’interno e controlla il preflight, le immagini e il numero fisico delle pagine. Importa o componi la copertina sullo stesso interno.
2. In **SEO e metadati** compila o adotta le proposte campo per campo, approva i valori e salva. Controlla titolo, sottotitolo, autore e collana sulla copertina e nel manoscritto. Conferma le categorie effettive in KDP. Compila manualmente diritti, ISBN e dichiarazioni IA per testo, immagini e traduzioni. [Metadati KDP](https://kdp.amazon.com/it_IT/help/topic/G201097560) · [Contenuti generati e assistiti](https://kdp.amazon.com/it_IT/help/topic/G200672390)
3. In **Centro pubblicazione** seleziona il pacchetto aggiornato, scarica i PDF e caricali nel paperback su Amazon. Controlla entrambi in Amazon Print Previewer, copia i dettagli approvati, conferma costo di stampa, territori e listino netto, quindi completa la checklist. [Linee guida di stampa](https://kdp.amazon.com/it_IT/help/topic/G201857950) · [Calcolatore KDP](https://kdp.amazon.com/it_IT/royalty-calculator)
4. Esegui l’invio sul sito Amazon e registra la data effettiva in KDP Builder. Aggiorna lo stato in base al riscontro Amazon. Registra ASIN, URL e data di pubblicazione quando sono disponibili.

## Valutazione degli avvisi runtime

L’audit della linea Next.js 15.5 identifica PostCSS e source-map-js nella catena di compilazione CSS e Nano ID come dipendenza transitiva di PostCSS. KDP Builder compila CSS dal repository. Le route editoriali e commerciali non accettano CSS, source map o dimensioni di generazione degli ID controllate dall’utente. I metadati sono testo validato e vengono mostrati con l’escaping di React. In questo perimetro non è emerso un percorso esposto verso i prerequisiti degli avvisi. Mantieni il controllo dell’audit nel rilascio e rivaluta la classificazione se si aggiungono temi CSS caricabili, build da fonti esterne o input di source map. [PostCSS](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp) · [source-map-js](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) · [Nano ID](https://github.com/advisories/GHSA-2v37-7h3g-55p8)
