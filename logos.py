"""Un logo para CADA set, comprobado y publicado junto a la web.

Para cada set prueba, en este orden, hasta que una imagen se descarga de verdad:
  1. La copia que ya publicamos otro día (si era un logo real), para no pedirla cada día a la fuente.
  2. El logo propio del set en datos/sets_extra.json (reimpresiones) o el que ponga datos/logos_manual.json.
  3. TCGdex en el idioma del set (lista de sets de su API), y la carpeta de las cartas (logo.webp).
  4. TCGdex en inglés (sets internacionales) y Pokémon TCG API (logos en inglés).
  5. CollectHolo (español, japonés y otros idiomas si los tiene).
  6. Sets asiáticos (chino, indonesio, tailandés): el logo japonés de la misma expansión.
  7. Si nada funciona: un logo dibujado con el nombre del set (SVG), para que nunca quede vacío.

Escribe img/logos/<set>.<ext> y img/logos/manifest.json, y devuelve {set_id: ruta}.
Imprime al final qué sets llevan logo dibujado, para buscarles uno real en datos/logos_manual.json.
"""
import concurrent.futures, html, json, os, re, sqlite3, unicodedata, urllib.request

UA = {"User-Agent": "9Bolsillos/1.0 (uso personal)"}
PAGES = "https://pablolaraj8-stack.github.io/9bolsillos-precios-a/"
TCGDEX_LANG = {"es": "es", "ja": "ja", "zh-tw": "zh-tw", "zh-cn": "zh-cn", "id": "id", "th": "th"}
EXT = {b"\x89PNG": ".png", b"RIFF": ".webp", b"\xff\xd8\xff": ".jpg", b"GIF8": ".gif"}


def norm(t):
    return re.sub(r"[^a-z0-9぀-ヿ一-鿿฀-๿]", "", unicodedata.normalize("NFKC", (t or "").lower()))


def get_json(url, timeout=40, intentos=3):
    import time
    for i in range(intentos):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request(url, headers={**UA, "Accept": "application/json"}), timeout=timeout))
        except Exception as e:  # noqa: BLE001
            if i == intentos - 1:
                print("logos: no disponible", url.split("?")[0], "→", type(e).__name__)
            time.sleep(3 * (i + 1))
    return None


def bajar(url):
    """Devuelve (bytes, extensión) si la URL es una imagen de verdad."""
    try:
        data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
    except Exception:  # noqa: BLE001
        return None
    if len(data) < 200:
        return None
    for magic, ext in EXT.items():
        if data.startswith(magic):
            return data, ext
    if data.lstrip()[:5] in (b"<svg ", b"<?xml") and b"<svg" in data[:400]:
        return data, ".svg"
    return None


def svg_logo(nombre, codigo, lang):
    """Logo dibujado: el nombre del set en grande, con el código debajo."""
    nombre = (nombre or codigo or "?").strip()
    palabras, lineas, act = nombre.split(), [], ""
    cjk = bool(re.search(r"[぀-ヿ一-鿿฀-๿]", nombre))
    if cjk and len(palabras) > 1 and len(nombre) > 10:
        m = re.match(r"^(.*?)\s*((?:SET|Set|Vol\.?)\s*\S+)$", nombre)
        lineas = [m.group(1), m.group(2)] if m else [" ".join(palabras[:-1]), palabras[-1]] if len(palabras[-1]) <= 6 else [palabras[0], " ".join(palabras[1:])]
        lineas = [lineas[0] + " " + lineas[1]] if len(nombre) <= 12 else lineas
    elif cjk or len(palabras) <= 1:
        corte = 10 if cjk else 18
        lineas = [nombre[i:i + corte] for i in range(0, len(nombre), corte)][:2]
    else:
        for w in palabras:
            if act and len(act) + 1 + len(w) > 18:
                lineas.append(act); act = w
            else:
                act = (act + " " + w).strip()
        lineas.append(act)
        lineas = lineas[:2] if len(lineas) <= 2 else [lineas[0], " ".join(lineas[1:])]
    larga = max(len(x) for x in lineas)
    fs = max(26, min(64, int((380 if not cjk else 300) / max(1, larga) * (1.0 if cjk else 1.75))))
    y0 = 78 if len(lineas) == 1 else 62
    tspans = "".join(f'<tspan x="200" y="{y0 + i * (fs + 6)}">{html.escape(x)}</tspan>' for i, x in enumerate(lineas))
    cod = html.escape(codigo or "")
    yc = min(150, y0 + (len(lineas) - 1) * (fs + 6) + 38)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 160" width="400" height="160">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE27A"/><stop offset=".55" stop-color="#F4B92E"/><stop offset="1" stop-color="#D8891A"/></linearGradient></defs>
<text text-anchor="middle" font-family="-apple-system,'SF Pro Display','Hiragino Sans','PingFang TC','Noto Sans CJK JP',Roboto,'Segoe UI',sans-serif" font-weight="900" font-size="{fs}" letter-spacing="-0.5" fill="url(#g)" stroke="#1E3A78" stroke-width="{max(3, fs // 9)}" paint-order="stroke" stroke-linejoin="round">{tspans}</text>
{f'<g><rect x="{200 - (len(cod) * 8 + 24) / 2}" y="{yc - 17}" width="{len(cod) * 8 + 24}" height="24" rx="12" fill="#1E3A78"/><text x="200" y="{yc}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-weight="700" font-size="14" fill="#FFE27A">{cod}</text></g>' if cod else ''}
</svg>"""


def completar(db_path, out_dir, propios=None, primero=(), ch_logos=None):
    propios, ch_logos = dict(propios or {}), dict(ch_logos or {})
    raiz = os.path.dirname(os.path.abspath(__file__))
    manual = {}
    try:
        manual = {k: v for k, v in json.load(open(os.path.join(raiz, "datos", "logos_manual.json"), encoding="utf-8")).items() if not k.startswith("_")}
    except FileNotFoundError:
        pass
    except Exception as e:  # noqa: BLE001
        print("logos_manual.json no válido:", e)

    con = sqlite3.connect(db_path)
    sets = con.execute("""SELECT s.set_id, s.lang, COALESCE(s.name_es, s.name_local, s.name_en, s.name_ja, s.set_id), s.name_en, s.name_ja, s.name_local, s.release_date, s.card_count,
        (SELECT image_base FROM cards c WHERE c.set_id = s.set_id AND image_base IS NOT NULL LIMIT 1) FROM sets s WHERE s.set_id NOT LIKE '%~en'""").fetchall()
    con.close()

    # Listas de sets con logo, una petición por idioma
    tcg = {}
    for lg in set(TCGDEX_LANG.values()) | {"en"}:
        tcg[lg] = {x["id"]: x["logo"] for x in (get_json(f"https://api.tcgdex.net/v2/{lg}/sets") or []) if x.get("logo")}
    ptcg = {}
    for x in (get_json("https://api.pokemontcg.io/v2/sets?pageSize=250") or {}).get("data", []):
        if (x.get("images") or {}).get("logo"):
            ptcg.setdefault(norm(x["name"]), x["images"]["logo"])
            ptcg.setdefault(("id", x["id"]), x["images"]["logo"])
    ch_otros = {}
    for lg in ("ja", "en", "zh-tw", "zh-cn", "id", "th"):
        for x in (get_json(f"https://www.collectholo.com/api/sets?lang={lg}") or {}).get("sets", []):
            logo = (x.get("images") or {}).get("logo")
            if not logo:
                continue
            for k in (x.get("name"), x.get("explore_set_name"), x.get("name_en"), x.get("name_ja")):
                if k:
                    ch_otros.setdefault((lg, norm(k)), logo)
    previo = (get_json(PAGES + "img/logos/manifest.json") or {})
    # logo japonés por id, para los sets asiáticos de la misma expansión
    ja_por_id = {sid: ib for sid, lang, *_r, ib in sets if lang == "ja"}

    def candidatos(s):
        sid, lang, nombre, en, ja, local, rd, n, ib = s
        c = []
        if previo.get(sid) and not previo[sid].split("/")[-1].startswith("gen-"):
            c.append(PAGES + previo[sid])
        if sid in manual:
            for m in ([manual[sid]] if isinstance(manual[sid], str) else list(manual[sid])):
                if m.startswith("tcgdex:"):
                    c += [f"https://assets.tcgdex.net/{m[7:]}/logo.webp", f"https://assets.tcgdex.net/{m[7:]}/logo.png"]
                elif m.startswith("ptcg:"):
                    c.append(f"https://images.pokemontcg.io/{m[5:]}/logo.png")
                elif not m.startswith("set:"):
                    c.append(m)
        if sid in primero and propios.get(sid):
            c.append(propios[sid])
        lg = TCGDEX_LANG.get(lang, lang)
        if tcg.get(lg, {}).get(sid):
            c += [tcg[lg][sid] + ".webp", tcg[lg][sid] + ".png"]
        if ib:
            d = ib.rsplit("/", 1)[0]
            if "/en/" in d and lang == "es":
                c.append(d.replace("/en/", "/es/") + "/logo.webp")
            c.append(d + "/logo.webp")
        if lang in ("es", "en"):
            if tcg["en"].get(sid):
                c += [tcg["en"][sid] + ".webp", tcg["en"][sid] + ".png"]
            if ch_logos.get(sid):
                c.append(ch_logos[sid])
            if propios.get(sid):
                c.append(propios[sid])
            for k in (norm(en), ("id", sid), ("id", re.sub(r"(?<=[a-z])0+(?=\d)", "", sid))):
                if ptcg.get(k):
                    c.append(ptcg[k])
            if ch_otros.get(("en", norm(en))):
                c.append(ch_otros[("en", norm(en))])
        else:
            for k in (local, ja, en):
                for lgx in (lang, "ja"):
                    if k and ch_otros.get((lgx, norm(k))):
                        c.append(ch_otros[(lgx, norm(k))])
            if lang != "ja":  # chino, indonesio, tailandés: el logo japonés de la misma expansión
                base = re.sub(r"(s|C|F|T)$", "", sid)
                for jid in dict.fromkeys([sid, base, base.upper()]):
                    if tcg["ja"].get(jid):
                        c += [tcg["ja"][jid] + ".webp", tcg["ja"][jid] + ".png"]
                    if ja_por_id.get(jid):
                        c.append(ja_por_id[jid].rsplit("/", 1)[0] + "/logo.webp")
        if propios.get(sid) and propios[sid] not in c:
            c.append(propios[sid])
        return list(dict.fromkeys(u for u in c if u))

    os.makedirs(os.path.join(out_dir, "img", "logos"), exist_ok=True)
    limpio = lambda t: re.sub(r"[^A-Za-z0-9_.-]", "_", t)

    def uno(s):
        sid, lang, nombre = s[0], s[1], s[2]
        for u in candidatos(s):
            r = bajar(u)
            if r:
                rel = f"img/logos/{limpio(sid)}{r[1]}"
                open(os.path.join(out_dir, rel), "wb").write(r[0])
                return sid, rel, u
        rel = f"img/logos/gen-{limpio(sid)}.svg"
        open(os.path.join(out_dir, rel), "w", encoding="utf-8").write(svg_logo(nombre, sid, lang))
        return sid, rel, None

    with concurrent.futures.ThreadPoolExecutor(12) as ex:
        res = list(ex.map(uno, sets))
    out = {sid: rel for sid, rel, _ in res}
    # Segunda vuelta: un set sin logo propio usa el de su equivalente (datos/logos_manual.json "set:<id>",
    # o, en los asiáticos, el set japonés con el mismo código sin la letra final: SV6s → SV6)
    real = lambda sid: sid in out and not out[sid].split("/")[-1].startswith("gen-")
    idiomas = {x[0]: x[1] for x in sets}
    for s in sets:
        sid, lang = s[0], s[1]
        if real(sid):
            continue
        eq = [m[4:] for m in ([manual.get(sid)] if isinstance(manual.get(sid), str) else list(manual.get(sid) or [])) if m.startswith("set:")]
        if lang in ("zh-tw", "zh-cn", "id", "th"):
            base = re.sub(r"(s|C|F|T)$", "", sid)
            eq += [x for x in dict.fromkeys([sid, base, base.upper()]) if idiomas.get(x) == "ja" and x != sid]
        for e in eq:
            if real(e):
                src = os.path.join(out_dir, out[e]); ext = os.path.splitext(src)[1]
                rel = f"img/logos/{limpio(sid)}{ext}"
                open(os.path.join(out_dir, rel), "wb").write(open(src, "rb").read())
                try:
                    os.remove(os.path.join(out_dir, out[sid]))
                except OSError:
                    pass
                out[sid] = rel
                break
    json.dump(out, open(os.path.join(out_dir, "img", "logos", "manifest.json"), "w"), separators=(",", ":"))
    json.dump(out, open(os.path.join(out_dir, "img", "logos", "manifest.json"), "w"), separators=(",", ":"))
    dib = sorted((s for s in sets if out[s[0]].split("/")[-1].startswith("gen-")), key=lambda s: (s[1], s[0]))
    print(f"Logos: {len(sets) - len(dib)}/{len(sets)} reales; {len(dib)} dibujados con el nombre")
    for s in dib:
        print(f"  LOGO DIBUJADO · {s[1]} · {s[0]} · {s[2]} · {s[6] or ''}")
    return out
