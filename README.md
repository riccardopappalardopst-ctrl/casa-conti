# Casa Conti

Interfaccia statica per GitHub Pages e API Flask con database SQLite persistente. Le prenotazioni, le chiavi e i dati finanziari risiedono sul servizio privato. GitHub Pages pubblica solamente la cartella web.

## Anteprima locale

Con Python 3.12:

```sh
python -m venv .venv
.venv/bin/pip install -r requirements.txt
DEMO=1 DB_PATH=data/demo.sqlite .venv/bin/gunicorn --bind 0.0.0.0:3000 app:app
```

Chiave demo: `prova-casa-mo`. Il campione contiene gli importi Airbnb richiesti con date del soggiorno e numero di ospiti illustrativi.

## Pubblicazione

1. Ospita il servizio Python con HTTPS e un volume persistente. Installa requirements.txt e avvia con `gunicorn --bind 0.0.0.0:$PORT app:app`. Configura DB_PATH sul volume e prevedi copie di sicurezza con il comando di backup di SQLite.
2. Configura OWNER_KEY e IMPORT_KEY come segreti distinti e casuali. Puoi generare ciascuna chiave con `python -c 'import secrets; print(secrets.token_urlsafe(32))'`. Mantieni DEMO disattivata.
3. Imposta PAGES_ORIGIN sul servizio con l’origine di Pages, per esempio `https://utente.github.io`, senza percorso. Imposta apiBase in web/config.js all’URL HTTPS del servizio, senza barra finale.
4. Carica i sorgenti su GitHub e, nelle impostazioni Pages, scegli GitHub Actions. Il workflow pubblica web a ogni push su main. Se il tuo piano Pages richiede un repository pubblico, puoi conservare questo progetto in un repo privato e pubblicare soltanto la cartella web mediante un repo Pages separato, abilitando lo stesso workflow nel repo pubblico. Non inserire mai chiavi o database nel repository.

## Collegamento Gmail

La Gmail dedicata e il controllo orario restano all’origine del flusso. Il connettore Casa Conti disponibile in chat scrive nel proprio archivio. Per alimentare questa app occorre un passaggio autorizzato che invii i campi verificati al servizio, oppure un lettore Gmail dedicato con accesso alla sola casella di inoltro. Il passaggio non è attivo in questo progetto e l’archivio Casa Conti esistente non è stato migrato.

Invia una POST JSON a /api/import con Authorization: Bearer seguito da IMPORT_KEY. Invia solo campi strutturati. Il servizio non richiede né conserva corpo email, nome, recapiti o credenziali Alice.it. Usa un identificativo Gmail stabile per source, includendo la parte MIME quando necessario. Il servizio accetta una sola volta ogni source e una sola conferma per codice.

| Campo | Valori |
| --- | --- |
| kind | airbnb_confirmation, booking_request, booking_confirmation |
| source | Identificativo stabile del messaggio |
| home | ID numerico locale, obbligatorio per richieste e Airbnb quando ci sono più alloggi |
| code | Obbligatorio per conferme |
| start, end | YYYY-MM-DD. Facoltativi per la conferma Booking.com |
| guests | Persone soggette alla tassa, se noto |
| room_cents, fee_cents | Costo stanza e commissione host IVA inclusa in centesimi |
| amount_cents | Importo richiesta Booking.com o compenso Airbnb prima della ritenuta |

La conferma Booking.com rimane separata finché scegli una richiesta compatibile. Quando la notifica contiene alloggio o date, l’abbinamento rispetta tali campi. Un accredito si registra esplicitamente dall'interfaccia.

## Riepilogo

Il netto di cassa usa la data dell’accredito e la data della spesa. Il netto Airbnb calcolato usa la data di check-out e sottrae la ritenuta del 21% arrotondata al centesimo. La tassa è separata dai ricavi e dalle spese. Il saldo Booking.com mostra il dovuto conosciuto su tutti i periodi per gli alloggi selezionati. I versamenti e le tasse Airbnb sono attribuiti rispettivamente alla data di versamento e al check-out.
