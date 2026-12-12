# Open Coaching 2.0.0 · Verifiche del 12 dicembre 2026

## Risultati

Build di produzione riuscita con Rust/WASM, TypeScript e Vite. Riuscito anche il controllo TypeScript con `--noUnusedLocals`. I test si sono svolti con database di prova e dati sintetici.

| Gruppo | Test superati |
| --- | ---: |
| Rust | 6 |
| Catalogo ed esercizi | 6 |
| Programmi, clienti, misure, demo e abbonamenti | 95 |
| Worker SQLite, migrazioni e backup | 29 |
| Risorse di produzione, cache e assenza di endpoint Google | 6 |
| Esportazione XLSX | 7 |
| Comando demo | 4 |
| **Totale** | **153** |

Comandi per ripetere i test sul sorgente nella cartella del progetto, dopo aver installato le dipendenze indicate nel README.

```sh
npm run build
npx tsc --noEmit --noUnusedLocals
npm run test:unit
```

I test del worker eseguono il codice della persistenza con SQLite e Rust/WASM reali. Il filesystem OPFS e i lock del browser sono simulati. Verificano creazione dell’archivio, migrazione degli schemi 1–12, ripristino 1–13, isolamento dei programmi, conservazione delle rilevazioni e rollback in caso di errore.

## Verifica aggiuntiva dell’interfaccia

Con la build di produzione in un DOM simulato sono stati eseguiti primo avvio, ricerca esercizi, apertura delle impostazioni, creazione di un piano, esportazione del backup, creazione di un cliente, conferma di un massimale, registrazione di una misura, assegnazione del piano con prezzo concordato, creazione e modifica di un programma, salvataggio automatico ed esportazione XLSX. I dati sono stati riletti dal worker. Le richieste di download sono state intercettate. Le prove dei contenuti XLSX sono nella suite dedicata.

Sulle 14 schermate ottenute dal percorso simulato, i controlli strutturali Axe per WCAG 2 A/AA e 2.1 AA non hanno riportato violazioni. Il controllo del contrasto è stato disabilitato perché il DOM simulato non fornisce un rendering attendibile.

## Misure di confronto

Il modulo JavaScript principale passa da 1.025.685 byte nella build locale precedente a 466.388 byte nella v2, circa il 55% in meno. La misura riguarda solo il file `assets/index-*.js` senza compressione. Il worker, i moduli WASM e le parti caricate su richiesta sono separati. La cache offline comprende anche questi file. ExcelJS resta il modulo più grande, circa 946 kB prima della compressione.

Su un campione sintetico di 500 clienti, 60.000 rilevazioni RM, 12.000 misure e 3.000 periodi di abbonamento, il tempo mediano per costruire l’elenco in Node è sceso da circa 19,8 a 1,5 ms. I 14 ordinamenti hanno prodotto gli stessi risultati. La misura esclude caricamento del database, rendering e interazioni nel browser.

## Controlli ancora aperti

L’ambiente di esecuzione ha impedito l’ascolto HTTP locale e l’avvio di Chromium. Playwright ha raccolto 206 casi generali e 6 casi demo, senza eseguirli. Restano da verificare in un browser reale layout desktop e mobile, contrasto, focus, trascinamento, persistenza OPFS e riapertura offline. La suite completa si avvia con `npm test` con Chromium installato e le porte 4181, 4183 e 4184 disponibili.
