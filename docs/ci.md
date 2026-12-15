# Dalla feature al merge

Crea un branch dedicato da `origin/main` aggiornato e apri una PR verso `main` in bozza. La CI parte all'apertura, a ogni push, alla riapertura e al passaggio a **Ready for review**. Un nuovo avvio per la stessa PR annulla quello precedente. Per una verifica indipendente usa **Actions → CI → Run workflow**. L'avvio manuale non attiva il merge.

## Prima di rendere pronta la PR

Con i prerequisiti del [README](../README.md), esegui `npm ci`, `npx playwright install chromium` e `npm test`. Lascia libere le porte 4181, 4183 e 4184 e usa solo dati di prova. Il comando esegue build, test locali, Playwright con i controlli Axe e suite demo. Per riprodurre la CI usa il fuso Europe/Rome.

Il controllo **Open Coaching CI** è obbligatorio per tutti, incluso il proprietario. Il branch deve essere aggiornato rispetto a `main`, i conflitti risolti e le conversazioni chiuse. Se `main` cambia, aggiorna il branch della PR con **Update branch** o integra `origin/main` nel branch di lavoro e invia l'aggiornamento. Attendi i nuovi test.

## Quando avviene il merge

Per le PR di imPaico provenienti da questo repository, **Ready for review** autorizza lo squash automatico appena tutti i requisiti sono soddisfatti. Mantieni la bozza se vuoi aspettare. Per fermare una richiesta già accodata, disattiva l'auto-merge e riporta la PR in bozza. I contributi esterni e i bot richiedono una decisione manuale di chi ha accesso in scrittura.

Il workflow **Auto-merge** controlla i metadati della PR e lo SHA verificato. GitHub registra un unico commit su `main` ed elimina il branch remoto dopo il merge. Il checkout locale resta invariato. Non è previsto alcun deploy.

## Se un controllo fallisce

La suite browser mostra i risultati dei singoli test e si ferma dopo cinque fallimenti. Un solo errore blocca già il merge. Se annulli il job, GitHub può conservare solo i file generati prima dell’interruzione e la disponibilità del report non è garantita.

1. Apri **Checks → Open Coaching CI** e leggi il primo passaggio fallito. Per un errore browser scarica l'artifact dalla pagina dell'esecuzione entro sette giorni. I risultati sono separati per `app` e `demo`.
2. Apri il report estratto con `npx playwright show-report playwright-report/app` oppure `npx playwright show-report playwright-report/demo`. Per una trace usa `npx playwright show-trace percorso/trace.zip`.
3. Riproduci il problema con dati sintetici e correggilo nello stesso branch. Se la causa è un disservizio temporaneo, usa **Re-run jobs** dopo averlo verificato. Evita esclusioni e tentativi ripetuti per nascondere test instabili.
4. Se la CI è verde e la PR resta aperta, controlla bozza, autore, branch, conversazioni e stato di **Auto-merge** in Actions. Confronta lo SHA della PR con quello della CI. Se il workflow di merge è fallito, risolvi la causa e rilancialo sullo stesso commit ancora valido.
