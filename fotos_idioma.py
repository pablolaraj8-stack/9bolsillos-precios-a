"""Fotos en español de las cartas españolas cuya foto española no está en TCGdex.

TCGdex guarda una foto por idioma. Cuando falta la española, la app enseñaba la inglesa.
CollectHolo y pokemontcg.io no sirven aquí: para los sets internacionales sus fotos son siempre inglesas.
Fuentes, por orden:
  1. datos/fotos_es.json: enlaces revisados a mano (sets antiguos, de WikiDex, comprobado que el texto es español)
  2. pokemon.com en español (la base de cartas oficial, desde Diamante & Perla)
Salida: {"_v": n, "es": {card_id: url}, "no": {card_id: "AAAA-MM-DD"}}. "no" = sin foto española conocida.
Si TCGdex no responde para un set, se conserva lo de ayer (--prev).
"""
import argparse, concurrent.futures as cf, json, os, re, sqlite3, time, urllib.parse, urllib.request

VERSION = 1
UA = {"User-Agent": "9Bolsillos/1.0 (uso personal; https://github.com/pablolaraj8-stack/9bolsillos-precios-a)"}
PK = "https://assets.pokemon.com/static-assets/content-assets/cms2-es-es/img/cards/web/{c}/{c}_ES_{n}.png"
AQUI = os.path.dirname(os.path.abspath(__file__))
# Códigos que no salen de la regla general (los primeros se prueban antes)
CODIGOS = {"sv10.5b": ["ZSV10PT5"], "sv10.5w": ["RSV10PT5"], "swsh10.5": ["PGO"], "swsh9tg": ["SWSH9"], "swsh10tg": ["SWSH10"],
           "swsh4.5sv": ["SWSH45"], "cel25cc": ["CEL25C"], "sm3.5": ["SM35"], "sm7.5": ["SM75"]}


def codigos(sid, abbr):
    out = list(CODIGOS.get(sid, []))
    m = re.match(r"([a-z]+)(\d+)(?:\.(\d))?([a-z]*)$", sid)
    if m:
        p, n, h, s = m.groups(); p, s = p.upper(), s.upper()
        for x in dict.fromkeys([n, str(int(n)), str(int(n)).zfill(2)]):
            out += [f"{p}{x}PT{h}{s}", f"{p}{x}{h}{s}"] if h else [p + x + s]
    out.append(sid.upper())
    if abbr:
        out.append(abbr.replace(":", ""))
    return list(dict.fromkeys(out))


def numeros(local):
    """'001' → 1; 'GG45' y 'SWSH152' tal cual."""
    return list(dict.fromkeys([local.lstrip("0") or local, local]))


def existe(url):
    for i in range(3):
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers=UA, method="HEAD"), timeout=30)
            return "image" in (r.headers.get("content-type") or "") and int(r.headers.get("content-length") or 9999) > 3000
        except Exception as e:
            if getattr(e, "code", 0) in (403, 404):
                return False
            time.sleep(2 * (i + 1))
    return None   # no se sabe: la fuente no responde


def tcgdex(sid):
    """Números de carta con foto española en TCGdex; None si no responde. Set inexistente en español = ninguna."""
    for i in range(3):
        try:
            d = json.load(urllib.request.urlopen(urllib.request.Request(f"https://api.tcgdex.net/v2/es/sets/{urllib.parse.quote(sid)}", headers=UA), timeout=40))
            return {c["localId"] for c in d.get("cards", []) if c.get("image")}
        except Exception as e:
            if getattr(e, "code", 0) == 404:
                return set()
            time.sleep(3 * (i + 1))
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True); ap.add_argument("--prev", default=""); ap.add_argument("--out", required=True)
    a = ap.parse_args()
    prev = {}
    try:
        prev = json.load(open(a.prev, encoding="utf-8")) if a.prev else {}
        if prev.get("_v") != VERSION: prev = {}
    except Exception:
        prev = {}
    pes, pno = prev.get("es", {}), prev.get("no", {})
    try:
        fijas = json.load(open(os.path.join(AQUI, "datos", "fotos_es.json"), encoding="utf-8"))["fotos"]
    except Exception as e:
        print("datos/fotos_es.json:", e); fijas = {}
    con = sqlite3.connect(a.db)
    sets = con.execute("SELECT set_id, abbr, release_date FROM sets WHERE region='int' AND lang='es'").fetchall()
    cartas = {s[0]: con.execute("SELECT card_id, local_id, name_en FROM cards WHERE set_id=?", (s[0],)).fetchall() for s in sets}
    hoy = time.strftime("%Y-%m-%d"); dia = int(time.time() // 86400)
    nuevo = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 400 * 86400))
    with cf.ThreadPoolExecutor(6) as ex:
        con_foto = dict(zip([s[0] for s in sets], ex.map(tcgdex, [s[0] for s in sets])))
    es, no, falta = {}, {}, 0
    for sid, abbr, rd in sets:
        if con_foto[sid] is None:
            for cid, _, _ in cartas[sid]:
                if cid in pes: es[cid] = pes[cid]
                elif cid in pno: no[cid] = pno[cid]
            continue
        pend = []
        for i, (cid, local, _) in enumerate(cartas[sid]):
            if local in con_foto[sid]: continue
            falta += 1
            if cid in fijas: es[cid] = fijas[cid]
            elif cid in pes: es[cid] = pes[cid]
            # Lo que ayer no existía se vuelve a mirar a diario en lo reciente y las promos, y cada 30 días en lo antiguo
            elif cid in pno and (rd or "") < nuevo and not sid.endswith("p") and (i + dia) % 30: no[cid] = pno[cid]
            else: pend.append((cid, local))
        if not pend: continue
        cods, muestra = codigos(sid, abbr), [pend[0], pend[len(pend) // 2], pend[-1]]
        bueno = next((c for c in cods for _, l in dict.fromkeys(muestra) for n in numeros(l) if existe(PK.format(c=c, n=n))), None)
        def una(x):
            for n in numeros(x[1]) if bueno else []:
                u = PK.format(c=bueno, n=n); r = existe(u)
                if r: return x[0], u
            return x[0], None
        with cf.ThreadPoolExecutor(6) as ex:
            for cid, u in ex.map(una, pend):
                if u: es[cid] = u
                else: no[cid] = pno.get(cid, hoy)
        print(f"  {sid:>12} → pokemon.com {bueno or '—'}: {sum(1 for c, _ in pend if c in es)}/{len(pend)}")
    json.dump({"_v": VERSION, "es": es, "no": no}, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"Sin foto española en TCGdex: {falta}. Encontradas en otras fuentes: {len(es)}. Sin foto española: {len(no)}")


if __name__ == "__main__":
    main()
