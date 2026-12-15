"""
Guarda cada día los precios de TCGplayer (cartas en inglés, USD) en tcgplayer.db.

No se muestra en la app: es solo para ir acumulando historial de las cartas en
inglés por si algún día se coleccionan. Los datos salen de tcgcsv.com, que publica
cada día una copia pública de los precios de TCGplayer (sin scraping). Incluye también el sellado en inglés.

- Tabla `cards`: una fila por producto (id de TCGplayer, set, número, nombre, rareza; el sellado no tiene número).
- Tabla `history`: precio de mercado y más bajo en céntimos de USD, por variante.
  Solo cartas de al menos 0,25 $. Diario los últimos N días (90 por defecto);
  más antiguo, solo el lunes de cada semana (igual que update_prices.py).
- Tabla `fx`: cambio EUR/USD del BCE de ese día, para pasar a euros cuando haga falta.

Uso:
  python3 tcgplayer.py --db tcgplayer.db [--keep-daily 90]
"""
import argparse, datetime as dt, json, re, sqlite3, sys, time, urllib.request

BASE = "https://tcgcsv.com/tcgplayer/3"   # 3 = Pokémon (en inglés)
PAUSE = 0.2
ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
PAGE = 250
MIN_USD = 0.25
UA = "9Bolsillos-precios/1.0"

SCHEMA = """
CREATE TABLE IF NOT EXISTS cards(
  id TEXT PRIMARY KEY, set_id TEXT, set_name TEXT, number TEXT, name TEXT, rarity TEXT) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS history(
  id TEXT, day INTEGER, variant TEXT, market_c INTEGER, low_c INTEGER,
  PRIMARY KEY(id, day, variant)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fx(day INTEGER PRIMARY KEY, usd_per_eur REAL);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
"""


def get(url, headers=None, tries=5):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:
            if i == tries - 1:
                raise
            wait = 10 * (i + 1)
            print(f"  fallo ({e}), reintento en {wait} s", flush=True)
            time.sleep(wait)


def cents(v):
    return int(round(v * 100)) if isinstance(v, (int, float)) and v >= MIN_USD else None


def fetch_all():
    """Grupo (set) por grupo desde tcgcsv.com. Si un grupo falla, se salta y sigue;
    solo se da por mala la descarga si falla más de un 10 % de los grupos."""
    groups = json.loads(get(f"{BASE}/groups"))["results"]
    cards, failed = [], []
    for i, g in enumerate(groups, 1):
        gid = g["groupId"]
        try:
            prods = json.loads(get(f"{BASE}/{gid}/products", tries=3))["results"]
            prices = json.loads(get(f"{BASE}/{gid}/prices", tries=3))["results"]
        except Exception as e:
            failed.append(str(gid))
            print(f"  grupo {gid} saltado ({e})", flush=True)
            continue
        byp = {}
        for p in prices:
            byp.setdefault(p["productId"], {})[p.get("subTypeName") or "Normal"] = {"market": p.get("marketPrice"), "low": p.get("lowPrice")}
        for pr in prods:
            ext = {x.get("name"): x.get("value") for x in pr.get("extendedData") or []}
            cards.append({"id": str(pr["productId"]), "name": pr.get("name"), "number": ext.get("Number"), "rarity": ext.get("Rarity"),
                          "set": {"id": str(gid), "name": g.get("name")}, "tcgplayer": {"prices": byp.get(pr["productId"], {})}})
        if i % 25 == 0:
            print(f"  {i}/{len(groups)} sets, {len(cards)} productos", flush=True)
        time.sleep(PAUSE)
    print(f"  total: {len(cards)} productos de {len(groups)} sets; saltados: {', '.join(failed) or 'ninguno'}")
    if not cards or len(failed) > 0.1 * len(groups):
        raise RuntimeError(f"descarga incompleta ({len(failed)} de {len(groups)} sets fallaron)")
    return cards


def fetch_fx():
    xml = get(ECB).decode("utf-8", "replace")
    m = re.search(r"currency=['\"]USD['\"]\s+rate=['\"]([0-9.]+)", xml)
    return float(m.group(1)) if m else None


def run(db_path, keep_daily):
    db = sqlite3.connect(db_path)
    db.executescript(SCHEMA)
    today = dt.datetime.utcnow().date()
    day = int(today.strftime("%Y%m%d"))

    cards = fetch_all()
    meta, hist = [], []
    for c in cards:
        s = c.get("set") or {}
        meta.append((c["id"], s.get("id"), s.get("name"), c.get("number"), c.get("name"), c.get("rarity")))
        for variant, p in ((c.get("tcgplayer") or {}).get("prices") or {}).items():
            m, lo = cents(p.get("market")), cents(p.get("low"))
            if m is not None or lo is not None:
                hist.append((c["id"], day, variant, m, lo))
    db.executemany("INSERT OR REPLACE INTO cards VALUES (?,?,?,?,?,?)", meta)
    db.execute("DELETE FROM history WHERE day = ?", (day,))
    db.executemany("INSERT INTO history VALUES (?,?,?,?,?)", hist)

    try:
        rate = fetch_fx()
        if rate:
            db.execute("INSERT OR REPLACE INTO fx VALUES (?,?)", (day, rate))
    except Exception as e:
        print(f"  aviso: no se pudo leer el cambio del BCE ({e})")

    cutoff = int((today - dt.timedelta(days=keep_daily)).strftime("%Y%m%d"))
    old = [r[0] for r in db.execute("SELECT DISTINCT day FROM history WHERE day < ?", (cutoff,))]
    drop = [x for x in old if dt.datetime.strptime(str(x), "%Y%m%d").weekday() != 0]
    db.executemany("DELETE FROM history WHERE day = ?", [(x,) for x in drop])
    db.execute("INSERT OR REPLACE INTO meta VALUES ('last_day', ?)", (str(day),))
    db.commit()
    db.execute("VACUUM")
    days = db.execute("SELECT COUNT(DISTINCT day) FROM history").fetchone()[0]
    return (f"OK: {len(cards)} productos, {len(hist)} precios guardados del {today}. "
            f"Días en el historial: {days}." + (f" Compactados {len(drop)} días antiguos." if drop else ""))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default="tcgplayer.db")
    ap.add_argument("--keep-daily", type=int, default=90)
    a = ap.parse_args()
    try:
        print(run(a.db, a.keep_daily))
    except Exception as e:
        sys.exit(f"ERROR: no se pudieron guardar los precios de TCGplayer ({e})")
