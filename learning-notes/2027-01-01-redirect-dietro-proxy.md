# Redirect dietro un proxy

## request.url non è l'indirizzo che vede l'utente
Su Railway il browser parla con il proxy, e il proxy con Next. In una route
`new URL(request.url).origin` dà l'indirizzo interno (`https://localhost:PORTA`):
il link di recupero password finiva lì. Con un `Location` relativo è il browser a
completare l'indirizzo, e non serve alcuna variabile d'ambiente.

## Un percorso relativo può uscire dal sito
Con `Location: /\evil.com` il browser legge `//evil.com` e cambia sito. Finché si
anteponeva l'origine non era un problema; con il redirect relativo va bloccato.
