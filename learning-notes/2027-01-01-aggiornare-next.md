# Aggiornare Next.js senza sorprese

- **Una dipendenza alla volta.** `eslint-config-next` non è nel bundle: la 16.5.3
  aggiunge regole che segnalano 7 `setState` negli effect già presenti. Sono un
  lavoro a parte, da non mescolare a un aggiornamento di sicurezza.
- **Una build verde non basta.** Vanno provati a server acceso i punti in cui il
  framework decide da solo: redirect del middleware, header di sicurezza, route API.
- **PR in catena: cambiare la base prima di unire.** Una PR che punta al ramo della
  precedente si unisce lì, non in `main`. Dopo ogni merge va cancellato il ramo di
  base (GitHub sposta la successiva su `main`) o cambiata la base a mano.
  Verifica: `git merge-base --is-ancestor <commit> origin/main`.
