"""Datos del widget de la pantalla de inicio: un JSON pequeño por usuario en _site/w/<token secreto>.json.

Solo el valor total, el cambio de hoy y la serie del último mes; nada de las cartas.
Solo para quien ha activado el widget en la app (colección: widgetToken).
"""
import argparse, json, os, re, sqlite3, sys
from datetime import datetime
from zoneinfo import ZoneInfo


def eur(v):
    return f'{v:,.2f} €'.replace(',', 'X').replace('.', ',').replace('X', '.')


REAL_DAYS = 45   # igual que la app: un precio real se usa durante 45 días


def precio_actual(db, cm, rev):
    """Precio de hoy como en la app (modo tendencia): tendencia, si no media de 30 días, si no la oferta más baja."""
    r = db.execute('SELECT trend, avg30, low, trend_holo, avg30_holo, low_holo FROM prices WHERE cm_product_id=? ORDER BY date DESC LIMIT 1', (cm,)).fetchone()
    if not r:
        return None
    vals = r[3:6] if rev else r[0:3]
    return next((v for v in vals if v is not None), None)


def precio_real(d, cm, rev, hoy):
    """Oferta más baja que el usuario guardó a mano en la app (si no tiene más de 45 días)."""
    x = (d.get('real') or {}).get(f'{cm}|r' if rev else str(cm))
    if not x or not isinstance(x.get('p'), (int, float)) or x['p'] <= 0:
        return None
    try:
        edad = (hoy - datetime.strptime(x.get('d', ''), '%Y-%m-%d').date()).days
    except ValueError:
        return None
    return x['p'] if edad <= REAL_DAYS else None


def valor_como_la_app(d, db, manual):
    """Valor total con la misma lógica que la pantalla principal de 9B: precios reales, graduadas con su valor, tendencia para el resto."""
    hoy = datetime.now(ZoneInfo('Europe/Madrid')).date()
    tot = 0.0
    for cid, e in (d.get('cards') or {}).items():
        cm, rev = e.get('cm'), 'rev' in (e.get('variant') or '').lower()
        p = None
        if cm:
            p = precio_real(d, f'{cm}@{cid}', rev, hoy)   # producto compartido por varias cartas: precio guardado por carta
            if p is None:
                p = precio_real(d, cm, rev, hoy)
            if p is None:
                p = precio_actual(db, cm, rev)
        if p is None:
            p = manual.get(cid)
        copias = e.get('copies') or [{} for _ in range(e.get('qty') or 1)]
        for c in copias:
            if c.get('grader') and isinstance(c.get('gval'), (int, float)):
                tot += c['gval']
            elif p is not None:
                tot += p
    for cm, e in (d.get('sealed') or {}).items():
        p = precio_real(d, int(cm), False, hoy)
        if p is None:
            p = precio_actual(db, int(cm), False)
        if p is not None:
            tot += p * (e.get('qty') or 1)
    for cm, e in (d.get('extra') or {}).items():
        qn = (e or {}).get('qty') or 1
        p = None
        if int(cm) > 0:
            p = precio_real(d, int(cm), False, hoy)
            if p is None:
                p = precio_actual(db, int(cm), False)
        if p is None:
            p = manual.get('x:' + str(cm))
        if p is not None:
            tot += p * qn
    return round(tot, 2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', required=True)
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    if not (os.environ.get('SUPABASE_URL') and os.environ.get('SUPABASE_SECRET_KEY')):
        print('Widget: faltan los secretos de Supabase; nada que hacer.'); return
    from notify import api
    cols = api('GET', 'collections?select=user_id,data&data->>widgetToken=not.is.null') or []
    db = sqlite3.connect(a.db)
    days = [r[0] for r in db.execute('SELECT DISTINCT day FROM history ORDER BY day')][-31:]
    os.makedirs(os.path.join(a.out, 'w'), exist_ok=True)
    n = 0
    for c in cols:
        d = c.get('data') or {}
        tok = d.get('widgetToken')
        if not tok or not re.fullmatch(r'[0-9a-f]{32}', tok):
            continue
        manual = {k: v for k, v in (d.get('manual') or {}).items() if isinstance(v, (int, float)) and v > 0}
        items = []   # (cm, reverse, unidades, precio a mano si Cardmarket no da precio)
        fijo = 0.0   # cartas sin producto de Cardmarket pero con precio puesto a mano
        for cid, e in (d.get('cards') or {}).items():
            qn = len(e.get('copies') or []) or e.get('qty') or 1
            if e.get('cm'):
                items.append((e['cm'], 'rev' in (e.get('variant') or '').lower(), qn, manual.get(cid)))
            elif cid in manual:
                fijo += manual[cid] * qn
        for cm, e in (d.get('sealed') or {}).items():
            items.append((int(cm), False, e.get('qty') or 1, None))
        for cm, e in (d.get('extra') or {}).items():
            qn = (e or {}).get('qty') or 1
            if int(cm) > 0:
                items.append((int(cm), False, qn, manual.get('x:' + str(cm))))
            elif 'x:' + str(cm) in manual:
                fijo += manual['x:' + str(cm)] * qn
        serie = []
        for day in days:
            tot = fijo
            for cm, rev, qn, man in items:
                r = db.execute('SELECT trend_c, trend_holo_c FROM history WHERE cm_product_id=? AND day=?', (cm, day)).fetchone()
                v = (r[1] if rev and r[1] is not None else r[0]) if r else None
                if v is not None:
                    tot += v / 100 * qn
                elif man:
                    tot += man * qn
            serie.append(round(tot, 2))
        if not serie:
            continue
        # La gráfica sale de la tendencia diaria; se desplaza para que termine en el mismo valor que enseña la app
        try:
            actual = valor_como_la_app(d, db, manual)
            dif = actual - serie[-1]
            serie = [round(v + dif, 2) for v in serie]
        except Exception as e:   # si algo falla, se queda la tendencia
            print('Widget: valor como la app no disponible', type(e).__name__, str(e)[:200])
        hoy, ayer = serie[-1], (serie[-2] if len(serie) > 1 else serie[-1])
        ult = datetime.strptime(str(days[-1]), '%Y%m%d')
        out = {'valor': hoy, 'valor_txt': eur(hoy), 'cambio': round(hoy - ayer, 2), 'cambio_txt': eur(abs(hoy - ayer)),
               'serie': serie, 'fecha_txt': 'Precios del ' + ult.strftime('%d/%m'), 'generado': datetime.now(ZoneInfo('Europe/Madrid')).isoformat(timespec='minutes')}
        json.dump(out, open(os.path.join(a.out, 'w', tok + '.json'), 'w'), ensure_ascii=False)
        n += 1
    print(f'Widget: datos para {n} usuario(s)')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:   # el widget nunca debe romper la publicación
        print('Widget: fallo', type(e).__name__, str(e)[:300]); sys.exit(0)
