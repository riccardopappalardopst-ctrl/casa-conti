import {apiBase, googleWorker} from './config.js';

const $ = id => document.getElementById(id);
const money = new Intl.NumberFormat('it-IT', {style:'currency', currency:'EUR'});
const euros = cents => cents == null ? '—' : money.format(cents / 100);
const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[c]));
const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Rome'}).format(new Date());
const italianDate = day => day ? day.split('-').reverse().join('/') : '—';
const tax = stay => stay.guests == null ? null :
  150 * (stay.guests - (stay.children_under_ten ?? 0)) * Math.round((Date.parse(stay.end) - Date.parse(stay.start)) / 86400000);
const workerMode = location.origin === googleWorker;
let key = '';
let state;

async function api(path, body) {
  const response = await fetch(apiBase + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {'Content-Type':'application/json', ...(workerMode ? {} : {Authorization:'Bearer ' + key})},
    body: body === undefined ? undefined : JSON.stringify(body),
    cache:'no-store',
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const failure = new Error(error.error || 'Servizio non configurato o non disponibile.');
    failure.status = response.status;
    throw failure;
  }
  return response.status === 204 ? undefined : response.json();
}

function cents(value) {
  const fields = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!fields) throw new Error('Inserisci un importo con al massimo due decimali.');
  return Number(fields[1]) * 100 + Number((fields[2] || '').padEnd(2, '0'));
}

function setOptions(select, options) {
  const previous = select.value;
  select.innerHTML = options.map(([value, name]) =>
    `<option value="${value}">${html(name)}</option>`).join('');
  if (options.some(([value]) => String(value) === previous)) select.value = previous;
}

async function refresh() {
  state = await api('state');
  const homes = state.homes.map(x => [x.id, x.name]);
  setOptions($('home'), [['', 'Tutti gli alloggi'], ...homes]);
  setOptions($('expense-home'), homes);
  setOptions($('stay-home'), homes);
  $('homes').textContent = state.homes.map(x => x.name).join(' · ');
  $('demo').hidden = !state.demo;
  render();
}

function render() {
  const annual = $('period').value === 'year';
  $('year-label').hidden = !annual;
  $('month-label').hidden = annual;
  const period = annual ? $('year').value : $('month').value;
  const includes = value => Boolean(period && value?.startsWith(period));
  const home = Number($('home').value);
  if (home) {
    $('expense-home').value = home;
    $('stay-home').value = home;
  }
  const selected = row => !home || row.home === home;
  const expenses = state.expenses.filter(row => selected(row) && includes(row.day));
  const confirmed = state.stays.filter(row => selected(row) && row.state === 'confirmed');
  const byCheckout = confirmed.filter(row => includes(row.end));
  const received = confirmed.filter(row => includes(row.paid)).reduce((sum, row) => sum + row.received, 0);
  const spent = expenses.reduce((sum, row) => sum + row.amount, 0);
  const expected = byCheckout.filter(row => row.platform === 'Airbnb' && row.room !== null && row.expected !== null);
  const openTax = confirmed.filter(row => row.platform !== 'Airbnb' && !row.tax_paid);
  const missing = openTax.filter(row => row.guests === null).length;
  const due = openTax.reduce((sum,row) => sum + (tax(row) ?? 0), 0);
  const paidTax = confirmed.filter(row => includes(row.tax_paid)).reduce((sum,row) => sum + (tax(row) ?? 0), 0);
  const airTax = byCheckout.filter(row => row.platform === 'Airbnb').reduce((sum,row) => sum + (tax(row) ?? 0), 0);
  const metric = (name, value, note, primary = false) =>
    `<article class="metric ${primary ? 'primary' : ''}"><span>${name}</span><strong>${euros(value)}</strong><small>${note}</small></article>`;
  $('metrics').innerHTML = metric('Netto di cassa', received - spent, 'Accrediti ricevuti meno spese', true) +
    metric('Accrediti ricevuti', received, 'Per data di accredito') +
    metric('Spese registrate', spent, 'Per data di pagamento') +
    metric('Netto Airbnb calcolato', expected.length ? expected.reduce((sum,row) => sum + row.expected, 0) : null, 'Per data di check-out');
  $('tax').innerHTML = `<dl><div><dt>Da versare al Comune</dt><dd>${euros(due)}</dd></div>
    <div><dt>Versata al Comune nel periodo</dt><dd>${euros(paidTax)}</dd></div>
    <div><dt>Airbnb gestita dal portale nel periodo</dt><dd>${euros(airTax)}</dd></div></dl>
    <p class="muted">1,50 € per persona a notte. Il saldo da versare include tutti i periodi.</p>
    ${missing ? `<p class="muted">Ospiti da indicare per ${missing} soggiorni con tassa da gestire.</p>` : ''}`;
  renderBookings();
  renderExpenses(state.expenses.filter(selected));
}

const expenseBrands = {
  'Bollette Gas': {name:'IREN', style:'iren', icon:'expense-iren.png'},
  'Bollette Luce': {name:'NWG Energia', style:'nwg', icon:'expense-nwg.png'},
  Internet: {name:'Iliad', style:'iliad', icon:'expense-iliad.png'},
  Lavanderia: {name:'Tecnolav', style:'tecnolav'},
  TARI: {name:'Comune di Alba', style:'alba', icon:'expense-alba.png'},
};

const openedExpenseGroups = new Set();

function renderExpenses(expenses) {
  const panel = $('expenses');
  for (const group of panel.querySelectorAll('details[data-group]')) {
    if (group.open) openedExpenseGroups.add(group.dataset.group);
    else openedExpenseGroups.delete(group.dataset.group);
  }
  const categories = new Map();
  for (const expense of expenses) {
    const category = expense.category.startsWith('Altro · ') ? 'Altro' : expense.category;
    if (!categories.has(category)) categories.set(category, []);
    categories.get(category).push(expense);
  }
  const open = group => openedExpenseGroups.has(group) ? ' open' : '';
  panel.innerHTML = [...categories.entries()].sort(([a],[b]) => a.localeCompare(b, 'it'))
    .map(([category, rows]) => {
      const brand = Object.hasOwn(expenseBrands, category) ? expenseBrands[category] : null;
      const style = brand ? ' expense-' + brand.style : '';
      const label = brand ? `<span class="expense-brand">
        ${brand.icon ? `<img src="./${brand.icon}" width="22" height="22" alt="">` : ''}
        ${brand.name}</span>` : '';
      return `<details class="reservation-group expense-group${style}" data-group="${html(category)}"${open(category)}>
        <summary>${html(category)}${label}</summary>
        ${datedGroups(rows, category, open, 'day', expenseLine)}</details>`;
    }).join('')
    || '<p class="muted">Nessuna spesa registrata.</p>';
}

function expenseLine(row) {
  const description = row.category.startsWith('Altro · ') ? row.category.slice('Altro · '.length) : '';
  return `<div class="expense-line"><span>${description ? html(description) + ' · ' : ''}${italianDate(row.day)}</span>
    <strong>${euros(row.amount)}</strong>
    <form data-expense="${row.id}"><button class="outline" type="submit">Rimuovi</button></form></div>`;
}

let bookingSearchActive = false;
const openedBookingGroups = new Set();

const channelStyles = {
  Airbnb: {className:'airbnb', logo:'airbnb.png'},
  'Booking.com': {className:'booking', logo:'booking.png'},
  Diretta: {className:'direct'},
};

function renderBookings() {
  const home = Number($('home').value);
  const query = $('booking-search').value.trim().toLowerCase();
  const matchesCode = row => !query || (row.code ?? '').toLowerCase().includes(query);
  const selected = row => !home || row.home === home;
  const stays = state.stays.filter(selected);
  const results = stays.filter(matchesCode);
  if (!bookingSearchActive) {
    for (const group of $('stays').querySelectorAll('details[data-group]')) {
      if (group.open) openedBookingGroups.add(group.dataset.group);
      else openedBookingGroups.delete(group.dataset.group);
    }
  }
  bookingSearchActive = Boolean(query);
  const open = group => query || openedBookingGroups.has(group) ? ' open' : '';
  $('stays').innerHTML = ['Airbnb', 'Booking.com', 'Diretta'].map(channel => {
    const group = results.filter(row => row.platform === channel);
    if (!group.length) return '';
    const bookings = channel === 'Diretta' ? group.map(stayCard).join('') : datedGroups(group, channel, open, 'start', stayCard);
    const {className, logo} = channelStyles[channel];
    const icon = logo
      ? `<img class="channel-icon" src="./${logo}" width="20" height="20" alt="">`
      : '<span class="channel-icon pirate" aria-hidden="true">☠︎</span>';
    return `<details class="reservation-group booking-channel channel-${className}" data-group="${channel}"${open(channel)}>
      <summary>${icon}${channel}</summary>${bookings}</details>`;
  }).join('') || `<p class="muted">${query ? 'Nessuna prenotazione con questo codice.' : 'Nessuna prenotazione.'}</p>`;
  $('confirmations').innerHTML = state.confirmations.filter(notice => (!home || !notice.home || notice.home === home) && matchesCode(notice))
    .map(notice => {
      const matches = stays.filter(row => row.state === 'pending' &&
        ['home','start','end'].every(field => notice[field] == null || notice[field] === row[field]));
      return `<article class="entry"><h3>Booking.com · ${html(notice.code)}</h3>
        ${matches.map(row => `<form data-action="match" data-stay="${row.id}" data-confirmation="${notice.id}">
          <button class="outline">Abbina · ${html(homeName(row.home))} · ${italianDate(row.start)}–${italianDate(row.end)}</button>
        </form>`).join('') || '<p class="muted">Nessuna richiesta compatibile.</p>'}</article>`;
    }).join('') || `<p class="muted">${query ? 'Nessuna conferma da abbinare con questo codice.' : 'Nessuna conferma in attesa.'}</p>`;
}

const monthName = new Intl.DateTimeFormat('it-IT', {month:'long', timeZone:'UTC'});

function datedGroups(items, group, open, dateField, renderItem) {
  const years = new Map();
  for (const item of items) {
    const year = item[dateField].slice(0, 4);
    const month = item[dateField].slice(0, 7);
    if (!years.has(year)) years.set(year, new Map());
    const months = years.get(year);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(item);
  }
  return [...years.entries()].sort(([a],[b]) => b.localeCompare(a)).map(([year, months]) =>
    `<details class="reservation-year" data-group="${html(group)}-${year}"${open(group + '-' + year)}>
      <summary>${year}</summary>
      ${[...months.entries()].sort(([a],[b]) => b.localeCompare(a)).map(([month, rows]) =>
        `<details class="reservation-month" data-group="${html(group)}-${month}"${open(group + '-' + month)}>
          <summary>${monthName.format(new Date(month + '-01T00:00:00Z'))}</summary>
          ${rows.map(renderItem).join('')}</details>`).join('')}</details>`).join('');
}

function homeName(id) {
  return state.homes.find(home => home.id === id)?.name || '';
}

function bookingCosts(total) {
  if (total == null) return null;
  const commission = Math.round(total * 15 / 100);
  const withholding = Math.round(total * 21 / 100);
  const transaction = Math.round(total * 15 / 1000);
  const vat = Math.round((commission + transaction) * 22 / 100);
  return {commission, withholding, transaction, vat,
    net: total - commission - withholding - transaction - vat};
}

function downloadReport() {
  const annual = $('period').value === 'year';
  const period = annual ? $('year').value : $('month').value;
  if (!(annual ? /^\d{4}$/ : /^\d{4}-(0[1-9]|1[0-2])$/).test(period)
      || Number(period.slice(0, 4)) < 2000) {
    $('status').textContent = 'Seleziona un periodo valido per scaricare il report.';
    return;
  }
  $('status').textContent = '';
  const home = Number($('home').value);
  const title = home ? homeName(home) : 'Tutti gli alloggi';
  const documentBody = reportDocument(state, period, home, title);
  downloadHtml(documentBody, `pappalardo-mo-report-${period}${home ? '-alloggio-' + home : ''}.html`);
}

function downloadHtml(content, filename) {
  const url = URL.createObjectURL(new Blob([content], {type:'text/html;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function downloadAlbaReport() {
  const year = $('period').value === 'year' ? $('year').value : $('month').value.slice(0, 4);
  if (!/^\d{4}$/.test(year) || Number(year) < 2000) {
    $('status').textContent = 'Seleziona un anno valido per scaricare il riepilogo.';
    return;
  }
  $('status').textContent = '';
  const home = Number($('home').value);
  const title = home ? homeName(home) : 'Tutti gli alloggi';
  downloadHtml(albaReportDocument(state.stays, year, home, title),
    `riepilogo-alba-${year}${home ? '-alloggio-' + home : ''}.html`);
}

function albaReportDocument(stays, year, home, title) {
  const confirmed = stays.filter(stay => stay.state === 'confirmed' && (!home || home === stay.home));
  const months = Array.from({length:12}, (_, month) => {
    const start = Date.UTC(Number(year), month, 1);
    const end = Date.UTC(Number(year), month + 1, 1);
    let guests = 0;
    let nights = 0;
    let exemptGuests = 0;
    let exemptNights = 0;
    let missing = 0;
    for (const stay of confirmed) {
      const arrival = Date.parse(stay.start);
      const departure = Date.parse(stay.end);
      const overlap = Math.min(end, departure) - Math.max(start, arrival);
      if (!(overlap > 0)) continue;
      if (stay.guests == null) {
        missing++;
        continue;
      }
      const children = stay.children_under_ten ?? 0;
      if (arrival >= start) {
        guests += stay.guests;
        exemptGuests += children;
      }
      nights += stay.guests * overlap / 86400000;
      exemptNights += children * overlap / 86400000;
    }
    return {name:monthName.format(new Date(start)), guests, nights, exemptGuests, exemptNights, missing};
  });
  const sum = field => months.reduce((total, month) => total + month[field], 0);
  return `<!doctype html><html lang="it"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Riepilogo imposta di soggiorno · ${html(year)}</title>
    <style>
    body{font:15px/1.5 system-ui,sans-serif;color:#14352b;max-width:760px;margin:32px auto;padding:0 16px}
    h1{font-size:clamp(1.45rem,5vw,2rem);margin:.3em 0}
    table{width:100%;border-collapse:collapse;margin:18px 0}
    th,td{padding:7px 5px;text-align:right;border-bottom:1px solid #dce8df}
    th:first-child{text-align:left} thead,tfoot{background:#e8f3ec}
    tbody th{text-transform:capitalize}
    @media(max-width:500px){table{font-size:.8rem}body{margin:16px auto}}
    @media print{body{margin:0}tr{break-inside:avoid}thead{display:table-header-group}}
    </style></head><body>
    <header><p>Comune di Alba</p><h1>Riepilogo imposta di soggiorno</h1>
    <p>${html(title)} · ${html(year)}</p></header>
    <table><thead><tr><th scope="col">Mese</th><th scope="col">Ospiti arrivati</th>
    <th scope="col">Pernottamenti</th><th scope="col">Arrivi esenti sotto i 10 anni</th>
    <th scope="col">Pernottamenti esenti sotto i 10 anni</th><th scope="col">Soggiorni con ospiti mancanti</th></tr></thead>
    <tbody>${months.map(month => `<tr><th scope="row">${html(month.name)}</th><td>${month.guests}</td>
    <td>${month.nights}</td><td>${month.exemptGuests}</td><td>${month.exemptNights}</td><td>${month.missing}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">Totale anno</th><td>${sum('guests')}</td><td>${sum('nights')}</td><td>${sum('exemptGuests')}</td><td>${sum('exemptNights')}</td><td>—</td></tr></tfoot></table>
    <p>Il riepilogo usa le prenotazioni confermate di tutti i canali. Gli ospiti e i pernottamenti totali includono i bambini sotto i 10 anni, riportati anche nelle colonne degli esenti.</p>
    <p>Gli ospiti sono conteggiati nel mese di check-in. Un pernottamento corrisponde a una persona per una notte. Le notti si ripartiscono per mese e la data di check-out è esclusa.</p>
    <p>I soggiorni senza numero di ospiti sono segnalati in ogni mese interessato. I totali di ospiti e pernottamenti di quei mesi sono parziali.</p>
    </body></html>`;
}

function reportDocument(data, period, home, title) {
  const selected = row => !home || row.home === home;
  const inPeriod = date => date?.startsWith(period);
  const confirmed = data.stays.filter(row => selected(row) && row.state === 'confirmed');
  const payouts = confirmed.filter(row => inPeriod(row.paid));
  const expenses = data.expenses.filter(row => selected(row) && inPeriod(row.day));
  const checkouts = confirmed.filter(row => inPeriod(row.end));
  const total = (rows, field) => rows.reduce((sum, row) => sum + (row[field] ?? 0), 0);
  const income = total(payouts, 'received');
  const costs = total(expenses, 'amount');
  const cash = income - costs;
  const from = Date.parse(period.length === 4 ? period + '-01-01' : period + '-01');
  const until = new Date(from);
  if (period.length === 4) until.setUTCFullYear(until.getUTCFullYear() + 1);
  else until.setUTCMonth(until.getUTCMonth() + 1);
  const day = 86400000;
  const occupied = new Set();
  for (const stay of confirmed) {
    const start = Math.max(from, Date.parse(stay.start));
    const end = Math.min(+until, Date.parse(stay.end));
    for (let night = start; night < end; night += day) occupied.add(stay.home + ':' + night);
  }
  const available = (+until - from) / day * data.homes.filter(row => !home || row.id === home).length;
  const percent = new Intl.NumberFormat('it-IT', {style:'percent', maximumFractionDigits:1});
  const coverage = available ? percent.format(occupied.size / available) : '—';
  const byCategory = new Map();
  for (const expense of expenses) {
    const category = expense.category.startsWith('Altro · ') ? 'Altro' : expense.category;
    byCategory.set(category, (byCategory.get(category) ?? 0) + expense.amount);
  }
  const expected = row => {
    if (row.platform === 'Airbnb') return row.room == null ? null : row.expected;
    if (row.platform === 'Booking.com') return bookingCosts(row.expected)?.net ?? null;
    return row.expected;
  };
  const names = ['Airbnb','Booking.com','Diretta'];
  const channels = names.map(name => {
    const stays = checkouts.filter(row => row.platform === name);
    const estimates = stays.map(expected).filter(value => value != null);
    return [name, stays.length, euros(total(payouts.filter(row => row.platform === name), 'received')),
      euros(estimates.length ? estimates.reduce((sum, value) => sum + value, 0) : null),
      stays.length - estimates.length];
  });
  const monthly = Array.from({length:period.length === 4 ? 12 : 0}, (_,index) => {
    const month = period + '-' + String(index + 1).padStart(2,'0');
    const received = total(payouts.filter(row => row.paid.startsWith(month)), 'received');
    const spent = total(expenses.filter(row => row.day.startsWith(month)), 'amount');
    return [monthName.format(new Date(month + '-01T00:00:00Z')), euros(received), euros(spent), euros(received - spent)];
  });
  const taxes = [
    ['Gestita da Airbnb', euros(checkouts.filter(row => row.platform === 'Airbnb').reduce((sum, row) => sum + (tax(row) ?? 0), 0))],
    ['Versata al Comune nel periodo', euros(confirmed.filter(row => inPeriod(row.tax_paid)).reduce((sum, row) => sum + (tax(row) ?? 0), 0))],
    ['Da versare per soggiorni con check-out nel periodo', euros(checkouts.filter(row => row.platform !== 'Airbnb' && !row.tax_paid).reduce((sum, row) => sum + (tax(row) ?? 0), 0))],
    ['Soggiorni con ospiti da indicare', checkouts.filter(row => row.guests == null).length],
  ];
  const table = (heads, rows) => `<table><thead><tr>${heads.map(cell => `<th scope="col">${html(cell)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([label, ...cells]) => `<tr><th scope="row">${html(label)}</th>${cells.map(cell => `<td>${html(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const periodLabel = period.length === 4 ? period : monthName.format(new Date(from)) + ' ' + period.slice(0,4);
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Report alloggio · ${html(periodLabel)}</title>
    <style>
    :root{font:15px/1.5 system-ui,sans-serif;color:#14352b;background:white}
    body{max-width:880px;margin:32px auto;padding:0 16px}
    h1{font-size:2rem;margin:.25em 0} h2{font-size:1.15rem;margin:1.4em 0 .4em}
    p{margin:.35em 0} table{width:100%;border-collapse:collapse;overflow-wrap:anywhere}
    th,td{padding:7px 5px;text-align:right;border-bottom:1px solid #dce8df}
    th:first-child{text-align:left} thead{background:#e8f3ec}
    @media(max-width:500px){table{font-size:.8rem}body{margin:16px auto}}
    @media print{body{margin:0;max-width:none}h2{break-after:avoid}tr{break-inside:avoid}thead{display:table-header-group}}
    </style></head><body>
    <header><p>Gestionale Pappalardo/Mo</p><h1>Report di andamento</h1><p>${html(title)} · ${html(periodLabel)}</p></header>
    <h2>Riepilogo</h2>
    ${table(['Indicatore','Valore'], [
      ['Accrediti ricevuti', euros(income)], ['Spese registrate', euros(costs)], ['Netto di cassa', euros(cash)],
      ['Margine di cassa', income > 0 ? percent.format(cash / income) : '—'],
      ['Soggiorni conclusi nel periodo', checkouts.length], ['Notti prenotate nel periodo', occupied.size],
      ['Quota delle notti di calendario prenotate', coverage],
    ])}
    <p>Incassi e spese sono attribuiti alla data di accredito o di pagamento della spesa. Le notti si contano una sola volta per alloggio. La quota usa tutte le notti di calendario del periodo e comprende le date eventualmente non disponibili alla vendita.</p>
    ${period.length === 4 ? '<h2>Andamento mensile</h2>' + table(['Mese','Incassi','Spese','Netto di cassa'], monthly) : ''}
    <h2>Ricavi per canale</h2>
    ${table(['Canale','Soggiorni conclusi','Incassato','Netto previsto','Stime mancanti'], channels)}
    <p>Il previsto si riferisce ai check-out del periodo e include solo gli importi calcolabili. Le prenotazioni sono conteggiate dopo la conferma.</p>
    <h2>Spese per categoria</h2>
    ${byCategory.size ? table(['Categoria','Totale'], [...byCategory].sort(([a],[b]) => a.localeCompare(b,'it')).map(([name,value]) => [name,euros(value)])) : '<p>Nessuna spesa registrata nel periodo.</p>'}
    <h2>Tassa di soggiorno</h2>${table(['Voce','Valore'], taxes)}
    <p>La tassa di soggiorno è esclusa dal netto di cassa.</p></body></html>`;
}

function stayCard(row) {
  const airbnb = row.platform === 'Airbnb';
  const confirmed = row.state === 'confirmed';
  const isBooking = row.platform === 'Booking.com';
  const booking = isBooking ? bookingCosts(row.expected) : null;
  return `<article class="entry booking-card">
  <div class="entry-head"><div><h4 class="booking-title">${html(row.platform)}${row.code ? ` <span class="booking-code">${html(row.code)}</span>` : ''}</h4>
  </div>
  <span class="badge">${confirmed ? 'Confermata' : 'Richiesta'}</span></div>
  <details><summary>Dettagli prenotazione</summary>
  <p class="muted">${html(homeName(row.home))} · ${italianDate(row.start)} – ${italianDate(row.end)}</p>
  ${row.tax_paid ? `<p class="muted">Tassa versata il ${italianDate(row.tax_paid)}</p>` : ''}
  <form data-action="guests" data-stay="${row.id}"><label>Ospiti totali<input type="number" min="1" max="1000" name="guests" value="${row.guests ?? ''}" required></label><label>Bambini sotto i 10 anni<input name="children_under_ten" type="number" min="0" max="1000" value="${row.children_under_ten ?? 0}" required></label><button>Salva ospiti</button></form>
  </details>
  <details><summary>Dettaglio prezzi</summary>
  <dl>${airbnb ? `<div><dt>Costo stanza</dt><dd>${euros(row.room)}</dd></div>
  <div><dt>Commissione host IVA inclusa</dt><dd>${euros(row.fee)}</dd></div>
  <div><dt>Ritenuta (21%)</dt><dd>${euros(row.room === null ? null : Math.floor((row.room * 21 + 50) / 100))}</dd></div>` : ''}
  <div><dt>${airbnb ? (row.room === null ? 'Compenso email prima della ritenuta' : 'Netto previsto') : (isBooking ? 'Prezzo totale Booking.com' : 'Importo previsto')}</dt><dd>${euros(row.expected)}</dd></div>
  ${airbnb && (row.room === null || row.expected === null) ? '<div><dt>Netto previsto</dt><dd>Da calcolare</dd></div>' : ''}
  ${booking ? `<div><dt>Commissione Booking.com (15%)</dt><dd>${euros(booking.commission)}</dd></div>
  <div><dt>Ritenuta (21%)</dt><dd>${euros(booking.withholding)}</dd></div>
  <div><dt>Costi di transazione (1,5%)</dt><dd>${euros(booking.transaction)}</dd></div>
  <div><dt>IVA su commissione e transazione (22%)</dt><dd>${euros(booking.vat)}</dd></div>
  <div><dt>Netto previsto</dt><dd>${euros(booking.net)}</dd></div>` : ''}
  ${isBooking && !booking ? '<div><dt>Netto previsto</dt><dd>Da calcolare</dd></div>' : ''}
  ${confirmed ? `<div><dt>Accredito ricevuto${row.paid ? ' · ' + italianDate(row.paid) : ''}</dt><dd>${euros(row.received)}</dd></div>` : ''}
  <div><dt>Tassa di soggiorno</dt><dd>${euros(tax(row))}</dd></div></dl>
  </details>
  ${confirmed ? `<details><summary>${row.paid ? 'Aggiorna accredito' : 'Conferma accredito'}</summary>
    <form data-action="payout" data-stay="${row.id}"><div class="pair"><label>Data<input type="date" name="paid" value="${row.paid || today}" required></label>
    <label>Importo in euro<input name="received" inputmode="decimal" value="${row.received == null ? '' : (row.received / 100).toFixed(2).replace('.', ',')}" required></label></div><button>Salva accredito</button></form>
  </details>` : ''}
  ${confirmed && !airbnb && tax(row) > 0 && !row.tax_paid ? `<details><summary>Registra versamento</summary>
    <form data-action="tax" data-stay="${row.id}"><label>Data di versamento<input type="date" name="day" value="${today}" required></label><button>Segna come versata</button></form></details>` : ''}
  <form data-action="remove" data-stay="${row.id}"><button type="submit" class="outline danger">Cancella prenotazione</button></form>
  </article>`;
}

$('month').value = today.slice(0,7);
$('year').value = today.slice(0,4);
$('expense').elements.day.value = today;
function showWorkspace() {
  $('login').hidden = true;
  $('workspace').hidden = false;
  $('logout').hidden = false;
}
if (workerMode || (location.hostname.endsWith('.github.io') && !apiBase)) {
  $('access').hidden = true;
  $('google-login').href = googleWorker + '/auth/google';
  $('google-login').hidden = false;
  if (workerMode) {
    refresh().then(showWorkspace).catch(error => {
      if (error.status !== 401) $('status').textContent = error.message;
    });
  }
} else if (location.hostname.endsWith('.preview.chatgpt.site')) {
  $('login-note').textContent = 'Chiave per l’anteprima dimostrativa: prova-casa-mo';
}
$('download-report').addEventListener('click', downloadReport);
$('download-alba-report').addEventListener('click', downloadAlbaReport);
$('booking-search').addEventListener('input', renderBookings);
for (const id of ['home','period','month','year']) $(id).addEventListener('change', render);
$('logout').addEventListener('click', async () => {
  try {
    if (workerMode) await api('logout', {});
    location.reload();
  } catch (error) {
    if (error.status === 401) location.reload();
    else $('status').textContent = error.message;
  }
});

const manualStay = $('manual-stay');
function updateManualFields() {
  const platform = manualStay.elements.platform.value;
  const airbnb = platform === 'Airbnb';
  $('manual-fee').hidden = !airbnb;
  manualStay.elements.fee.disabled = !airbnb;
  $('manual-amount-label').textContent = airbnb ? 'Costo stanza in euro' :
    platform === 'Booking.com' ? 'Prezzo totale in euro' : 'Importo previsto in euro';
}
manualStay.elements.platform.addEventListener('change', updateManualFields);
updateManualFields();

const expenseForm = $('expense');
expenseForm.elements.category.addEventListener('change', () => {
  const other = expenseForm.elements.category.value === 'Altro';
  $('expense-description').hidden = !other;
  expenseForm.elements.description.disabled = !other;
  expenseForm.elements.description.required = other;
});

document.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('button');
  submit.disabled = true;
  $('status').textContent = '';
  try {
    if (form.id === 'access') {
      key = data.key.trim();
      await refresh();
      if (state.demo) {
        $('month').value = '2026-11';
        $('year').value = '2026';
        render();
      }
      form.reset();
      showWorkspace();
      return;
    }
    if (form.dataset.expense) {
      if (!window.confirm('Rimuovere questa spesa?')) return;
      await api(`expenses/${form.dataset.expense}/remove`, {});
    } else if (form.id === 'expense') {
      await api('expenses', {...data, home:Number(data.home), amount:cents(data.amount)});
      form.elements.amount.value = '';
      form.elements.description.value = '';
    } else if (form.id === 'manual-stay') {
      await api('stays', {
        home:Number(data.home), platform:data.platform, start:data.start, end:data.end,
        code:data.code.trim() || null, guests:data.guests ? Number(data.guests) : null, children_under_ten:Number(data.children_under_ten),
        amount:data.amount.trim() ? cents(data.amount) : null,
        fee:data.fee?.trim() ? cents(data.fee) : null,
      });
      form.reset();
      updateManualFields();
    } else if (form.id === 'new-home') {
      await api('homes', data);
      form.reset();
    } else {
      const {action, stay, confirmation} = form.dataset;
      if (action === 'remove' && !window.confirm(
        'Cancellare questa prenotazione e gli eventuali accrediti o versamenti associati?'
      )) return;
      if (action === 'match') data.confirmation = Number(confirmation);
      if (action === 'guests') {
        data.guests = Number(data.guests);
        data.children_under_ten = Number(data.children_under_ten);
      }
      if (action === 'payout') data.received = cents(data.received);
      await api(`stays/${stay}/${action}`, data);
    }
    await refresh();
    $('status').textContent = 'Modifica salvata.';
  } catch (error) {
    $('status').textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
