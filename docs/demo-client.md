# Cliente demo dal terminale

Avvia il server di sviluppo e apri l’app nello stesso browser e allo stesso indirizzo del tuo archivio:

```bash
npm run build:wasm
npm run dev -- --port 4181 --strictPort
```

Con la scheda aperta, in un secondo terminale nella cartella del progetto:

```bash
npm run seed:demo
```

Il comando aggiunge **Luca Demo** direttamente al database del browser. Attende il commit SQLite prima di stampare il successo; non serve importare un file. Dopo aver aggiornato il codice, riavvia il server e ricarica la scheda una volta per attivare il collegamento.

Per un indirizzo diverso o una data riproducibile:

```bash
npm run seed:demo -- --url http://127.0.0.1:4181 --date 2026-10-30
```

`localhost` e `127.0.0.1` identificano archivi browser distinti: usa esattamente l’origine della scheda. Il comando richiede Vite in sviluppo; non funziona con `npm run preview` o sul sito pubblicato. Se più browser hanno un archivio aperto alla stessa origine, lascia aperto soltanto quello da popolare.

## Contenuto e conservazione

- 36 rilevazioni RM: tre alzate, dodici date mensili.
- Dodici schede di circonferenze con tutti gli undici valori.
- Tredici blocchi, 52 settimane, 156 sessioni e 780 righe di esercizi; tre allenamenti a settimana.
- Prescrizioni, snapshot storici dei massimali, serie eseguite e commenti; esempi parziali e saltati, conteggi modificati e sessioni future non compilate.

La data predefinita segue il calendario Europe/Rome dell’app. Le settimane partono dal lunedì di 51 settimane prima; le rilevazioni mensili iniziano in quella data. I dati sono sintetici e deterministici, con oscillazioni prestabilite; non sono una raccomandazione di allenamento. Le formule usano una copia della configurazione predefinita, senza modificare il calcolatore dell’utente. I cinque esercizi del catalogo necessari devono essere ancora presenti.

Cliente, cartella e programmi sono inseriti in un’unica transazione. Le altre informazioni dell’archivio restano invariate; lo schema resta alla versione 13. Un secondo lancio conserva il cliente demo già presente e tutte le modifiche apportate, anche cambiando `--date`.

Il comando completa prima l’autosalvataggio dell’editor. Dialoghi aperti, moduli non salvati, valori non validi e Impostazioni bloccano l’operazione: salva o annulla e riprova. Durante la scrittura l’interfaccia non accetta modifiche.

Se manca la risposta entro 30 secondi, l’esito è **non confermato**: non implica un rollback. Riapri l’app e ripeti il comando; gli identificativi stabili impediscono duplicati. Il comando non riapre né modifica un profilo browser diverso automaticamente.
