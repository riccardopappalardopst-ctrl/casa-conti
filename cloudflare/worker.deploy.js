const worker = 'https://casa-conti.riccardo-pappalardo-pst.workers.dev';
const callback = worker + '/auth/google/callback';
const assets = {
  "/": [
    "text/html; charset=utf-8",
    "<!doctype html>\n<html lang=\"it\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Gestionale Pappalardo/Mo</title>\n<link rel=\"manifest\" href=\"./manifest.webmanifest\">\n<link rel=\"icon\" type=\"image/png\" href=\"./icon-192.png\">\n<link rel=\"apple-touch-icon\" href=\"./apple-touch-icon.png\">\n<meta name=\"theme-color\" content=\"#155b47\">\n<meta name=\"apple-mobile-web-app-capable\" content=\"yes\">\n<meta name=\"apple-mobile-web-app-title\" content=\"Pappalardo/Mo\">\n<link rel=\"stylesheet\" href=\"./style.css\">\n<script type=\"module\" src=\"./app.js\"></script>\n</head>\n<body>\n<header><div class=\"brand\"><span class=\"logo\" aria-hidden=\"true\">\u2302</span> Gestionale Pappalardo/Mo</div><button id=\"logout\" class=\"quiet\" hidden>Esci</button></header>\n<main>\n<section id=\"login\" class=\"panel login\">\n<p class=\"eyebrow\">GESTIONALE ALLOGGI</p><h1>Accedi a Gestionale Pappalardo/Mo</h1>\n<form id=\"access\"><label>Chiave di accesso<input type=\"password\" name=\"key\" autocomplete=\"current-password\" required></label><button>Accedi</button></form>\n<a id=\"google-login\" class=\"google-login\" hidden>Accedi con Google</a>\n<p id=\"login-note\" class=\"muted\"></p>\n</section>\n<div id=\"workspace\" hidden>\n<div class=\"intro\"><div><p class=\"eyebrow\">GESTIONE ALLOGGI</p><h1>Panoramica</h1><p id=\"demo\" class=\"muted\" hidden>Anteprima privata con dati dimostrativi.</p></div><div class=\"filters\">\n<label>Alloggio<select id=\"home\"></select></label>\n<label>Periodo<select id=\"period\"><option value=\"month\">Mensile</option><option value=\"year\">Annuale</option></select></label>\n<label id=\"month-label\">Mese<input type=\"month\" id=\"month\"></label>\n<label id=\"year-label\" hidden>Anno<input type=\"number\" id=\"year\" min=\"2000\" max=\"9999\"></label>\n</div></div>\n<div id=\"metrics\" class=\"metrics\"></div>\n<div class=\"columns\"><div>\n<section class=\"panel\"><h2>Prenotazioni</h2><details class=\"manual-stay\">\n<summary>Aggiungi prenotazione</summary>\n<form id=\"manual-stay\">\n<div class=\"pair\"><label>Alloggio<select id=\"stay-home\" name=\"home\" required></select></label>\n<label>Canale<select name=\"platform\"><option>Diretta</option><option>Airbnb</option><option>Booking.com</option></select></label></div>\n<div class=\"pair\"><label>Check-in<input name=\"start\" type=\"date\" required></label>\n<label>Check-out<input name=\"end\" type=\"date\" required></label></div>\n<div class=\"pair\"><label>Ospiti soggetti alla tassa<input name=\"guests\" type=\"number\" min=\"1\" max=\"1000\"></label>\n<label>Codice prenotazione<input name=\"code\" maxlength=\"160\"></label></div>\n<div class=\"pair\"><label><span id=\"manual-amount-label\">Importo previsto in euro</span><input name=\"amount\" inputmode=\"decimal\" placeholder=\"0,00\"></label>\n<label id=\"manual-fee\" hidden>Commissione host IVA inclusa in euro<input name=\"fee\" inputmode=\"decimal\" placeholder=\"0,00\" disabled></label></div>\n<button>Salva prenotazione</button>\n</form>\n</details>\n<label class=\"reservation-search\">Cerca per codice prenotazione<input id=\"booking-search\" type=\"search\" autocapitalize=\"off\" autocomplete=\"off\" spellcheck=\"false\"></label>\n<div id=\"stays\"></div></section>\n<section class=\"panel\"><h2>Spese registrate</h2><div id=\"expenses\"></div></section>\n</div><aside>\n<section class=\"panel\"><h2>Conferme da abbinare</h2><div id=\"confirmations\"></div></section>\n<section class=\"panel\"><h2>Tassa di soggiorno</h2><div id=\"tax\"></div></section>\n<section class=\"panel\"><h2>Registra spesa</h2>\n<form id=\"expense\"><label>Alloggio<select id=\"expense-home\" name=\"home\" required></select></label>\n<label>Categoria<select name=\"category\"><option>Pulizie</option><option>Bollette Luce</option><option>Bollette Gas</option><option>Bollette Acqua</option><option>TARI</option><option>Internet</option><option>Lavanderia</option><option>Commissioni</option><option>Altro</option></select></label>\n<label id=\"expense-description\" hidden>Descrizione della spesa<input name=\"description\" maxlength=\"160\" disabled></label>\n<div class=\"pair\"><label>Data<input type=\"date\" name=\"day\" required></label><label>Importo in euro<input name=\"amount\" inputmode=\"decimal\" placeholder=\"0,00\" required></label></div><button>Registra spesa</button></form></section>\n<section class=\"panel\"><h2>Alloggi</h2><p id=\"homes\" class=\"muted\"></p><form id=\"new-home\"><label>Nome<input name=\"name\" maxlength=\"160\" required></label><button>Aggiungi alloggio</button></form></section>\n</aside></div>\n</div>\n<p id=\"status\" role=\"status\" aria-live=\"polite\"></p>\n</main>\n</body></html>\n"
  ],
  "/app.js": [
    "text/javascript; charset=utf-8",
    "import {apiBase, googleWorker} from './config.js';\n\nconst $ = id => document.getElementById(id);\nconst money = new Intl.NumberFormat('it-IT', {style:'currency', currency:'EUR'});\nconst euros = cents => cents == null ? '\u2014' : money.format(cents / 100);\nconst html = value => String(value ?? '').replace(/[&<>\"']/g, c => ({\n  '&':'&amp;', '<':'&lt;', '>':'&gt;', '\"':'&quot;', \"'\":'&#39;'\n}[c]));\nconst today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Rome'}).format(new Date());\nconst italianDate = day => day ? day.split('-').reverse().join('/') : '\u2014';\nconst tax = stay => stay.guests == null ? null :\n  150 * stay.guests * Math.round((Date.parse(stay.end) - Date.parse(stay.start)) / 86400000);\nconst workerMode = location.origin === googleWorker;\nlet key = '';\nlet state;\n\nasync function api(path, body) {\n  const response = await fetch(apiBase + '/api/' + path, {\n    method: body === undefined ? 'GET' : 'POST',\n    headers: {'Content-Type':'application/json', ...(workerMode ? {} : {Authorization:'Bearer ' + key})},\n    body: body === undefined ? undefined : JSON.stringify(body),\n    cache:'no-store',\n  });\n  if (!response.ok) {\n    const error = await response.json().catch(() => ({}));\n    const failure = new Error(error.error || 'Servizio non configurato o non disponibile.');\n    failure.status = response.status;\n    throw failure;\n  }\n  return response.status === 204 ? undefined : response.json();\n}\n\nfunction cents(value) {\n  const fields = /^(\\d+)(?:[,.](\\d{1,2}))?$/.exec(value.trim());\n  if (!fields) throw new Error('Inserisci un importo con al massimo due decimali.');\n  return Number(fields[1]) * 100 + Number((fields[2] || '').padEnd(2, '0'));\n}\n\nfunction setOptions(select, options) {\n  const previous = select.value;\n  select.innerHTML = options.map(([value, name]) =>\n    `<option value=\"${value}\">${html(name)}</option>`).join('');\n  if (options.some(([value]) => String(value) === previous)) select.value = previous;\n}\n\nasync function refresh() {\n  state = await api('state');\n  const homes = state.homes.map(x => [x.id, x.name]);\n  setOptions($('home'), [['', 'Tutti gli alloggi'], ...homes]);\n  setOptions($('expense-home'), homes);\n  setOptions($('stay-home'), homes);\n  $('homes').textContent = state.homes.map(x => x.name).join(' \u00b7 ');\n  $('demo').hidden = !state.demo;\n  render();\n}\n\nfunction render() {\n  const annual = $('period').value === 'year';\n  $('year-label').hidden = !annual;\n  $('month-label').hidden = annual;\n  const period = annual ? $('year').value : $('month').value;\n  const includes = value => Boolean(period && value?.startsWith(period));\n  const home = Number($('home').value);\n  if (home) {\n    $('expense-home').value = home;\n    $('stay-home').value = home;\n  }\n  const selected = row => !home || row.home === home;\n  const expenses = state.expenses.filter(row => selected(row) && includes(row.day));\n  const confirmed = state.stays.filter(row => selected(row) && row.state === 'confirmed');\n  const byCheckout = confirmed.filter(row => includes(row.end));\n  const received = confirmed.filter(row => includes(row.paid)).reduce((sum, row) => sum + row.received, 0);\n  const spent = expenses.reduce((sum, row) => sum + row.amount, 0);\n  const expected = byCheckout.filter(row => row.platform === 'Airbnb' && row.room !== null && row.expected !== null);\n  const openTax = confirmed.filter(row => row.platform !== 'Airbnb' && !row.tax_paid);\n  const missing = openTax.filter(row => row.guests === null).length;\n  const due = openTax.reduce((sum,row) => sum + (tax(row) ?? 0), 0);\n  const paidTax = confirmed.filter(row => includes(row.tax_paid)).reduce((sum,row) => sum + (tax(row) ?? 0), 0);\n  const airTax = byCheckout.filter(row => row.platform === 'Airbnb').reduce((sum,row) => sum + (tax(row) ?? 0), 0);\n  const metric = (name, value, note, primary = false) =>\n    `<article class=\"metric ${primary ? 'primary' : ''}\"><span>${name}</span><strong>${euros(value)}</strong><small>${note}</small></article>`;\n  $('metrics').innerHTML = metric('Netto di cassa', received - spent, 'Accrediti ricevuti meno spese', true) +\n    metric('Accrediti ricevuti', received, 'Per data di accredito') +\n    metric('Spese registrate', spent, 'Per data di pagamento') +\n    metric('Netto Airbnb calcolato', expected.length ? expected.reduce((sum,row) => sum + row.expected, 0) : null, 'Per data di check-out');\n  $('tax').innerHTML = `<dl><div><dt>Da versare al Comune</dt><dd>${euros(due)}</dd></div>\n    <div><dt>Versata al Comune nel periodo</dt><dd>${euros(paidTax)}</dd></div>\n    <div><dt>Airbnb gestita dal portale nel periodo</dt><dd>${euros(airTax)}</dd></div></dl>\n    <p class=\"muted\">1,50 \u20ac per persona a notte. Il saldo da versare include tutti i periodi.</p>\n    ${missing ? `<p class=\"muted\">Ospiti da indicare per ${missing} soggiorni con tassa da gestire.</p>` : ''}`;\n  renderBookings();\n  renderExpenses(state.expenses.filter(selected));\n}\n\nconst openedExpenseGroups = new Set();\n\nfunction renderExpenses(expenses) {\n  const panel = $('expenses');\n  for (const group of panel.querySelectorAll('details[data-group]')) {\n    if (group.open) openedExpenseGroups.add(group.dataset.group);\n    else openedExpenseGroups.delete(group.dataset.group);\n  }\n  const categories = new Map();\n  for (const expense of expenses) {\n    const category = expense.category.startsWith('Altro \u00b7 ') ? 'Altro' : expense.category;\n    if (!categories.has(category)) categories.set(category, []);\n    categories.get(category).push(expense);\n  }\n  const open = group => openedExpenseGroups.has(group) ? ' open' : '';\n  panel.innerHTML = [...categories.entries()].sort(([a],[b]) => a.localeCompare(b, 'it'))\n    .map(([category, rows]) => `<details class=\"reservation-group\" data-group=\"${html(category)}\"${open(category)}>\n      <summary>${html(category)}</summary>\n      ${datedGroups(rows, category, open, 'day', expenseLine)}</details>`).join('')\n    || '<p class=\"muted\">Nessuna spesa registrata.</p>';\n}\n\nfunction expenseLine(row) {\n  const description = row.category.startsWith('Altro \u00b7 ') ? row.category.slice('Altro \u00b7 '.length) : '';\n  return `<div class=\"expense-line\"><span>${description ? html(description) + ' \u00b7 ' : ''}${italianDate(row.day)}</span>\n    <strong>${euros(row.amount)}</strong>\n    <form data-expense=\"${row.id}\"><button class=\"outline\" type=\"submit\">Rimuovi</button></form></div>`;\n}\n\nlet bookingSearchActive = false;\nconst openedBookingGroups = new Set();\n\nfunction renderBookings() {\n  const home = Number($('home').value);\n  const query = $('booking-search').value.trim().toLowerCase();\n  const matchesCode = row => !query || (row.code ?? '').toLowerCase().includes(query);\n  const selected = row => !home || row.home === home;\n  const stays = state.stays.filter(selected);\n  const results = stays.filter(matchesCode);\n  if (!bookingSearchActive) {\n    for (const group of $('stays').querySelectorAll('details[data-group]')) {\n      if (group.open) openedBookingGroups.add(group.dataset.group);\n      else openedBookingGroups.delete(group.dataset.group);\n    }\n  }\n  bookingSearchActive = Boolean(query);\n  const open = group => query || openedBookingGroups.has(group) ? ' open' : '';\n  $('stays').innerHTML = ['Airbnb', 'Booking.com', 'Diretta'].map(channel => {\n    const group = results.filter(row => row.platform === channel);\n    if (!group.length) return '';\n    const bookings = channel === 'Diretta' ? group.map(stayCard).join('') : datedGroups(group, channel, open, 'start', stayCard);\n    return `<details class=\"reservation-group\" data-group=\"${channel}\"${open(channel)}>\n      <summary>${channel}</summary>${bookings}</details>`;\n  }).join('') || `<p class=\"muted\">${query ? 'Nessuna prenotazione con questo codice.' : 'Nessuna prenotazione.'}</p>`;\n  $('confirmations').innerHTML = state.confirmations.filter(notice => (!home || !notice.home || notice.home === home) && matchesCode(notice))\n    .map(notice => {\n      const matches = stays.filter(row => row.state === 'pending' &&\n        ['home','start','end'].every(field => notice[field] == null || notice[field] === row[field]));\n      return `<article class=\"entry\"><h3>Booking.com \u00b7 ${html(notice.code)}</h3>\n        ${matches.map(row => `<form data-action=\"match\" data-stay=\"${row.id}\" data-confirmation=\"${notice.id}\">\n          <button class=\"outline\">Abbina \u00b7 ${html(homeName(row.home))} \u00b7 ${italianDate(row.start)}\u2013${italianDate(row.end)}</button>\n        </form>`).join('') || '<p class=\"muted\">Nessuna richiesta compatibile.</p>'}</article>`;\n    }).join('') || `<p class=\"muted\">${query ? 'Nessuna conferma da abbinare con questo codice.' : 'Nessuna conferma in attesa.'}</p>`;\n}\n\nconst monthName = new Intl.DateTimeFormat('it-IT', {month:'long', timeZone:'UTC'});\n\nfunction datedGroups(items, group, open, dateField, renderItem) {\n  const years = new Map();\n  for (const item of items) {\n    const year = item[dateField].slice(0, 4);\n    const month = item[dateField].slice(0, 7);\n    if (!years.has(year)) years.set(year, new Map());\n    const months = years.get(year);\n    if (!months.has(month)) months.set(month, []);\n    months.get(month).push(item);\n  }\n  return [...years.entries()].sort(([a],[b]) => b.localeCompare(a)).map(([year, months]) =>\n    `<details class=\"reservation-year\" data-group=\"${html(group)}-${year}\"${open(group + '-' + year)}>\n      <summary>${year}</summary>\n      ${[...months.entries()].sort(([a],[b]) => b.localeCompare(a)).map(([month, rows]) =>\n        `<details class=\"reservation-month\" data-group=\"${html(group)}-${month}\"${open(group + '-' + month)}>\n          <summary>${monthName.format(new Date(month + '-01T00:00:00Z'))}</summary>\n          ${rows.map(renderItem).join('')}</details>`).join('')}</details>`).join('');\n}\n\nfunction homeName(id) {\n  return state.homes.find(home => home.id === id)?.name || '';\n}\n\nfunction bookingCosts(total) {\n  if (total == null) return null;\n  const commission = Math.round(total * 15 / 100);\n  const withholding = Math.round(total * 21 / 100);\n  const transaction = Math.round(total * 15 / 1000);\n  const vat = Math.round((commission + transaction) * 22 / 100);\n  return {commission, withholding, transaction, vat,\n    net: total - commission - withholding - transaction - vat};\n}\n\nfunction stayCard(row) {\n  const airbnb = row.platform === 'Airbnb';\n  const confirmed = row.state === 'confirmed';\n  const isBooking = row.platform === 'Booking.com';\n  const booking = isBooking ? bookingCosts(row.expected) : null;\n  return `<article class=\"entry\">\n  <div class=\"entry-head\"><div><h4>${html(row.platform)}${row.code ? ' \u00b7 ' + html(row.code) : ''}</h4>\n  </div>\n  <span class=\"badge\">${confirmed ? 'Confermata' : 'Richiesta'}</span></div>\n  <details><summary>Dettagli prenotazione</summary>\n  <p class=\"muted\">${html(homeName(row.home))} \u00b7 ${italianDate(row.start)} \u2013 ${italianDate(row.end)}</p>\n  ${row.tax_paid ? `<p class=\"muted\">Tassa versata il ${italianDate(row.tax_paid)}</p>` : `<form data-action=\"guests\" data-stay=\"${row.id}\"><label>Ospiti soggetti alla tassa<input type=\"number\" min=\"1\" max=\"1000\" name=\"guests\" value=\"${row.guests ?? ''}\" required></label><button>Salva ospiti</button></form>`}\n  </details>\n  <details><summary>Dettaglio prezzi</summary>\n  <dl>${airbnb ? `<div><dt>Costo stanza</dt><dd>${euros(row.room)}</dd></div>\n  <div><dt>Commissione host IVA inclusa</dt><dd>${euros(row.fee)}</dd></div>\n  <div><dt>Ritenuta (21%)</dt><dd>${euros(row.room === null ? null : Math.floor((row.room * 21 + 50) / 100))}</dd></div>` : ''}\n  <div><dt>${airbnb ? (row.room === null ? 'Compenso email prima della ritenuta' : 'Netto previsto') : (isBooking ? 'Prezzo totale Booking.com' : 'Importo previsto')}</dt><dd>${euros(row.expected)}</dd></div>\n  ${airbnb && (row.room === null || row.expected === null) ? '<div><dt>Netto previsto</dt><dd>Da calcolare</dd></div>' : ''}\n  ${booking ? `<div><dt>Commissione Booking.com (15%)</dt><dd>${euros(booking.commission)}</dd></div>\n  <div><dt>Ritenuta (21%)</dt><dd>${euros(booking.withholding)}</dd></div>\n  <div><dt>Costi di transazione (1,5%)</dt><dd>${euros(booking.transaction)}</dd></div>\n  <div><dt>IVA su commissione e transazione (22%)</dt><dd>${euros(booking.vat)}</dd></div>\n  <div><dt>Netto previsto</dt><dd>${euros(booking.net)}</dd></div>` : ''}\n  ${isBooking && !booking ? '<div><dt>Netto previsto</dt><dd>Da calcolare</dd></div>' : ''}\n  ${confirmed ? `<div><dt>Accredito ricevuto${row.paid ? ' \u00b7 ' + italianDate(row.paid) : ''}</dt><dd>${euros(row.received)}</dd></div>` : ''}\n  <div><dt>Tassa di soggiorno</dt><dd>${euros(tax(row))}</dd></div></dl>\n  </details>\n  ${confirmed ? `<details><summary>${row.paid ? 'Aggiorna accredito' : 'Conferma accredito'}</summary>\n    <form data-action=\"payout\" data-stay=\"${row.id}\"><div class=\"pair\"><label>Data<input type=\"date\" name=\"paid\" value=\"${row.paid || today}\" required></label>\n    <label>Importo in euro<input name=\"received\" inputmode=\"decimal\" value=\"${row.received == null ? '' : (row.received / 100).toFixed(2).replace('.', ',')}\" required></label></div><button>Salva accredito</button></form>\n  </details>` : ''}\n  ${confirmed && !airbnb && row.guests && !row.tax_paid ? `<details><summary>Registra versamento</summary>\n    <form data-action=\"tax\" data-stay=\"${row.id}\"><label>Data di versamento<input type=\"date\" name=\"day\" value=\"${today}\" required></label><button>Segna come versata</button></form></details>` : ''}\n  <form data-action=\"remove\" data-stay=\"${row.id}\"><button type=\"submit\" class=\"outline danger\">Cancella prenotazione</button></form>\n  </article>`;\n}\n\n$('month').value = today.slice(0,7);\n$('year').value = today.slice(0,4);\n$('expense').elements.day.value = today;\nfunction showWorkspace() {\n  $('login').hidden = true;\n  $('workspace').hidden = false;\n  $('logout').hidden = false;\n}\nif (workerMode || (location.hostname.endsWith('.github.io') && !apiBase)) {\n  $('access').hidden = true;\n  $('google-login').href = googleWorker + '/auth/google';\n  $('google-login').hidden = false;\n  if (workerMode) {\n    refresh().then(showWorkspace).catch(error => {\n      if (error.status !== 401) $('status').textContent = error.message;\n    });\n  }\n} else if (location.hostname.endsWith('.preview.chatgpt.site')) {\n  $('login-note').textContent = 'Chiave per l\u2019anteprima dimostrativa: prova-casa-mo';\n}\n$('booking-search').addEventListener('input', renderBookings);\nfor (const id of ['home','period','month','year']) $(id).addEventListener('change', render);\n$('logout').addEventListener('click', async () => {\n  try {\n    if (workerMode) await api('logout', {});\n    location.reload();\n  } catch (error) {\n    if (error.status === 401) location.reload();\n    else $('status').textContent = error.message;\n  }\n});\n\nconst manualStay = $('manual-stay');\nfunction updateManualFields() {\n  const platform = manualStay.elements.platform.value;\n  const airbnb = platform === 'Airbnb';\n  $('manual-fee').hidden = !airbnb;\n  manualStay.elements.fee.disabled = !airbnb;\n  $('manual-amount-label').textContent = airbnb ? 'Costo stanza in euro' :\n    platform === 'Booking.com' ? 'Prezzo totale in euro' : 'Importo previsto in euro';\n}\nmanualStay.elements.platform.addEventListener('change', updateManualFields);\nupdateManualFields();\n\nconst expenseForm = $('expense');\nexpenseForm.elements.category.addEventListener('change', () => {\n  const other = expenseForm.elements.category.value === 'Altro';\n  $('expense-description').hidden = !other;\n  expenseForm.elements.description.disabled = !other;\n  expenseForm.elements.description.required = other;\n});\n\ndocument.addEventListener('submit', async event => {\n  event.preventDefault();\n  const form = event.target;\n  const data = Object.fromEntries(new FormData(form));\n  const submit = form.querySelector('button');\n  submit.disabled = true;\n  $('status').textContent = '';\n  try {\n    if (form.id === 'access') {\n      key = data.key.trim();\n      await refresh();\n      if (state.demo) {\n        $('month').value = '2026-11';\n        $('year').value = '2026';\n        render();\n      }\n      form.reset();\n      showWorkspace();\n      return;\n    }\n    if (form.dataset.expense) {\n      if (!window.confirm('Rimuovere questa spesa?')) return;\n      await api(`expenses/${form.dataset.expense}/remove`, {});\n    } else if (form.id === 'expense') {\n      await api('expenses', {...data, home:Number(data.home), amount:cents(data.amount)});\n      form.elements.amount.value = '';\n      form.elements.description.value = '';\n    } else if (form.id === 'manual-stay') {\n      await api('stays', {\n        home:Number(data.home), platform:data.platform, start:data.start, end:data.end,\n        code:data.code.trim() || null, guests:data.guests ? Number(data.guests) : null,\n        amount:data.amount.trim() ? cents(data.amount) : null,\n        fee:data.fee?.trim() ? cents(data.fee) : null,\n      });\n      form.reset();\n      updateManualFields();\n    } else if (form.id === 'new-home') {\n      await api('homes', data);\n      form.reset();\n    } else {\n      const {action, stay, confirmation} = form.dataset;\n      if (action === 'remove' && !window.confirm(\n        'Cancellare questa prenotazione e gli eventuali accrediti o versamenti associati?'\n      )) return;\n      if (action === 'match') data.confirmation = Number(confirmation);\n      if (action === 'guests') data.guests = Number(data.guests);\n      if (action === 'payout') data.received = cents(data.received);\n      await api(`stays/${stay}/${action}`, data);\n    }\n    await refresh();\n    $('status').textContent = 'Modifica salvata.';\n  } catch (error) {\n    $('status').textContent = error.message;\n  } finally {\n    submit.disabled = false;\n  }\n});\n"
  ],
  "/style.css": [
    "text/css; charset=utf-8",
    ":root{color-scheme:light;--ink:#172a27;--muted:#546863;--line:#dce7e1;--accent:#155b47;--bg:#f4f7f3;font:16px/1.48 system-ui,sans-serif;color:var(--ink);background:var(--bg)}\n*{box-sizing:border-box}\n[hidden]{display:none!important}\nbody{margin:0}\nheader{height:72px;display:flex;align-items:center;justify-content:space-between;padding:0 max(5vw,20px);background:#fff;border-bottom:1px solid var(--line)}\n.brand{font-weight:750;font-size:1.28rem;display:flex;align-items:center;gap:12px}\n.logo{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:var(--accent);color:white;font-size:24px}\nmain{width:min(1200px,92%);margin:38px auto 70px}\nh1,h2,h3,p{margin:0}\nh1{font-size:clamp(2rem,4vw,3.2rem);line-height:1.15;letter-spacing:-.045em;margin-bottom:8px}\nh2{font-size:1.2rem;margin-bottom:15px;letter-spacing:-.025em}\nh3{font-size:1rem}\n.eyebrow{letter-spacing:.13em;color:var(--accent);font-weight:750;font-size:.73rem;margin-bottom:8px}\n.muted,small{color:var(--muted);font-size:.87rem}\n.intro{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:22px;flex-wrap:wrap}\n.filters,.pair{display:flex;gap:10px;flex-wrap:wrap}\n.pair>label{flex:1;min-width:125px}\n.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:22px}\n.metric,.panel{background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px}\n.metric{display:grid;gap:4px}\n.metric strong{font-size:clamp(1.3rem,3vw,2rem);letter-spacing:-.035em}\n.metric span{font-size:.86rem;font-weight:650}\n.primary{background:#174d3e;color:white;border-color:#174d3e}\n.primary small{color:#d9ebe1}\n.columns{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:20px;align-items:start}\n.panel{margin-bottom:16px}\n.login{max-width:440px;margin:9vh auto 20px;padding:30px}\n#login-note,.panel .muted+form{margin-top:12px}\nform{display:grid;gap:10px}\nlabel{display:grid;gap:4px;font-size:.84rem;font-weight:650;min-width:0}\ninput,select,button{font:inherit;font-size:1rem;border-radius:8px;padding:8px 11px;min-height:44px}\ninput,select{width:100%;border:1px solid #bdcec5;color:var(--ink);background:white;min-width:0}\nbutton{border:1px solid var(--accent);background:var(--accent);color:#fff;font-weight:650;cursor:pointer}\nbutton:disabled{opacity:.55}\n.quiet,.outline{background:#edf5ee;color:var(--accent);border-color:#dbe9df}\n.entry{border-top:1px solid var(--line);padding:14px 0}\n.entry:last-child{padding-bottom:0}\n.entry-head{display:flex;justify-content:space-between;align-items:start;gap:10px}\n.badge{color:#14563f;background:#e6f4ea;padding:4px 8px;border-radius:20px;font-size:.72rem;white-space:nowrap}\ndl{margin:10px 0}\ndl div,.expense-line{display:flex;justify-content:space-between;gap:14px;font-size:.9rem;padding:4px 0}\ndd{font-weight:700;margin:0;white-space:nowrap}\ndetails{margin-top:10px}\nsummary{cursor:pointer;color:var(--accent);font-weight:650}\ndetails form,.entry>form{margin-top:8px}\n#status:not(:empty){position:fixed;bottom:16px;inset-inline:5%;margin:auto;width:max-content;max-width:90%;padding:10px 16px;background:#172a27;color:#fff;border-radius:10px;box-shadow:0 6px 20px #0003}\n@media(max-width:800px){.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.columns{grid-template-columns:1fr}}\n@media(max-width:420px){main{margin-top:24px}.panel,.metric{padding:14px}.filters{gap:7px}.entry-head{flex-wrap:wrap}}\n\n.google-login{display:inline-flex;align-items:center;min-height:44px;background:var(--accent);border-radius:8px;color:#fff;padding:8px 14px;text-decoration:none;font-weight:650}\n\n.manual-stay{margin:0 0 16px}\n\n.danger{color:#973626;background:#fff;border-color:#e4c7c0}\n\n.reservation-search{margin:0 0 16px}\n.reservation-group + .reservation-group{margin-top:20px}\n.reservation-group h3{margin:0 0 6px}\n.entry-head h4{margin:0;font-size:1rem}\n\n.reservation-group>summary{font-size:1.05rem}\n.reservation-year,.reservation-month{margin:8px 0 4px 12px}\n.reservation-month>summary{text-transform:capitalize}\n"
  ],
  "/config.js": [
    "text/javascript; charset=utf-8",
    "// Inserire l'URL HTTPS del servizio quando si pubblica su GitHub Pages.\nexport const apiBase = '';\n\nexport const googleWorker = 'https://casa-conti.riccardo-pappalardo-pst.workers.dev';\n"
  ],
  "/manifest.webmanifest": [
    "application/manifest+json; charset=utf-8",
    "{\n  \"id\": \"./\",\n  \"name\": \"Gestionale Pappalardo/Mo\",\n  \"short_name\": \"Pappalardo/Mo\",\n  \"lang\": \"it\",\n  \"start_url\": \"./\",\n  \"scope\": \"./\",\n  \"display\": \"standalone\",\n  \"background_color\": \"#f4f7f3\",\n  \"theme_color\": \"#155b47\",\n  \"icons\": [\n    {\"src\": \"./icon-192.png\", \"sizes\": \"192x192\", \"type\": \"image/png\"},\n    {\"src\": \"./icon-512.png\", \"sizes\": \"512x512\", \"type\": \"image/png\"}\n  ]\n}\n"
  ],
  "/icon-192.png": [
    "image/png",
    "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"
  ],
  "/icon-512.png": [
    "image/png",
    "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"
  ],
  "/apple-touch-icon.png": [
    "image/png",
    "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"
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
    fail(403, 'Questo account Google non è autorizzato per Gestionale Pappalardo/Mo.');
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
  if (action === 'remove') {
    await db.batch([
      db.prepare('DELETE FROM confirmations WHERE stay=?').bind(id),
      db.prepare('DELETE FROM stays WHERE id=?').bind(id),
    ]);
    return;
  }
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
  if (!['airbnb_confirmation','booking_request','booking_confirmation','airbnb_cancellation','booking_cancellation'].includes(kind)) {
    fail(400, 'Tipo di notifica non supportato.');
  }
  const source = text(data, 'source');
  if (source.startsWith('cancelled:')) fail(400, 'Identificativo notifica non valido.');
  const db = env.DB;
  const platform = kind.startsWith('airbnb_') ? 'Airbnb' : 'Booking.com';
  const noticeCode = optional(text, 'code');
  const cancellation = kind.endsWith('_cancellation');
  if (cancellation && !noticeCode) fail(400, 'Codice di cancellazione mancante.');
  const cancellationKey = noticeCode ? 'cancelled:' + await hash(platform + ':' + noticeCode) : null;
  if (cancellation) {
    const statements = [db.prepare('INSERT OR IGNORE INTO imports(source) VALUES (?)').bind(cancellationKey)];
    if (platform === 'Booking.com') {
      statements.push(db.prepare(`DELETE FROM confirmations WHERE code=? OR stay IN
        (SELECT id FROM stays WHERE platform=? AND code=?)`).bind(noticeCode, platform, noticeCode));
    }
    statements.push(db.prepare('DELETE FROM stays WHERE platform=? AND code=?').bind(platform, noticeCode));
    await db.batch(statements);
    return new Response(null, {status:204});
  }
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
  const code = kind === 'booking_request' ? noticeCode : text(data, 'code');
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
      SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM imports WHERE source IN (?,?))
      ON CONFLICT(code) DO NOTHING`).bind(code, home, start, end, source, cancellationKey);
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
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM imports WHERE source IN (?,?))
      ON CONFLICT(platform,code) DO NOTHING`)
      .bind(home, airbnb ? 'Airbnb' : 'Booking.com', airbnb ? 'confirmed' : 'pending',
        code, start, end, guests, room, fee, expected, source, cancellationKey);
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
    let category = text(data, 'category');
    if (!['Pulizie','Bollette','Bollette Luce','Bollette Gas','Bollette Acqua','TARI', 'Internet','Lavanderia','Commissioni','Altro'].includes(category)) {
      fail(400, 'Categoria non valida.');
    }
    if (category === 'Altro' && data.description != null) {
      category = 'Altro · ' + text(data, 'description');
    }
    await db.prepare('INSERT INTO expenses(home,day,category,amount) VALUES (?,?,?,?)')
      .bind(integer(data, 'home', 1), date(data, 'day'), category, integer(data, 'amount', 1)).run();
  } else {
    const match = /^\/api\/stays\/(\d+)\/(guests|payout|tax|match|remove)$/.exec(url.pathname);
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
    const body = contentType === 'image/png'
      ? Uint8Array.from(atob(content), character => character.charCodeAt(0))
      : content;
    return new Response(body, {headers:{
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
