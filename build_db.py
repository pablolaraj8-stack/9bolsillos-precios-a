"""
Construye la base de datos de 9Bolsillos (SQLite) cruzando:
  - TCGdex (cards-database, licencia MIT): sets, cartas, números, rarezas, nombres ES/EN/JA
  - Cardmarket: catálogo de singles, catálogo de sellado y guía de precios (descarga diaria)

Uso:
  python3 build_db.py --tcgdex RUTA_cards-database \
      --singles products_singles_6.json --sealed products_nonsingles_6.json \
      --prices price_guide_6.json --out 9bolsillos.db
"""
import unicodedata
import argparse, json, os, re, sqlite3, sys

IMG = "https://assets.tcgdex.net/{lang}/{serie}/{set}/{local}"  # + "/high.webp" o "/low.webp"


def lang_block(txt, key):
    m = re.search(r"\n\t" + key + r":\s*\{(.*?)\n\t\}", txt, re.S)
    if not m:
        return {}
    # La comilla de cierre es la misma que abre: así «Team Magma's Camerupt» no se queda en «Team Magma»
    return {k: re.sub(r"\\(['\"])", r"\1", v) for k, _, v in
            re.findall(r"['\"]?([a-z]{2}(?:-[a-z]{2})?)['\"]?\s*:\s*(['\"])((?:(?!\2)[^\\]|\\.)*)\2", m.group(1))}


def first(rx, txt):
    m = re.search(rx, txt)
    return m.group(1) if m else None


def parse_variants(txt, set_id=None):
    """Devuelve [(cardmarket_id, tipo, subtipo, sello, foil, idiomas)] de un archivo de carta."""
    top = re.search(r"\n\tthirdParty:\s*\{([^}]*)\}", txt, re.S)
    cm_top = first(r"cardmarket:\s*(\d+)", top.group(1)) if top else None
    items = []
    m = re.search(r"\n\tvariants:\s*\[(.*?)\n\t\]", txt, re.S)
    for item in re.findall(r"\{(.*?)\n\t\t\}", m.group(1), re.S) if m else []:
        stamp = re.findall(r"['\"]([^'\"]+)['\"]", first(r"stamp:\s*\[([^\]]*)\]", item) or "")
        if first(r"size:\s*['\"]([^'\"]+)", item) == "jumbo":   # tamaño gigante: no es la carta normal
            stamp.append("jumbo")
        langs = re.findall(r"['\"]([^'\"]+)['\"]", first(r"languages:\s*\[([^\]]*)\]", item) or "")
        items.append([first(r"cardmarket:\s*(\d+)", item), first(r"type:\s*['\"]([^'\"]+)", item),
                      first(r"subtype:\s*['\"]([^'\"]+)", item), ",".join(stamp) or None,
                      first(r"foil:\s*['\"]([^'\"]+)", item), ",".join(langs) or None])
    # De EX Team Rocket Returns a EX Power Keepers la reverse lleva el logo del set impreso: es la reverse de siempre, no un sello promocional
    if re.fullmatch(r"ex(7|8|9|1[0-6])", set_id or "") and not any(v[1] == "reverse" and not v[3] for v in items):
        for v in items:
            if v[3] == "set-logo":
                v[1], v[3] = "reverse", None
                break
    # Una versión sin id propio está en el mismo producto de Cardmarket que la carta (normal y reverse comparten página)
    plain = [v for v in items if v[0] and not v[2] and not v[3] and not v[4]]
    shared = cm_top or (sorted(plain, key=lambda v: v[1] == "reverse")[0][0] if plain else None)
    out = []
    for v in items:
        if not v[0] and shared and not v[2] and not v[3] and not v[4]:
            v[0] = shared
        if v[0]:
            out.append((int(v[0]), *v[1:]))
    if cm_top and int(cm_top) not in [v[0] for v in out]:
        out.append((int(cm_top), None, None, None, None, None))
    out.sort(key=lambda v: (bool(v[3] or v[2] or v[4]), v[1] == "reverse"))   # primero la versión básica
    return out


def fill_versions(cards):
    """Cartas para las que TCGdex no dice en qué versiones salieron (sobre todo XY y Sol y Luna): se completan con datos/versiones.json,
    sacado de las versiones que vende TCGplayer y de la rareza oficial de cada carta."""
    d = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "datos", "versiones.json"), encoding="utf-8"))
    kinds, n = {"n": "normal", "h": "holo", "r": "reverse"}, 0
    for c in cards:
        k = d.get(c["set_id"], {}).get(c["local"])
        if not k:
            continue
        have = {v[1] for v in c["variants"] if v[1] and not v[3]}
        gen = next((v for v in c["variants"] if not v[1]), None)
        if gen:   # entrada genérica (sin tipo): se cambia por sus versiones reales
            c["variants"] = [(gen[0], kinds[x], *gen[2:]) for x in k if kinds[x] not in have] + [v for v in c["variants"] if v[1]]
            n += 1
    print(f"Versiones (normal / holo / reverse) completadas en {n} cartas")


def load_tcgdex(root):
    sets, cards = [], []
    for region, folder in (("int", "data"), ("asia", "data-asia")):
        base = os.path.join(root, folder)
        for serie in sorted(os.listdir(base)):
            sdir = os.path.join(base, serie)
            if not os.path.isdir(sdir) or serie == "Pokémon TCG Pocket":  # juego digital, sin cartas físicas
                continue
            serie_txt = open(sdir + ".ts", encoding="utf-8").read() if os.path.exists(sdir + ".ts") else ""
            serie_id = first(r"\n\tid:\s*['\"]([^'\"]+)", serie_txt) or serie
            for f in sorted(os.listdir(sdir)):
                if not f.endswith(".ts"):
                    continue
                txt = open(os.path.join(sdir, f), encoding="utf-8").read()
                set_id = first(r"\n\tid:\s*['\"]([^'\"]+)", txt)
                if not set_id:
                    continue
                names = lang_block(txt, "name")
                tp = re.search(r"\n\tthirdParty:\s*\{([^}]*)\}", txt, re.S)
                cm_exp = first(r"cardmarket:\s*(\d+)", tp.group(1)) if tp else None
                count = first(r"official:\s*(\d+)", txt)
                lang = "es" if region == "int" else next((l for l in ("ja", "ko", "zh-tw", "zh-cn", "id", "th") if l in names), "ja")
                sets.append(dict(set_id=set_id, region=region, serie=serie, serie_id=serie_id, lang=lang,
                                 name_es=names.get("es"), name_en=names.get("en"), name_ja=names.get("ja"),
                                 release=first(r"releaseDate:\s*['\"]([^'\"]+)", txt),
                                 count=int(count) if count else None,
                                 cm_exp=int(cm_exp) if cm_exp else None,
                                 abbr=first(r"abbreviations:\s*\{[^}]*?official:\s*['\"]([^'\"]+)", txt),
                                 name_local=names.get(lang) or next(iter(names.values()), None)))
                cdir = os.path.join(sdir, f[:-3])
                if not os.path.isdir(cdir):
                    continue
                texts = [(cf[:-3], open(os.path.join(cdir, cf), encoding="utf-8").read())
                         for cf in sorted(os.listdir(cdir)) if cf.endswith(".ts")]
                parsed = [(local, ct, lang_block(ct, "name")) for local, ct in texts]
                if region == "asia":
                    # El idioma real del set se decide por los nombres de sus cartas
                    cnt = {}
                    for _, _, n in parsed:
                        for k in n:
                            if k in ("ja", "ko", "zh-tw", "zh-cn", "id", "th"):
                                cnt[k] = cnt.get(k, 0) + 1
                    if cnt:
                        lang = max(cnt, key=lambda k: (cnt[k], k == "ja"))
                        # Si el propio set no tiene nombre en ese idioma (p. ej. promos indonesias), manda el nombre del set
                        if lang not in names:
                            lang = next((l for l in ("ja", "ko", "zh-tw", "zh-cn", "id", "th") if l in names), lang)
                        sets[-1]["lang"] = lang
                    rd = lang_block(txt, "releaseDate")
                    if rd:
                        sets[-1]["release"] = rd.get(lang) or min(rd.values())
                sets[-1]["name_local"] = names.get(lang) or next(iter(names.values()), None)
                img_lang = "en" if region == "int" else lang
                for local, ct, n in parsed:
                    dex = first(r"dexId:\s*\[(\d+)", ct)
                    local_name = n.get(lang) or next(iter(n.values()), None)
                    cards.append(dict(card_id=f"{set_id}-{local}", set_id=set_id, local=local,
                                      name_es=n.get("es"), name_en=n.get("en"), name_ja=n.get("ja"),
                                      rarity=(lambda r: None if r in (None, "None") else r)(first(r"\n\trarity:\s*['\"]([^'\"]+)", ct)),  # TCGdex pone "None" si no hay rareza
                                      dex=int(dex) if dex else None, name_local=local_name,
                                      illustrator=first(r"\n\tillustrator:\s*['\"]([^'\"]+)", ct),
                                      ptype=first(r"\n\ttypes:\s*\[\s*['\"]([^'\"]+)", ct),
                                      kind=first(r"\n\ttrainerType:\s*['\"]([^'\"]+)", ct) or first(r"\n\tcategory:\s*['\"]([^'\"]+)", ct),
                                      image=IMG.format(lang=img_lang, serie=serie_id, set=set_id, local=local),
                                      variants=parse_variants(ct, set_id),
                                      sig=attack_sig(ct) if region == "int" else None))
    return sets, cards


def attack_sig(ct):
    """Nombre en inglés + ataques/habilidades: identifica una ilustración entre idiomas."""
    names = [re.sub(r"\\(['\"])", r"\1", m.group(2)) for m in re.finditer(r"name:\s*\{[^}]*?\ben:\s*(['\"])((?:(?!\1)[^\\]|\\.)*)\1", ct, re.S)]
    if not names:
        return None
    return (names[0].lower(), tuple(sorted(a.lower() for a in names[1:])))


def cm_sig(name):
    m = re.match(r"^(.*?)\s*\[(.*)\]\s*$", name or "")
    if not m:
        return None
    return (m.group(1).strip().lower(), tuple(sorted(x.strip().lower() for x in m.group(2).split("|") if x.strip())))


def _norm(s):
    s = unicodedata.normalize("NFKD", (s or "").lower().replace("♂", " m ").replace("♀", " f "))
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).replace("'", "").replace("’", "")
    return re.sub(r"[^a-z0-9α-ω]+", " ", s).strip()


def _norm_name(s):
    """Nombre comparable entre TCGdex y Cardmarket (sin nivel, «Delta Species», etc.)."""
    s = re.sub(r"\s*\[(?!.*\|)[a-z0-9 ]{1,3}\]", lambda m: " " + m.group(0).strip(" []"), s or "", flags=re.I)
    s = re.sub(r"\bLv\.\s*\d+", " ", s, flags=re.I)
    s = _norm(s.replace("Delta Species", " ").replace("delta species", " ").replace("δ", " ").replace("★", " gold star ").replace("☆", " gold star "))
    s = re.sub(r"(?<!gold )\bstar$", "gold star", s)
    return re.sub(r"\b([mf]) \1\b", r"\1", s)


# Call of Legends: TCGdex tiene cruzados los productos de las shiny y de su versión normal. En Cardmarket los 11 primeros
# productos del set (279633-279643) son las SL; comprobado con las fichas de Deoxys CL2 y CLSL01.
COL_SWAP = {"2": "SL1", "3": "SL2", "6": "SL4", "9": "SL5", "12": "SL6", "15": "SL7", "19": "SL8", "20": "SL10"}


def swap_call_of_legends(cards):
    by = {c["local"]: c for c in cards if c["set_id"] == "col1"}
    for n, s in COL_SWAP.items():
        a, b = by.get(n), by.get(s)
        if not (a and b and a["variants"] and b["variants"]):
            continue
        x, y = a["variants"][0][0], b["variants"][0][0]
        if x and y and x <= 279643 < y:   # si TCGdex lo corrige, no se toca
            a["variants"] = [(y, *v[1:]) if v[0] == x else v for v in a["variants"]]
            b["variants"] = [(x, *v[1:]) if v[0] == y else v for v in b["variants"]]


def fix_shared_products(cards, sets, products):
    """TCGdex pone a veces el mismo producto de Cardmarket a varias cartas del set (p. ej. los Deoxys 16, 17, 18, 98 y 99),
    y entonces comparten precio y enlace. Aquí se busca el producto propio de cada una por nombre + ataques dentro de su expansión.
    Si no hay forma segura de saberlo y el producto es claramente de otra carta, se quita: mejor sin precio que con el de otra."""
    prod, by_exp = {}, {}
    for p in products:
        p = dict(p, name=re.sub(r"\s*\[(Top|Bottom)\]", "", p["name"]).replace("Unown [!]", "Unown [exc]").replace("Unown [?]", "Unown [int]"))
        m = re.match(r"^(.*?)\s*\[(?!exc\]|int\])(?=[^\]]*(?:\||[a-z]{3}))(.*)\]\s*$", p["name"])
        nm, at = (m.group(1), m.group(2)) if m else (p["name"], "")
        x = (_norm_name(nm), frozenset(_norm(a) for a in at.split("|") if _norm(a) and _norm(a) != "prime"))
        prod[p["idProduct"]] = (p["idExpansion"], *x)
        by_exp.setdefault(p["idExpansion"], []).append((p["idProduct"], *x))
    # (los Neo tienen el mismo código en la edición japonesa: manda el primero, el internacional, igual que en la base)
    region, cm_exp = {}, {}
    for s in sets:
        region.setdefault(s["set_id"], s["region"]); cm_exp.setdefault(s["set_id"], s["cm_exp"])
    owners, by_set = {}, {}
    for c in cards:
        for v in c["variants"]:
            owners.setdefault(v[0], set()).add(c["card_id"])
        if region.get(c["set_id"]) == "int":
            by_set.setdefault(c["set_id"], []).append(c)
    num = lambda c: (int(re.sub(r"\D", "", c["local"]) or 0), c["local"])
    fixed = dropped = 0
    for sid, cs in by_set.items():
        exp = cm_exp.get(sid)
        if not exp:   # el set no dice su expansión: la de la mayoría de sus cartas
            n = {}
            for c in cs:
                for e in {prod[v[0]][0] for v in c["variants"] if v[0] in prod}:
                    n[e] = n.get(e, 0) + 1
            exp = max(n, key=n.get) if n else None
        if not exp:
            continue
        key = {}
        for c in cs:
            s = c.get("sig")
            nm = c["name_en"] or (s[0] if s else "")
            if nm == "Unown" and re.fullmatch(r"[A-Z!?]", c["local"]):   # la colección Unown se numera con la propia letra
                nm += {"!": " exc", "?": " int"}.get(c["local"], " " + c["local"])
            key[c["card_id"]] = (_norm_name(nm), frozenset(_norm(a) for a in s[1] if _norm(a)) if s else frozenset())
        other = lambda c, cm: cm in prod and key[c["card_id"]][0] and (prod[cm][1] != key[c["card_id"]][0] or
            (prod[cm][2] and key[c["card_id"]][1] and not prod[cm][2] & key[c["card_id"]][1]))
        cand = {}
        for c in cs:
            nm, at = key[c["card_id"]]
            same = [x for x in by_exp.get(exp, []) if x[1] == nm]
            cand[c["card_id"]] = sorted(x[0] for x in same if x[2] == at) or (sorted(x[0] for x in same if x[2] & at or not x[2]) if at else [])
        # Un producto que cuadra exactamente con otra carta no sirve para las que solo cuadran a medias
        exact = {x: k for k, l in cand.items() for x in l if x in prod and prod[x][2] == key[k][1]}
        for k, l in cand.items():
            if l and prod[l[0]][2] != key[k][1]:
                cand[k] = [x for x in l if x not in exact]
        # Cartas a revisar: comparten producto, o el suyo tiene otros ataques y hay uno que cuadra exactamente
        todo = [c for c in cs if any(len(owners[v[0]]) > 1 for v in c["variants"])
                or (c["variants"] and cand[c["card_id"]] and all(other(c, v[0]) for v in c["variants"]))]
        todo_ids = {c["card_id"] for c in todo}
        groups = {}
        for c in cs:
            groups.setdefault(tuple(cand[c["card_id"]]) or c["card_id"], []).append(c)
        for ids, g in groups.items():
            if not any(c["card_id"] in todo_ids for c in g):
                continue
            g.sort(key=num)
            pick = {}
            if isinstance(ids, tuple):
                solo = {c["card_id"]: [v[0] for v in c["variants"] if owners[v[0]] == {c["card_id"]} and v[0] in ids] for c in g}
                taken = {x for l in solo.values() for x in l}
                rest = [c for c in g if c["card_id"] in todo_ids and not solo[c["card_id"]]]
                free = [x for x in ids if x not in taken]
                if len(g) == 1:   # única carta con ese nombre y ataques: el que ya tenía si es suyo, o el original
                    c = g[0]
                    pick[c["card_id"]] = next((v[0] for v in c["variants"] if v[0] in ids), ids[0])
                elif len(free) >= len(rest):   # varias iguales (holo / no holo, normal / full art): mismo orden que la numeración
                    pick = {c["card_id"]: x for c, x in zip(rest, free)}
            for c in g:
                if c["card_id"] not in todo_ids:
                    continue
                own = solo.get(c["card_id"]) if isinstance(ids, tuple) else None
                new, out = pick.get(c["card_id"]) or (own[0] if own else None), []
                for v in c["variants"]:
                    if len(owners[v[0]]) == 1 and not (new and other(c, v[0])):
                        out.append(v)
                    elif new:
                        fixed += v[0] != new
                        out.append((new, *v[1:]))
                    elif other(c, v[0]):
                        dropped += 1
                    else:
                        out.append(v)
                out = list(dict.fromkeys(out))
                typed = {v[0] for v in out if v[1]}   # la entrada genérica sobra si ese producto ya sale con su tipo
                c["variants"] = [v for v in out if v[1] or v[0] not in typed]
    print(f"Productos de Cardmarket corregidos: {fixed} variantes | quitados por ser de otra carta: {dropped}")


SCHEMA = """
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE sets(
  set_id TEXT PRIMARY KEY, region TEXT, serie TEXT, name_es TEXT, name_en TEXT, name_ja TEXT,
  release_date TEXT, card_count INTEGER, cm_expansion_id INTEGER, lang TEXT, name_local TEXT, abbr TEXT);
CREATE TABLE cards(
  card_id TEXT PRIMARY KEY, set_id TEXT REFERENCES sets(set_id), local_id TEXT,
  name_es TEXT, name_en TEXT, name_ja TEXT, rarity TEXT, dex_id INTEGER, image_base TEXT,
  name_local TEXT, illustrator TEXT, kind TEXT, ptype TEXT, released TEXT);
CREATE TABLE cm_products(
  cm_product_id INTEGER PRIMARY KEY, kind TEXT, name TEXT, category TEXT,
  cm_expansion_id INTEGER, date_added TEXT);
-- Cartas de Cardmarket sin set en TCGdex (sobre todo japonesas antiguas) cuyo ilustrador se deduce
-- porque su nombre y ataques coinciden con una carta internacional de un único ilustrador
CREATE TABLE cm_extra(
  cm_product_id INTEGER PRIMARY KEY, name TEXT, illustrator TEXT, ref_card_id TEXT, cm_expansion_id INTEGER, date_added TEXT);
CREATE INDEX idx_extra_ill ON cm_extra(illustrator COLLATE NOCASE);
CREATE TABLE card_variants(
  card_id TEXT REFERENCES cards(card_id), cm_product_id INTEGER, variant TEXT, subtype TEXT, stamp TEXT,
  ambiguous INTEGER DEFAULT 0, foil TEXT, langs TEXT);
CREATE TABLE prices(
  cm_product_id INTEGER, date TEXT, low REAL, trend REAL, avg REAL, avg1 REAL, avg7 REAL, avg30 REAL,
  low_holo REAL, trend_holo REAL, avg_holo REAL, avg1_holo REAL, avg7_holo REAL, avg30_holo REAL,
  PRIMARY KEY(cm_product_id, date));
CREATE INDEX idx_cards_set ON cards(set_id);
CREATE INDEX idx_cards_dex ON cards(dex_id);
CREATE INDEX idx_cards_ill ON cards(illustrator COLLATE NOCASE);
CREATE INDEX idx_var_card ON card_variants(card_id);
CREATE INDEX idx_var_cm ON card_variants(cm_product_id);
CREATE INDEX idx_prod_exp ON cm_products(cm_expansion_id);
CREATE INDEX idx_prices_date ON prices(date);

-- La tabla prices solo guarda el último día; el historial está en history
CREATE VIEW latest_prices AS SELECT * FROM prices;

-- Una fila por carta y variante, con nombres en español (o inglés / japonés) y precio actual
CREATE VIEW card_catalog AS
  SELECT c.card_id, c.set_id, s.region,
         COALESCE(s.name_es, s.name_en, s.name_ja) AS set_name, s.release_date,
         c.local_id, s.card_count,
         COALESCE(c.name_es, c.name_en, c.name_ja) AS name,
         c.name_en, c.name_ja, c.rarity, c.dex_id, c.image_base,
         v.cm_product_id, v.variant, v.subtype, v.stamp, v.ambiguous,
         lp.date AS price_date, lp.low, lp.trend, lp.avg7, lp.avg30, lp.trend_holo
  FROM cards c JOIN sets s USING(set_id)
  LEFT JOIN card_variants v USING(card_id)
  LEFT JOIN latest_prices lp ON lp.cm_product_id = v.cm_product_id;

-- Producto sellado con su set (cuando se conoce) y precio actual
CREATE VIEW sealed_catalog AS
  SELECT p.cm_product_id, p.name, p.category, s.set_id,
         COALESCE(s.name_es, s.name_en, s.name_ja) AS set_name,
         lp.date AS price_date, lp.low, lp.trend, lp.avg7, lp.avg30
  FROM cm_products p
  LEFT JOIN sets s ON s.set_id = (SELECT MIN(set_id) FROM sets x WHERE x.cm_expansion_id = p.cm_expansion_id)
  LEFT JOIN latest_prices lp ON lp.cm_product_id = p.cm_product_id
  WHERE p.kind = 'sealed';
"""

PRICE_FIELDS = ["low", "trend", "avg", "avg1", "avg7", "avg30",
                "low-holo", "trend-holo", "avg-holo", "avg1-holo", "avg7-holo", "avg30-holo"]


def insert_prices(db, price_file):
    d = json.load(open(price_file, encoding="utf-8"))
    date = d["createdAt"][:10]
    rows = [(p["idProduct"], date, *[p.get(f) for f in PRICE_FIELDS]) for p in d["priceGuides"]]
    db.executemany("INSERT OR REPLACE INTO prices VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)
    db.execute("INSERT OR REPLACE INTO meta VALUES ('prices_date', ?)", (date,))
    return date, len(rows)


def load_extra(path, singles_path):
    """Sets que TCGdex aún no tiene (datos/sets_extra.json): se enlazan con Cardmarket por nombre dentro de su expansión."""
    if not path or not os.path.exists(path):
        return [], []
    d = json.load(open(path, encoding="utf-8"))
    by_exp = {}
    try:
        for p in json.load(open(singles_path, encoding="utf-8"))["products"]:
            by_exp.setdefault(p["idExpansion"], []).append(p)
    except Exception:
        pass
    sets, cards = [], []
    for s in d.get("sets", []):
        sets.append(dict(set_id=s["set_id"], region="int", serie=s.get("serie"), serie_id=s.get("serie"), lang="es",
                         name_es=s.get("name_es"), name_en=s.get("name_en"), name_ja=None, release=s.get("release"),
                         count=s.get("count"), cm_exp=s.get("cm_exp"), abbr=s.get("abbr"), name_local=s.get("name_es")))
        prods = by_exp.get(s.get("cm_exp"), [])
        for c in s.get("cards", []):
            en = (c.get("name_en") or "").lower()
            m = [p["idProduct"] for p in prods if re.sub(r"\s*[\[(].*$", "", p["name"]).strip().lower() == en]
            cards.append(dict(card_id=f'{s["set_id"]}-{c["local"]}', set_id=s["set_id"], local=c["local"],
                              name_es=c.get("name_es"), name_en=c.get("name_en"), name_ja=None, rarity=c.get("rarity"),
                              dex=c.get("dex"), name_local=c.get("name_es"), illustrator=c.get("illustrator"), ptype=c.get("ptype"),
                              kind=c.get("kind"), image=c.get("image"), sig=None, same_as=c.get("same_as"),
                              variants=[(m[0], None, None, None, None, None)] if len(m) == 1 else []))
    print("Sets extra:", len(sets), "| cartas:", len(cards), "| enlazadas con Cardmarket:", sum(1 for c in cards if c["variants"]))
    return sets, cards


def add_ja_and_dates(sets, cards):
    """Cartas japonesas que TCGdex no tiene (datos/cartas_ja.json) y fecha propia de cada promo (datos/promos_fechas.json):
    sin ella, todas las promos de una serie saldrían con la fecha en que empezó la serie."""
    base = os.path.join(os.path.dirname(os.path.abspath(__file__)), "datos")
    d = json.load(open(os.path.join(base, "cartas_ja.json"), encoding="utf-8"))
    have = {s["set_id"] for s in sets}
    for s in d["sets"]:
        if s["set_id"] not in have:
            sets.append(dict(set_id=s["set_id"], region="asia", serie=s["serie"], serie_id=s["serie"], lang="ja", name_es=None, name_en=s["name_en"],
                             name_ja=s["name_ja"], release=s["release"], count=s["count"], cm_exp=s["cm_exp"], abbr=None, name_local=s["name_ja"]))
    ids, n = {c["card_id"]: c for c in cards}, 0
    for c in d["cards"]:
        cid = f'{c["set_id"]}-{c["local"]}'
        if cid in ids:
            continue
        cards.append(dict(card_id=cid, set_id=c["set_id"], local=c["local"], name_es=None, name_en=None, name_ja=c["name_ja"], rarity=None,
                          dex=c["dex"], name_local=c["name_ja"], illustrator=c["illustrator"], ptype=c["ptype"], kind="Pokemon", image=None, sig=None,
                          released=c.get("released"), variants=[(c["cm"], None, None, None, None, None)]))
        n += 1
    for s in sets:   # fechas de TCGdex equivocadas o solo con el mes; comprobadas en Bulbapedia y TCG Collector
        s["release"] = d["fechas_sets"].get(s["set_id"], s["release"])
    for cid, who in d["ilustradores"].items():
        if cid in ids:
            ids[cid]["illustrator"] = ids[cid]["illustrator"] or who
    for cid, cm in d["enlaces"].items():
        if cid in ids and not ids[cid]["variants"]:
            ids[cid]["variants"] = [(cm, None, None, None, None, None)]
    f, m = json.load(open(os.path.join(base, "promos_fechas.json"), encoding="utf-8")), 0
    lang = {}
    for s in sets:
        lang.setdefault(s["set_id"], s["region"])
    for c in cards:
        if c["set_id"] in f and lang.get(c["set_id"]) == "int":
            r = f[c["set_id"]].get(re.sub(r"^[A-Z]*0*(?=\d)", "", c["local"]))
            if r:
                c["released"] = r; m += 1
    print("Cartas japonesas añadidas:", n, "| promos con su fecha:", m)


def split_languages(db):
    """Español e inglés por separado (datos/idiomas.json). Un set que salió en los dos idiomas queda como <set> (español, con su
    fecha en España) y <set>~en (inglés); uno que no salió en español queda solo en inglés con su código de siempre."""
    d = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "datos", "idiomas.json"), encoding="utf-8"))
    dos = solo = fuera = 0
    for sid, name_es in db.execute("SELECT set_id, name_es FROM sets WHERE region='int'").fetchall():
        if sid in d["solo_fr"]:
            db.execute("UPDATE sets SET lang='fr' WHERE set_id=?", (sid,)); continue
        n_es = db.execute("SELECT COUNT(name_es) FROM cards WHERE set_id=?", (sid,)).fetchone()[0]
        if not (sid in d["es"] or (sid not in d["solo_en"] and name_es and n_es)):
            db.execute("UPDATE sets SET lang='en', name_es=NULL WHERE set_id=?", (sid,))
            db.execute("UPDATE cards SET name_es=NULL WHERE set_id=?", (sid,)); solo += 1; continue
        db.execute("""INSERT INTO sets SELECT set_id||'~en', region, serie, NULL, name_en, name_ja, release_date, card_count, cm_expansion_id, 'en', name_local, abbr
                      FROM sets WHERE set_id=?""", (sid,))
        db.execute("""INSERT INTO card_variants SELECT c.set_id||'~en-'||c.local_id, v.cm_product_id, v.variant, v.subtype, v.stamp, v.ambiguous, v.foil, v.langs
                      FROM card_variants v JOIN cards c USING(card_id) WHERE c.set_id=?""", (sid,))
        db.execute("""INSERT INTO cards SELECT set_id||'~en-'||local_id, set_id||'~en', local_id, NULL, name_en, name_ja, rarity, dex_id, image_base, name_local, illustrator, kind, ptype, released
                      FROM cards WHERE set_id=?""", (sid,))
        if sid in d["es"]:
            db.execute("UPDATE sets SET release_date=? WHERE set_id=?", (d["es"][sid], sid))
        if sid in d["promos"]:   # promos: no todas salieron en español
            db.execute("DELETE FROM card_variants WHERE card_id IN (SELECT card_id FROM cards WHERE set_id=? AND name_es IS NULL)", (sid,))
            fuera += db.execute("DELETE FROM cards WHERE set_id=? AND name_es IS NULL", (sid,)).rowcount
        dos += 1
    print(f"Idiomas: {dos} sets en español e inglés, {solo} solo en inglés, {fuera} promos sin versión española")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tcgdex", required=True)
    ap.add_argument("--singles", required=True)
    ap.add_argument("--sealed", required=True)
    ap.add_argument("--prices", required=True)
    ap.add_argument("--out", default="9bolsillos.db")
    ap.add_argument("--extra", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "datos", "sets_extra.json"))
    ap.add_argument("--history-from", help="base anterior de la que copiar el historial de precios")
    a = ap.parse_args()

    if os.path.exists(a.out):
        os.remove(a.out)
    db = sqlite3.connect(a.out)
    db.executescript(SCHEMA)

    sets, cards = load_tcgdex(a.tcgdex)
    have = {x["set_id"] for x in sets}
    xs, xc = load_extra(a.extra, a.singles)
    xs = [x for x in xs if x["set_id"] not in have]   # en cuanto TCGdex lo tenga, manda TCGdex
    keep = {x["set_id"] for x in xs}
    sets += xs; cards += [c for c in xc if c["set_id"] in keep]
    add_ja_and_dates(sets, cards)
    db.executemany("INSERT OR IGNORE INTO sets VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                   [(s["set_id"], s["region"], s["serie"], s["name_es"], s["name_en"], s["name_ja"],
                     s["release"], s["count"], s["cm_exp"], s["lang"], s.get("name_local"), s.get("abbr")) for s in sets])
    db.executemany("INSERT OR IGNORE INTO cards VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   [(c["card_id"], c["set_id"], c["local"], c["name_es"], c["name_en"], c["name_ja"],
                     c["rarity"], c["dex"], c["image"], c["name_local"], c["illustrator"], c.get("kind"), c.get("ptype"), c.get("released")) for c in cards])

    # Reimpresiones de sets extra: foto (en español), ilustrador y nº de Pokédex de la carta original
    db.executemany("""UPDATE cards SET image_base = COALESCE(image_base, (SELECT o.image_base FROM cards o WHERE o.card_id = ?)),
        illustrator = COALESCE(illustrator, (SELECT o.illustrator FROM cards o WHERE o.card_id = ?)),
        dex_id = COALESCE(dex_id, (SELECT o.dex_id FROM cards o WHERE o.card_id = ?)) WHERE card_id = ?""",
        [(c["same_as"],) * 3 + (c["card_id"],) for c in cards if c.get("same_as")])

    # Nº de Pokédex que falta en TCGdex (sobre todo sets nuevos): se copia de otra carta del mismo Pokémon
    def dex_key(n):
        n = (n or "").lower()
        n = re.sub(r"^(mega |m |radiant |dark |light |shining |alolan |galarian |hisuian |paldean |[a-z.' ]+'s )", "", n)
        n = re.sub(r"[\s-]+(ex|gx|v|vmax|vstar|v-union|break|prime|lv\.x|legend|star|δ|◇|☆|★)([\s-].*)?$", "", n)
        return re.sub(r"[^a-z0-9]", "", n)
    def ja_key(n):
        return re.sub(r"(ex|gx|vmax|vstar|v|ＧＸ|ＥＸ|\s|・)+$", "", (n or "").strip(), flags=re.I)
    known_en, known_ja = {}, {}
    try:  # lista oficial de especies de PokéAPI (nombre en inglés -> nº de Pokédex)
        import urllib.request
        req = urllib.request.Request("https://pokeapi.co/api/v2/pokemon-species?limit=2000", headers={"User-Agent": "9Bolsillos/1.0"})
        for i, sp in enumerate(json.load(urllib.request.urlopen(req, timeout=30))["results"], 1):
            known_en[re.sub(r"[^a-z0-9]", "", sp["name"])] = int(sp["url"].rstrip("/").split("/")[-1]) if sp.get("url") else i
    except Exception as e:
        print("PokéAPI no disponible:", e)
    db.execute("UPDATE cards SET dex_id = NULL WHERE kind IS NOT NULL AND kind != 'Pokemon'")   # TCGdex a veces pone nº a entrenadores antiguos
    for cid, en, ja, dex in db.execute("SELECT card_id, name_en, name_ja, dex_id FROM cards WHERE dex_id IS NOT NULL"):
        if en: known_en.setdefault(dex_key(en), dex)
        if ja: known_ja.setdefault(ja_key(ja), dex)
    fills = []
    # Solo cartas de Pokémon: un Partidario como «Cintia» o «Team Rocket» no es un Pokémon aunque se parezca a otro nombre
    for cid, en, ja in db.execute("SELECT card_id, name_en, name_ja FROM cards WHERE dex_id IS NULL AND (kind = 'Pokemon' OR kind IS NULL)").fetchall():
        d = (en and known_en.get(dex_key(en))) or (ja and known_ja.get(ja_key(ja)))
        if d: fills.append((d, cid))
    db.executemany("UPDATE cards SET dex_id=? WHERE card_id=?", fills)
    print(f"Nº de Pokédex completado en {len(fills)} cartas")

    seen_ids = set()
    cards = [c for c in cards if not (c["card_id"] in seen_ids or seen_ids.add(c["card_id"]))]   # repetidas (Neo japonés): la base ya se queda con la primera
    swap_call_of_legends(cards)
    fill_versions([c for c in cards if c.get("sig") is not None])
    fix_shared_products(cards, sets, json.load(open(a.singles, encoding="utf-8"))["products"])

    # Variantes: un mismo id de Cardmarket asignado a varias cartas distintas = ambiguo
    owners = {}
    for c in cards:
        for cm, *_ in c["variants"]:
            owners.setdefault(cm, set()).add(c["card_id"])
    var_rows = []
    for c in cards:
        seen = set()
        for cm, t, st, stamp, foil, langs in c["variants"]:
            if (cm, t, st, stamp, foil) in seen:
                continue
            seen.add((cm, t, st, stamp, foil))
            var_rows.append((c["card_id"], cm, t, st, stamp, 1 if len(owners[cm]) > 1 else 0, foil, langs))
    db.executemany("INSERT INTO card_variants VALUES (?,?,?,?,?,?,?,?)", var_rows)

    for kind, f in (("single", a.singles), ("sealed", a.sealed)):
        prods = json.load(open(f, encoding="utf-8"))["products"]
        db.executemany("INSERT OR REPLACE INTO cm_products VALUES (?,?,?,?,?,?)",
                       [(p["idProduct"], kind, p["name"], p["categoryName"], p["idExpansion"],
                         None if p["dateAdded"].startswith("0000") else p["dateAdded"]) for p in prods])

    # Cruce por nombre + ataques para las cartas de Cardmarket que TCGdex no tiene enlazadas
    sig_ill, sig_ref = {}, {}
    for c in cards:
        if c.get("sig") and c["illustrator"]:
            sig_ill.setdefault(c["sig"], set()).add(c["illustrator"].lower())
            sig_ref.setdefault(c["sig"], (c["card_id"], c["illustrator"]))
    int_exp = {s["cm_exp"] for s in sets if s["cm_exp"] and s["region"] == "int"}
    mapped = set(owners)
    extra = []
    for p in json.load(open(a.singles, encoding="utf-8"))["products"]:
        if p["idProduct"] in mapped or p["idExpansion"] in int_exp:
            continue
        sg = cm_sig(p["name"])
        if sg and len(sig_ill.get(sg, ())) == 1:
            ref, ill = sig_ref[sg]
            extra.append((p["idProduct"], re.sub(r"\s*\[.*$", "", p["name"]), ill, ref, p["idExpansion"],
                          None if p["dateAdded"].startswith("0000") else p["dateAdded"]))
    db.executemany("INSERT OR REPLACE INTO cm_extra VALUES (?,?,?,?,?,?)", extra)
    print("Cartas extra con ilustrador deducido vía Cardmarket:", len(extra))

    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "auto"))
    sys.path.insert(1, os.path.dirname(os.path.abspath(__file__)))
    from update_prices import apply, HISTORY_SCHEMA
    if a.history_from and os.path.exists(a.history_from):
        db.executescript(HISTORY_SCHEMA)
        db.execute("ATTACH DATABASE ? AS old", (a.history_from,))
        if db.execute("SELECT 1 FROM old.sqlite_master WHERE name='history'").fetchone():
            db.execute("INSERT OR IGNORE INTO history SELECT cm_product_id, day, trend_c, trend_holo_c FROM old.history")
            print("Historial copiado:", db.execute("SELECT COUNT(DISTINCT day) FROM history").fetchone()[0], "días")
        db.commit()
        db.execute("DETACH DATABASE old")
    print(apply(db, a.prices))
    date, n = db.execute("SELECT value FROM meta WHERE key='prices_date'").fetchone()[0], db.execute("SELECT COUNT(*) FROM prices").fetchone()[0]
    db.execute("INSERT OR REPLACE INTO meta VALUES ('built_from', 'TCGdex cards-database (MIT) + Cardmarket price guide')")
    split_languages(db)
    import datetime as _dt
    db.execute("INSERT OR REPLACE INTO meta VALUES ('built_at', ?)", (_dt.datetime.now(_dt.timezone.utc).strftime('%Y%m%d%H%M'),))
    db.commit()

    q = lambda s: db.execute(s).fetchone()[0]
    print(f"sets: {q('SELECT COUNT(*) FROM sets')} | cartas: {q('SELECT COUNT(*) FROM cards')} | "
          f"variantes con id Cardmarket: {q('SELECT COUNT(*) FROM card_variants')} "
          f"(ambiguas: {q('SELECT COUNT(*) FROM card_variants WHERE ambiguous=1')})")
    print(f"precios {date}: {n} | variantes con precio: "
          f"{q('SELECT COUNT(*) FROM card_catalog WHERE trend IS NOT NULL')}")
    db.close()


if __name__ == "__main__":
    main()
