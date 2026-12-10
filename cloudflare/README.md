# Casa Conti su Cloudflare

Il Worker include gli stessi file dell'interfaccia pubblicati su GitHub Pages. Dopo il clic su Accedi con Google, il browser passa al Worker, che serve gli stessi asset. Le chiamate al database e il cookie HttpOnly di sessione usano l'origine del Worker. Il cookie resta valido 30 giorni e il pulsante Esci revoca la sessione.

## Prima pubblicazione dal pannello Cloudflare

1. Apri D1 → casa-conti → Console. Esegui nell'ordine le istruzioni SQL dei file in migrations. Le migrazioni sono ripetibili.
2. In Workers & Pages → casa-conti verifica il binding D1 con nome DB.
3. In Settings → Variables and Secrets aggiungi OWNER_EMAIL con l'indirizzo Google esatto che può accedere. Mantieni GOOGLE_CLIENT_ID e il segreto GOOGLE_CLIENT_SECRET già configurati.
4. In Edit code incolla il contenuto di worker.deploy.js nell'entry point e scegli Deploy. Il codice non richiede librerie o credenziali inserite nel sorgente.
5. Torna su GitHub Pages, seleziona Accedi con Google e verifica che compaia Casa Mo. Dopo aver effettuato l'accesso anche sull'altro dispositivo, verifica che entrambi leggano lo stesso archivio.

Il client Google deve usare il redirect https://casa-conti.riccardo-pappalardo-pst.workers.dev/auth/google/callback. In modalità Test l'account autorizzato deve essere tra gli utenti di test. Questa versione usa i soli scope openid ed email. L'importazione Gmail è un flusso separato ancora da collegare.

Dopo una modifica a worker.js o ai file in web, rigenera worker.deploy.js con `python cloudflare/build_worker.py` prima di pubblicarlo di nuovo.
