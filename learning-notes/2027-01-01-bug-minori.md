# Bug minori, un'idea per ciascuno

- **Invalidare la cache in un punto solo.** Oltre dieci copie dello stesso elenco di
  query, e in quasi tutte mancava `actual_amounts`: `/budget` restava indietro.
- **Un import a blocchi può riuscire a metà.** `onSuccess` non scatta, ma i primi
  blocchi sono nel database: la cache va aggiornata in `onSettled`.
- **Lasciare al database le cancellazioni in cascata.** Tredici DELETE dal server
  possono fermarsi a metà; eliminare l'utente Auth è una sola transazione.
- **`limit(5000)` non vale 5000.** L'API si ferma a 1000 righe senza errore:
  servono le pagine (`fetchAllRows`).
- **Leggere valori, non testo formattato.** In un foglio italiano 12.34 appare
  "12,34" e una data "01/01/2027": JavaScript li scarta o inverte giorno e mese.
  Una data seriale è nell'ora del foglio, quindi serve anche il suo fuso.
