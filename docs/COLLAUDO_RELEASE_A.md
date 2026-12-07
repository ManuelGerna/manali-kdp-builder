# Collaudo Release A

La preview usa la versione `29b85bec`. Aprire il link temporaneo fornito nella chat. Per entrare nel KDP Builder usare le credenziali abituali. Eseguire il collaudo con due profili browser separati, oppure su due dispositivi, per tenere distinte le sessioni di Manuel e Alice.

## Libretti di prova

| Libro | Identificativo | Visibilità attesa |
|---|---|---|
| Collaudo Release A – condiviso | `41a97ea1-c1df-46ea-b3a5-62c8eb5b8401` | Manuel e Alice |
| Collaudo Release A – privato Manuel | `41a97ea1-c1df-46ea-b3a5-62c8eb5b8402` | Manuel |
| Collaudo Release A – privato Alice | `41a97ea1-c1df-46ea-b3a5-62c8eb5b8403` | Alice |

Il condiviso ha 26 sezioni sintetiche e ritorni a pagina nuova per produrre un PDF di prova di lunghezza sufficiente. Usare esclusivamente questi tre libri per modifiche, caricamenti e cancellazioni.

## Prova per ciascun account

1. Entrare nel workspace. Aprire il condiviso, il proprio privato e provare il collegamento diretto al privato dell’altro account. L’ultimo deve risultare inaccessibile.
2. Nel condiviso, Manuel apre l’Introduzione e Alice il primo capitolo, così le rispettive prove restano indipendenti. Dal selettore del dispositivo caricare un PNG o JPG e assegnargli una descrizione riconoscibile. Controllare che sia visibile nel blocco e in Anteprima.
3. Ricaricare la pagina, uscire e autenticarsi nuovamente. Verificare che l’immagine resti visibile. Controllare anche la visibilità dell’immagine caricata dall’altro account nel condiviso.
4. Sullo smartphone espandere un capitolo con titolo lungo. Verificare freccia, titolo, badge e accesso ai comandi di modifica. Sostituire la propria immagine e verificare la sostituzione dopo il refresh.
5. Aprire **Anteprima PDF definitiva**, generare l’interno e scaricare il PDF. Aprirlo e verificare la sezione illustrata. Tenere almeno un’immagine di prova fino alla verifica della scadenza.

## Scadenza dell’URL dell’immagine

1. Su desktop, con l’immagine di prova già visibile nel condiviso, aprire gli strumenti sviluppatore, abilitare **Disattiva cache** nel pannello Rete e copiare il link dell’immagine appena richiesto. Annotare l’ora. Il link è credenziale temporanea, quindi conservarlo solo sul proprio dispositivo.
2. Dopo almeno 65 minuti, richiedere nuovamente lo stesso URL con la cache disattivata. Verificare che l’URL scaduto non restituisca più l’immagine e annotare lo stato HTTP. Non ricaricare il workspace prima di questo controllo, perché ciò richiederebbe un URL nuovo.
3. Ricaricare Contenuti o Anteprima, controllare che l’immagine torni visibile e che venga richiesto un URL diverso. Rimuovere solo l’immagine caricata per la propria prova. Dopo un ultimo refresh verificare che sia sparita dal capitolo e dall’anteprima.

Comunicare esito, account, browser, ora e punti falliti. Per anomalie di rete bastano lo stato HTTP e l’eventuale messaggio della console senza cookie, password o URL firmati completi. La promozione richiede esito del collaudo autenticato e approvazione.
