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
  150 * stay.guests * Math.round((Date.parse(stay.end) - Date.parse(stay.start)) / 86400000);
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
  ${row.tax_paid ? `<p class="muted">Tassa versata il ${italianDate(row.tax_paid)}</p>` : `<form data-action="guests" data-stay="${row.id}"><label>Ospiti soggetti alla tassa<input type="number" min="1" max="1000" name="guests" value="${row.guests ?? ''}" required></label><button>Salva ospiti</button></form>`}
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
  ${confirmed && !airbnb && row.guests && !row.tax_paid ? `<details><summary>Registra versamento</summary>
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
        code:data.code.trim() || null, guests:data.guests ? Number(data.guests) : null,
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
      if (action === 'guests') data.guests = Number(data.guests);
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
