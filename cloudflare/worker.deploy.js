const worker = 'https://casa-conti.riccardo-pappalardo-pst.workers.dev';
const callback = worker + '/auth/google/callback';
const assets = {
  "/": [
    "text/html; charset=utf-8",
    "<!doctype html>\n<html lang=\"it\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Casa Conti</title>\n<link rel=\"stylesheet\" href=\"./style.css\">\n<script type=\"module\" src=\"./app.js\"></script>\n</head>\n<body>\n<header><div class=\"brand\"><span class=\"logo\" aria-hidden=\"true\">\u2302</span> Casa Conti</div><button id=\"logout\" class=\"quiet\" hidden>Esci</button></header>\n<main>\n<section id=\"login\" class=\"panel login\">\n<p class=\"eyebrow\">GESTIONALE ALLOGGI</p><h1>Accedi a Casa Conti</h1>\n<form id=\"access\"><label>Chiave di accesso<input type=\"password\" name=\"key\" autocomplete=\"current-password\" required></label><button>Accedi</button></form>\n<a id=\"google-login\" class=\"google-login\" hidden>Accedi con Google</a>\n<p id=\"login-note\" class=\"muted\"></p>\n</section>\n<div id=\"workspace\" hidden>\n<div class=\"intro\"><div><p class=\"eyebrow\">GESTIONE ALLOGGI</p><h1>Panoramica</h1><p id=\"demo\" class=\"muted\" hidden>Anteprima privata con dati dimostrativi.</p></div><div class=\"filters\">\n<label>Alloggio<select id=\"home\"></select></label>\n<label>Periodo<select id=\"period\"><option value=\"month\">Mensile</option><option value=\"year\">Annuale</option></select></label>\n<label id=\"month-label\">Mese<input type=\"month\" id=\"month\"></label>\n<label id=\"year-label\" hidden>Anno<input type=\"number\" id=\"year\" min=\"2000\" max=\"9999\"></label>\n</div></div>\n<div id=\"metrics\" class=\"metrics\"></div>\n<div class=\"columns\"><div>\n<section class=\"panel\"><h2>Prenotazioni</h2><details class=\"manual-stay\">\n<summary>Aggiungi prenotazione</summary>\n<form id=\"manual-stay\">\n<div class=\"pair\"><label>Alloggio<select id=\"stay-home\" name=\"home\" required></select></label>\n<label>Canale<select name=\"platform\"><option>Diretta</option><option>Airbnb</option><option>Booking.com</option></select></label></div>\n<div class=\"pair\"><label>Check-in<input name=\"start\" type=\"date\" required></label>\n<label>Check-out<input name=\"end\" type=\"date\" required></label></div>\n<div class=\"pair\"><label>Ospiti soggetti alla tassa<input name=\"guests\" type=\"number\" min=\"1\" max=\"1000\"></label>\n<label>Codice prenotazione<input name=\"code\" maxlength=\"160\"></label></div>\n<div class=\"pair\"><label><span id=\"manual-amount-label\">Importo previsto in euro</span><input name=\"amount\" inputmode=\"decimal\" placeholder=\"0,00\"></label>\n<label id=\"manual-fee\" hidden>Commissione host IVA inclusa in euro<input name=\"fee\" inputmode=\"decimal\" placeholder=\"0,00\" disabled></label></div>\n<button>Salva prenotazione</button>\n</form>\n</details><div id=\"stays\"></div></section>\n<section class=\"panel\"><h2>Spese del periodo</h2><div id=\"expenses\"></div></section>\n</div><aside>\n<section class=\"panel\"><h2>Conferme da abbinare</h2><div id=\"confirmations\"></div></section>\n<section class=\"panel\"><h2>Tassa di soggiorno</h2><div id=\"tax\"></div></section>\n<section class=\"panel\"><h2>Registra spesa</h2>\n<form id=\"expense\"><label>Alloggio<select id=\"expense-home\" name=\"home\" required></select></label>\n<label>Categoria<select name=\"category\"><option>Pulizie</option><option>Bollette</option><option>Lavanderia</option><option>Commissioni</option><option>Altro</option></select></label>\n<div class=\"pair\"><label>Data<input type=\"date\" name=\"day\" required></label><label>Importo in euro<input name=\"amount\" inputmode=\"decimal\" placeholder=\"0,00\" required></label></div><button>Registra spesa</button></form></section>\n<section class=\"panel\"><h2>Alloggi</h2><p id=\"homes\" class=\"muted\"></p><form id=\"new-home\"><label>Nome<input name=\"name\" maxlength=\"160\" required></label><button>Aggiungi alloggio</button></form></section>\n</aside></div>\n</div>\n<p id=\"status\" role=\"status\" aria-live=\"polite\"></p>\n</main>\n</body></html>\n"
  ],
  "/app.js": [
    "text/javascript; charset=utf-8",
    "import {apiBase, googleWorker} from './config.js';\n\nconst $ = id => document.getElementById(id);\nconst money = new Intl.NumberFormat('it-IT', {style:'currency', currency:'EUR'});\nconst euros = cents => cents == null ? '\u2014' : money.format(cents / 100);\nconst html = value => String(value ?? '').replace(/[&<>\"']/g, c => ({\n  '&':'&amp;', '<':'&lt;', '>':'&gt;', '\"':'&quot;', \"'\":'&#39;'\n}[c]));\nconst today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Rome'}).format(new Date());\nconst italianDate = day => day ? day.split('-').reverse().join('/') : '\u2014';\nconst tax = stay => stay.guests == null ? null :\n  150 * stay.guests * Math.round((Date.parse(stay.end) - Date.parse(stay.start)) / 86400000);\nconst workerMode = location.origin === googleWorker;\nlet key = '';\nlet state;\n\nasync function api(path, body) {\n  const response = await fetch(apiBase + '/api/' + path, {\n    method: body === undefined ? 'GET' : 'POST',\n    headers: {'Content-Type':'application/json', ...(workerMode ? {} : {Authorization:'Bearer ' + key})},\n    body: body === undefined ? undefined : JSON.stringify(body),\n    cache:'no-store',\n  });\n  if (!response.ok) {\n    const error = await response.json().catch(() => ({}));\n    const failure = new Error(error.error || 'Servizio non configurato o non disponibile.');\n    failure.status = response.status;\n    throw failure;\n  }\n  return response.status === 204 ? undefined : response.json();\n}\n\nfunction cents(value) {\n  const fields = /^(\\d+)(?:[,.](\\d{1,2}))?$/.exec(value.trim());\n  if (!fields) throw new Error('Inserisci un importo con al massimo due decimali.');\n  return Number(fields[1]) * 100 + Number((fields[2] || '').padEnd(2, '0'));\n}\n\nfunction setOptions(select, options) {\n  const previous = select.value;\n  select.innerHTML = options.map(([value, name]) =>\n    `<option value=\"${value}\">${html(name)}</option>`).join('');\n  if (options.some(([value]) => String(value) === previous)) select.value = previous;\n}\n\nasync function refresh() {\n  state = await api('state');\n  const homes = state.homes.map(x => [x.id, x.name]);\n  setOptions($('home'), [['', 'Tutti gli alloggi'], ...homes]);\n  setOptions($('expense-home'), homes);\n  setOptions($('stay-home'), homes);\n  $('homes').textContent = state.homes.map(x => x.name).join(' \u00b7 ');\n  $('demo').hidden = !state.demo;\n  render();\n}\n\nfunction render() {\n  const annual = $('period').value === 'year';\n  $('year-label').hidden = !annual;\n  $('month-label').hidden = annual;\n  const period = annual ? $('year').value : $('month').value;\n  const includes = value => Boolean(period && value?.startsWith(period));\n  const home = Number($('home').value);\n  if (home) {\n    $('expense-home').value = home;\n    $('stay-home').value = home;\n  }\n  const selected = row => !home || row.home === home;\n  const expenses = state.expenses.filter(row => selected(row) && includes(row.day));\n  const confirmed = state.stays.filter(row => selected(row) && row.state === 'confirmed');\n  const byCheckout = confirmed.filter(row => includes(row.end));\n  const received = confirmed.filter(row => includes(row.paid)).reduce((sum, row) => sum + row.received, 0);\n  const spent = expenses.reduce((sum, row) => sum + row.amount, 0);\n  const expected = byCheckout.filter(row => row.platform === 'Airbnb' && row.room !== null && row.expected !== null);\n  const openTax = confirmed.filter(row => row.platform !== 'Airbnb' && !row.tax_paid);\n  const missing = openTax.filter(row => row.guests === null).length;\n  const due = openTax.reduce((sum,row) => sum + (tax(row) ?? 0), 0);\n  const paidTax = confirmed.filter(row => includes(row.tax_paid)).reduce((sum,row) => sum + (tax(row) ?? 0), 0);\n  const airTax = byCheckout.filter(row => row.platform === 'Airbnb').reduce((sum,row) => sum + (tax(row) ?? 0), 0);\n  const metric = (name, value, note, primary = false) =>\n    `<article class=\"metric ${primary ? 'primary' : ''}\"><span>${name}</span><strong>${euros(value)}</strong><small>${note}</small></article>`;\n  $('metrics').innerHTML = metric('Netto di cassa', received - spent, 'Accrediti ricevuti meno spese', true) +\n    metric('Accrediti ricevuti', received, 'Per data di accredito') +\n    metric('Spese registrate', spent, 'Per data di pagamento') +\n    metric('Netto Airbnb calcolato', expected.length ? expected.reduce((sum,row) => sum + row.expected, 0) : null, 'Per data di check-out');\n  $('tax').innerHTML = `<dl><div><dt>Da versare al Comune</dt><dd>${euros(due)}</dd></div>\n    <div><dt>Versata al Comune nel periodo</dt><dd>${euros(paidTax)}</dd></div>\n    <div><dt>Airbnb gestita dal portale nel periodo</dt><dd>${euros(airTax)}</dd></div></dl>\n    <p class=\"muted\">1,50 \u20ac per persona a notte. Il saldo da versare include tutti i periodi.</p>\n    ${missing ? `<p class=\"muted\">Ospiti da indicare per ${missing} soggiorni con tassa da gestire.</p>` : ''}`;\n  $('stays').innerHTML = state.stays.filter(selected).map(stayCard).join('') ||\n    '<p class=\"muted\">Le prenotazioni importate appariranno qui.</p>';\n  $('expenses').innerHTML = expenses.map(row =>\n    `<div class=\"expense-line\"><span>${html(row.category)} <small>${italianDate(row.day)}</small></span><strong>${euros(row.amount)}</strong>\n    <form data-expense=\"${row.id}\"><button class=\"outline\" type=\"submit\">Rimuovi</button></form></div>`\n  ).join('') || '<p class=\"muted\">Nessuna spesa nel periodo.</p>';\n  $('confirmations').innerHTML = state.confirmations.filter(notice => !home || !notice.home || notice.home === home)\n    .map(notice => {\n      const matches = state.stays.filter(row => selected(row) && row.state === 'pending' &&\n        ['home','start','end'].every(field => notice[field] == null || notice[field] === row[field]));\n      return `<article class=\"entry\"><h3>Booking.com \u00b7 ${html(notice.code)}</h3>\n        ${matches.map(row => `<form data-action=\"match\" data-stay=\"${row.id}\" data-confirmation=\"${notice.id}\">\n          <button class=\"outline\">Abbina \u00b7 ${html(homeName(row.home))} \u00b7 ${italianDate(row.start)}\u2013${italianDate(row.end)}</button>\n        </form>`).join('') || '<p class=\"muted\">Nessuna richiesta compatibile.</p>'}</article>`;\n    }).join('') || '<p class=\"muted\">Nessuna conferma in attesa.</p>';\n}\n\nfunction homeName(id) {\n  return state.homes.find(home => home.id === id)?.name || '';\n}\n\nfunction bookingCosts(total) {\n  if (total == null) return null;\n  const commission = Math.round(total * 15 / 100);\n  const withholding = Math.round(total * 21 / 100);\n  const transaction = Math.round(total * 15 / 1000);\n  const vat = Math.round((commission + transaction) * 22 / 100);\n  return {commission, withholding, transaction, vat,\n    net: total - commission - withholding - transaction - vat};\n}\n\nfunction stayCard(row) {\n  const airbnb = row.platform === 'Airbnb';\n  const confirmed = row.state === 'confirmed';\n  const isBooking = row.platform === 'Booking.com';\n  const booking = isBooking ? bookingCosts(row.expected) : null;\n  return `<article class=\"entry\">\n  <div class=\"entry-head\"><div><h3>${html(row.platform)}${row.code ? ' \u00b7 ' + html(row.code) : ''}</h3>\n  <p class=\"muted\">${html(homeName(row.home))} \u00b7 ${italianDate(row.start)} \u2013 ${italianDate(row.end)}</p></div>\n  <span class=\"badge\">${confirmed ? 'Confermata' : 'Richiesta'}</span></div>\n  <dl>${airbnb ? `<div><dt>Costo stanza</dt><dd>${euros(row.room)}</dd></div>\n  <div><dt>Commissione host IVA inclusa</dt><dd>${euros(row.fee)}</dd></div>\n  <div><dt>Ritenuta (21%)</dt><dd>${euros(row.room === null ? null : Math.floor((row.room * 21 + 50) / 100))}</dd></div>` : ''}\n  <div><dt>${airbnb ? (row.room === null ? 'Compenso email prima della ritenuta' : 'Netto previsto') : (isBooking ? 'Prezzo totale Booking.com' : 'Importo previsto')}</dt><dd>${euros(row.expected)}</dd></div>\n  ${airbnb && (row.room === null || row.expected === null) ? '<div><dt>Netto previsto</dt><dd>Da calcolare</dd></div>' : ''}\n  ${booking ? `<div><dt>Commissione Booking.com (15%)</dt><dd>${euros(booking.commission)}</dd></div>\n  <div><dt>Ritenuta (21%)</dt><dd>${euros(booking.withholding)}</dd></div>\n  <div><dt>Costi di transazione (1,5%)</dt><dd>${euros(booking.transaction)}</dd></div>\n  <div><dt>IVA su commissione e transazione (22%)</dt><dd>${euros(booking.vat)}</dd></div>\n  <div><dt>Netto previsto</dt><dd>${euros(booking.net)}</dd></div>` : ''}\n  ${isBooking && !booking ? '<div><dt>Netto previsto</dt><dd>Da calcolare</dd></div>' : ''}\n  ${confirmed ? `<div><dt>Accredito ricevuto${row.paid ? ' \u00b7 ' + italianDate(row.paid) : ''}</dt><dd>${euros(row.received)}</dd></div>` : ''}\n  <div><dt>Tassa di soggiorno</dt><dd>${euros(tax(row))}</dd></div></dl>\n  ${row.tax_paid ? `<p class=\"muted\">Versata il ${italianDate(row.tax_paid)}</p>` : `<details><summary>Ospiti soggetti alla tassa${row.guests ? ' \u00b7 ' + row.guests : ''}</summary>\n    <form data-action=\"guests\" data-stay=\"${row.id}\"><label>Persone<input type=\"number\" min=\"1\" max=\"1000\" name=\"guests\" value=\"${row.guests ?? ''}\" required></label><button>Salva ospiti</button></form>\n  </details>`}\n  ${confirmed ? `<details><summary>${row.paid ? 'Aggiorna accredito' : 'Conferma accredito'}</summary>\n    <form data-action=\"payout\" data-stay=\"${row.id}\"><div class=\"pair\"><label>Data<input type=\"date\" name=\"paid\" value=\"${row.paid || today}\" required></label>\n    <label>Importo in euro<input name=\"received\" inputmode=\"decimal\" value=\"${row.received == null ? '' : (row.received / 100).toFixed(2).replace('.', ',')}\" required></label></div><button>Salva accredito</button></form>\n  </details>` : ''}\n  ${confirmed && !airbnb && row.guests && !row.tax_paid ? `<details><summary>Registra versamento</summary>\n    <form data-action=\"tax\" data-stay=\"${row.id}\"><label>Data di versamento<input type=\"date\" name=\"day\" value=\"${today}\" required></label><button>Segna come versata</button></form></details>` : ''}\n  </article>`;\n}\n\n$('month').value = today.slice(0,7);\n$('year').value = today.slice(0,4);\n$('expense').elements.day.value = today;\nfunction showWorkspace() {\n  $('login').hidden = true;\n  $('workspace').hidden = false;\n  $('logout').hidden = false;\n}\nif (workerMode || (location.hostname.endsWith('.github.io') && !apiBase)) {\n  $('access').hidden = true;\n  $('google-login').href = googleWorker + '/auth/google';\n  $('google-login').hidden = false;\n  if (workerMode) {\n    refresh().then(showWorkspace).catch(error => {\n      if (error.status !== 401) $('status').textContent = error.message;\n    });\n  }\n} else if (location.hostname.endsWith('.preview.chatgpt.site')) {\n  $('login-note').textContent = 'Chiave per l\u2019anteprima dimostrativa: prova-casa-mo';\n}\nfor (const id of ['home','period','month','year']) $(id).addEventListener('change', render);\n$('logout').addEventListener('click', async () => {\n  try {\n    if (workerMode) await api('logout', {});\n    location.reload();\n  } catch (error) {\n    if (error.status === 401) location.reload();\n    else $('status').textContent = error.message;\n  }\n});\n\nconst manualStay = $('manual-stay');\nfunction updateManualFields() {\n  const platform = manualStay.elements.platform.value;\n  const airbnb = platform === 'Airbnb';\n  $('manual-fee').hidden = !airbnb;\n  manualStay.elements.fee.disabled = !airbnb;\n  $('manual-amount-label').textContent = airbnb ? 'Costo stanza in euro' :\n    platform === 'Booking.com' ? 'Prezzo totale in euro' : 'Importo previsto in euro';\n}\nmanualStay.elements.platform.addEventListener('change', updateManualFields);\nupdateManualFields();\n\ndocument.addEventListener('submit', async event => {\n  event.preventDefault();\n  const form = event.target;\n  const data = Object.fromEntries(new FormData(form));\n  const submit = form.querySelector('button');\n  submit.disabled = true;\n  $('status').textContent = '';\n  try {\n    if (form.id === 'access') {\n      key = data.key.trim();\n      await refresh();\n      if (state.demo) {\n        $('month').value = '2026-11';\n        $('year').value = '2026';\n        render();\n      }\n      form.reset();\n      showWorkspace();\n      return;\n    }\n    if (form.dataset.expense) {\n      if (!window.confirm('Rimuovere questa spesa?')) return;\n      await api(`expenses/${form.dataset.expense}/remove`, {});\n    } else if (form.id === 'expense') {\n      await api('expenses', {...data, home:Number(data.home), amount:cents(data.amount)});\n      form.elements.amount.value = '';\n    } else if (form.id === 'manual-stay') {\n      await api('stays', {\n        home:Number(data.home), platform:data.platform, start:data.start, end:data.end,\n        code:data.code.trim() || null, guests:data.guests ? Number(data.guests) : null,\n        amount:data.amount.trim() ? cents(data.amount) : null,\n        fee:data.fee?.trim() ? cents(data.fee) : null,\n      });\n      form.reset();\n      updateManualFields();\n    } else if (form.id === 'new-home') {\n      await api('homes', data);\n      form.reset();\n    } else {\n      const {action, stay, confirmation} = form.dataset;\n      if (action === 'match') data.confirmation = Number(confirmation);\n      if (action === 'guests') data.guests = Number(data.guests);\n      if (action === 'payout') data.received = cents(data.received);\n      await api(`stays/${stay}/${action}`, data);\n    }\n    await refresh();\n    $('status').textContent = 'Modifica salvata.';\n  } catch (error) {\n    $('status').textContent = error.message;\n  } finally {\n    submit.disabled = false;\n  }\n});\n"
  ],
  "/style.css": [
    "text/css; charset=utf-8",
    ":root{color-scheme:light;--ink:#172a27;--muted:#546863;--line:#dce7e1;--accent:#155b47;--bg:#f4f7f3;font:16px/1.48 system-ui,sans-serif;color:var(--ink);background:var(--bg)}\n*{box-sizing:border-box}\n[hidden]{display:none!important}\nbody{margin:0}\nheader{height:72px;display:flex;align-items:center;justify-content:space-between;padding:0 max(5vw,20px);background:#fff;border-bottom:1px solid var(--line)}\n.brand{font-weight:750;font-size:1.28rem;display:flex;align-items:center;gap:12px}\n.logo{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:var(--accent);color:white;font-size:24px}\nmain{width:min(1200px,92%);margin:38px auto 70px}\nh1,h2,h3,p{margin:0}\nh1{font-size:clamp(2rem,4vw,3.2rem);line-height:1.15;letter-spacing:-.045em;margin-bottom:8px}\nh2{font-size:1.2rem;margin-bottom:15px;letter-spacing:-.025em}\nh3{font-size:1rem}\n.eyebrow{letter-spacing:.13em;color:var(--accent);font-weight:750;font-size:.73rem;margin-bottom:8px}\n.muted,small{color:var(--muted);font-size:.87rem}\n.intro{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:22px;flex-wrap:wrap}\n.filters,.pair{display:flex;gap:10px;flex-wrap:wrap}\n.pair>label{flex:1;min-width:125px}\n.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:22px}\n.metric,.panel{background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px}\n.metric{display:grid;gap:4px}\n.metric strong{font-size:clamp(1.3rem,3vw,2rem);letter-spacing:-.035em}\n.metric span{font-size:.86rem;font-weight:650}\n.primary{background:#174d3e;color:white;border-color:#174d3e}\n.primary small{color:#d9ebe1}\n.columns{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:20px;align-items:start}\n.panel{margin-bottom:16px}\n.login{max-width:440px;margin:9vh auto 20px;padding:30px}\n#login-note,.panel .muted+form{margin-top:12px}\nform{display:grid;gap:10px}\nlabel{display:grid;gap:4px;font-size:.84rem;font-weight:650;min-width:0}\ninput,select,button{font:inherit;font-size:1rem;border-radius:8px;padding:8px 11px;min-height:44px}\ninput,select{width:100%;border:1px solid #bdcec5;color:var(--ink);background:white;min-width:0}\nbutton{border:1px solid var(--accent);background:var(--accent);color:#fff;font-weight:650;cursor:pointer}\nbutton:disabled{opacity:.55}\n.quiet,.outline{background:#edf5ee;color:var(--accent);border-color:#dbe9df}\n.entry{border-top:1px solid var(--line);padding:14px 0}\n.entry:last-child{padding-bottom:0}\n.entry-head{display:flex;justify-content:space-between;align-items:start;gap:10px}\n.badge{color:#14563f;background:#e6f4ea;padding:4px 8px;border-radius:20px;font-size:.72rem;white-space:nowrap}\ndl{margin:10px 0}\ndl div,.expense-line{display:flex;justify-content:space-between;gap:14px;font-size:.9rem;padding:4px 0}\ndd{font-weight:700;margin:0;white-space:nowrap}\ndetails{margin-top:10px}\nsummary{cursor:pointer;color:var(--accent);font-weight:650}\ndetails form,.entry>form{margin-top:8px}\n#status:not(:empty){position:fixed;bottom:16px;inset-inline:5%;margin:auto;width:max-content;max-width:90%;padding:10px 16px;background:#172a27;color:#fff;border-radius:10px;box-shadow:0 6px 20px #0003}\n@media(max-width:800px){.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.columns{grid-template-columns:1fr}}\n@media(max-width:420px){main{margin-top:24px}.panel,.metric{padding:14px}.filters{gap:7px}.entry-head{flex-wrap:wrap}}\n\n.google-login{display:inline-flex;align-items:center;min-height:44px;background:var(--accent);border-radius:8px;color:#fff;padding:8px 14px;text-decoration:none;font-weight:650}\n\n.manual-stay{margin:0 0 16px}\n"
  ],
  "/config.js": [
    "text/javascript; charset=utf-8",
    "// Inserire l'URL HTTPS del servizio quando si pubblica su GitHub Pages.\nexport const apiBase = '';\n\nexport const googleWorker = 'https://casa-conti.riccardo-pappalardo-pst.workers.dev';\n"
  ]
};
const sessionMaxAge = 30 * 24 * 60 * 60;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function fail(status, message) { throw new RequestError(status, message); }
function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
    byte.toString(16).padStart(2, '0')).join('');
}
async function hash(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}
function getCookie(request, name) {
  return (request.headers.get('Cookie') || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1);
}
function redirect(url, cookies = []) {
  const headers = new Headers({Location:url, 'Cache-Control':'no-store'});
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, {status:303, headers});
}
function googleConfigured(env) {
  if (!env.DB || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.OWNER_EMAIL?.trim()) {
    fail(503, 'Completa il binding DB e le impostazioni Google del Worker.');
  }
}
async function finishLogin(request, url, env) {
  const state = getCookie(request, '__Host-casa-oauth');
  if (!state || state !== url.searchParams.get('state') || !url.searchParams.get('code')) {
    fail(403, 'Accesso Google interrotto. Riapri la pagina e riprova.');
  }
  const credentials = await fetch('https://oauth2.googleapis.com/token', {
    method:'POST',
    body:new URLSearchParams({
      code:url.searchParams.get('code'), client_id:env.GOOGLE_CLIENT_ID,
      client_secret:env.GOOGLE_CLIENT_SECRET, redirect_uri:callback,
      grant_type:'authorization_code',
    }),
  });
  if (!credentials.ok) fail(502, 'Google non ha completato l’accesso.');
  const {access_token: accessToken} = await credentials.json();
  if (!accessToken) fail(502, 'Google non ha completato l’accesso.');
  const profile = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers:{Authorization:'Bearer ' + accessToken},
  });
  if (!profile.ok) fail(502, 'Impossibile verificare l’account Google.');
  const account = await profile.json();
  if (account.email_verified !== true || account.email?.toLowerCase() !== env.OWNER_EMAIL.trim().toLowerCase()) {
    fail(403, 'Questo account Google non è autorizzato per Casa Conti.');
  }
  const session = token();
  const now = Math.floor(Date.now() / 1000);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires <= ?').bind(now),
    env.DB.prepare('INSERT INTO sessions VALUES (?, ?)').bind(await hash(session), now + sessionMaxAge),
  ]);
  return redirect('/', [cookie('__Host-casa-session', session, sessionMaxAge), cookie('__Host-casa-oauth', '', 0)]);
}
async function login(request, url, env) {
  googleConfigured(env);
  if (url.pathname === '/auth/google/callback') return finishLogin(request, url, env);
  const state = token();
  const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  target.search = new URLSearchParams({
    client_id:env.GOOGLE_CLIENT_ID, redirect_uri:callback, response_type:'code',
    scope:'openid email', state, prompt:'select_account',
  });
  return redirect(target.href, [cookie('__Host-casa-oauth', state, 600)]);
}

function text(data, field) {
  const value = data[field];
  if (typeof value !== 'string' || !value.trim() || value.length > 160) fail(400, `Campo ${field} non valido.`);
  return value.trim();
}
function integer(data, field, min = 0, max = 100000000) {
  const value = data[field];
  if (!Number.isInteger(value) || value < min || value > max) fail(400, `Campo ${field} non valido.`);
  return value;
}
function date(data, field) {
  const value = text(data, field);
  const parsed = new Date(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value) {
    fail(400, `Data ${field} non valida.`);
  }
  return value;
}
async function body(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) fail(415, 'Atteso JSON.');
  if (Number(request.headers.get('Content-Length')) > 32768) fail(413, 'Richiesta troppo grande.');
  const raw = await request.text();
  if (raw.length > 32768) fail(413, 'Richiesta troppo grande.');
  let data;
  try { data = JSON.parse(raw); } catch { fail(400, 'Dati non validi.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Dati non validi.');
  return data;
}
async function state(db) {
  const [homes, stays, confirmations, expenses] = await db.batch([
    db.prepare('SELECT * FROM homes ORDER BY name'),
    db.prepare('SELECT * FROM stays ORDER BY start DESC, id DESC'),
    db.prepare("SELECT * FROM confirmations WHERE stay IS NULL AND NOT EXISTS (SELECT 1 FROM stays WHERE platform='Booking.com' AND state='confirmed' AND stays.code=confirmations.code) ORDER BY id DESC"),
    db.prepare('SELECT * FROM expenses ORDER BY day DESC, id DESC'),
  ]);
  return Response.json({homes:homes.results, stays:stays.results, confirmations:confirmations.results, expenses:expenses.results});
}
async function updateStay(db, id, action, data) {
  let result;
  if (action === 'guests') {
    result = await db.prepare('UPDATE stays SET guests=? WHERE id=? AND tax_paid IS NULL')
      .bind(integer(data, 'guests', 1, 1000), id).run();
  } else if (action === 'payout') {
    result = await db.prepare("UPDATE stays SET paid=?, received=? WHERE id=? AND state='confirmed'")
      .bind(date(data, 'paid'), integer(data, 'received'), id).run();
  } else if (action === 'tax') {
    result = await db.prepare("UPDATE stays SET tax_paid=? WHERE id=? AND platform IN ('Booking.com','Diretta') AND state='confirmed' AND guests>0")
      .bind(date(data, 'day'), id).run();
  } else {
    const confirmation = integer(data, 'confirmation', 1);
    const [match] = await db.batch([
      db.prepare(`UPDATE stays SET state='confirmed', code=c.code FROM confirmations c
        WHERE stays.id=? AND stays.platform='Booking.com' AND stays.state='pending' AND c.id=? AND c.stay IS NULL
        AND (c.home IS NULL OR c.home=stays.home) AND (c.start IS NULL OR c.start=stays.start)
        AND (c.end IS NULL OR c.end=stays.end)`).bind(id, confirmation),
      db.prepare(`UPDATE confirmations SET stay=? WHERE id=? AND stay IS NULL
        AND EXISTS (SELECT 1 FROM stays WHERE id=? AND platform='Booking.com'
        AND state='confirmed' AND code=confirmations.code)`).bind(id, confirmation, id),
    ]);
    result = match;
  }
  if (!result.meta.changes) fail(409, 'Operazione non disponibile per questa prenotazione.');
}
async function importNotice(request, env) {
  if (!env.IMPORT_KEY || env.IMPORT_KEY.length < 32) fail(503, 'Importazione da configurare.');
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ') || !crypto.subtle.timingSafeEqual(
    new TextEncoder().encode(await hash(auth.slice(7))),
    new TextEncoder().encode(await hash(env.IMPORT_KEY)),
  )) fail(401, 'Chiave di importazione non valida.');
  if (request.method === 'GET') return new Response(null, {status:204});
  if (request.method !== 'POST') fail(405, 'Metodo non supportato.');

  const data = await body(request);
  const optional = (read, field, ...limits) => data[field] == null ? null : read(data, field, ...limits);
  const kind = text(data, 'kind');
  if (!['airbnb_confirmation','booking_request','booking_confirmation'].includes(kind)) {
    fail(400, 'Tipo di notifica non supportato.');
  }
  const source = text(data, 'source');
  const db = env.DB;
  const confirmation = kind === 'booking_confirmation';
  const airbnb = kind === 'airbnb_confirmation';
  const seen = await db.prepare('SELECT 1 FROM imports WHERE source=?').bind(source).first();
  if (seen && !airbnb) {
    if (kind === 'booking_request' && data.guests != null) {
      const guests = integer(data, 'guests', 1, 1000);
      const home = optional(integer, 'home', 1);
      const total = optional(integer, 'amount_cents');
      if (total !== null) {
        const {results} = await db.prepare(`SELECT id FROM stays WHERE platform='Booking.com'
          AND start=? AND end=? AND expected=? AND (? IS NULL OR home=?) LIMIT 2`)
          .bind(date(data, 'start'), date(data, 'end'), total, home, home).all();
        if (results.length === 1) {
          await db.prepare('UPDATE stays SET guests=? WHERE id=? AND guests IS NULL AND tax_paid IS NULL')
            .bind(guests, results[0].id).run();
        }
      }
    }
    return new Response(null, {status:204});
  }
  const code = kind === 'booking_request' ? optional(text, 'code') : text(data, 'code');
  if (data.enrich_only === true && !airbnb) fail(400, 'Aggiornamento disponibile solo per Airbnb.');
  const enrichOnly = data.enrich_only === true;
  let home = optional(integer, 'home', 1);
  if ((seen || enrichOnly) && home === null) {
    home = (await db.prepare("SELECT home FROM stays WHERE platform='Airbnb' AND code=?").bind(code).first())?.home;
    if (home == null) return new Response(null, {status:204});
  }
  if (!confirmation && home === null) {
    const {results} = await db.prepare('SELECT id FROM homes LIMIT 2').all();
    if (results.length !== 1) fail(400, 'Indicare l’alloggio.');
    home = results[0].id;
  }
  const start = confirmation ? optional(date, 'start') : date(data, 'start');
  const end = confirmation ? optional(date, 'end') : date(data, 'end');
  if (start && end && end <= start) fail(400, 'Il check-out deve seguire il check-in.');
  let insert;
  const updates = [];
  if (confirmation) {
    insert = db.prepare(`INSERT INTO confirmations(code,home,start,end)
      SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM imports WHERE source=?)
      ON CONFLICT(code) DO NOTHING`).bind(code, home, start, end, source);
  } else {
    const guests = optional(integer, 'guests', 1, 1000);
    if (airbnb && guests !== null) {
      updates.push(db.prepare(`UPDATE stays SET guests=? WHERE platform='Airbnb' AND code=?
        AND home=? AND start=? AND end=? AND guests IS NULL AND tax_paid IS NULL`)
        .bind(guests, code, home, start, end));
    }
    const room = airbnb ? optional(integer, 'room_cents') : null;
    const fee = optional(integer, 'fee_cents');
    const amount = optional(integer, 'amount_cents');
    const beforeTax = room !== null && fee !== null ? room - fee : amount;
    const expected = airbnb
      ? (room === null || beforeTax === null ? beforeTax : beforeTax - Math.floor((room * 21 + 50) / 100))
      : amount;
    if (airbnb && expected !== null) {
      updates.push(db.prepare(`UPDATE stays SET expected=?, room=COALESCE(?,room), fee=COALESCE(?,fee)
        WHERE platform='Airbnb' AND code=? AND home=? AND start=? AND end=?
        AND (expected IS NULL OR (room IS NULL AND ? IS NOT NULL))
        AND (room IS NULL OR ? IS NOT NULL)`)
        .bind(expected, room, fee, code, home, start, end, room, room));
    }
    insert = db.prepare(`INSERT INTO stays(home,platform,state,code,start,end,guests,room,fee,expected)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM imports WHERE source=?)
      ON CONFLICT(platform,code) DO NOTHING`)
      .bind(home, airbnb ? 'Airbnb' : 'Booking.com', airbnb ? 'confirmed' : 'pending',
        code, start, end, guests, room, fee, expected, source);
  }
  if (enrichOnly) {
    if (updates.length) await db.batch(updates);
    return new Response(null, {status:204});
  }
  await db.batch([...updates, insert, db.prepare('INSERT OR IGNORE INTO imports(source) VALUES (?)').bind(source)]);
  return new Response(null, {status:204});
}
async function api(request, url, env) {
  const session = getCookie(request, '__Host-casa-session');
  if (!/^[a-f0-9]{64}$/.test(session || '')) fail(401, 'Accedi con Google.');
  const sessionHash = await hash(session);
  const db = env.DB;
  if (!await db.prepare('SELECT 1 FROM sessions WHERE token_hash=? AND expires>?')
    .bind(sessionHash, Math.floor(Date.now() / 1000)).first()) fail(401, 'Accedi con Google.');
  if (url.pathname === '/api/state' && request.method === 'GET') return state(db);
  if (request.method !== 'POST' || request.headers.get('Origin') !== worker) fail(403, 'Richiesta non autorizzata.');
  const data = await body(request);
  if (url.pathname === '/api/logout') {
    await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(sessionHash).run();
    return new Response(null, {status:204, headers:{'Set-Cookie':cookie('__Host-casa-session', '', 0)}});
  }
  const expenseRemoval = /^\/api\/expenses\/(\d+)\/remove$/.exec(url.pathname);
  if (expenseRemoval) {
    await db.prepare('DELETE FROM expenses WHERE id=?').bind(Number(expenseRemoval[1])).run();
    return new Response(null, {status:204});
  }
  if (url.pathname === '/api/homes') {
    await db.prepare('INSERT INTO homes(name) VALUES (?)').bind(text(data, 'name')).run();
  } else if (url.pathname === '/api/stays') {
    const platform = text(data, 'platform');
    if (!['Airbnb', 'Booking.com', 'Diretta'].includes(platform)) fail(400, 'Canale non valido.');
    const start = date(data, 'start');
    const end = date(data, 'end');
    if (end <= start) fail(400, 'Il check-out deve seguire il check-in.');
    const amount = data.amount == null ? null : integer(data, 'amount');
    const fee = platform === 'Airbnb' && data.fee != null ? integer(data, 'fee') : null;
    const room = platform === 'Airbnb' ? amount : null;
    const expected = platform === 'Airbnb'
      ? (room === null || fee === null ? null : room - fee - Math.floor((room * 21 + 50) / 100))
      : amount;
    const code = data.code == null ? null : text(data, 'code');
    const guests = data.guests == null ? null : integer(data, 'guests', 1, 1000);
    await db.prepare(`INSERT INTO stays(home,platform,state,code,start,end,guests,room,fee,expected)
      VALUES (?,?,'confirmed',?,?,?,?,?,?,?)`)
      .bind(integer(data, 'home', 1), platform, code, start, end, guests, room, fee, expected).run();
  } else if (url.pathname === '/api/expenses') {
    const category = text(data, 'category');
    if (!['Pulizie','Bollette','Lavanderia','Commissioni','Altro'].includes(category)) fail(400, 'Categoria non valida.');
    await db.prepare('INSERT INTO expenses(home,day,category,amount) VALUES (?,?,?,?)')
      .bind(integer(data, 'home', 1), date(data, 'day'), category, integer(data, 'amount', 1)).run();
  } else {
    const match = /^\/api\/stays\/(\d+)\/(guests|payout|tax|match)$/.exec(url.pathname);
    if (!match) fail(404, 'Operazione inesistente.');
    await updateStay(db, Number(match[1]), match[2], data);
  }
  return new Response(null, {status:204});
}
async function route(request, env) {
  const url = new URL(request.url);
  if (url.origin !== worker) fail(404, 'Indirizzo non valido.');
  if (request.method === 'GET' && ['/auth/google','/auth/google/callback'].includes(url.pathname)) {
    return login(request, url, env);
  }
  if (url.pathname === '/api/import') return importNotice(request, env);
  if (url.pathname.startsWith('/api/')) return api(request, url, env);
  if (request.method === 'GET' && Object.hasOwn(assets, url.pathname)) {
    const [contentType, content] = assets[url.pathname];
    return new Response(content, {headers:{
      'Content-Type':contentType,
      'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    }});
  }
  fail(404, 'Pagina inesistente.');
}
export default {
  async fetch(request, env) {
    let result;
    try {
      result = await route(request, env);
    } catch (error) {
      const conflict = error.message?.includes('constraint failed');
      result = Response.json({error: error instanceof RequestError ? error.message :
        conflict ? 'Dato duplicato o alloggio inesistente.' : 'Servizio temporaneamente non disponibile.'},
        {status:error instanceof RequestError ? error.status : conflict ? 409 : 500});
    }
    const headers = new Headers(result.headers);
    headers.set('Cache-Control', 'no-store');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(result.body, {status:result.status, headers});
  },
};
