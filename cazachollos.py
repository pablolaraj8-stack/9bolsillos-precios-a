"""Cazachollos: busca en eBay las cartas de la lista de deseos y avisa al móvil de los anuncios baratos.

Lo ejecuta .github/workflows/cazachollos.yml cada pocas horas. Usa la API oficial de eBay (Browse), no scraping.
Secretos de GitHub: los de los avisos (SUPABASE_URL, SUPABASE_SECRET_KEY, VAPID_PRIVATE_KEY) y
  EBAY_CLIENT_ID, EBAY_CLIENT_SECRET   claves de producción de developer.ebay.com

Un anuncio es chollo si, con envío, cuesta al menos un 15 % (cazaPct) y 2 € menos que la tendencia de Cardmarket,
o si entra en el precio objetivo. Se descartan proxies, lotes, gradeadas, dañadas, otros idiomas, vendedores con
malas valoraciones y precios tan bajos que no son creíbles. Cada anuncio se avisa una sola vez.

El repositorio es público: aquí no se imprime nunca qué cartas hay en la lista.
"""
import argparse, base64, json, os, re, sqlite3, sys, unicodedata, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

PCT, MIN_SAVE, MIN_REF, SUSPECT = 15, 2.0, 3.0, 0.35
SHIP_UNKNOWN = 5.0          # si el anuncio no dice el envío, se supone este
AUCTION_HOURS = 4           # las subastas solo cuentan cuando están a punto de acabar
MAX_CARDS, MAX_CALLS, MAX_PUSH = 150, 550, 5   # 6 pasadas al día: por debajo de las 5.000 llamadas diarias de eBay
EU = set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split())
BAD = re.compile(r'\b(proxy|proxies|custom|orica|replica|fake|falsa|lote|lot|lotto|playset|bundle|pack|sobres?|booster|jumbo|oversized?|gigante|metal|metalica|digital|tcg live|ptcgo|'
                 r'code card|codigo|elige|elegir|escoge|choose|pick|a scelta|au choix|auswahl|psa|bgs|cgc|pca|graded|gradeada|slab|sticker|pegatina|coin|moneda|'
                 r'damaged|danada|dano|poor|jugada|played|heavily|hp|creased|doblada|fan ?art|extended|funda|sleeve|toploader|marco)\b')
LANGS = {'ES': r'esp|espanol|espanola|spanish|castellano', 'EN': r'eng|english|ingles|inglesa|inglese|anglais|englisch',
         'JP': r'jap|jpn|japan|japanese|japones|japonesa|giapponese|japonais|japanisch', 'IT': r'ita|italian|italiano|italiana',
         'FR': r'fra|french|francais|francaise|frances|francesa', 'DE': r'deu|german|deutsch|aleman|alemana', 'PT': r'portugues|portuguesa|portuguese',
         'KO': r'kor|korean|coreano|coreana', 'ZH': r'chinese|chino|china|chn|simplified|traditional'}


def norm(t):
    t = unicodedata.normalize('NFKD', (t or '').lower()).encode('ascii', 'ignore').decode()
    return re.sub(r'\s+', ' ', re.sub(r"[^a-z0-9/ ]", ' ', t.replace("'", ''))).strip()


def lang_of(title):
    t = norm(title)
    return {k for k, r in LANGS.items() if re.search(rf'\b({r})\b', t)}


def core(name):
    """Palabras que tienen que salir en el título (sin ex, V, GX… que cada vendedor escribe a su manera)."""
    return [w for w in norm(re.sub(r"[’`]", "'", name or '')).split() if w not in ('ex', 'v', 'vmax', 'vstar', 'gx', 'break', 'y', 'de', 'la', 'el', 'the', 'of')]


def card_info(db, card_id, en):
    r = db.execute("""SELECT c.name_es, c.name_en, c.local_id, s.card_count, s.region, COALESCE(s.name_es, s.name_en, ''), s.lang
                      FROM cards c JOIN sets s USING(set_id) WHERE c.card_id = ?""", (card_id,)).fetchone()
    if not r or not r[1]:
        return None
    es, eng, loc, count, region, sname, lang = r
    num = re.fullmatch(r'0*(\d+)', loc or '')
    promo = 'promo' in norm(sname)
    if not num or not (count or promo):
        return None                       # sin número impreso claro no se puede reconocer bien en un anuncio
    return {'es': es or eng, 'en': eng, 'n': int(num.group(1)), 'loc': loc, 'count': None if promo else count,
            'lang': 'JP' if region == 'asia' else 'EN' if en or lang == 'en' else 'ES'}


SPECIAL = {'1st-edition': r'1st|1a|1era|primera|first', 'shadowless': 'shadowless', 'unlimited': '', 'masterball': r'master ?ball|masterball',
           'pokeball': r'poke ?ball|pokeball', 'staff': 'staff', 'set-logo': r'logo|sello|stamp|stamped|promo|prerelease|presentacion', 'pre-release': r'pre ?release|presentacion'}


def special(db, card_id, cm, variant):
    """Lo que el título tiene que decir si el deseo es una versión especial (sello, 1ª edición, Master Ball…):
    si no, una copia normal parecería un chollo."""
    r = db.execute('SELECT subtype, stamp, foil FROM card_variants WHERE card_id=? AND cm_product_id=? AND COALESCE(variant, "")=?'.replace('""', "''"),
                   (card_id, cm, variant or '')).fetchall()
    if not r or any(not any(x) for x in r):
        return []                         # ese precio es también el de la carta normal
    if not db.execute('SELECT 1 FROM card_variants WHERE card_id=? AND cm_product_id<>? AND subtype IS NULL AND stamp IS NULL AND foil IS NULL', (card_id, cm)).fetchone():
        return []                         # la carta solo existe así (doradas, arcoíris…)
    return [SPECIAL.get(w, re.escape(norm(w.replace('-', ' ')))) for x in r[0] if x for w in x.split(',')]


def queries(c):
    names = [c['en']] if norm(c['es']) == norm(c['en']) or c['lang'] == 'JP' else [c['es'], c['en']] if c['lang'] == 'ES' else [c['en']]
    if c['count'] is None:
        nums = [f"{c['loc']} promo"]
    else:
        nums = list(dict.fromkeys([f"{c['n']}/{c['count']}", f"{c['n']:03d}/{c['count']:03d}"]))
    return [f"{' '.join(core(n))} {x}" for n in dict.fromkeys(names) for x in nums]


def title_ok(title, c, variant):
    t = norm(title)
    if BAD.search(t):
        return False
    if c['count'] is None:
        if not (re.search(rf"(?<!\d)0*{c['n']}(?![\d/])", t) and re.search(r'\bpromo|\bsvp|\bswsh|\bmep|\bsmp?\d|\bxyp?\d|\bbwp?\d', t)):
            return False
    elif not re.search(rf"(?<!\d)0*{c['n']} ?/ ?0*{c['count']}(?!\d)", t):
        return False
    words = set(t.replace('/', ' ').split())
    if not any(core(n) and all(w in words for w in core(n)) for n in (c['es'], c['en'])):
        return False
    if ('reverse' in words or 'rev' in words) != (variant == 'reverse'):
        return False
    if not all(re.search(rf'\b({x})\b', t) for x in c.get('must') or [] if x):
        return False
    ls = lang_of(title)
    return not ls or c['lang'] in ls


def judge(it, c, variant, ref, target, pct, now):
    """Devuelve el chollo (dict) o None."""
    if not title_ok(it.get('title', ''), c, variant):
        return None
    if (it.get('itemLocation') or {}).get('country') not in EU:
        return None                       # fuera de la UE hay aduana
    s = it.get('seller') or {}
    try:
        if float(s.get('feedbackPercentage') or 0) < 97 or int(s.get('feedbackScore') or 0) < 10:
            return None
    except ValueError:
        return None
    opts = it.get('buyingOptions') or []
    auction = 'AUCTION' in opts and 'FIXED_PRICE' not in opts
    p = (it.get('currentBidPrice') if auction else None) or it.get('price') or {}
    if p.get('currency') != 'EUR':
        return None
    end = None
    if auction:
        try:
            end = datetime.fromisoformat(it['itemEndDate'].replace('Z', '+00:00'))
        except Exception:
            return None
        if not now < end <= now + timedelta(hours=AUCTION_HOURS):
            return None
    costs = [float(o['shippingCost']['value']) for o in it.get('shippingOptions') or []
             if (o.get('shippingCost') or {}).get('currency') == 'EUR']
    known = bool(costs)
    price = float(p['value'])
    tot = round(price + (min(costs) if known else SHIP_UNKNOWN), 2)
    if not auction and ref and price < ref * SUSPECT:
        return None                       # demasiado barato para ser verdad
    cheap = ref and ref >= MIN_REF and tot <= ref * (1 - pct / 100) and ref - tot >= MIN_SAVE
    hit = target and tot <= target
    if not (cheap or hit):
        return None
    return {'id': it['itemId'], 'url': it.get('itemWebUrl'), 'tot': tot, 'known': known, 'end': end, 'ref': ref,
            'off': 1 - tot / ref if ref else 0, 'lang_ok': c['lang'] in lang_of(it['title']), 'lang': c['lang']}


class Ebay:
    def __init__(self):
        cid, sec = os.environ['EBAY_CLIENT_ID'].strip(), os.environ['EBAY_CLIENT_SECRET'].strip()
        r = urllib.request.Request('https://api.ebay.com/identity/v1/oauth2/token', method='POST',
                                   data=urllib.parse.urlencode({'grant_type': 'client_credentials', 'scope': 'https://api.ebay.com/oauth/api_scope'}).encode(),
                                   headers={'Content-Type': 'application/x-www-form-urlencoded',
                                            'Authorization': 'Basic ' + base64.b64encode(f'{cid}:{sec}'.encode()).decode()})
        self.token = json.load(urllib.request.urlopen(r, timeout=30))['access_token']
        self.calls = 0

    def search(self, text):
        self.calls += 1
        u = 'https://api.ebay.com/buy/browse/v1/item_summary/search?' + urllib.parse.urlencode(
            {'q': text, 'limit': 50, 'filter': 'buyingOptions:{FIXED_PRICE|AUCTION},deliveryCountry:ES'})
        r = urllib.request.Request(u, headers={'Authorization': 'Bearer ' + self.token, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_ES',
                                               'X-EBAY-C-ENDUSERCTX': 'contextualLocation=' + urllib.parse.quote('country=ES,zip=28001')})
        return json.load(urllib.request.urlopen(r, timeout=30)).get('itemSummaries') or []


def hunt(db, col, ebay, logs, price_of, now):
    """Chollos nuevos para un usuario, del mayor descuento al menor."""
    uid, out, seen, fails = col['user_id'], [], set(), 0
    en, pct = col.get('cardLang') or {}, float(col.get('cazaPct') or PCT)
    wants = [a for a in (col.get('alerts') or {}).values() if a and not a.get('bulk') and a.get('card') and a.get('cm')]
    # si no caben todas en una pasada, se van turnando
    if len(wants) > MAX_CARDS:
        k = (int(now.timestamp()) // 10800 * MAX_CARDS) % len(wants)
        wants = (wants[k:] + wants[:k])[:MAX_CARDS]
    for a in wants:
        c = card_info(db, a['card'], en.get(a['card']) == 'EN')
        if not c:
            continue
        c['must'] = special(db, a['card'], a['cm'], a.get('variant'))
        ref = price_of(db, a['cm'], a.get('variant'))[0]
        if not a.get('target') and (not ref or ref < MIN_REF):
            continue
        for text in queries(c):
            if ebay.calls >= MAX_CALLS:
                break
            try:
                items = ebay.search(text)
            except urllib.error.HTTPError as e:
                fails += 1
                if e.code in (401, 403, 429) or fails > 5:
                    print('eBay: se para la búsqueda, error', e.code)
                    ebay.calls = MAX_CALLS
                continue
            except Exception as e:
                fails += 1
                print('eBay: fallo', type(e).__name__)
                continue
            for it in items:
                if it.get('itemId') in seen:
                    continue
                seen.add(it.get('itemId'))
                h = judge(it, c, a.get('variant'), ref, a.get('target'), pct, now)
                if not h:
                    continue
                last = logs.get((uid, 'eb:' + h['id']))
                if last is not None and h['tot'] > last * 0.95:
                    continue
                out.append(dict(h, name=f"{c['en'] if c['lang'] == 'EN' else c['es']} {c['loc']}" + (f"/{c['count']}" if c['count'] else '')))
    return sorted(out, key=lambda h: -h['off'])


def body_of(h, eur):
    from zoneinfo import ZoneInfo
    b = f"{eur(h['tot'])} {'con envío' if h['known'] else 'con envío estimado'}"
    if h['ref']:
        b += f" · en Cardmarket {eur(h['ref'])}" + (f" (−{round(h['off'] * 100)} %)" if h['off'] > 0 else '')
    if h['end']:
        b += f"\nSubasta: acaba a las {h['end'].astimezone(ZoneInfo('Europe/Madrid')).strftime('%H:%M')}"
    if not h['lang_ok']:
        b += '\nEl título no dice el idioma: mira las fotos'
    return b


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', default='9bolsillos.db')
    a = ap.parse_args()
    a.dry = False
    for k in ('SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'VAPID_PRIVATE_KEY', 'EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET'):
        if not (os.environ.get(k) or '').strip():
            print(f'Cazachollos: falta el secreto {k}; no se busca nada.')
            return
    from pywebpush import webpush, WebPushException
    from notify import api, price_of, eur
    from notify_extra import Push
    db = sqlite3.connect(a.db)
    subs = api('GET', 'push_subs?select=endpoint,user_id,sub') or []
    users = sorted({s['user_id'] for s in subs})
    if not users:
        print('Cazachollos: nadie ha activado los avisos.')
        return
    cols = api('GET', 'collections?select=user_id,alerts:data->alerts,cardLang:data->cardLang,cazaPct:data->cazaPct,cazaOff:data->cazaOff&user_id=in.(' + ','.join(users) + ')') or []
    logs = {(l['user_id'], l['alert_key']): l.get('last_price') for l in api('GET', 'push_log?select=user_id,alert_key,last_price&alert_key=like.eb:*') or []}
    P = Push(a, subs, webpush, WebPushException, {'sub': os.environ.get('VAPID_SUBJECT') or 'mailto:avisos@9bolsillos.app'}, api)
    now, ebay, found = datetime.now(timezone.utc), Ebay(), 0
    for col in cols:
        if col.get('cazaOff'):
            continue
        hits = hunt(db, col, ebay, logs, price_of, now)
        found += len(hits)
        for h in hits[:MAX_PUSH]:         # un aviso por anuncio: al tocarlo se abre directamente
            if P.send(col['user_id'], '🔥 ' + h['name'], body_of(h, eur), h['url'], '9b-eb-' + h['id']):
                P.log(col['user_id'], [('eb:' + h['id'], h['tot'])], now.isoformat())
    print(f'Cazachollos: {ebay.calls} búsquedas, {found} chollos nuevos, {P.sent} avisos.')


if __name__ == '__main__':
    try:
        main()
    except urllib.error.HTTPError as e:
        print('Cazachollos: error', e.code, 'en', urllib.parse.urlsplit(e.url).netloc)
        sys.exit(1)
