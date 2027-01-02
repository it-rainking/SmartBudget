# Variazioni percentuali e fatti per l'AI

## Una variazione ha bisogno di una base solida
Da 0,50 € a 100 € la formula dà +19900%: esatto e inutile. `describeChange`
sceglie il formato in base al rapporto:
- "+24%" nei casi normali;
- "×3,8" oltre il +200%, più facile da leggere di "+280%";
- "+99,50 €" se la base è sotto il 10% del valore attuale, assente o negativa.
Un saldo che passa da -200 a 1000 non ha una percentuale sensata: solo euro.

## Confrontare periodi uguali
- Mese in corso: stesso giorno del mese precedente, senza movimenti futuri.
- Mese finito: tutto il mese precedente. Prima febbraio ignorava le spese del
  29-31 gennaio, perché il taglio usava la durata di febbraio.

## Due calcoli dello stesso dato finiscono per divergere
L'AI ricalcolava le entrate per conto suo: media di 3 mesi, senza eccezionali.
La dashboard usava 12 mesi, eccezionali comprese: una diceva "sforato di 500 €",
l'altra "restano 1000 €". Ora entrambe chiamano `resolveMonthIncome`.

## Proiezione a fine mese
Le ricorrenti vengono create all'apertura dell'app, anche con data futura. La
proiezione le perdeva: non erano "spese finora" né "ancora da registrare".
Le fisse future ora si sommano. Per le variabili si prende il maggiore tra
ritmo proiettato e già registrato, perché sommarli le conterebbe due volte.

## All'AI meglio nessun dato che un dato falso
Senza entrate attendibili il fatto sul budget non viene creato e il prompt dice
di non trarre conclusioni: il modello non può correggere un numero sbagliato.
