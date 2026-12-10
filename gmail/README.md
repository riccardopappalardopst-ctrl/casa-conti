# Importazione Gmail con Apps Script

1. Accedi a https://script.google.com/ con la Gmail dedicata alle notifiche. Crea un progetto privato Casa Conti.
2. Sostituisci Code.gs con il file di questo repository. In Impostazioni progetto attiva la visualizzazione del manifest appsscript.json. Torna all'editor e sostituisci il manifest con quello del repository.
3. In Impostazioni progetto → Proprietà script aggiungi IMPORT_KEY, identica al segreto del Worker, e FORWARDER_EMAIL, l'indirizzo Alice.it che inoltra le notifiche. Non condividere il progetto con altri editor.
4. Esegui verificaCollegamento e autorizza Apps Script con la Gmail dedicata. Poi esegui anteprimaImportazione. Nel log compaiono solo conteggi, ed entrambe le funzioni lasciano il database intatto. Gmail è autorizzata in sola lettura.
5. Se l'anteprima risulta corretta, esegui importaPrenotazioni per il primo invio e verifica il risultato sulla web app. Poi esegui attivaDueControlli una volta per creare i due trigger giornalieri intorno alle 9 e alle 18, ora italiana. Apps Script può variare l'orario di circa 15 minuti.

Il controllo cerca gli oggetti selezionati negli ultimi sette giorni. Per le email inoltrate riconosce le intestazioni del messaggio originale, comprese le parti EML. Invia solo campi strutturati e salta i formati non riconosciuti. Nel caso di più alloggi il Worker rifiuta l'assegnazione ambigua. Le conferme Booking.com rimangono da abbinare manualmente. Il conteggio degli invii accettati include le notifiche già elaborate.

Dopo il primo invio verificato, puoi disattivare il controllo del connettore esistente se vuoi usare solo D1. I messaggi più vecchi di sette giorni non vengono migrati da questo flusso.
