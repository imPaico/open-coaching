# Open Coaching 2

Un’app in italiano per seguire i clienti, preparare le schede e consultare i progressi. Allenamenti, misure e abbonamenti rimangono nel browser. La build di produzione viene generata in `dist/client`.

## Avvio

Se hai appena clonato il repository, segui [Sviluppo](#sviluppo) per installare le dipendenze e generare la build. Git conserva sorgenti e file di blocco delle versioni. Le cartelle generate restano locali.

Sul Mac, dopo la build, puoi aprire `Avvia-Open-Coaching.command` con un doppio clic nel Finder. L'app si apre su [127.0.0.1:4182](http://127.0.0.1:4182/). Mantieni aperta la finestra del Terminale durante l'uso. Per ritrovare il tuo archivio, usa sempre lo stesso profilo del browser e la stessa porta.

Se stai usando la cartella di lavoro già configurata, esegui `npm start`. Si apre [Open Coaching](http://127.0.0.1:4181/) sulla porta 4181.

Se hai estratto uno ZIP che include la build, entra nella cartella che contiene questo README. Puoi provare subito la versione compilata con Python 3.

```sh
python3 -m http.server 4181 --bind 127.0.0.1 --directory dist/client
```

Apri [http://127.0.0.1:4181/](http://127.0.0.1:4181/) in un browser aggiornato, ad esempio Chrome o Edge, in una finestra normale. Serve un’origine HTTP locale o HTTPS per i worker e il database. Con Node.js puoi invece eseguire `npm ci` e poi `npm start`.

**Se usavi già Open Coaching su questo indirizzo, esporta prima un backup dalla vecchia app.** Per provare la v2 con dati separati, usa un altro profilo del browser oppure cambia la porta del comando Python in 4182 e apri [la porta 4182](http://127.0.0.1:4182/).

## Come iniziare

1. In **Clienti**, scegli **Aggiungi cliente**. Inserisci il nome, salva e apri il profilo.
2. In **Dashboard** puoi registrare i massimali da 1 a 8 ripetizioni per squat, panca e stacco. Controlla l’anteprima delle stime prima di confermare. Lo storico conserva i valori misurati.
3. In **Programmi**, crea una scheda e scegli un giorno. Compila esercizi, serie, ripetizioni, intensità e note. Puoi duplicare e riordinare settimane, sessioni e righe. La guida nell’editor riepiloga i comandi da tastiera.
4. Registra le serie effettivamente svolte in **Eseguito**. Per consegnare la scheda scegli **Scarica foglio (.xlsx)**. Il file viene generato sul dispositivo, con formule e campi di compilazione per il cliente. Il foglio consegnato lascia vuoti i risultati e i commenti del coach.
5. In **Misurazioni**, aggiungi una o più circonferenze per data. Apri un grafico per esplorare il periodo e lo storico.
6. In **Abbonamenti**, definisci durata e prezzo di un piano. In **Cliente → Abbonamento** puoi assegnarlo, registrare il pagamento, prorogarlo o rinnovarlo. I pagamenti sono annotazioni manuali.

Il catalogo **Esercizi** parte da 876 voci e permette di aggiungerne altre. In **Impostazioni** puoi modificare classificazioni, tag, regole di intensità e passi di carico. Ogni programma conserva i propri riferimenti di calcolo. Per applicare nuovi valori a una scheda esistente, apri il menu della scheda e scegli **Aggiorna dati di calcolo**.

### Analisi del blocco

Nell’editor apri **Analisi blocco → Volume**. Il grafico e la tabella si aggiornano mentre scrivi. Ogni riga contribuisce con il valore di **Sets** alla classificazione salvata sulla riga. Sono incluse anche le serie indicate come facoltative nelle note. Le righe compilate senza Sets compaiono nell’avviso sopra il grafico e restano escluse dai totali.

Seleziona una barra o una cella per vedere le serie per seduta. Espandi gli esercizi ripetuti e scegli la riga per raggiungere il campo Sets. Puoi cambiare le alzate visibili nel grafico lasciando invariata la tabella. Su desktop trascina il bordo sinistro del pannello o usa le frecce dopo averlo selezionato con Tab.

In **Confronto** scegli un altro programma dello stesso cliente. Le medie includono anche le settimane vuote. La variazione percentuale è calcolata rispetto al programma scelto e mostra un trattino quando la sua media è zero. Espandi **Confronto per settimana** per leggere le differenze in serie tra settimane nella stessa posizione.

In **e1RM** segui ogni esercizio mentre compili kg, ripetizioni e RPE della prima serie in **Eseguito**. Il grafico usa la stessa stima della griglia e mostra il valore migliore di ogni seduta. Se una seduta intermedia prevede quell’esercizio ma manca una stima valida, il tratto è tratteggiato. Seleziona un punto per vedere tutte le rilevazioni dell’esercizio nella seduta e scegli una riga per tornare ai kg eseguiti.

Ogni esercizio ha un grafico separato con una scala in kg adatta alle sue rilevazioni. Usa la classificazione per filtrare gli esercizi e la legenda per scegliere quali grafici mostrare. Ogni riepilogo confronta l’ultima stima con la prima e con il massimale associato alla riga migliore dell’ultima seduta rilevata. Se più righe a pari merito hanno massimali diversi, il secondo confronto resta vuoto. Le stime non aggiornano i massimali.

### Massimali delle varianti

Le classificazioni **Squat**, **Panca** e **Stacco** usano il 1RM corrispondente mostrato nell’intestazione del programma. Per esempio, con Stacco a 200 kg, Sumo Deadlift all’80% suggerisce 160 kg. Per le altre classificazioni vale prima il 1RM dell’esercizio, poi l’eventuale riferimento configurato in **Esercizi**. Il passo di arrotondamento rimane quello dell’esercizio prescritto.

Accanto al carico o all’avviso **1RM mancante**, scegli **Associa massimale** per usare un altro 1RM su quella riga. Puoi scegliere una delle tre alzate, cercare un altro esercizio o ripristinare il riferimento automatico. Cambiare esercizio o classificazione ripristina la scelta automatica.

**Registra nuovo massimale** salva il 1RM nel profilo e lo aggiunge al programma aperto. Se il valore è già nel profilo puoi usarlo senza inserirlo di nuovo. Controlla le stime Prima/Dopo per le alzate principali. Annulla nella griglia modifica l’associazione e conserva il 1RM registrato. Gli altri programmi mantengono i propri dati. Per aggiornare anche regole e massimali di un programma usa **Programmi → ⋯ → Aggiorna dati di calcolo**. Per aggiornare i file genera un nuovo XLSX o aggiorna esplicitamente Google Fogli.

## Collegare Google Workspace (facoltativo)

In **Impostazioni → Integrazioni → Google Workspace** puoi collegare il tuo account e controllare Calendar, Drive e Fogli. Puoi continuare a usare Open Coaching offline senza configurare Google. Il calendario degli appuntamenti si collega separatamente. Per consegnare un programma su Drive devi scegliere esplicitamente di generare o aggiornare il foglio. Misurazioni, massimali e backup restano locali.

### Configurazione assistita

Apri la cartella del progetto con un assistente IA e incolla il messaggio seguente. La [skill inclusa](.agents/skills/open-coaching-google-setup/SKILL.md) è richiamabile con `$open-coaching-google-setup`. Se il tuo assistente non riconosce le skill, indicagli direttamente il file.

> Aiutami a collegare Open Coaching a Google Calendar, Drive e Fogli. Usa la skill open-coaching-google-setup inclusa nel progetto. Guidami nella creazione delle credenziali Google Cloud, configura l'app mantenendo il mio archivio attuale e verifica tutti e tre i servizi.

### Configurazione manuale e prova reale

1. Apri l'app con il profilo e l'indirizzo abituali. Scegli **Copia origine**. Non cambiare porta per collegare Google.
2. Nel tuo progetto [Google Cloud](https://console.cloud.google.com/) abilita Google Calendar API, Google Drive API e Google Sheets API. Configura [Google Auth Platform](https://developers.google.com/workspace/guides/configure-oauth-consent) e, per un account personale, aggiungiti agli utenti di prova del pubblico esterno in modalità Test. Concedi solo `https://www.googleapis.com/auth/drive.file` e `https://www.googleapis.com/auth/calendar.app.created`. Questi permessi consentono di gestire file usati dall'app e calendari creati dall'app.
3. Crea un [client OAuth di tipo Applicazione web](https://console.cloud.google.com/auth/clients). Inserisci il valore copiato nelle **Origini JavaScript autorizzate**. Incolla nell'app solo l'ID pubblico che termina con `.apps.googleusercontent.com`, poi premi **Salva configurazione**. Non servono chiavi API, segreti client o file JSON. Tieni password e codici fuori dalla chat.
4. Premi **Connetti Google** e scegli l'account. A ogni accesso, anche da **Calendario**, l'app verifica automaticamente i servizi autorizzati. Legge i colori di Calendar e l'identità di Drive. Se Drive risponde, crea un foglio vuoto, ne controlla l'ID e lo sposta nel cestino. Puoi cambiare sezione durante la prova. Trovi gli esiti in **Impostazioni → Integrazioni**. Se un controllo fallisce puoi usare **Riprova verifica**. Se resta un documento usa **Riprova pulizia** con lo stesso account prima di ricaricare la pagina. In caso di interruzione controlla in Drive i file “Open Coaching · Prova” con l'orario della prova.
5. Per il collaudo con un progetto di prova autorizzato dal proprietario, verifica che tutte le schede riportino **Verificato** e che il foglio sia nel cestino. Ricarica l'app e controlla che resti solo l'ID. Riconnettiti e prova la revoca solo se autorizzato. I test Playwright in `tests/browser/google-workspace.spec.ts` simulano Google e non richiedono credenziali.

Il browser conserva l'ID per origine, separatamente dall'archivio. L'accesso dura fino alla scadenza, alla chiusura o al ricaricamento della scheda. **Disconnetti** chiude la sessione locale. **Revoca autorizzazioni** ritira il consenso al progetto su Google. **Rimuovi configurazione** dopo la disconnessione dimentica l'ID in questo browser. Se il popup non si apre, consentilo per l'origine corrente. Per altri problemi consulta la sezione finale della skill.

### Consegnare un programma con Google Fogli

1. Nel profilo del cliente apri **Programmi → Genera foglio**. Puoi esplorare le tre anteprime anche senza connessione. **Schede** affianca le serie, **Diario** le dispone in verticale e **Panoramica** aggiunge un riepilogo navigabile. Completa eventuali serie mancanti da 1 a 100.
2. Controlla l'account e il percorso **Il mio Drive → Open Coaching → Nome cliente**. L'app cerca solo cartelle e file contrassegnati dall'app stessa. Controlla i permessi delle cartelle già condivise. Il foglio comprende il nome del cliente, le prescrizioni, le note e i carichi fissi del programma salvato. I risultati locali e i commenti privati restano sul dispositivo.
3. Per concedere accesso al singolo documento seleziona **Invita come editor**, verifica l'indirizzo dell'anagrafica e conferma. Se l'invito fallisce usa **Riprova invito**. Il cliente compila le celle azzurre direttamente sul foglio.
4. **Apri** porta al documento. **Aggiorna** conserva lo stesso link anche cambiando formato. Le serie sono riconosciute per riga e numero progressivo. Se una modifica eliminerebbe risultati o feedback, l'app ferma l'aggiornamento. Ripristina la prescrizione corrispondente prima di riprovare. Evita modifiche strutturali manuali e non intervenire sul foglio mentre si aggiorna.
5. Se la connessione si interrompe durante la scrittura, riconnettiti con lo stesso account e riapri la finestra. Se compare **Ripristina celle**, attendi due minuti dall'inizio dell'operazione e verifica che nessun altro aggiornamento sia in corso prima di sbloccare le celle.

Il foglio non si sincronizza automaticamente con l'editor. I risultati su Google restano nel documento e non sono inclusi nel backup locale. Eliminare un programma dall'app non cancella la copia su Drive.

### Appuntamenti e Google Calendar

[Guarda la vista settimanale con appuntamenti di esempio](docs/calendario.png)

Apri **Calendario** dopo Clienti. Scegli **Mese** o **Settimana**, poi premi su un giorno, su un orario o su **Nuovo evento**. L'orario segue Europe/Rome. La durata iniziale è un'ora. Per gli eventi di tutto il giorno la data di fine mostrata è inclusa. Premi sull'appuntamento per modificarlo o eliminarlo.

1. Per lavorare solo sul dispositivo basta salvare gli eventi. Per inviarli a Google, connetti il tuo account e scegli **Collega calendario**. Controlla l'account e il numero di operazioni in attesa prima di confermare. Verrà creato un calendario secondario **Open Coaching** con il [permesso già previsto](https://developers.google.com/workspace/calendar/api/auth).
2. L'app invia creazioni, modifiche e cancellazioni, anche quando sei in altre sezioni. Su Google compaiono titolo preceduto dall'eventuale nome cliente, orari, luogo e descrizione. Non vengono aggiunti invitati o recapiti dall'anagrafica. Evita informazioni riservate nei campi liberi. Le modifiche fatte su Google non vengono importate. Se c'è un conflitto, controlla entrambe le versioni prima di scegliere **Risolvi conflitto**.
3. Offline o con accesso scaduto, le operazioni restano nella coda locale. Apri l'app online e riconnetti lo stesso account per riprendere. Gli errori temporanei vengono ritentati automaticamente. Gli altri consentono di intervenire e premere **Riprova**. Con l'app chiusa gli invii sono sospesi.
4. La migrazione a v14 conserva una copia recuperabile. Il backup include gli appuntamenti, gli identificativi dell'account e del calendario e la coda, senza token OAuth. Dopo il ripristino controlla gli eventi e scegli **Conferma collegamento** prima di riprendere. I backup precedenti alla v14 ripristinano un calendario locale vuoto e non modificano Google.
5. Per il collaudo autorizzato crea una prova senza cliente, controlla su Google titolo e orario, modificali nell'app e verifica lo stesso evento. Elimina la prova da Open Coaching e verifica che sia sparita dal calendario dedicato.

## Dati e passaggio dalla v1

Il database SQLite si trova nel filesystem privato del browser (OPFS). Conta la combinazione di profilo, protocollo, indirizzo e porta. `localhost` e `127.0.0.1` sono origini distinte. La cartella del progetto e lo ZIP non contengono l’archivio personale.

- Per trasferire i dati apri **Backup → Esporta backup** nella versione precedente. Conserva il file originale. In v2 usa **Backup → Ripristina da file** e controlla i conteggi e gli eventuali avvisi di conversione.
- **Il ripristino sostituisce l’archivio corrente.** Esporta anche quest’ultimo prima di confermare. Sono previsti backup Open Coaching con schema da 1 a 14 fino a 64 MB. Per gli archivi più vecchi l’anteprima segnala i programmi privi di cliente esclusi dal ripristino e le eventuali conversioni delle vecchie regole di intensità.
- La copia precedente è recuperabile in **Backup** dopo una migrazione o un ripristino. La cancellazione dei dati del sito può eliminare entrambe le copie. Conserva backup periodici all’esterno del browser.
- Le vecchie impostazioni Google e i riferimenti di esportazione possono restare nei backup per compatibilità. Non vengono letti dalla nuova integrazione. Tratta i file come dati riservati.
- La build di produzione prepara la cache delle risorse al primo utilizzo. Attendi **Pronto anche offline** prima di scollegarti. Per aggiornare una versione già in uso, chiudi le schede dell’app e riapri la stessa origine.

## Sviluppo

Versione verificata di Node.js 22.22.2. Per ricompilare servono Rust con supporto all’edizione 2024, il target `wasm32-unknown-unknown` e `wasm-pack`. Python 3 e Chromium di Playwright sono usati dai test browser.

```sh
npm ci
rustup target add wasm32-unknown-unknown
npm run build
npm start
```

Per lavorare con Vite, dopo `npm run build:wasm` esegui `npm run dev -- --port 4181 --strictPort`. Ferma prima l’eventuale anteprima sulla stessa porta. Il [cliente dimostrativo](docs/demo-client.md) è disponibile solo in sviluppo.

### Test

```sh
npm run build
npm run test:unit
npx playwright install chromium
npm run test:e2e
npx playwright test --config playwright.demo.config.ts
```

`npm test` esegue build, test locali e le due suite browser. La suite principale usa la porta 4181, quella demo le porte 4183 e 4184. Avvia i test con queste porte libere. Puoi indicare un’anteprima locale già avviata con `PLAYWRIGHT_BASE_URL` per la suite principale. Vedi [verifiche della v2](verification.md).

### Mappa del codice

| Area | File principali |
| --- | --- |
| Navigazione e caricamento delle sezioni | `src/App.tsx`, `src/navigation.tsx`, `src/shell.css` |
| Clienti e progressi | `src/clients.tsx`, `src/client-table-view.ts`, `src/client-dashboard.tsx`, `src/trend-chart.tsx` |
| Programmi e intensità | `src/program-editor.tsx`, `src/programs.ts`, `src/intensity.ts`, `src/intensity.worker.ts` |
| Catalogo e configurazione | `src/exercise-catalog.tsx`, `src/settings-page.tsx` |
| [Abbonamenti](docs/subscriptions.md) | `src/subscriptions.ts`, `src/subscriptions-ui.tsx` |
| Esportazione locale | `src/program-xlsx.ts` |
| Dati e backup | `src/db.worker.ts`, `core/src`, `src/migrations`, `src/legacy-backup.ts`, `src/backup-page.tsx` |

La logica dei dati usa un worker con SQLite WASM e validazioni Rust/WASM. Le risorse statiche sono servite localmente. Il modulo di calcolo usa un worker separato. Le operazioni di salvataggio dei programmi vengono serializzate e completate prima di cambiare programma o esportare.

## Licenze

[Codice MIT](LICENSE) · [Origine degli 876 esercizi](src/catalog/SOURCE.md) · [Licenza del catalogo](src/catalog/LICENSE.md) · [Inter](public/licenses/inter-OFL.txt).
