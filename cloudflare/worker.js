const worker = 'https://casa-conti.riccardo-pappalardo-pst.workers.dev';
const callback = worker + '/auth/google/callback';
const assets = /* BUILD_ASSETS */ null;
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
function childrenUnderTen(data, guests) {
  if (data.children_under_ten == null) return 0;
  return integer(data, 'children_under_ten', 0, guests ?? 0);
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
    const guests = integer(data, 'guests', 1, 1000);
    const children = data.children_under_ten == null ? null : childrenUnderTen(data, guests);
    result = await db.prepare(`UPDATE stays SET guests=?, children_under_ten=COALESCE(?,children_under_ten)
      WHERE id=? AND COALESCE(?,children_under_ten)<=?`).bind(guests, children, id, children, guests).run();
  } else if (action === 'payout') {
    result = await db.prepare("UPDATE stays SET paid=?, received=? WHERE id=? AND state='confirmed'")
      .bind(date(data, 'paid'), integer(data, 'received'), id).run();
  } else if (action === 'tax') {
    result = await db.prepare("UPDATE stays SET tax_paid=? WHERE id=? AND platform IN ('Booking.com','Diretta') AND state='confirmed' AND guests>children_under_ten")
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
    await db.prepare(`INSERT INTO stays(home,platform,state,code,start,end,guests,room,fee,expected,children_under_ten)
      VALUES (?,?,'confirmed',?,?,?,?,?,?,?,?)`)
      .bind(integer(data, 'home', 1), platform, code, start, end, guests, room, fee, expected,
        childrenUnderTen(data, guests)).run();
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
