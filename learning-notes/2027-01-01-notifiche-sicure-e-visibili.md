# Notifiche: chi può spedire, e come si vede un errore

## Il file SQL non è il database
La policy che lasciava scrivere notifiche a chiunque era già stata tolta dal
file, ma in produzione c'era ancora. Una correzione di schema vale quando è
applicata: per questo ora la controlla `check_and_fix_migrations.sql`.

## Un endpoint interno accetta solo chiamate interne
`/send` accettava anche la sessione dell'utente, che nessuna pagina usava. Bastava
quella per spedire testo libero a un indirizzo scelto da chi chiama.

## allSettled nasconde gli errori
`Promise.allSettled` non fallisce mai e `fetch` non fallisce sui 4xx/5xx: senza
leggere gli esiti il job era sempre verde. Ora un invio mancato dà 502 e il
workflow diventa rosso. I log di Actions di un repository pubblico sono pubblici:
nella risposta vanno solo i conteggi, il motivo sta nei log di Railway.
