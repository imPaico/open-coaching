---
name: open-coaching-google-setup
description: Guida un coach nella configurazione e verifica di Google Calendar, Drive e Fogli in Open Coaching 2 con un proprio progetto Google Cloud e un ID client OAuth web. Usala anche per problemi di accesso, permessi, riconnessione e revoca in questa app.
---

# Collegare Google a Open Coaching

Accompagna il coach in italiano, un passaggio alla volta. Se puoi usare il browser, verifica le schermate insieme a lui. Altrimenti indica il prossimo comando visibile e attendi l'esito. Lascia all'utente login, secondo fattore e consenso. Non chiedere password, codici, token, segreti client o file JSON. Se compaiono, non trascriverli. Basta l'ID client pubblico. Non creare chiavi API, account di servizio o configurazioni di fatturazione.

## Individua l'installazione

1. Apri **Impostazioni → Integrazioni → Google Workspace** nell'app già usata. Se la scheda manca, controlla la versione e consulta INSTALL.md nella radice prima di proporre un aggiornamento. Conserva profilo, host e porta dell'archivio. Evita reinstallazioni, ripristini o nuovi archivi per risolvere un problema Google.
2. Usa **Copia origine**. Registra esattamente il valore visualizzato, inclusi protocollo e porta, senza percorso né barra finale. Gli indirizzi tipici sono http://127.0.0.1:4181 e http://127.0.0.1:4182. Anche localhost identifica un altro archivio. Per siti diversi dal loopback occorre HTTPS.
3. Se c'è già un ID, prova prima il collegamento esistente. Chiedi quale progetto usare se il coach ne gestisce più di uno. Prima di creare o modificare risorse in Cloud verifica che il proprietario abbia autorizzato l'intervento e che sia selezionato il suo progetto. Non modificare progetti condivisi senza indicazioni esplicite.

## Configura Google Cloud

1. Dal selettore della [console](https://console.cloud.google.com/) scegli o crea un progetto dedicato al coach, ad esempio “Open Coaching”. Mantieni lo stesso progetto per tutti i passaggi.
2. In **API e servizi → Libreria** abilita [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) e [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com). Se vedi Gestisci, l'API è già abilitata.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview) completa **Branding** con nome, email di supporto e contatto del coach. Per un account Gmail personale scegli pubblico **Esterno**, stato **Test**, quindi aggiungi in **Pubblico → Utenti di prova** l'email che accederà. Interno è riservato alle organizzazioni idonee per i propri utenti. Non pubblicare l'app. Il coach deve accettare personalmente eventuali termini.
4. In **Accesso ai dati** seleziona solo questi due ambiti, inserendoli manualmente se necessario. Il primo è sufficiente anche per Fogli. Il secondo permette di gestire calendari creati dall'app. Spiega questi permessi prima del consenso.
   - https://www.googleapis.com/auth/drive.file
   - https://www.googleapis.com/auth/calendar.app.created
5. In [Client](https://console.cloud.google.com/auth/clients) scegli **Crea client → Applicazione web**, oppure usa il client web dedicato. Aggiungi l'origine copiata a **Origini JavaScript autorizzate**, preservando quelle già presenti. Il popup non richiede un URI di reindirizzamento configurato nell'app. Salva e copia soltanto l'ID che termina con .apps.googleusercontent.com direttamente nel campo **ID client OAuth 2.0**. Non scaricare il JSON. Se l'utente opera manualmente, fagli incollare l'ID nell'app senza inviarlo in chat.

## Verifica con il coach

1. Scegli **Salva configurazione**. Spiega al coach che a ogni accesso la verifica di Fogli crea un foglio vuoto, ne legge l'ID e lo sposta nel cestino. Scegli **Connetti Google**. Lascia scegliere l'account e autorizzare il popup al coach. Controlla l'account mostrato, quando disponibile. La sessione termina alla scadenza o al ricaricamento. L'ID client resta nelle impostazioni del browser. Il token resta solo in memoria.
2. Attendi la verifica automatica, anche per gli accessi da **Calendario**. Calendar legge i colori disponibili e Drive i dati dell'account. La prova di Fogli parte solo dopo la verifica di Drive. Leggi i risultati in **Impostazioni → Integrazioni**. Se un servizio segnala un errore, risolvi la causa e usa **Riprova verifica** se disponibile.
3. Riporta separatamente i tre esiti. “Autorizzato” indica che manca la verifica effettiva. Se resta un file, usa **Riprova pulizia** sullo stesso documento con lo stesso account prima di lasciare o ricaricare la pagina. Se manca il collegamento dopo un errore di rete cerca in Drive “Open Coaching · Prova” con l'orario corretto insieme al coach. Non cestinare altri documenti o svuotare il cestino.
4. **Disconnetti** chiude solo la sessione. **Revoca autorizzazioni** richiede conferma e rimuove il consenso al progetto su Google. **Rimuovi configurazione** dopo la disconnessione dimentica l'ID locale. Non effettuare queste azioni se il coach desidera mantenere il collegamento.

## Collegare e provare il calendario dedicato

1. La verifica dei colori controlla soltanto l'accesso. Per inviare appuntamenti apri **Calendario**. Prima di procedere controlla con il coach l'account e gli eventi in attesa. Spiega che saranno inviati titolo, eventuale nome cliente, orari, luogo e descrizione. Non inserire dati personali nel collaudo.
2. Con l'autorizzazione del proprietario usa **Collega calendario** e conferma. L'app crea il calendario secondario **Open Coaching**. Se il collegamento è già attivo, basta riconnettere lo stesso account. Dopo un ripristino conferma il collegamento esistente. Non creare calendari a mano o richiedere nuovi permessi.
3. Per un collaudo autorizzato crea **Prova Open Coaching** con un suffisso univoco e senza cliente. Attendi **Sincronizzato**, controlla titolo e orario nel calendario dedicato su Google, cambia titolo e orario nell'app e verifica che sia cambiato lo stesso evento. Elimina soltanto la prova dall'app, conferma e verificane la scomparsa su Google. Segnala eventuali operazioni rimaste in attesa.
4. Per inviare la coda lascia aperta l'app online e connessa. Se cambia account, torna a quello originale. In caso di conflitto chiedi al coach prima di sovrascrivere una modifica o confermare una cancellazione su Google. Le modifiche esterne non rientrano nell'app.

## Se qualcosa non funziona

- **Origine non valida / origin_mismatch / invalid_client** — confronta origine, tipo web e ID nello stesso progetto. Dopo una modifica attendi la propagazione e riprova sulla stessa origine.
- **Accesso negato / access_denied** — verifica email tra gli utenti di prova, pubblico, account scelto e criteri dell'organizzazione. Non aggirare blocchi o avvisi di Google.
- **Popup bloccato o chiuso** — consenti i popup solo per l'origine dell'app e premi di nuovo Connetti Google. Verifica rete ed eventuali blocchi di accounts.google.com.
- **403 o permesso mancante** — confronta le tre API abilitate e gli ambiti concessi. Disconnetti e riconnetti per autorizzare quanto manca. Per 401 o sessione scaduta basta riconnettersi. Per 429 attendi, senza ripetere la creazione del file.
- Per variazioni nella console consulta le guide su [consenso](https://developers.google.com/workspace/guides/configure-oauth-consent), [credenziali](https://developers.google.com/workspace/guides/create-credentials) e [autorizzazione nel browser](https://developers.google.com/identity/oauth2/web/guides/use-token-model).
