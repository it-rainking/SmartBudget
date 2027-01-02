# Vincoli nel database, non nel browser

## Controllare e poi scrivere non basta
La generazione delle ricorrenti leggeva cosa c'era e inseriva il resto: due
schede aperte insieme leggono entrambe "manca" e inseriscono entrambe. Il codice
contava su un indice unico mai creato. Solo il database vede tutte le scritture.

## L'indice deve distinguere l'automatico dal manuale
Due pagamenti dello stesso abbonamento nello stesso mese possono essere giusti.
`recurring_period` la scrive solo la generazione: le righe manuali restano NULL e
due NULL non sono mai uguali, quindi l'indice non le blocca.

## Una funzione SQL è una transazione
DELETE e INSERT dal client sono due richieste: se la seconda fallisce, la prima
resta. Dentro una funzione un errore annulla tutto. SECURITY INVOKER lascia attive
le policy RLS, e il conteggio finale impedisce che un asset mancante sparisca.
