# Un elenco deve sommare al suo totale

## Categorie
"Spese per categoria" partiva dalle categorie attive e cercava le spese di
ognuna. Le spese senza categoria o di una categoria disattivata sparivano, ma
restavano nel totale: le percentuali non arrivavano a 100.
Regola: si parte dalle spese e si cerca la categoria, mai il contrario. Il test
da scrivere sempre è "somma delle voci = totale".

## Leggere e scegliere sono due esigenze diverse
Un form propone solo le categorie attive, uno storico le deve conoscere tutte.
Con React Query basta una lettura sola: stessa chiave, e `select` filtra per chi
vuole le attive.

## Saldo di oggi e saldo previsto
Un affitto già inserito con data 30 abbassava il "saldo disponibile oggi" del
giorno 25. Ora oggi conta solo ciò che è datato fino a oggi, e il resto sta in
"previsto a fine mese". La previsione usa solo movimenti inseriti: nessuno
stipendio stimato.
Il confronto fra i due importi va fatto in centesimi: 0,1 + 0,2 non è 0,3.

## Stessa parola, stessa regola
"Ricorrente" voleva dire una cosa nel portamonete (anche le spese segnate a
mano) e un'altra nel riquadro (solo quelle dei modelli). Il riquadro ora segue
il portamonete e dice quali non si ripetono da sole.
