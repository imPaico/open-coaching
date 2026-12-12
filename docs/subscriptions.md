# Abbonamenti del personal trainer

Il catalogo Abbonamenti definisce nome, durata in giorni e costo. Archiviare un piano lo esclude dalle nuove assegnazioni, ma conserva i periodi dei clienti. Modificarlo non riscrive lo storico.

Nel profilo, il tab Abbonamento mostra periodo corrente, periodi programmati e storico. Ogni periodo conserva nome e durata del piano, date effettive, prezzo concordato e pagamento. Modifica permette anche una proroga di uno o due giorni: prezzo e stato Pagato restano invariati. Una sovrapposizione con un rinnovo futuro produce un errore, senza spostarlo. La scadenza è inclusiva: dal 1° novembre, 30 giorni terminano il 30 novembre.

Rinnova propone il giorno successivo all’ultimo periodo o oggi se già trascorso. Usa il prezzo e la durata attuali del piano, con pagamento iniziale Da pagare. Se il piano è archiviato, occorre un piano attivo. Nessun incasso, rata o rinnovo automatico.

La lista clienti mostra il periodo corrente, altrimenti il prossimo futuro, altrimenti l’ultimo scaduto. Ordinamento per scadenza, valori assenti sempre in fondo. Gli stati usano la data Europe/Rome e vengono aggiornati al cambio del giorno e al ritorno nell’app.

## Dati e compatibilità

Schema 13: `subscription_plans(id,data)` e `client_subscriptions(id,client_id,plan_id,data)` con chiavi esterne. Importi interi in centesimi; date ISO di calendario senza orario. Validazioni nel worker per riferimenti, identità, date, importi e periodi sovrapposti. Il JSON è coerente con le colonne identificative anche durante il ripristino.

Prima della migrazione, copia recuperabile `/previous.sqlite3`. Migrazione transazionale; backup v1–v13 verificati. I precedenti producono elenchi vuoti, senza inferire abbonamenti. Ripristino con copia preventiva e sostituzione atomica. Moduli protetti dalla navigazione durante la modifica e bozza conservata dopo errori.

## Verifiche riproducibili

- `npm run test:programs`: include date inclusive, bisestili, cambio ora, proroghe, sovrapposizioni, euro e ordinamento.
- `npx playwright test tests/browser/subscriptions.spec.ts`: catalogo e assegnazione da UI, proroga, rinnovo, pagamento, conservazione bozza, isolamento clienti, offline, Axe desktop/mobile, backup/ripristino, migrazione v12 e rollback con errore simulato.
- Regressioni: suite `client-table.spec.ts` e `backup.spec.ts`, build, test Rust, catalogo e Sites.

Usare profili browser isolati, senza intervenire sull’archivio personale.
