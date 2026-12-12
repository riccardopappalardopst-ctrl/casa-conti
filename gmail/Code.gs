const ENDPOINT = 'https://casa-conti.riccardo-pappalardo-pst.workers.dev/api/import';
const SUBJECTS = '{subject:"Prenotazione confermata" subject:"Nuova richiesta di prenotazione" subject:"Promemoria: richiesta di prenotazione" subject:"Hai una nuova prenotazione!" subject:"Prenotazione cancellata" subject:"Cancellazione effettuata"}';
const MONTHS = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];

function verificaCollegamento() {
  deliver_();
  console.log('Collegamento al Worker verificato.');
}

function anteprimaImportazione() {
  scan_(false);
}

function importaPrenotazioni() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try { scan_(true); } finally { lock.releaseLock(); }
}

function recuperaCompensiAirbnb() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try { scan_(true, true); } finally { lock.releaseLock(); }
}

function attivaDueControlli() {
  verificaCollegamento();
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === 'importaPrenotazioni') ScriptApp.deleteTrigger(trigger);
  }
  for (const hour of [9, 18]) {
    ScriptApp.newTrigger('importaPrenotazioni').timeBased().everyDays(1)
      .atHour(hour).nearMinute(0).inTimezone('Europe/Rome').create();
  }
}

function scan_(write, enrichAirbnb = false) {
  const forwarder = PropertiesService.getScriptProperties().getProperty('FORWARDER_EMAIL')?.trim().toLowerCase();
  if (!forwarder) throw new Error('Imposta FORWARDER_EMAIL nelle proprietà dello script.');
  const counts = {airbnb_confirmation:0, booking_request:0, booking_confirmation:0, airbnb_cancellation:0, booking_cancellation:0, daVerificare:0, erroriDecodifica:0, mittenteNonRiconosciuto:0, erroriInvio:0};
  let pageToken;
  do {
    const page = Gmail.Users.Messages.list('me', {
      q:enrichAirbnb ? 'newer_than:90d -in:spam -in:trash subject:"Prenotazione confermata"'
        : 'newer_than:7d -in:spam -in:trash ' + SUBJECTS,
      maxResults:100, pageToken,
    });
    for (const item of page.messages || []) {
      const rawMessage = fetchRaw_(item.id);
      let records;
      try {
        const raw = decode_(rawMessage);
        const sender = address_(entity_(raw).headers.from);
        if (![forwarder, 'automated@airbnb.com', 'noreply@booking.com'].includes(sender)) {
          counts.mittenteNonRiconosciuto++;
        }
        records = parse_(raw, item.id, forwarder);
      } catch (error) {
        if (!(error instanceof MailDecodeError)) throw error;
        counts.daVerificare++;
        counts.erroriDecodifica++;
        console.warn(error.message);
        continue;
      }
      if (!records.length) counts.daVerificare++;
      for (const record of records) {
        if (enrichAirbnb && (record.kind !== 'airbnb_confirmation' || record.amount_cents == null && record.room_cents == null && record.guests == null)) continue;
        try {
          if (write) deliver_(enrichAirbnb ? {...record, enrich_only:true} : record);
          counts[record.kind]++;
        } catch (error) {
          counts.erroriInvio++;
          console.warn(error.message);
        }
      }
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  console.log(JSON.stringify(counts));
  if (counts.erroriInvio) throw new Error('Alcune notifiche saranno riprovate al prossimo controllo.');
}

function fetchRaw_(id) {
  const url = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(id) + '?format=raw';
  const response = UrlFetchApp.fetch(url, {
    headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()},
    followRedirects:false,
    muteHttpExceptions:true,
  });
  const status = response.getResponseCode();
  if (status !== 200) throw new Error('Gmail API ha risposto con HTTP ' + status + '.');
  return JSON.parse(response.getContentText()).raw;
}

function deliver_(record) {
  const key = PropertiesService.getScriptProperties().getProperty('IMPORT_KEY');
  if (!key) throw new Error('Imposta IMPORT_KEY nelle proprietà dello script.');
  const options = {headers:{Authorization:'Bearer ' + key}, followRedirects:false, muteHttpExceptions:true};
  if (record) Object.assign(options, {method:'post', contentType:'application/json', payload:JSON.stringify(record)});
  const status = UrlFetchApp.fetch(ENDPOINT, options).getResponseCode();
  if (status !== 204) throw new Error('Il Worker ha risposto con HTTP ' + status + '.');
}

class MailDecodeError extends Error {}

function decode_(raw, web = true, charset = 'UTF-8') {
  if (typeof raw !== 'string' || !raw.trim()) throw new MailDecodeError('Contenuto Gmail mancante.');
  const compact = raw.replace(/\s/g,'').replace(/=+$/,'');
  const alphabet = web ? /^[A-Za-z0-9_-]+$/ : /^[A-Za-z0-9+/]+$/;
  if (!alphabet.test(compact) || compact.length % 4 === 1) {
    throw new MailDecodeError('Contenuto Base64 non valido.');
  }
  const standard = compact.replace(/-/g,'+').replace(/_/g,'/');
  const alphabet64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes = [];
  let value = 0;
  let bits = 0;
  for (const digit of standard) {
    value = (value << 6) | alphabet64.indexOf(digit);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 255);
    }
  }
  return textBytes_(bytes, charset);
}

function textBytes_(bytes, charset) {
  if (/^utf-?8$/i.test(charset)) {
    const encoded = bytes.map(value => '%' + (value & 255).toString(16).padStart(2,'0')).join('');
    try {
      return decodeURIComponent(encoded);
    } catch (_) {
      throw new MailDecodeError('Contenuto Gmail con caratteri UTF-8 non validi.');
    }
  }
  try {
    return Utilities.newBlob(bytes.map(value => value > 127 ? value - 256 : value)).getDataAsString(charset);
  } catch (_) {
    throw new MailDecodeError('Codifica dei caratteri Gmail non supportata.');
  }
}

function entity_(raw) {
  const parts = raw.replace(/\r\n/g,'\n').split(/\n\n/);
  const headers = {};
  for (const line of parts.shift().replace(/\n[ \t]+/g,' ').split('\n')) {
    const match = /^([^:]+):\s*(.*)$/.exec(line);
    if (match) headers[match[1].toLowerCase()] = match[2];
  }
  return {headers, body:parts.join('\n\n')};
}

function decodedBody_(part) {
  const charset = /charset="?([^;"\s]+)/i.exec(part.headers['content-type'] || '')?.[1] || 'UTF-8';
  const encoding = part.headers['content-transfer-encoding']?.toLowerCase();
  if (encoding === 'base64') return decode_(part.body.replace(/\s/g,''), false, charset);
  if (encoding === 'quoted-printable') {
    const raw = part.body.replace(/=\n/g,'');
    const bytes = [];
    for (let i=0; i<raw.length; i++) {
      const hex = raw.slice(i+1,i+3);
      if (raw[i] === '=' && /^[0-9a-f]{2}$/i.test(hex)) {
        const value = parseInt(hex,16);
        bytes.push(value > 127 ? value - 256 : value);
        i += 2;
      } else {
        const value = raw.charCodeAt(i);
        bytes.push(value > 127 ? value - 256 : value);
      }
    }
    return textBytes_(bytes, charset);
  }
  return part.body;
}

function parts_(part) {
  const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(part.headers['content-type'] || '');
  if (!boundary) return [];
  const marker = '--' + (boundary[1] || boundary[2]);
  const children = [];
  let lines = null;
  for (const rawLine of part.body.split('\n')) {
    const line = rawLine.trimEnd();
    if (line === marker || line === marker + '--') {
      if (lines) children.push(entity_(lines.join('\n')));
      lines = [];
      if (line.endsWith(marker + '--')) break;
    } else if (lines) lines.push(rawLine);
  }
  return children;
}

function plain_(part) {
  const type = part.headers['content-type'] || 'text/plain';
  if (/^text\/plain\b/i.test(type) && !/^attachment/i.test(part.headers['content-disposition'] || '')) {
    return decodedBody_(part);
  }
  if (/^multipart\//i.test(type)) {
    for (const child of parts_(part)) {
      const text = plain_(child);
      if (text) return text;
    }
  }
  return '';
}

function address_(header) {
  return (/<([^<>]+)>\s*$/.exec(header || '')?.[1] || header || '').trim().toLowerCase();
}

function parse_(raw, source, forwarder) {
  const root = entity_(raw);
  const sender = address_(root.headers.from);
  if (sender !== forwarder) {
    const record = record_(root.headers, plain_(root), source);
    return record ? [record] : [];
  }
  const embedded = [];
  function visit(part, path) {
    if (/^message\/rfc822\b/i.test(part.headers['content-type'] || '')) {
      const original = entity_(decodedBody_(part));
      embedded.push(record_(original.headers, plain_(original), source + ':' + path));
    } else {
      parts_(part).forEach((child, index) => visit(child, path ? path + '.' + index : String(index)));
    }
  }
  visit(root, '');
  if (embedded.length) return embedded.filter(Boolean);
  const text = plain_(root);
  const match = /(?:messaggio originale|forwarded message)[^\n]*\n([\s\S]*?)\n\s*\n([\s\S]+)/i.exec(text);
  if (!match) return [];
  const headerLines = match[1].split('\n');
  const unfolded = [];
  for (const line of headerLines) {
    if (/^(?:da|from|a|to|inviato|date|oggetto|subject):/i.test(line)) {
      unfolded.push(line);
    } else if (unfolded.length && /^(?:oggetto|subject):/i.test(unfolded[unfolded.length - 1])) {
      unfolded[unfolded.length - 1] += ' ' + line.trim();
    }
  }
  const h = entity_(unfolded.join('\n')).headers;
  const record = record_({from:h.da || h.from, subject:h.oggetto || h.subject,
    date:h.inviato || h.date}, match[2], source);
  return record ? [record] : [];
}

function field_(body, label) {
  const rows = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const index = rows.findIndex(line => label.test(line));
  return index < 0 ? '' : rows[index+1] || '';
}

function day_(value, originYear) {
  const match = /^(?:(lun|mar|mer|gio|ven|sab|dom)[a-zì]*[,.]?\s+)?(\d{1,2})\s+([a-z]+)\.?(?:\s+(\d{4}))?$/i.exec(value.trim());
  if (!match) return null;
  const month = MONTHS.findIndex(name => name === match[3].toLowerCase() || name.slice(0,3) === match[3].toLowerCase());
  if (month < 0 || (!match[4] && (!originYear || !match[1]))) return null;
  const weekday = match[1] && ['dom','lun','mar','mer','gio','ven','sab'].indexOf(match[1].toLowerCase());
  const years = match[4] ? [+match[4]] : [originYear, originYear + 1];
  const dates = years.map(year => new Date(Date.UTC(year,month,+match[2])))
    .filter(date => date.getUTCMonth() === month && (!match[1] || date.getUTCDay() === weekday));
  return dates.length === 1 ? dates[0].toISOString().slice(0,10) : null;
}

function cents_(value, booking = false) {
  if (booking) {
    value = value.replace(/\*+$/, '').trim()
      .replace(/(\d)\.(\d{2})(?=\s*(?:€|EUR)?$)/i, '$1,$2');
  }
  const match = /^(?:€\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?)\s*(?:€|EUR)?$/i.exec(value);
  if (!match || !/€|EUR/i.test(value)) return null;
  const [whole, fraction='00'] = match[1].replace(/\./g,'').split(',');
  const cents = Number(whole)*100 + Number(fraction);
  return cents <= 100000000 ? cents : null;
}

function guests_(body, airbnb) {
  const count = line => {
    const total = /^(\d+)\s+(?:ospit[ei]|person[ae])$/i.exec(line);
    if (total) return Number(total[1]);
    const groups = /^(\d+)\s+adult[oi](?:(?:\s*(?:,|e|\+)\s*|\s+)(\d+)\s+bambin[oi])?(?:(?:\s*(?:,|e|\+)\s*|\s+)(\d+)\s+neonat[oi])?$/i.exec(line);
    return groups ? groups.slice(1).reduce((sum, value) => sum + Number(value || 0), 0) : null;
  };
  if (airbnb) return count(field_(body, /^(?:ospiti|numero di ospiti)$/i));
  const counts = new Set(body.split(/\r?\n/).map(line => count(line.trim())).filter(value => value !== null));
  return counts.size === 1 ? [...counts][0] : null;
}

function record_(headers, body, source) {
  const sender = address_(headers.from);
  const subject = (headers.subject || '').replace(/(\?=)\s+(?==\?)/g, '$1').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
    (_word, charset, encoding, content) => encoding.toLowerCase() === 'b'
      ? decode_(content, false, charset)
      : decodedBody_({headers:{'content-type': 'text/plain; charset=' + charset,
        'content-transfer-encoding':'quoted-printable'}, body:content.replace(/_/g,' ')}));
  const year = +(/\b(20\d{2})\b/.exec(headers.date || '')?.[1] || 0);
  if (sender === 'automated@airbnb.com') {
    const cancelled = /^cancellazione effettuata:\s*prenotazione numero\s+([A-Z0-9]{6,20})\b/i.exec(subject);
    if (cancelled) return {kind:'airbnb_cancellation', source, code:cancelled[1].toUpperCase()};
  }
  if (sender === 'noreply@booking.com') {
    const cancelled = /^(?:booking\.com\s*-\s*)?prenotazione cancellata!\s*\(\s*(\d{6,20})\s*[,)]/i.exec(subject);
    if (cancelled) return {kind:'booking_cancellation', source, code:cancelled[1]};
  }
  if (sender === 'noreply@booking.com' && /hai una nuova prenotazione!/i.test(subject)) {
    const match = /\((\d{6,20})(?:,\s*([^)]*))?\)/.exec(subject);
    if (!match) return null;
    const start = match[2] && day_(match[2], year);
    return {kind:'booking_confirmation', source, code:match[1], ...(start ? {start} : {})};
  }
  const air = sender === 'automated@airbnb.com' && /^prenotazione confermata\b/i.test(subject);
  const request = sender === 'noreply@booking.com' &&
    /(?:nuova richiesta di prenotazione|promemoria:\s*richiesta di prenotazione)/i.test(subject);
  if ((!air && !request) || !body) return null;
  const start = day_(field_(body,/^check-in$/i), year);
  const end = day_(field_(body,/^check-out$/i), year);
  if (!start || !end || end <= start) return null;
  if (headers.date && year && !/\b20\d\d\b/.test(field_(body, /^check-in$/i))) {
    const months = MONTHS.concat(MONTHS.map(name=>name.slice(0,3)));
    const dates = (headers.date || '').toLowerCase().match(/[a-z]+/g) || [];
    const named = dates.find(name => months.includes(name));
    const month = named ? months.indexOf(named) % 12 + 1 : 0;
    if (!month || start.slice(0,7) < year+'-'+String(month).padStart(2,'0')) return null;
  }
  const amount = cents_(field_(body,air ? /^tu guadagni$/i : /^prezzo totale$/i), !air);
  if (!air && amount === null) return null;
  const code = air ? field_(body,/^codice di conferma$/i) : '';
  if (air && !/^[A-Z\d]{6,20}$/.test(code)) return null;
  const room = air ? cents_(field_(body,
    /^(?:costo (?:della )?stanza|costi della stanza per \d+ nott[ei])$/i)) : null;
  const feeLine = field_(body, air
    ? /^(?:commissione host IVA inclusa|costi del servizio dell['’]host \(\d+(?:[,.]\d+)?% \+ IVA\))$/i
    : /^commissione Booking\.com IVA inclusa$/i);
  const guests = guests_(body, air);
  const fee = cents_(air ? feeLine.replace(/^[-−]\s*/, '') : feeLine);
  return {kind:air ? 'airbnb_confirmation' : 'booking_request', source, start, end,
    ...(code ? {code} : {}), ...(amount !== null ? {amount_cents:amount} : {}),
    ...(guests > 0 && guests <= 1000 ? {guests} : {}),
    ...(room !== null ? {room_cents:room} : {}), ...(fee !== null ? {fee_cents:fee} : {})};
}
