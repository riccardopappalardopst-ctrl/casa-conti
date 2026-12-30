import os
import sqlite3
from datetime import date
from hmac import compare_digest
from pathlib import Path

from flask import Flask, abort, g, jsonify, request

app = Flask(__name__, static_folder='web', static_url_path='')
app.config['MAX_CONTENT_LENGTH'] = 32_768
demo = os.getenv('DEMO') == '1'
owner_key = os.getenv('OWNER_KEY', 'prova-casa-mo' if demo else '')
import_key = os.getenv('IMPORT_KEY', '')
origin = os.getenv('PAGES_ORIGIN', '')
if not demo and (len(owner_key) < 32 or len(import_key) < 32 or owner_key == import_key):
    raise RuntimeError('Impostare due chiavi distinte di almeno 32 caratteri')
db_path = Path(os.getenv('DB_PATH', 'data/casa.sqlite'))
db_path.parent.mkdir(parents=True, exist_ok=True)

with sqlite3.connect(db_path) as db:
    db.executescript("""
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS homes(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
    INSERT OR IGNORE INTO homes VALUES(1,'Casa Mo');
    CREATE TABLE IF NOT EXISTS stays(
      id INTEGER PRIMARY KEY, home INTEGER NOT NULL REFERENCES homes(id),
      platform TEXT NOT NULL, state TEXT NOT NULL, code TEXT, start TEXT NOT NULL,
      end TEXT NOT NULL, guests INTEGER, room INTEGER, fee INTEGER, expected INTEGER,
      received INTEGER, paid TEXT, tax_paid TEXT, UNIQUE(platform,code));
    CREATE TABLE IF NOT EXISTS confirmations(
      id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, home INTEGER REFERENCES homes(id),
      start TEXT, end TEXT, stay INTEGER UNIQUE REFERENCES stays(id));
    CREATE TABLE IF NOT EXISTS expenses(
      id INTEGER PRIMARY KEY, home INTEGER NOT NULL REFERENCES homes(id),
      day TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS imports(source TEXT PRIMARY KEY);
    """)
    db.execute('BEGIN IMMEDIATE')
    columns = {row[1] for row in db.execute('PRAGMA table_info(stays)')}
    if 'children_under_ten' not in columns:
        migration = Path(__file__).parent / 'cloudflare/migrations/0003_stay_children.sql'
        db.execute(migration.read_text(encoding='utf-8'))
    if demo:
        db.execute("""INSERT OR IGNORE INTO stays
          (home,platform,state,code,start,end,guests,room,fee,expected,received,paid)
          VALUES(1,'Airbnb','confirmed','ESEMPIO','2026-11-13','2026-11-16',2,35700,6751,21452,21452,'2026-11-17')""")

def database():
    if 'db' not in g:
        g.db = sqlite3.connect(db_path)
        g.db.row_factory = sqlite3.Row
        g.db.execute('PRAGMA foreign_keys=ON')
    return g.db

@app.teardown_appcontext
def close(_):
    if 'db' in g:
        g.db.close()

@app.before_request
def authorize():
    if not request.path.startswith('/api/'):
        return
    if request.method == 'OPTIONS':
        return '', 204
    key = import_key if request.path == '/api/import' else owner_key
    auth = request.headers.get('Authorization', '').encode()
    if not key or not compare_digest(auth, ('Bearer ' + key).encode()):
        abort(401, 'Chiave di accesso non valida.')

@app.after_request
def headers(response):
    if request.path.startswith('/api/'):
        response.headers['Cache-Control'] = 'no-store'
        if origin and request.headers.get('Origin') == origin:
            response.headers['Access-Control-Allow-Origin'] = origin
            response.headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
            response.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
            response.headers['Vary'] = 'Origin'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    return response

@app.errorhandler(400)
@app.errorhandler(401)
@app.errorhandler(404)
@app.errorhandler(409)
@app.errorhandler(415)
def error(exc):
    return jsonify(error=exc.description), exc.code

@app.errorhandler(sqlite3.IntegrityError)
def conflict(_):
    return jsonify(error='Dato duplicato o alloggio inesistente.'), 409

@app.get('/')
def index():
    return app.send_static_file('index.html')

def payload():
    data = request.get_json()
    if not isinstance(data, dict):
        abort(400, 'Dati non validi.')
    return data

def string(data, key, required=True):
    value = data.get(key)
    if value is None and not required:
        return None
    if not isinstance(value, str) or not value.strip() or len(value) > 160:
        abort(400, f'Campo {key} non valido.')
    return value.strip()

def number(data, key, minimum=0, required=True):
    value = data.get(key)
    if value is None and not required:
        return None
    if type(value) is not int or not minimum <= value <= 100_000_000:
        abort(400, f'Campo {key} non valido.')
    return value

def day(data, key, required=True):
    value = string(data, key, required)
    if value is None:
        return None
    try:
        if date.fromisoformat(value).isoformat() == value:
            return value
    except ValueError:
        pass
    abort(400, f'Data {key} non valida.')

@app.get('/api/state')
def state():
    db = database()
    queries = {
        'homes': 'SELECT * FROM homes ORDER BY name',
        'stays': 'SELECT * FROM stays ORDER BY start DESC, id DESC',
        'confirmations': "SELECT * FROM confirmations WHERE stay IS NULL AND NOT EXISTS (SELECT 1 FROM stays WHERE platform='Booking.com' AND state='confirmed' AND stays.code=confirmations.code) ORDER BY id DESC",
        'expenses': 'SELECT * FROM expenses ORDER BY day DESC, id DESC',
    }
    return jsonify(demo=demo, **{
        name: [dict(row) for row in db.execute(query)] for name, query in queries.items()
    })

@app.post('/api/homes')
def new_home():
    with database() as db:
        db.execute('INSERT INTO homes(name) VALUES(?)', (string(payload(), 'name'),))
    return '', 204

@app.post('/api/expenses')
def expense():
    data = payload()
    category = string(data, 'category')
    if category not in ('Pulizie', 'Bollette', 'Bollette Luce', 'Bollette Gas', 'Bollette Acqua',
                        'TARI', 'Internet', 'Lavanderia', 'Commissioni', 'Altro'):
        abort(400, 'Categoria non valida.')
    if category == 'Altro' and data.get('description') is not None:
        category = 'Altro · ' + string(data, 'description')
    with database() as db:
        db.execute('INSERT INTO expenses(home,day,category,amount) VALUES(?,?,?,?)',
                   (number(data,'home',1), day(data,'day'), category, number(data,'amount',1)))
    return '', 204

@app.post('/api/expenses/<int:expense_id>/remove')
def remove_expense(expense_id):
    with database() as db:
        db.execute('DELETE FROM expenses WHERE id=?', (expense_id,))
    return '', 204

@app.post('/api/stays')
def add_stay():
    data = payload()
    platform = string(data, 'platform')
    if platform not in ('Airbnb', 'Booking.com', 'Diretta'):
        abort(400, 'Canale non valido.')
    start, end = day(data, 'start'), day(data, 'end')
    if end <= start:
        abort(400, 'Il check-out deve seguire il check-in.')
    guests = number(data, 'guests', 1, False)
    if guests is not None and guests > 1000:
        abort(400, 'Numero di ospiti non valido.')
    children = number(data, 'children_under_ten', required=False) or 0
    if children > (guests or 0):
        abort(400, 'Il numero di bambini supera il totale degli ospiti.')
    amount = number(data, 'amount', required=False)
    room = amount if platform == 'Airbnb' else None
    fee = number(data, 'fee', required=False) if platform == 'Airbnb' else None
    expected = amount
    if platform == 'Airbnb':
        expected = room - fee - (room * 21 + 50) // 100 if room is not None and fee is not None else None
    with database() as db:
        db.execute("""INSERT INTO stays(home,platform,state,code,start,end,guests,room,fee,expected,children_under_ten)
                      VALUES (?,?,'confirmed',?,?,?,?,?,?,?,?)""",
                   (number(data, 'home', 1), platform, string(data, 'code', False),
                    start, end, guests, room, fee, expected, children))
    return '', 204


@app.post('/api/stays/<int:stay>/<action>')
def update(stay, action):
    data = payload()
    db = database()
    with db:
        db.execute('BEGIN IMMEDIATE')
        if action == 'remove':
            db.execute('DELETE FROM confirmations WHERE stay=?', (stay,))
            db.execute('DELETE FROM stays WHERE id=?', (stay,))
            return '', 204
        row = db.execute('SELECT * FROM stays WHERE id=?', (stay,)).fetchone()
        if row is None:
            abort(404, 'Prenotazione inesistente.')
        if action == 'guests':
            guests = number(data, 'guests', 1)
            children = number(data, 'children_under_ten', required=False)
            if children is None:
                children = row['children_under_ten']
            if guests > 1000 or children > guests:
                abort(400, 'Numero di ospiti o bambini non valido.')
            db.execute('UPDATE stays SET guests=?, children_under_ten=? WHERE id=?', (guests, children, stay))
        elif action == 'payout' and row['state'] == 'confirmed':
            db.execute('UPDATE stays SET paid=?, received=? WHERE id=?',
                       (day(data,'paid'),number(data,'received'),stay))
        elif action == 'tax' and row['platform'] in ('Booking.com', 'Diretta') and row['state'] == 'confirmed' and (row['guests'] or 0) > row['children_under_ten']:
            db.execute('UPDATE stays SET tax_paid=? WHERE id=?', (day(data,'day'),stay))
        elif action == 'match' and row['state'] == 'pending':
            notice = db.execute('SELECT * FROM confirmations WHERE id=? AND stay IS NULL',
                                (number(data,'confirmation',1),)).fetchone()
            if not notice or any(notice[k] is not None and notice[k] != row[k] for k in ('home','start','end')):
                abort(409, 'Conferma già abbinata o incompatibile con la richiesta.')
            db.execute("UPDATE stays SET state='confirmed', code=? WHERE id=?", (notice['code'],stay))
            db.execute('UPDATE confirmations SET stay=? WHERE id=?', (stay,notice['id']))
        else:
            abort(409, 'Operazione non disponibile per questa prenotazione.')
    return '', 204

@app.post('/api/import')
def import_notice():
    data = payload()
    kind = string(data, 'kind')
    if kind not in ('airbnb_confirmation','booking_request','booking_confirmation'):
        abort(400, 'Tipo di notifica non supportato.')
    source = string(data, 'source')
    db = database()
    confirmation = kind == 'booking_confirmation'
    with db:
        db.execute('BEGIN IMMEDIATE')
        inserted = db.execute('INSERT OR IGNORE INTO imports VALUES(?)', (source,))
        if not inserted.rowcount:
            return '', 204
        home = number(data, 'home',1,False)
        if home is None and not confirmation:
            homes = db.execute('SELECT id FROM homes LIMIT 2').fetchall()
            if len(homes) != 1:
                abort(400, 'Indicare l’alloggio.')
            home = homes[0]['id']
        start = day(data,'start',not confirmation)
        end = day(data,'end',not confirmation)
        if start and end and end <= start:
            abort(400, 'Il check-out deve seguire il check-in.')
        code = string(data,'code',kind != 'booking_request')
        if confirmation:
            db.execute('INSERT INTO confirmations(code,home,start,end) VALUES(?,?,?,?) ON CONFLICT(code) DO NOTHING',
                       (code,home,start,end))
        else:
            airbnb = kind == 'airbnb_confirmation'
            room = number(data,'room_cents',required=False) if airbnb else None
            fee = number(data,'fee_cents',required=False) if airbnb else None
            expected = number(data,'amount_cents',required=False)
            if airbnb:
                before_tax = room - fee if room is not None and fee is not None else expected
                expected = before_tax - (room * 21 + 50) // 100 if room is not None and before_tax is not None else None
            guests = number(data,'guests',1,False)
            if guests and guests > 1000:
                abort(400, 'Numero di ospiti non valido.')
            db.execute("""INSERT INTO stays(home,platform,state,code,start,end,guests,room,fee,expected)
                       VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(platform,code) DO NOTHING""",
                       (home,'Airbnb' if airbnb else 'Booking.com','confirmed' if airbnb else 'pending',
                        code,start,end,guests,room,fee,expected))
    return '', 204
