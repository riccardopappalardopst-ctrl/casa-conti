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

## Ricezione delle notifiche verificate

L'automazione Gmail esistente scrive nell'archivio del connettore Casa Conti. Per scrivere in D1, il mittente delle notifiche strutturate deve poter leggere la propria copia del segreto IMPORT_KEY e usare l'endpoint HTTPS del Worker /api/import. Non usare la chiave di login Google a questo scopo.

- In Cloudflare, aggiungi IMPORT_KEY come Secret con almeno 32 caratteri casuali e pubblica worker.deploy.js.
- Invia POST JSON con Authorization: Bearer seguito dalla chiave, usando i campi descritti nel README principale. Un GET autenticato sullo stesso endpoint restituisce 204 e permette di verificare la configurazione senza inserire dati.
- Il Worker memorizza i soli campi utili e scarta gli altri. Una richiesta ripetuta con lo stesso identificativo source non crea nuove righe. Le conferme Booking.com restano in attesa di abbinamento e gli accrediti restano da registrare.
- La configurazione del mittente orario richiede un ambiente che possa custodire la chiave. Non inserire la chiave nel prompt di un'automazione, nel browser o nel repository.
