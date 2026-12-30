/* 9Bolsillos — app local. La base de datos se guarda en el navegador (IndexedDB);
   tu colección y alertas en localStorage. Nada sale de tu ordenador. */
'use strict';

const $view = document.getElementById('view');
const $tabs = document.getElementById('tabs');
let SQL = null, DB = null, PRICE_DATE = null, HAS_HISTORY = false;
const STORE_KEY = '9b.collection.v1';

/* ---------- utilidades ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = v => v == null || isNaN(v) ? '—' : v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const pct = v => (v >= 0 ? '+' : '−') + Math.abs(v).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';
const dayToStr = d => { d = String(d); return d.slice(6, 8) + '/' + d.slice(4, 6) + '/' + d.slice(0, 4); };
function q(sql, params = []) {
  const st = DB.prepare(sql); st.bind(params); const out = [];
  while (st.step()) out.push(st.getAsObject());
  st.free(); return out;
}
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite');
  document.body.appendChild(t); setTimeout(() => t.remove(), 2200);
}
/* ---------- idioma de cada carta ----------
   Español e inglés son cartas distintas: «dp6-1» es la española y «dp6~en-1» la inglesa, cada una con su fecha (build_db.py, split_languages).
   Los sets que no salieron en español solo existen en inglés, con su código de siempre (ex8-16). */
const EN_SETS = new Set(), SET_LANG = {};
const setOf = id => String(id).slice(0, String(id).lastIndexOf('-'));
const baseId = id => String(id || '').replace('~en', '');
const isEn = id => !!id && EN_SETS.has(setOf(id));
const hasCard = id => !!DB && q('SELECT 1 x FROM cards WHERE card_id=?', [id]).length > 0;
// La misma carta en el otro idioma (null si no existe)
function otherLang(id) { const t = id.includes('~en-') ? id.replace('~en-', '-') : setOf(id) + '~en' + id.slice(id.lastIndexOf('-')); return hasCard(t) ? t : null; }
const LANG_TAG = { es: ['ES', '🇪🇸', 'Español'], en: ['EN', '🇬🇧', 'Inglés'], ja: ['JP', '🇯🇵', 'Japonés'] };
const MES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// Fecha de salida: día, mes o año, según lo que se sepa
function relDate(d, long) {
  const [y, m, dd] = String(d || '').split('-'); if (!y) return long ? 'fecha desconocida' : 'sin fecha';
  return dd ? `${dd}/${m}/${y}` : m ? (long ? `${MES_L[+m - 1]} de ${y}` : `${m}/${y}`) : y;
}
const fbImg = id => { const F = window.IMG_FB || {}; return F[id] || F[baseId(id)] || ''; };
function img(base, cls = 'thumb', alt = '', cardId = null) { return cardId && CUSTOM_IMG[cardId] ? `<img class="${cls}" alt="${esc(alt)}" src="${CUSTOM_IMG[cardId]}">` : imgTag(base, 'low', cls, alt, '', cardId); }
// Imágenes propias (fotos que sube el usuario), guardadas en el navegador
const CUSTOM_IMG = {};
// Logo del set: misma carpeta que las imágenes de sus cartas en TCGdex (logo.webp); español con respaldo en inglés
function setLogo(base, cls, name = '', setId = '') {
  // Logo del set: el publicado por la web (logos.py) → TCGdex en español → TCGdex en inglés → distintivo con el nombre
  const dir = base ? base.replace(/\/[^/]+$/, '') : '';
  // Primero el logo que la web ya ha comprobado y publicado para este set (logos.py: todos los sets tienen uno)
  const enSet = EN_SETS.has(setId) && setId.endsWith('~en'), sid0 = baseId(setId), own = [].concat((window.SET_LOGOS || {})[sid0] || []);
  const urls = (enSet && dir.includes('/en/') && !(window.LOGO_FIRST || []).includes(sid0) ? [dir + '/logo.webp'] : []).concat(own, (window.LOGO_FIRST || []).includes(sid0) ? []   // sets extra (reimpresiones): su logo, no el del set original
    : (dir ? (dir.includes('/en/') ? [dir.replace('/en/', '/es/') + '/logo.webp', dir + '/logo.webp'] : [dir + '/logo.webp']) : []));
  const badge = `<span class="fbn logofb ${cls === 'biglogo' ? 'big' : ''}" ${urls.length ? 'style="display:none"' : ''}>${esc(name)}</span>`;
  if (!urls.length) return badge;
  return `<img class="${cls}" loading="lazy" alt="" src="${esc(urls[0])}" data-fb="${esc(urls.slice(1).join('|'))}" onerror="${LOGO_ERR}">` + badge;
}
const LOGO_ERR = "var l=(this.dataset.fb||'').split('|').filter(Boolean);if(l.length){this.src=l.shift();this.dataset.fb=l.join('|')}else{this.style.display='none';var n=this.parentNode&&this.parentNode.querySelector('.fbn');if(n)n.style.display=''}";
// Enlace a Cardmarket: listado de singles del set de la carta, filtrado por su nombre
// Enlace a Cardmarket: la carta en su ficha, filtrada por idioma (español en sets, japonés en lo asiático) y estado mínimo
const CM_LANG = { int: 4, asia: 7 }, CM_COND = { MT: 1, NM: 2, EX: 3, GD: 4, LP: 5, PL: 6, PO: 7 };
// Estado mínimo: Excellent o mejor (clave nueva, para que no mande el NM que hubiera guardado antes)
const cmCond = () => { try { return localStorage.getItem('cm_cond_min') || 'EX'; } catch (e) { return 'EX'; } };
const COND_NAME = { MT: 'Mint', NM: 'Near Mint', EX: 'Excellent', GD: 'Good', LP: 'Light Played', PL: 'Played', PO: 'Poor' };
const condTxt = c => c === 'ANY' || c === 'PO' ? 'cualquier estado' : c === 'MT' ? 'Mint' : (COND_NAME[c] || c) + ' o mejor';
// Idioma de las cartas asiáticas que no son japonesas: código de 9B, nombre y número de idioma en Cardmarket (sin número: sin filtro)
const ASIA = { ja: ['JP', 'japonés', 7], 'zh-cn': ['ZH', 'chino', 6], 'zh-tw': ['ZH', 'chino tradicional', 11], ko: ['KO', 'coreano', 10], id: ['ID', 'indonesio'], th: ['TH', 'tailandés'] };
const asiaOf = id => { const r = id && q('SELECT s.lang FROM cards c JOIN sets s USING(set_id) WHERE card_id=?', [id])[0]; return (r && ASIA[r.lang]) || ASIA.ja; };
const cmFilter = (region, en, id) => `${region === 'asia' && !asiaOf(id)[2] ? '' : `language=${en ? 1 : region === 'asia' ? asiaOf(id)[2] : (CM_LANG[region] || 4)}&`}minCondition=${CM_COND[cmCond()] || 3}`;
// Cardmarket solo acepta sin sesión la dirección "bonita" de la carta (…/Singles/Set/Carta-V3-CRI116). 9B la aprende del Atajo.
const toSafari = u => (/iPad|iPhone|iPod/.test(navigator.userAgent) ? u.replace(/^https:\/\//, 'x-safari-https://') : u);   // en iPhone, abrir en Safari (donde tienes la sesión), no en el navegador interno
// Producto sellado: …/es/Pokemon/Products/<Categoría>/<Nombre> (dirección que Cardmarket abre sin sesión), solo ofertas en español
const CM_SEALED_CAT = { 'Pokémon Elite Trainer Boxes': 'Elite-Trainer-Boxes', 'Pokémon Display': 'Booster-Boxes', 'Pokémon Booster': 'Boosters', 'Pokémon Blisters': 'Blisters',
  'Pokémon Box Set': 'Box-Sets', 'Pokémon Tins': 'Tins', 'Pokémon Theme Decks': 'Theme-Decks', 'Pokémon Trainer Kits': 'Trainer-Kits', 'Pokémon Coins': 'Coins', 'Pokémon Lot': 'Lots' };
function cmSealedLink(x) {
  const cat = CM_SEALED_CAT[x.category];
  const u = cat && x.name ? `https://www.cardmarket.com/es/Pokemon/Products/${cat}/${cmSlugify(x.name)}?language=4`
    : 'https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=' + encodeURIComponent(x.name || '');
  return toSafari(u);
}
function cmProductLink(cm, region, rev, en, cardId) {
  const saved = (COL.cmurl || {})[cm];
  if (saved) return toSafari(`${saved}?${cmFilter(region, en, cardId)}${rev ? '&isReverseHolo=Y' : ''}`);
  // Dirección directa de la carta, montada como la forma Cardmarket: /Singles/<Set>/<Nombre>-V<n>-<CÓDIGO><número>
  const slug = cmSlug(cm, cardId);
  if (slug) return toSafari(`https://www.cardmarket.com/es/Pokemon/Products/Singles/${slug}?${cmFilter(region, en, cardId)}${rev ? '&isReverseHolo=Y' : ''}`);
  // Sin dirección directa: búsqueda por nombre dentro de su expansión (las fichas …?idProduct= piden iniciar sesión)
  let r = q('SELECT name, cm_expansion_id exp FROM cm_products WHERE cm_product_id = ?', [cm])[0];
  if (!r && HAS_EXTRA) r = q('SELECT name, cm_expansion_id exp FROM cm_extra WHERE cm_product_id = ?', [cm])[0];
  const nm = ((r || {}).name || '').replace(/\s*\[.*?\]\s*/g, ' ').trim();
  return toSafari('https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=' + encodeURIComponent(nm || '') + (r && r.exp ? '&idExpansion=' + r.exp : '') + '&' + cmFilter(region, en, cardId));
}
function cmSlugify(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’`.]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
// Nombre del set y código de la carta tal como salen en las direcciones de Cardmarket, cuando no coinciden con los de TCGdex
// (contrastados con direcciones reales de Cardmarket). s: set, c: código, v0: ese set no numera las versiones repetidas (-V1, -V2)
const CM_SETS = {
  base5: { c: 'TR', v0: 1 }, gym1: { c: 'GH', v0: 1 }, gym2: { c: 'GC', v0: 1 }, neo1: { c: 'NG', v0: 1 }, neo2: { c: 'NDI', v0: 1 }, neo3: { c: 'NR', v0: 1 }, neo4: { c: 'NDE', v0: 1 }, ecard1: { v0: 1 },
  ex1: { s: 'EX-Ruby-Sapphire' }, ex2: { s: 'EX-Sandstorm' }, ex3: { s: 'EX-Dragon' }, ex4: { s: 'EX-Team-Magma-vs-Team-Aqua' }, ex5: { s: 'EX-Hidden-Legends' }, ex6: { s: 'EX-FireRed-LeafGreen', c: 'FL' },
  ex7: { s: 'EX-Team-Rocket-Returns', c: 'TRR' }, ex8: { s: 'EX-Deoxys' }, ex9: { s: 'EX-Emerald' }, ex10: { s: 'EX-Unseen-Forces' }, ex11: { s: 'EX-Delta-Species' }, ex12: { s: 'EX-Legend-Maker' },
  ex13: { s: 'EX-Holon-Phantoms' }, ex14: { s: 'EX-Crystal-Guardians' }, ex15: { s: 'EX-Dragon-Frontiers' }, ex16: { s: 'EX-Power-Keepers' },
  pop1: { c: 'POP1' }, pop2: { c: 'POP2' }, pop3: { c: 'POP3' }, pop4: { c: 'POP4' }, pop5: { c: 'POP5' }, pop6: { c: 'POP6' }, pop7: { c: 'POP7' }, pop8: { c: 'POP8' }, pop9: { c: 'POP9' },
  dp7: { c: 'STF' }, hgss1: { v0: 1 }, hgss2: { v0: 1 }, hgss3: { c: 'UD', v0: 1 }, hgss4: { c: 'TM', v0: 1 }, col1: { c: 'CL', v0: 1 },
  sv10: { s: 'Destined-Rivals' }, 'swsh10.5': { s: 'Pokemon-GO' }, bwp: { c: 'BW' }, smp: { c: '' }, swshp: { c: '' },
  'swsh9tg': { s: 'Brilliant-Stars', c: 'BRS' }, 'swsh10tg': { s: 'Astral-Radiance', c: 'ASR' }, 'swsh11tg': { s: 'Lost-Origin', c: 'LOR' }, 'swsh12tg': { s: 'Silver-Tempest', c: 'SIT' }, 'swsh12.5gg': { s: 'Crown-Zenith', c: 'CRZ' },
  sma: { s: 'Hidden-Fates', c: 'HIF' },
};
// Desde Cielos Evolutivos, Cardmarket escribe el número con tres cifras (EVS094); TCGdex no siempre (94)
const CM_PAD3 = new Set(['swsh7', 'swsh8', 'swsh9', 'swsh10', 'swsh10.5', 'swsh11', 'swsh12']);
function cmSlug(cm, cardId) {
  try {
    const r = q(`SELECT p.name, p.cm_expansion_id AS exp, c.local_id, s.set_id, s.name_en, s.abbr, s.region FROM cm_products p
      JOIN card_variants v ON v.cm_product_id = p.cm_product_id JOIN cards c ON c.card_id = v.card_id JOIN sets s ON s.set_id = c.set_id
      WHERE p.cm_product_id = ? AND (s.cm_expansion_id = p.cm_expansion_id OR s.cm_expansion_id IS NULL OR s.set_id = 'swsh10.5') ORDER BY c.card_id = ? DESC LIMIT 1`, [cm, cardId || ''])[0];
    if (!r || !r.local_id || r.region === 'asia') return null;   // japonesas: los nombres de set no cuadran, mejor búsqueda
    const sid = baseId(r.set_id), m = CM_SETS[sid] || {}, set = m.s || cmSlugify(r.name_en), code = m.c != null ? m.c : r.abbr;
    if (!set || code == null || /:/.test(code)) return null;
    if (!m.s && !q('SELECT 1 x FROM sets WHERE set_id = ? AND cm_expansion_id IS NOT NULL', [r.set_id]).length) return null;   // set sin expansión propia: su nombre no es el de Cardmarket
    const vers = m.v0 ? [] : q('SELECT cm_product_id FROM cm_products WHERE cm_expansion_id = ? AND name = ? ORDER BY cm_product_id', [r.exp, r.name]).map(x => x.cm_product_id);
    // Se quitan solo los ataques del final: «Garchomp [C] LV.X [Healing Breath | Dragon Rush]» → Garchomp-C-LVX
    const base = cmSlugify(r.name.replace(/\s*\[(?!(?:.{1,3}|Top|Bottom)\]$)[^\]]*\]\s*$/, ''));
    const v = vers.length > 1 ? `-V${vers.indexOf(cm) + 1}` : '';
    let n = r.local_id;
    if (CM_PAD3.has(sid) && /^\d+$/.test(n)) n = n.padStart(3, '0');
    if (sid === 'col1') n = n.replace(/^SL(\d)$/, 'SL0$1');
    return `${set}/${base}${v}-${code}${n}`;
  } catch (e) { return null; }  // base de datos antigua sin código de set
}
function cmLink(v, c) {
  const region = (c && c.region) || (c && c.card_id && (q('SELECT s.region FROM cards c JOIN sets s USING(set_id) WHERE card_id=?', [c.card_id])[0] || {}).region) || 'int';
  if (v && v.cm_product_id) return cmProductLink(v.cm_product_id, region, isRevHolo(v), isEn(c && c.card_id), c && c.card_id);
  return toSafari('https://www.cardmarket.com/es/Pokemon/Products/Singles?searchString=' + encodeURIComponent((c && (c.name_en || c.name)) || ''));
}
function cardImg(c, size, cls, alt) { return CUSTOM_IMG[c.card_id] ? `<img ${cls ? `class="${cls}"` : ''} alt="${esc(alt || '')}" src="${CUSTOM_IMG[c.card_id]}">` : imgTag(c.image_base, size, cls, alt || '', `data-cid="${esc(c.card_id)}" data-sz="${size}" onload="if(window.imgOk)imgOk(this)"`, c.card_id); }
async function loadCustomImgs() {
  const d = await idb();
  await new Promise(r => { const req = d.transaction('files').objectStore('files').openCursor(); req.onsuccess = () => { const cur = req.result; if (!cur) return r(); if (String(cur.key).startsWith('img:')) CUSTOM_IMG[String(cur.key).slice(4)] = cur.value; cur.continue(); }; req.onerror = () => r(); });
}
function resizeImage(file) {
  return new Promise((res, rej) => {
    const im = new Image(); im.onload = () => {
      const k = Math.min(1, 600 / im.height), cv = document.createElement('canvas');
      cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      let u = cv.toDataURL('image/webp', 0.82); if (!u.startsWith('data:image/webp')) u = cv.toDataURL('image/jpeg', 0.85);
      URL.revokeObjectURL(im.src); res(u);
    }; im.onerror = () => rej(new Error('No se pudo leer la imagen')); im.src = URL.createObjectURL(file);
  });
}


// Fotos de una carta, por orden: primero las de su idioma y, solo si no hay ninguna, las de otro (y entonces se avisa: photoLang).
// Español: TCGdex en español → pokemon.com o WikiDex en español (IMG_ES, ver fotos_idioma.py) → inglés.
// Inglés: TCGdex en inglés → reserva (IMG_FB: en los sets internacionales esas fotos son inglesas) → español.
function imgList(base, size, cardId) {
  const id = cardId || '', f = '/' + size + '.webp', fb = id ? fbImg(id) : '', own = (window.IMG_ES || {})[id];
  if (!base) return [own, fb].filter(Boolean);
  if (!base.includes('/en/')) return [base + f, fb].filter(Boolean);
  const en = base + f, es = base.replace('/en/', '/es/') + f, L = id ? SET_LANG[setOf(id)] : 'es';
  return (L === 'en' ? [en, fb, es] : L === 'fr' ? [base.replace('/en/', '/fr/') + f, en, fb] : own ? [own, es, en, fb] : [es, en, fb]).filter(Boolean);
}
// Idioma de la foto que se está viendo, por su dirección
function photoLang(u, cardId) {
  const m = String(u).match(/assets\.tcgdex\.net\/([a-z-]+)\//); if (m) return m[1];
  if (/^data:|^blob:/.test(u)) return '';
  if (/img\/es\//.test(u)) return 'es';
  const L = SET_LANG[setOf(cardId)];
  return L === 'es' || L === 'en' || L === 'fr' ? 'en' : L || '';   // la reserva: inglesa en lo internacional, del mismo idioma en lo asiático
}
const LANG_N = { es: 'español', en: 'inglés', ja: 'japonés', fr: 'francés', de: 'alemán', it: 'italiano', pt: 'portugués' };
function markPhotoLang(el, id) {
  const want = SET_LANG[setOf(id)], got = photoLang(el.currentSrc || el.src, id), bad = want && got && got !== want;
  const t = el.closest('.tile'), n = t && t.querySelector('.num'), h = el.closest('.cardhero'), note = h && h.querySelector('.flnote');
  if (n) { if (bad) n.dataset.fl = got.toUpperCase(); else delete n.dataset.fl; }
  if (note) { note.hidden = !bad; note.textContent = bad ? `Foto en ${LANG_N[got] || got}: no hay ninguna en ${LANG_N[want] || want} de esta carta` : ''; }
}
const IMG_ERR = "var l=(this.dataset.fb||'').split('|').filter(Boolean);if(l.length){this.src=l.shift();this.dataset.fb=l.join('|')}else{if(window.imgRescue&&imgRescue(this))return;this.style.visibility='hidden';var n=this.parentNode&&this.parentNode.querySelector('.fbn');if(n)n.style.display='';if(window.noImg)noImg(this)}";
function imgTag(base, size, cls, alt, extra = '', cardId = null) {
  const L = imgList(base, size, cardId), src = L[0], fb = L.slice(1).join('|');
  if (!src) return cls ? `<div class="${cls}"></div>` : '';
  return `<img ${cls ? `class="${cls}"` : ''} loading="lazy" alt="${esc(alt)}" src="${esc(src)}" data-fb="${esc(fb)}" onerror="${IMG_ERR}" ${extra}>`;
}

/* ---------- ninguna carta sin imagen ----------
   Si fallan la foto de TCGdex (español e inglés) y la de reserva, se prueba, por este orden:
   1) la misma carta en TCGdex en otros idiomas (francés, alemán, italiano, portugués);
   2) la misma ilustración en otra edición: mismo ilustrador y mismo Pokémon/nombre (primero sets en español, luego japoneses).
   Si aun así no hay foto, la carta se apunta en «Cartas sin imagen» para ponerle tu foto o un enlace. */
const NOIMG_KEY = '9b.noimg';
let IX_ILL = false;
let NOIMG = null;
function noImgList() { if (!NOIMG) { try { NOIMG = JSON.parse(localStorage.getItem(NOIMG_KEY) || '{}') || {}; } catch (e) { NOIMG = {}; } } return NOIMG; }
function noImgSave(o) { NOIMG = o; try { localStorage.setItem(NOIMG_KEY, JSON.stringify(o)); } catch (e) {} }
function imgOk(el) { const id = el.dataset.cid; if (!id) return; markPhotoLang(el, id); const o = noImgList(); if (o[id]) { delete o[id]; noImgSave(o); } }
function noImg(el) { const id = el.dataset.cid; if (!id) return; const o = noImgList(); if (!o[id]) { o[id] = Date.now(); noImgSave(o); } }
function twinUrls(cardId, size) {
  if (!DB) return [];
  const c = q('SELECT card_id, image_base, name_en, illustrator, dex_id FROM cards WHERE card_id = ?', [cardId])[0];
  if (!c) return [];
  const out = [];
  if (c.image_base && c.image_base.includes('/en/')) ['fr', 'de', 'it', 'pt'].forEach(l => out.push(c.image_base.replace('/en/', '/' + l + '/') + '/' + size + '.webp'));
  if (c.illustrator && (c.name_en || c.dex_id)) {
    if (!IX_ILL) { try { DB.run('CREATE INDEX IF NOT EXISTS ix_cards_ill ON cards(illustrator)'); } catch (e) {} IX_ILL = true; }
    const by = c.name_en ? 'c.name_en = ?' : 'c.dex_id = ?';
    q(`SELECT c.card_id, c.image_base FROM cards c JOIN sets s USING (set_id) WHERE c.card_id <> ? AND c.illustrator = ? AND ${by} AND c.set_id NOT LIKE '%~en'
       ORDER BY (s.lang = ?) DESC, (s.region = 'int') DESC, (s.lang = 'ja') DESC, s.release_date DESC LIMIT 8`, [cardId, c.illustrator, c.name_en || c.dex_id, SET_LANG[setOf(cardId)] || 'es']).forEach(t => {
      if (CUSTOM_IMG[t.card_id]) out.push(CUSTOM_IMG[t.card_id]);
      out.push(...imgList(t.image_base, size, t.card_id));
    });
  }
  return [...new Set(out)];
}
function imgRescue(el) {
  const id = el.dataset.cid;
  if (!id || el.dataset.rs) return false;
  el.dataset.rs = '1';
  const tried = el.getAttribute('src'), list = twinUrls(id, el.dataset.sz || 'low').filter(u => u !== tried);
  if (!list.length) return false;
  el.title = 'Foto de otro idioma o de otra edición con la misma ilustración';
  el.dataset.fb = list.slice(1).join('|');
  el.src = list[0];
  return true;
}
// Comprueba una carta sin pintarla: true si alguna foto carga
function probeCard(c) {
  if (CUSTOM_IMG[c.card_id]) return Promise.resolve(true);
  const first = imgList(c.image_base, 'low', c.card_id);
  let rest = null;
  return new Promise(res => {
    const im = new Image(), next = () => {
      if (!first.length && rest == null) { rest = twinUrls(c.card_id, 'low'); first.push(...rest); }
      const u = first.shift(); if (!u) return res(false); im.src = u;
    };
    im.onload = () => res(true); im.onerror = next; next();
  });
}
/* ---------- colección (localStorage) ---------- */
function loadCol() {
  try { const c = JSON.parse(localStorage.getItem(STORE_KEY)); if (c && c.cards) return Object.assign({ sealed: {}, alerts: {}, illustrators: {}, purchases: [], sell: {}, master: {}, extra: {} }, c); } catch (e) {}
  return { cards: {}, sealed: {}, alerts: {}, illustrators: {}, purchases: [], sell: {}, master: {}, extra: {} };
}
let COL = loadCol();
/* ---------- cambios carta a carta: lo que cambias en un dispositivo no pisa lo de otro ----------
   Cada cosa de la colección (una carta, un sellado, una compra…) guarda cuándo cambió (_mt) y, si la borras,
   cuándo se borró (_del). Al sincronizar se juntan las dos copias cosa a cosa: gana el cambio más reciente. */
const META_KEYS = new Set(['updatedAt', '_mt', '_del']), OBJ_LISTS = new Set(['purchases', 'openings', 'goals']);
function itemsOf(col) {
  const m = new Map();
  for (const [k, v] of Object.entries(col || {})) {
    if (META_KEYS.has(k)) continue;
    if (Array.isArray(v) && !OBJ_LISTS.has(k) && v.every(x => !x || typeof x !== 'object')) m.set('@' + k, v);   // lista simple (p. ej. avisos de lanzamientos)
    else if (Array.isArray(v)) v.forEach(x => { if (x && typeof x === 'object') { if (x.id == null) x.id = Date.now() + Math.random(); m.set(k + '#' + x.id, x); } });
    else if (v && typeof v === 'object') for (const [i, x] of Object.entries(v)) m.set(k + '|' + i, x);
    else m.set('@' + k, v);
  }
  return m;
}
function splitKey(key) {
  if (key[0] === '@') return ['s', key.slice(1), null];
  const a = key.indexOf('#'), b = key.indexOf('|');
  if (a > 0 && (b < 0 || a < b)) return ['a', key.slice(0, a), key.slice(a + 1)];
  return ['m', key.slice(0, b), key.slice(b + 1)];
}
function setItem(col, key, val) {
  const [t, k, i] = splitKey(key);
  if (t === 's') col[k] = val;
  else if (t === 'a') { col[k] ||= []; const j = col[k].findIndex(x => x && String(x.id) === i); if (j >= 0) col[k][j] = val; else col[k].push(val); }
  else { col[k] ||= {}; col[k][i] = val; }
}
function delItem(col, key) {
  const [t, k, i] = splitKey(key);
  if (t === 's') delete col[k];
  else if (t === 'a') { if (Array.isArray(col[k])) col[k] = col[k].filter(x => !(x && String(x.id) === i)); }
  else if (col[k]) delete col[k][i];
}
let SNAP = null;
const snapOf = col => { const s = new Map(); itemsOf(col).forEach((v, k) => s.set(k, JSON.stringify(v))); return s; };
function trackChanges() {
  if (!SNAP) SNAP = snapOf(COL);
  const now = Date.now(), cur = itemsOf(COL), gone = [];
  COL._mt ||= {}; COL._del ||= {};
  for (const [k, v] of cur) {
    if (!SNAP.has(k) && k.startsWith('cards|') && v && typeof v === 'object' && !v.added) v.added = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);   // desde cuándo la tienes
    if (SNAP.get(k) !== JSON.stringify(v)) { COL._mt[k] = now; delete COL._del[k]; }
  }
  for (const [k, j] of SNAP) if (!cur.has(k)) { COL._del[k] = now; delete COL._mt[k]; try { gone.push([k, JSON.parse(j)]); } catch (e) {} }
  const old = now - 90 * 864e5; for (const [k, t] of Object.entries(COL._del)) if (t < old) delete COL._del[k];
  SNAP = snapOf(COL);
  return gone;
}
// Junta dos copias de la colección cosa a cosa
function mergeDocs(L, R) {
  if (!R) return L; if (!L) return R;
  const Li = itemsOf(L), Ri = itemsOf(R), Lm = L._mt || {}, Rm = R._mt || {}, Ld = L._del || {}, Rd = R._del || {};
  const lt = L.updatedAt || 0, rt = R.updatedAt || 0;
  const out = { _mt: {}, _del: {} };
  for (const src of [R, L]) for (const [k, v] of Object.entries(src)) if (!META_KEYS.has(k) && v && typeof v === 'object' && !(k in out)) out[k] = Array.isArray(v) ? [] : {};
  const keys = new Set([...Li.keys(), ...Ri.keys(), ...Object.keys(Ld), ...Object.keys(Rd)]);
  for (const k of keys) {
    const le = Li.has(k) ? (Lm[k] || 0) : -1, re = Ri.has(k) ? (Rm[k] || 0) : -1, ld = Ld[k] || -1, rd = Rd[k] || -1;
    const del = Math.max(ld, rd), ex = Math.max(le, re);
    if (del > ex) { out._del[k] = del; continue; }
    if (le < 0 && re < 0) continue;
    // a igualdad (copias antiguas sin fecha), gana la copia guardada más tarde
    const useL = le > re || (le === re && lt >= rt);
    setItem(out, k, structuredClone(useL ? Li.get(k) : Ri.get(k)));
    if (ex > 0) out._mt[k] = ex;
  }
  out.updatedAt = Math.max(lt, rt);
  return out;
}
const sameDoc = (a, b) => { const x = Object.assign({}, a, { updatedAt: 0 }), y = Object.assign({}, b, { updatedAt: 0 }); return JSON.stringify(itemsOfSorted(x)) === JSON.stringify(itemsOfSorted(y)); };
const itemsOfSorted = c => [...itemsOf(structuredClone(c)).entries()].sort((a, b) => a[0] < b[0] ? -1 : 1);

/* ---------- papelera: lo borrado se guarda 30 días en este dispositivo ---------- */
const TRASH_KEY = '9b.trash', TRASH_KINDS = /^(cards|sealed|alerts|sealedAlerts|extra|sell)\||^(purchases|openings|goals)#/;
const trashGet = () => { try { return JSON.parse(localStorage.getItem(TRASH_KEY) || '[]'); } catch (e) { return []; } };
function trashAdd(gone) {
  const keep = gone.filter(([k]) => TRASH_KINDS.test(k)); if (!keep.length) return [];
  const t = trashGet().concat(keep.map(([k, v]) => ({ k, v, at: Date.now() }))).filter(x => x.at > Date.now() - 30 * 864e5).slice(-400);
  try { localStorage.setItem(TRASH_KEY, JSON.stringify(t)); } catch (e) {}
  return keep;
}
function trashRestore(keys) {
  const t = trashGet(), ks = new Set(keys);
  t.filter(x => ks.has(x.k + '@' + x.at)).forEach(x => setItem(COL, x.k, x.v));
  try { localStorage.setItem(TRASH_KEY, JSON.stringify(t.filter(x => !ks.has(x.k + '@' + x.at)))); } catch (e) {}
  saveCol(); if (DB) route();
}
function toastUndo(msg, fn) {
  document.querySelectorAll('.toast.undo').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast undo'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite');
  t.innerHTML = `<span>${esc(msg)}</span><button type="button">Deshacer</button>`;
  t.querySelector('button').onclick = () => { t.remove(); fn(); };
  document.body.appendChild(t); setTimeout(() => t.remove(), 6000);
}
const trashLabel = (k, v) => {
  const [t, kind, id] = splitKey(k);
  if (kind === 'cards') { const r = DB ? q(`SELECT ${NAME} n, COALESCE(s.name_es,s.name_en,s.name_ja) sn FROM cards c JOIN sets s USING(set_id) WHERE card_id=?`, [id])[0] : null; return ['Carta', r ? `${r.n} · ${r.sn}` : id]; }
  if (kind === 'sealed' || kind === 'sealedAlerts') { const r = DB ? q('SELECT name FROM cm_products WHERE cm_product_id=?', [+id])[0] : null; return [kind === 'sealed' ? 'Sellado' : 'Objetivo de sellado', r ? r.name : id]; }
  if (kind === 'purchases') return ['Gasto', `${v.desc || ''} · ${eur(v.price || 0)}`];
  if (kind === 'openings') return ['Apertura', `${v.packs} sobres · ${v.d || ''}`];
  if (kind === 'alerts') return ['Deseo', v.card || id];
  if (kind === 'goals') return ['Meta', v.type === 'set' ? 'Acabar un set' : 'Komiya del año'];
  if (kind === 'extra') return ['Carta japonesa', id];
  if (kind === 'sell') return ['En venta', id];
  return [kind, id];
};
function viewTrash() {
  const t = trashGet().slice().reverse();
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/settings" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Papelera</h1></div>
    <span class="muted">Lo que has borrado en este dispositivo en los últimos 30 días.</span>
    ${t.length ? `<div class="list">${t.map(x => { const [ty, lb] = trashLabel(x.k, x.v); return `<div class="item"><div class="col" style="flex:1;min-width:0;gap:2px"><b class="ell">${esc(lb)}</b><span class="muted">${esc(ty)} · borrado el ${new Date(x.at).toLocaleDateString('es-ES')}</span></div><button class="pill" data-tr="${esc(x.k + '@' + x.at)}">Recuperar</button></div>`; }).join('')}</div>
      <button class="btn sec" id="trempty">Vaciar la papelera</button>` : '<div class="card muted">La papelera está vacía.</div>'}</div>`;
  $view.querySelectorAll('[data-tr]').forEach(b => b.onclick = () => { trashRestore([b.dataset.tr]); toast('Recuperado'); location.hash = '#/papelera'; viewTrash(); });
  const e = document.getElementById('trempty'); if (e) e.onclick = () => { if (!confirm('¿Vaciar la papelera? No se podrá recuperar.')) return; localStorage.removeItem(TRASH_KEY); viewTrash(); };
}

function saveCol() {
  const gone = trashAdd(trackChanges());
  COL.updatedAt = Date.now(); localStorage.setItem(STORE_KEY, JSON.stringify(COL)); if (typeof schedulePush === 'function') schedulePush();
  const big = gone.filter(([k]) => /^(cards|sealed)\||^(purchases|openings)#/.test(k));
  if (big.length) { const at = trashGet().slice(-gone.length).map(x => x.k + '@' + x.at).filter(k => big.some(([g]) => k.startsWith(g + '@')));
    setTimeout(() => toastUndo(big.length === 1 ? 'Borrado' : `${big.length} cosas borradas`, () => { trashRestore(at); toast('Recuperado'); }), 50); }
}

/* ---------- base de datos (IndexedDB) ---------- */
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('9bolsillos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) { const d = await idb(); return new Promise(r => { const g = d.transaction('files').objectStore('files').get(k); g.onsuccess = () => r(g.result); g.onerror = () => r(null); }); }
async function idbPut(k, v) { const d = await idb(); return new Promise((r, j) => { const t = d.transaction('files', 'readwrite'); t.objectStore('files').put(v, k); t.oncomplete = r; t.onerror = () => j(t.error); }); }
async function idbDel(k) { const d = await idb(); return new Promise(r => { const t = d.transaction('files', 'readwrite'); t.objectStore('files').delete(k); t.oncomplete = r; }); }

function openDb(bytes) {
  const db = new SQL.Database(new Uint8Array(bytes));
  const ok = db.exec("SELECT value FROM meta WHERE key='prices_date'");
  if (!ok.length) throw new Error('No parece la base de datos de 9Bolsillos');
  try { db.create_function('en9', id => isEn(id) ? 1 : 0); } catch (e) {}
  DB = db; PRICE_DATE = ok[0].values[0][0];
  EN_SETS.clear(); q('SELECT set_id, lang FROM sets').forEach(x => { SET_LANG[x.set_id] = x.lang; if (x.lang === 'en') EN_SETS.add(x.set_id); });
  for (const k in COLS) delete COLS[k];   // otra base puede traer columnas nuevas
  HAS_HISTORY = db.exec("SELECT 1 FROM sqlite_master WHERE name='history'").length > 0;
  HAS_FOIL = db.exec("SELECT 1 FROM pragma_table_info('card_variants') WHERE name='foil'").length > 0;
  HAS_EXTRA = db.exec("SELECT 1 FROM sqlite_master WHERE name='cm_extra'").length > 0;
  if (!db.exec("SELECT 1 FROM pragma_table_info('cards') WHERE name='illustrator'").length) throw new Error('Base de datos antigua: carga la versión nueva (con ilustradores)');
}

/* ---------- precios ---------- */
// Precio de referencia de una variante: reverse usa el precio holo de Cardmarket
// Modo de precio elegido en Ajustes: 'trend' (tendencia) o 'low' (oferta más baja publicada)
let PRICE_MODE = (() => { try { return localStorage.getItem('9b.priceMode') || 'trend'; } catch (e) { return 'trend'; } })();
const PRICE_LABEL = () => PRICE_MODE === 'low' ? 'Oferta más baja en Cardmarket' : 'Tendencia en Cardmarket';
/* ---------- precio real: la oferta más baja que tú has visto en Cardmarket (Atajo «Precio a 9B») ---------- */
const REAL_DAYS = 45;   // a partir de aquí se considera antiguo y se vuelve a la tendencia
const realKey = (cm, rev) => cm + (rev ? '|r' : '');
// Si Cardmarket/TCGdex no permiten separar dos cartas y comparten producto, el precio real se guarda por carta (cm@carta), no por producto
const realCm = v => !v || !v.cm_product_id ? null : (v.ambiguous || String(v.card_id).includes('~en-')) && v.card_id ? v.cm_product_id + '@' + v.card_id : v.cm_product_id;
const realOf = (cm, rev) => cm ? (COL.real || {})[realKey(cm, rev)] || null : null;
const realAge = r => r ? Math.max(0, Math.round((Date.now() - new Date(r.d + 'T12:00:00')) / 864e5)) : null;
const realFresh = r => r && r.p > 0 && realAge(r) <= REAL_DAYS;
// Apuntaste que no había ninguna oferta (con o sin un valor tuyo al lado)
const noOffers = r => !!(r && r.none && realAge(r) <= REAL_DAYS);
const ageTxt = n => n === 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`;
// x: estado exacto de la oferta que viste; sin x, c es el estado mínimo con el que se buscó
function realLabel(r) {
  if (!r) return '';
  const st = r.x ? (COND_NAME[r.c] || r.c) : condTxt(r.c || 'NM');
  return r.none ? `Sin ofertas ${r.l || 'ES'} (${condTxt(r.m || r.c || 'NM')})${r.p > 0 ? ` · valor puesto a mano${r.x ? ', ' + st : ''}` : ''} · ${ageTxt(realAge(r))}`
    : `Oferta más baja ${r.l || 'ES'} (${st}) · ${ageTxt(realAge(r))}`;
}
const sheetPrice = txt => { const p = parseFloat(String(txt || '').replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return p > 0 ? Math.round(p * 100) / 100 : null; };
// Guardar a mano la oferta más baja que ves en Cardmarket: precio, estado y si no hay ninguna oferta
function saveReal(cm, rev, lang, p, cond, none) {
  COL.real ||= {};
  const e = { p, d: todayISO(), l: lang, c: cond || cmCond() }; if (cond) e.x = 1; if (none) { e.none = 1; e.m = cmCond(); }
  COL.real[realKey(cm, rev)] = e; saveCol(); toast(none ? 'Guardado: sin ofertas' : 'Precio real guardado: ' + eur(p));
}
// Estado y «No hay ofertas»: lo comparten las dos hojas de precio
function condPick(cond, none, label) {
  return `${cond === false ? '' : `<div class="col" style="gap:6px"><span class="muted" style="font-size:13px">${label}</span><div class="seg condseg" role="group" aria-label="Estado">${CONDS.map(k => `<button data-sc="${k}" class="${cond === k ? 'on' : ''}" aria-pressed="${cond === k}" aria-label="${COND_NAME[k]}">${k}</button>`).join('')}</div><span class="muted" data-scn style="font-size:13px;min-height:18px">${cond ? COND_NAME[cond] : ''}</span></div>`}
    <label class="tg"><span class="col"><b>No hay ninguna oferta</b><span class="muted" style="font-size:13px">El precio puede quedar vacío, o pon lo que crees que vale</span></span><input type="checkbox" class="sw" data-none ${none ? 'checked' : ''}></label>`;
}
function wireCond(d, cond) {
  const st = { cond: cond || null, get none() { return d.querySelector('[data-none]').checked; } };
  d.querySelectorAll('[data-sc]').forEach(b => b.onclick = () => { st.cond = st.cond === b.dataset.sc ? null : b.dataset.sc;   // tocar otra vez lo quita
    d.querySelectorAll('[data-sc]').forEach(x => { const on = x.dataset.sc === st.cond; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    d.querySelector('[data-scn]').textContent = st.cond ? COND_NAME[st.cond] : ''; });
  return st;
}
function askRealPrice(cm, rev, lang, after, sealed) { realSheet({ cm, rev, lang, after, sealed }, false); }
// Hoja para escribir el precio. Se abre sola al volver de Cardmarket (armAskReal) o con el botón ✏️
let ASK_REAL = null;
function armAskReal(cm, rev, lang, sealed) { if (cm) ASK_REAL = { cm, rev, lang, sealed, at: Date.now(), hash: location.hash }; }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !ASK_REAL) return;
  const a = ASK_REAL; ASK_REAL = null;
  if (Date.now() - a.at > 20 * 60e3 || location.hash !== a.hash) return;
  setTimeout(() => realSheet(a, true), 350);
});
function realSheet(a, back) {
  document.querySelectorAll('.rsheet').forEach(x => x.remove());
  const cur = (COL.real || {})[realKey(a.cm, a.rev)], lg = a.lang === 'EN' ? 'inglés' : (Object.values(ASIA).find(x => x[0] === a.lang) || [])[1] || 'español';
  const d = document.createElement('div'); d.className = 'rsheet';
  d.innerHTML = `<div class="rsbox" role="dialog" aria-label="Precio real"><b style="font-size:18px">${back ? '¿Cuál era la oferta más baja?' : 'Precio real'}</b>
    <span class="muted">En ${lg}${a.rev ? ', reverse holo' : ''}${a.sealed ? '' : `, en estado ${condTxt(cmCond())}`}, la más barata que has visto en Cardmarket.</span>
    <div class="row" style="gap:8px;align-items:center"><input id="rsin" type="text" inputmode="decimal" placeholder="Ej.: 115,00" value="${cur && cur.p > 0 ? String(cur.p).replace('.', ',') : ''}" style="flex:1;font-size:22px"><b style="font-size:20px">€</b></div>
    ${condPick(a.sealed ? false : cur && cur.x ? cur.c : null, cur && cur.none, 'Estado de esa oferta (opcional)')}
    <div class="row" style="gap:8px"><button class="btn" id="rsok" style="flex:1">Guardar</button><button class="btn sec" id="rsno">${back ? 'Ahora no' : 'Cancelar'}</button></div>
    ${cur ? `<button class="pill" id="rsdel" style="align-self:flex-start;font-size:13px">${cur.p > 0 ? 'Quitar mi precio real' : 'Quitar «sin ofertas»'}</button>` : ''}</div>`;
  document.body.appendChild(d);
  const st = wireCond(d, cur && cur.x ? cur.c : null);
  const inp = d.querySelector('#rsin'), close = () => d.remove();
  const done = () => { if (a.after) a.after(); else if (DB && location.hash === a.hash) route(); };
  d.onclick = ev => { if (ev.target === d) close(); };
  d.querySelector('#rsno').onclick = close;
  d.querySelector('#rsok').onclick = () => { const p = sheetPrice(inp.value); if (!p && !st.none) { inp.focus(); return; } saveReal(a.cm, a.rev, a.lang, p, st.cond, st.none); close(); done(); };
  inp.onkeydown = ev => { if (ev.key === 'Enter') d.querySelector('#rsok').click(); };
  const del = d.querySelector('#rsdel'); if (del) del.onclick = () => { delete COL.real[realKey(a.cm, a.rev)]; saveCol(); toast('Quitado'); close(); done(); };
  try { inp.focus(); } catch (e) {}
}
// Precio puesto a mano para cartas que Cardmarket no tiene (o sin precio)
const manualOf = id => { const m = (COL.manual || {})[id]; return m != null && m > 0 ? m : null; };
// Estado, fecha y «sin ofertas» del precio a mano van aparte, para que COL.manual siga siendo solo el número
const manInfo = id => (COL.manualInfo || {})[id] || null;
function manualTag(id) {
  const m = manualOf(id), x = manInfo(id); if (m == null && !(x && x.none)) return '';
  return `<span class="realtag">${m != null ? '✎ Precio puesto a mano' : '✎'}${x && x.none ? (m != null ? ' · ' : ' ') + 'Sin ofertas' : ''}${x && x.c ? ' · ' + COND_NAME[x.c] : ''}${x && x.d ? ' · ' + ageTxt(realAge(x)) : ''} · <button class="linkbtn" id="mpset">Cambiar</button></span>`;
}
// Una versión con sello que comparte producto lleva su propio precio a mano; el resto, el de la carta
const manKey = (id, v) => v && v.noPrice ? id + '|' + vkey(v) : id;
function manualSheet(cardId, after) {
  document.querySelectorAll('.rsheet').forEach(x => x.remove());
  const cur = manualOf(cardId), inf = manInfo(cardId), d = document.createElement('div'); d.className = 'rsheet';
  d.innerHTML = `<div class="rsbox" role="dialog" aria-label="Precio de mercado a mano"><b style="font-size:18px">Precio de mercado</b>
    <span class="muted">Cardmarket no da precio para esta carta. Pon lo que vale para ti (por ejemplo, lo que has visto en Wallapop, eBay o una tienda). Cuenta en el valor de tu colección.</span>
    <div class="row" style="gap:8px;align-items:center"><input id="mpin" type="text" inputmode="decimal" placeholder="Ej.: 12,50" value="${cur != null ? String(cur).replace('.', ',') : ''}" style="flex:1;font-size:22px"><b style="font-size:20px">€</b></div>
    ${condPick(inf && inf.c || null, inf && inf.none, 'Estado de la carta a ese precio (opcional)')}
    <div class="row" style="gap:8px"><button class="btn" id="mpok" style="flex:1">Guardar</button><button class="btn sec" id="mpno">Cancelar</button></div>
    ${cur != null || inf ? '<button class="pill" id="mpdel" style="align-self:flex-start;font-size:13px">Quitar lo que puse</button>' : ''}</div>`;
  document.body.appendChild(d);
  const st = wireCond(d, inf && inf.c);
  const inp = d.querySelector('#mpin'), close = () => d.remove();
  const put = (v, x) => { COL.manual ||= {}; COL.manualInfo ||= {}; if (v == null) delete COL.manual[cardId]; else COL.manual[cardId] = v;
    if (x) COL.manualInfo[cardId] = x; else delete COL.manualInfo[cardId]; saveCol(); close(); after(); };
  d.onclick = ev => { if (ev.target === d) close(); };
  d.querySelector('#mpno').onclick = close;
  d.querySelector('#mpok').onclick = () => { const v = sheetPrice(inp.value); if (!v && !st.none) { inp.focus(); return; } put(v, Object.assign({ d: todayISO() }, st.cond ? { c: st.cond } : {}, st.none ? { none: 1 } : {})); };
  inp.onkeydown = ev => { if (ev.key === 'Enter') d.querySelector('#mpok').click(); };
  const del = d.querySelector('#mpdel'); if (del) del.onclick = () => put(null);
  try { inp.focus(); } catch (e) {}
}
function vPrice(v) { if (v && v.noPrice) return v.card_id ? manualOf(manKey(v.card_id, v)) : null; const p = vPriceCM(v); return p != null ? p : (v && v.card_id ? manualOf(v.card_id) : null); }
function vPriceCM(v) {
  if (!v || v.noPrice) return null;
  { const r = realOf(realCm(v), isRevHolo(v)); if (realFresh(r)) return r.p; }
  if (isRevHolo(v)) return PRICE_MODE === 'low' ? (v.low_holo ?? v.trend_holo ?? v.avg30_holo ?? null) : (v.trend_holo ?? v.avg30_holo ?? v.low_holo ?? null);
  return PRICE_MODE === 'low' ? (v.low ?? v.trend ?? v.avg30 ?? null) : (v.trend ?? v.avg30 ?? v.low ?? null);
}
function rPrice(r) {
  if (!r) return null;
  { const x = realOf(r.cm_product_id, false); if (realFresh(x)) return x.p; }
  return PRICE_MODE === 'low' ? (r.low ?? r.trend ?? r.avg30 ?? null) : (r.trend ?? r.avg30 ?? r.low ?? null);
}
let HAS_FOIL = false, HAS_EXTRA = false;
const VSQL_ = () => `SELECT v.card_id, v.cm_product_id, v.variant, v.subtype, v.stamp, v.ambiguous,${HAS_FOIL ? ' v.foil, v.langs,' : ''}
  p.low, p.trend, p.avg, p.avg1, p.avg7, p.avg30, p.low_holo, p.trend_holo, p.avg7_holo, p.avg30_holo
  FROM card_variants v LEFT JOIN prices p ON p.cm_product_id = v.cm_product_id`;
function variantsOf(cardIds) {
  if (!cardIds.length) return {};
  const out = {};
  for (let i = 0; i < cardIds.length; i += 400) {
    const part = cardIds.slice(i, i + 400);
    q(`${VSQL_()} WHERE v.card_id IN (${part.map(() => '?').join(',')})`, part).forEach(v => (out[v.card_id] ||= []).push(v));
  }
  Object.values(out).forEach(markPatterns);
  return out;
}
// Tipos de foil que indica TCGdex (Poké Ball, Master Ball, cosmos…)
const FOILS = { pokeball: 'Poké Ball', masterball: 'Master Ball', greatball: 'Super Ball', ultraball: 'Ultra Ball', loveball: 'Love Ball', friendball: 'Friend Ball',
  quickball: 'Quick Ball', duskball: 'Dusk Ball', cosmos: 'Cosmos', tinsel: 'Tinsel', 'cracked-ice': 'Cracked Ice', energy: 'Energía', rainbow: 'Arcoíris', gold: 'Oro',
  league: 'Liga', galaxy: 'Galaxia', starlight: 'Starlight', mirror: 'Espejo', 'team-rocket': 'Team Rocket', glitter: 'Brillo', 'player-reward': 'Player Rewards', 'professor-program': 'Professor Program' };
// Una reverse comparte producto con la carta normal (precio "reverse" de ese producto) o tiene producto propio en Cardmarket (precio principal)
const isRevHolo = v => !!v && v.variant === 'reverse' && v.ownProduct !== true;
const PATTERNS = ['Poké Ball', 'Master Ball'];
function markPatterns(vs) {
  const shared = new Set(vs.filter(v => v.variant !== 'reverse').map(v => v.cm_product_id));
  const own = vs.filter(v => v.variant === 'reverse' && !shared.has(v.cm_product_id) && shared.size);
  own.forEach(v => { v.ownProduct = true; });
  if (!HAS_FOIL || !vs.some(v => v.foil)) own.sort((a, b) => a.cm_product_id - b.cm_product_id).forEach((v, i) => { v.pattern = PATTERNS[i] || ('patrón ' + (i + 1)); });
  // Una versión con sello en la misma página de Cardmarket que la carta normal no tiene precio propio: mejor sin precio que con el de la otra
  const plain = new Set(vs.filter(v => !v.stamp).map(v => v.cm_product_id));
  vs.forEach(v => { if (v.stamp && plain.has(v.cm_product_id)) v.noPrice = true; });
  vs.forEach(v => { if (v.foil) v.pattern = FOILS[v.foil] || v.foil; if (v.langs && !v.langs.split(',').includes('es') && !isEn(v.card_id)) v.notEs = true; });
}
const slugTxt = t => t.replace(/-/g, ' ').replace(/\b[a-z]/g, m => m.toUpperCase());
const SUBTYPES = { shadowless: 'Shadowless', unlimited: 'Unlimited', '1999-2000-copyright': 'Copyright 1999-2000', 'missing-expansion-symbol': 'Sin símbolo del set' };
const STAMPS = { '1st-edition': '1ª edición', 'set-logo': 'Sello del set', staff: 'Staff', 'pre-release': 'Presentación', jumbo: 'Gigante', 'pokemon-center': 'Pokémon Center', 'player-rewards-program': 'Player Rewards',
  'regional-championships': 'Campeonato regional', 'national-championships': 'Campeonato nacional', 'state-championships': 'Campeonato estatal', 'city-championships': 'Campeonato local', '30th-anniversary': '30 aniversario', '25th-celebration': '25 aniversario', snowflake: 'Copo de nieve' };
const vLabel = v => [v.pattern ? (v.variant === 'reverse' ? 'Reverse ' : v.variant === 'holo' ? 'Holo ' : '') + v.pattern : v.variant === 'normal' ? 'Normal' : v.variant === 'reverse' ? 'Reverse holo' : v.variant === 'holo' ? 'Holo' : v.variant || 'Estándar',
  v.subtype && (SUBTYPES[v.subtype] || slugTxt(v.subtype)), v.stamp && v.stamp.split(',').map(x => STAMPS[x] || slugTxt(x)).join(' + ')].filter(Boolean).join(' · ');
/* ---------- copias: idioma, estado y gradeo de cada ejemplar ---------- */
const COPY_LANGS = ['ES', 'EN', 'JP', 'FR', 'DE', 'IT', 'PT', 'KO', 'ZH', 'ID', 'TH'];
const CONDS = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
const GRADERS = ['PSA', 'BGS', 'CGC', 'PCA', 'GradingClub', 'Otra'];
function copiesOf(id) {
  const e = COL.cards[id]; if (!e) return [];
  if (e.copies && e.copies.length) return e.copies;
  return Array.from({ length: e.qty || 1 }, () => ({ lang: null, cond: null, buy: e.buy ?? null }));
}
// Valor de tus copias: las gradeadas con valor puesto a mano cuentan ese valor; el resto, el precio de la carta
function cardValue(id, p) { return copiesOf(id).reduce((t, c) => t + (c.grader && c.gval != null ? c.gval : (p || 0)), 0); }
function cardCost(id, p) { let cost = 0, val = 0; copiesOf(id).forEach(c => { if (c.buy != null && (p != null || c.gval != null)) { cost += c.buy; val += c.grader && c.gval != null ? c.gval : p; } }); return [cost, val]; }
function copyBadge(id) {
  const cs = copiesOf(id).filter(c => c.lang || c.grader); if (!cs.length) return '';
  const g = cs.find(c => c.grader); return g ? `${g.grader} ${g.grade || ''}`.trim() : [...new Set(cs.map(c => c.lang))].join('/');
}
function cheapest(vs, id) { let b = null; (vs || []).forEach(v => { const p = vPrice(v); if (p != null && (b == null || p < b)) b = p; }); return b != null ? b : (id ? manualOf(id) : null); }
const ownPrice = (id, vs) => { const p = vPrice(ownedVariant(id, vs)); return p != null ? p : manualOf(id); };
function ownedVariant(cardId, vs) {
  const e = COL.cards[cardId]; if (!e) return null;
  return (vs || []).find(v => v.cm_product_id === e.cm && (v.variant || '') === (e.variant || '')) || (vs || []).find(v => v.cm_product_id === e.cm) || (vs || [])[0] || null;
}

/* ---------- historial ---------- */
function historyFor(ids) {
  if (!ids.length || !HAS_HISTORY) return [];
  const out = [];
  for (let i = 0; i < ids.length; i += 400) {
    const part = ids.slice(i, i + 400);
    out.push(...q(`SELECT cm_product_id, day, trend_c, trend_holo_c FROM history WHERE cm_product_id IN (${part.map(() => '?').join(',')}) ORDER BY day`, part));
  }
  return out;
}
let CHART_PTS = [];
// Las demás gráficas (ficha de carta, sellado…) se activan solas al aparecer
let TIDY_Q = 0;
new MutationObserver(() => { document.querySelectorAll('#view .chartwrap:not([data-w])').forEach(w => wireChart(w)); document.querySelectorAll('#view img[data-holo]:not(.hfx)').forEach(holoFx); if (!TIDY_Q) TIDY_Q = requestAnimationFrame(() => { TIDY_Q = 0; tidyView($view); }); }).observe(document.getElementById('view') || document.body, { childList: true, subtree: true });
// Tocar o arrastrar sobre la gráfica enseña el valor de ese día
function wireChart(root, onPoint) {
  const wrap = root && (root.classList && root.classList.contains('chartwrap') ? root : root.querySelector('.chartwrap')); if (!wrap || wrap.dataset.w) return; wrap.dataset.w = 1;
  const cur = wrap.querySelector('.cursor'), lab = cur.querySelector('span'), pts = JSON.parse(wrap.dataset.pts || '[]'); if (pts.length < 2) return;
  const show = ev => { const r = wrap.getBoundingClientRect(), x = Math.max(0, Math.min(r.width, (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left));
    const i = Math.round(x / r.width * (pts.length - 1)), p = pts[i]; cur.hidden = false; cur.style.left = (i / (pts.length - 1) * 100) + '%';
    const dot = cur.querySelector('.cdot'), ys = JSON.parse(wrap.dataset.ys || '[]'); if (dot && ys[i] != null) dot.style.top = ys[i] + 'px';
    if (navigator.vibrate && wrap._i !== undefined && wrap._i !== i && ev.pointerType === 'touch') navigator.vibrate(2); wrap._i = i;
    lab.textContent = dayToStr(p[0]) + (onPoint ? '' : ' · ' + eur(p[1])); if (onPoint) onPoint(p, pts[0]); };
  const hide = () => { cur.hidden = true; if (onPoint) onPoint(null); };
  wrap.addEventListener('pointerdown', show); wrap.addEventListener('pointermove', ev => { if (ev.buttons || ev.pointerType !== 'mouse' || !cur.hidden) show(ev); });
  wrap.addEventListener('pointerleave', hide); wrap.addEventListener('pointerup', () => setTimeout(hide, 1200)); wrap.addEventListener('touchmove', show, { passive: true });
}
/* ---------- detalles visuales: brillo holo, carta conseguida, set completo ---------- */
const REDUCED = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } })();
// Textura holo de cada carta, según su rareza y el tipo de lámina de la versión (como en la carta física).
// Devuelve "textura zona": zona = art (solo la ilustración), noart (todo menos la ilustración, reverse) o full (carta entera).
const BALLS = ['pokeball', 'friendball', 'loveball', 'quickball', 'masterball', 'duskball', 'energy', 'team-rocket', 'league', 'player-reward'];
function holoStyle(c, v) {
  const r = (c.rarity || '').toLowerCase(), f = (v && v.foil) || '', vr = (v && v.variant) || '';
  if (vr === 'reverse') return (BALLS.includes(f) ? 'ball' : f === 'cosmos' ? 'cosmos' : f === 'cracked-ice' ? 'ice' : ['galaxy', 'tinsel', 'firework'].includes(f) ? 'galaxy' : 'sheen') + ' noart';
  if (vr === 'metal') return 'metal full';
  if (vr === 'lenticular') return 'rainbow full';
  if (/hyper|gold/.test(r) || f === 'gold') return 'gold full';
  if (/special illustration|mega attack/.test(r)) return 'etched full';
  if (/illustration|character (super )?rare/.test(r)) return 'illus full';
  if (/shiny|shining/.test(r)) return 'shiny full';
  if (/secret|black white|futuristic|amazing|rgb/.test(r) || f === 'rainbow') return 'rainbow full';
  if (/radiant/.test(r)) return 'radiant full';
  if (/ace spec/.test(r)) return 'galaxy full';
  if (/ultra rare|full art|vmax|vstar|triple/.test(r)) return 'etched full';
  if (/holo rare v\b|double rare|legend/.test(r)) return 'sun full';
  const holo = /holo|lv\.x|prime|classic/.test(r) || vr === 'holo';
  if (!holo) return '';
  return (f === 'cosmos' ? 'cosmos' : f === 'cracked-ice' ? 'ice' : f === 'galaxy' || f === 'tinsel' ? 'galaxy' : 'beam') + ' art';
}
// Ventana de la ilustración: las cartas antiguas la tienen algo más pequeña
const artBox = d => (d || '9999') < '2003' ? '--ax:11.5%;--ay:10%;--aw:77%;--ah:36.5%' : '--ax:8%;--ay:10.5%;--aw:84%;--ah:39.5%';
let ORI_ON = false, ORI_EL = null;
function holoFx(im) {
  const kind = im.dataset.holo || ''; im.classList.add('hfx'); if (REDUCED) return;
  const [fx, area] = kind ? kind.split(' ') : ['none', 'full'], box = im.dataset.box || '';
  // .holo inclina la carta; .flip la gira sobre sí misma; dentro van la cara (imagen + brillo) y el dorso
  const w = document.createElement('span'); w.className = `holo fx-${fx} a-${area}`; im.replaceWith(w);
  w.innerHTML = '<span class="flip"><span class="face"></span><span class="cback" aria-hidden="true"><img src="icon-192.png" alt=""><b>9Bolsillos</b></span></span>';
  const flip = w.querySelector('.flip'), face = w.querySelector('.face'); face.appendChild(im);
  face.insertAdjacentHTML('beforeend', '<i class="hshine"></i><i class="hglare"></i>');
  let spin = null;   // { a: ángulo, t: último instante, stop: parar en la cara }
  const set = (x, y, o = 1) => { x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y));
    w.style.cssText = `${box};--mx:${(x * 100).toFixed(1)}%;--my:${(y * 100).toFixed(1)}%;--px:${(x * 100).toFixed(1)};--py:${(y * 100).toFixed(1)};--rx:${spin ? 0 : ((y - .5) * -12).toFixed(2)}deg;--ry:${spin ? 0 : ((x - .5) * 16).toFixed(2)}deg;--o:${o}`; };
  const rest = () => { if (!spin) set(.5, .5, .4); };
  // Tocar la carta: empieza a girar despacio sobre sí misma (una vuelta cada 7 s); tocar otra vez: vuelve de cara
  const TURN = 7000;
  const frame = t => {
    if (!spin || !w.isConnected) { spin = null; return; }
    const dt = Math.min(64, t - spin.t); spin.t = t;
    if (spin.stop) { const left = (360 - (spin.a % 360)) % 360; spin.a += Math.min(left, Math.max(.6, left * .08)); if (left <= .6) { spin.a = 0; flip.style.transform = ''; w.classList.remove('spinning', 'back'); spin = null; rest(); return; } }
    else spin.a += dt / TURN * 360;
    const a = spin.a % 360, rad = a * Math.PI / 180;
    flip.style.transform = `perspective(1100px) rotateY(${a.toFixed(2)}deg)`;
    w.classList.toggle('back', Math.cos(rad) < 0);
    set(.5 + Math.sin(rad) * .55, .45, .25 + Math.abs(Math.sin(rad)) * .75);   // el brillo barre la carta al girar
    requestAnimationFrame(frame);
  };
  w.addEventListener('click', () => {
    if (spin && !spin.stop) { spin.stop = true; return; }
    if (spin) { spin.stop = false; return; }
    spin = { a: 0, t: performance.now(), stop: false }; w.classList.add('spinning'); requestAnimationFrame(frame);
  });
  w.addEventListener('pointermove', ev => { if (spin) return; const r = w.getBoundingClientRect(); set((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height); });
  w.addEventListener('pointerleave', rest); w.addEventListener('pointercancel', rest);
  ORI_EL = { w, set: (x, y, o) => { if (!spin) set(x, y, o); } };
  const start = () => { if (ORI_ON) return; ORI_ON = true;
    addEventListener('deviceorientation', ev => { const t = ORI_EL; if (!t || !t.w.isConnected || ev.gamma == null || t.w.matches(':hover')) return; t.set(.5 + ev.gamma / 40, .5 + (ev.beta - 40) / 40, .9); }); };
  if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') w.addEventListener('click', () => DeviceOrientationEvent.requestPermission().then(r => { if (r === 'granted') start(); }).catch(() => {}), { once: true });
  else if (window.DeviceOrientationEvent) start();
  rest();
}
const PCT_SEEN = {};
function celebrate(color) {
  toast('🎉 ¡Set completo!'); try { navigator.vibrate && navigator.vibrate([30, 40, 60]); } catch (e) {}
  if (REDUCED) return;
  const cv = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
  cv.className = 'confetti'; cv.width = W * dpr; cv.height = H * dpr; document.body.appendChild(cv);
  const x = cv.getContext('2d'); x.scale(dpr, dpr);
  const cols = ['#3DDC97', '#E3B341', '#5B8DEF', '#F08A8A', '#FFE08A', '#B58CFF'].concat(color ? [color, color] : []);
  const P = Array.from({ length: 150 }, (_, i) => ({ x: W / 2 + (Math.random() - .5) * 60, y: H * .32, vx: (Math.random() - .5) * 13, vy: -Math.random() * 13 - 4,
    r: Math.random() * Math.PI, vr: (Math.random() - .5) * .35, w: 6 + Math.random() * 6, h: 4 + Math.random() * 4, c: cols[i % cols.length] }));
  const t0 = performance.now();
  const step = t => { const k = (t - t0) / 2600; x.clearRect(0, 0, W, H); x.globalAlpha = Math.max(0, 1 - Math.max(0, k - .7) / .3);
    for (const p of P) { p.vy += .32; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2))); x.restore(); }
    if (k < 1) requestAnimationFrame(step); else cv.remove(); };
  requestAnimationFrame(step);
}
// Las imágenes aparecen suavemente cuando terminan de cargar (o si fallan, para no dejar huecos invisibles)
['load', 'error'].forEach(t => document.addEventListener(t, ev => { const el = ev.target; if (el && el.tagName === 'IMG') el.classList.add('ld'); }, true));
let CHART_N = 0;
// Curva suave que no se pasa de los puntos (monótona), para que el gráfico no invente picos
function smoothPath(P) {
  const n = P.length; if (n < 3) return P.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], t = a * a + b * b; if (t > 9) { const k = 3 / Math.sqrt(t); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; } }
  let out = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) { const dx = (P[i + 1][0] - P[i][0]) / 3;
    out += ` C${(P[i][0] + dx).toFixed(1)} ${(P[i][1] + m[i] * dx).toFixed(1)} ${(P[i + 1][0] - dx).toFixed(1)} ${(P[i + 1][1] - m[i + 1] * dx).toFixed(1)} ${P[i + 1][0].toFixed(1)} ${P[i + 1][1].toFixed(1)}`; }
  return out;
}
function chartSvg(points, w = 700, h = 180) {
  if (points.length < 2) {
    return `<div class="card muted" style="height:${h}px;display:flex;align-items:center;justify-content:center;text-align:center">El gráfico se irá llenando con los precios de cada día.<br>Ahora hay ${points.length} día de historial.</div>`;
  }
  const ys = points.map(p => p[1]); const mn = Math.min(...ys), mx = Math.max(...ys);
  const pad = 14, X = i => 4 + i / (points.length - 1) * (w - 8), Y = v => pad + (1 - (v - mn) / ((mx - mn) || 1)) * (h - pad * 2);
  const P = points.map((p, i) => [X(i), Y(p[1])]), line = smoothPath(P), last = P[P.length - 1];
  const up = ys[ys.length - 1] >= ys[0], col = up ? 'var(--up)' : 'var(--down)', hex = up ? '#3DDC97' : '#F2A65A', id = 'cg' + (++CHART_N);
  CHART_PTS = points;
  return `<div class="chartwrap" style="--cc:${hex}" data-h="${h}" data-ys='${JSON.stringify(P.map(p => Math.round(p[1] * 10) / 10))}' data-pts='${JSON.stringify(points.map(p => [p[0], Math.round(p[1] * 100) / 100]))}'><svg class="chart" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" role="img" aria-label="Evolución del valor">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hex}" stop-opacity=".32"/><stop offset=".7" stop-color="${hex}" stop-opacity=".06"/><stop offset="1" stop-color="${hex}" stop-opacity="0"/></linearGradient></defs>
    <path class="carea" d="${line} L${last[0].toFixed(1)} ${h} L${P[0][0].toFixed(1)} ${h} Z" fill="url(#${id})"/>
    <path class="cline" d="${line}" pathLength="1" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>
    <i class="cend" style="left:${(last[0] / w * 100).toFixed(2)}%;top:${last[1].toFixed(1)}px"></i><div class="cursor" hidden><i class="cdot"></i><span></span></div></div>`;
}

/* ---------- vistas ---------- */
let homePeriod = 30, homeMoves = 'up', topN = 8;
function viewHome() {
  const ids = Object.keys(COL.cards);
  const vmap = variantsOf(ids);
  let total = 0, n = 0, intV = 0, jpV = 0, cost = 0, costVal = 0;
  const owned = [];
  const regions = {};
  if (ids.length) q(`SELECT c.card_id, s.region FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => regions[r.card_id] = r.region);
  ids.forEach(id => {
    const e = COL.cards[id], v = ownedVariant(id, vmap[id]), p = vPrice(v), qty = e.qty || 1;
    if (p != null || copiesOf(id).some(c => c.gval != null)) { const cv = cardValue(id, p); total += cv; regions[id] === 'asia' ? jpV += cv : intV += cv; }
    const [cc, cvv] = cardCost(id, p); cost += cc; costVal += cvv;
    n += qty; owned.push({ id, v, p, qty, e });
  });
  const sealedIds = Object.keys(COL.sealed).map(Number);
  let sealedV = 0;
  if (sealedIds.length) q(`SELECT cm_product_id, trend, avg30, low FROM prices WHERE cm_product_id IN (${sealedIds.map(() => '?').join(',')})`, sealedIds)
    .forEach(r => { const p = rPrice(r); if (p != null) sealedV += p * (COL.sealed[r.cm_product_id].qty || 1); });
  // Versiones extra del máster set
  const mids = Object.keys(COL.master || {});
  if (mids.length) { const mv = variantsOf(mids); mids.forEach(id => { uniqVariants(mv[id]).forEach(v => { if (COL.master[id][vkey(v)]) { const p = vPrice(v); if (p != null) { total += p; regions[id] === 'asia' ? jpV += p : intV += p; } } }); }); }
  // Cartas extra vía Cardmarket (japonesas que faltan en la base de datos)
  const xids = Object.keys(COL.extra || {}).map(Number);
  { const xp = {}; if (HAS_EXTRA && xids.length) q(`SELECT cm_product_id, trend, avg30, low FROM prices WHERE cm_product_id IN (${xids.map(() => '?').join(',')})`, xids).forEach(r => xp[r.cm_product_id] = rPrice(r));
    xids.forEach(x => { const p = xp[x] ?? manualOf('x:' + x); if (p != null) { const v = p * (COL.extra[x].qty || 1); total += v; jpV += v; } }); }
  xids.forEach(x => n += (COL.extra[x].qty || 1));
  total += sealedV;

  // historial del portfolio
  const hist = historyFor([...new Set(owned.filter(o => o.v).map(o => o.v.cm_product_id).concat(sealedIds, xids))]);
  const byDay = {};
  const want = {}; owned.forEach(o => { if (o.v) (want[o.v.cm_product_id] ||= []).push(o); });
  hist.forEach(h => {
    let s = 0;
    (want[h.cm_product_id] || []).forEach(o => { const c = isRevHolo(o.v) ? h.trend_holo_c : h.trend_c; if (c != null) s += c / 100 * o.qty; });
    if (COL.sealed[h.cm_product_id] && h.trend_c != null) s += h.trend_c / 100 * (COL.sealed[h.cm_product_id].qty || 1);
    if (COL.extra && COL.extra[h.cm_product_id] && h.trend_c != null) s += h.trend_c / 100 * (COL.extra[h.cm_product_id].qty || 1);
    byDay[h.day] = (byDay[h.day] || 0) + s;
  });
  let days = Object.keys(byDay).map(Number).sort();
  if (homePeriod) { const last = days[days.length - 1]; if (last) { const d = new Date(String(last).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')); d.setDate(d.getDate() - homePeriod); const lim = +d.toISOString().slice(0, 10).replace(/-/g, ''); days = days.filter(x => x >= lim); } }
  const pts = days.map(d => [d, byDay[d]]);
  let change = '';
  if (pts.length >= 2) { const a = pts[0][1], b = pts[pts.length - 1][1], d = b - a; change = `<div class="${d >= 0 ? 'up' : 'down'}" style="font-weight:600">${d >= 0 ? '+' : '−'}${eur(Math.abs(d))} (${pct(a ? d / a * 100 : 0)}) desde el ${dayToStr(pts[0][0])}</div>`; }
  else if (cost) { const d = costVal - cost; change = `<div class="${d >= 0 ? 'up' : 'down'}" style="font-weight:600">${d >= 0 ? '+' : '−'}${eur(Math.abs(d))} (${pct(d / cost * 100)}) en las cartas con precio de compra</div>`; }

  // mayores subidas: precio actual vs media de 30 días (hasta tener historial)
  // Variación de cada carta: contra su precio al inicio del periodo (si hay historial) o contra su media de 30 días
  const lim = pts.length ? pts[0][0] : 0, firstP = {};
  hist.forEach(h => { if (h.day >= lim && firstP[h.cm_product_id] == null) firstP[h.cm_product_id] = h; });
  const useHist = days.length >= 2;
  const allMoves = owned.filter(o => o.v && o.p != null).map(o => {
    const h0 = firstP[o.v.cm_product_id], hc = h0 ? (isRevHolo(o.v) ? h0.trend_holo_c : h0.trend_c) : null;
    const base = useHist && hc ? hc / 100 : (isRevHolo(o.v) ? o.v.avg30_holo : o.v.avg30);
    return Object.assign(o, { ch: base ? (o.p - base) / base * 100 : null, chE: base ? (o.p - base) * o.qty : null });
  }).filter(o => o.ch != null && o.p >= 1 && Math.abs(o.ch) >= 0.05);
  const movers = (homeMoves === 'down' ? allMoves.filter(o => o.ch < 0).sort((a, b) => a.ch - b.ch)
    : homeMoves === 'abs' ? allMoves.slice().sort((a, b) => Math.abs(b.chE) - Math.abs(a.chE))
    : allMoves.filter(o => o.ch > 0).sort((a, b) => b.ch - a.ch)).slice(0, 8);
  const moveTitle = { up: 'Mayores subidas', down: 'Mayores bajadas', abs: 'Mayor variación en €' }[homeMoves];
  const moveBase = useHist ? `desde el ${dayToStr(lim)}` : 'vs media 30 días';
  // Tus cartas más valiosas (precio × copias)
  const top = owned.filter(o => o.v && o.p != null).map(o => Object.assign({}, o, { tv: cardValue(o.id, o.p), badge: copyBadge(o.id) })).sort((a, b) => b.tv - a.tv).slice(0, topN);
  const names = {};
  const nameIds = [...new Set(movers.map(m => m.id).concat(top.map(t => t.id)))];
  if (nameIds.length) q(`SELECT c.card_id, COALESCE(CASE WHEN en9(c.card_id) THEN c.name_en END,c.name_es,c.name_en,c.name_ja,c.name_local) name, c.local_id, c.image_base, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${nameIds.map(() => '?').join(',')})`, nameIds).forEach(r => names[r.card_id] = r);

  const alertsHit = alertStatus().filter(a => a.hit && !alertSeen(a)).length;   // las que ya has visto en Deseos no vuelven a avisar (salvo que bajen más)
  const periods = [[7, '1S'], [30, '1M'], [90, '3M'], [365, '1A'], [0, 'Todo']];
  $view.innerHTML = `<div class="stack">
    <div class="between"><div class="row" style="gap:10px"><img src="icon-192.png" alt="" width="34" height="34" style="border-radius:9px"><h1>9Bolsillos</h1></div><a class="iconbtn" href="#/settings" aria-label="Ajustes">${ico('gear', 20)}</a></div>
    ${calBanner()}
    ${alertsHit ? `<a class="alertbox" href="#/wish" style="color:var(--tx)"><b class="up">${alertsHit} alerta${alertsHit > 1 ? 's' : ''} de precio</b> ${alertsHit > 1 ? 'han saltado' : 'ha saltado'}. Ver →</a>` : ''}
    <div class="herocard"><div class="col"><span class="hk">Valor de tu colección</span>
      <div class="big" id="hval">${eur(total)}</div><div id="hchg">${change}</div>
      <span class="muted">${n} carta${n === 1 ? '' : 's'}${sealedIds.length ? ` · ${sealedIds.length} producto${sealedIds.length > 1 ? 's' : ''} sellado${sealedIds.length > 1 ? 's' : ''}` : ''}${cost ? ` · pagaste ${eur(cost)} por las que tienen precio de compra` : ''} · precios del ${PRICE_DATE.split('-').reverse().join('/')}</span></div>
    <div class="col" style="gap:10px" id="hchart">${chartSvg(pts)}
      <div class="seg segfull">${periods.map(([d, l]) => `<button class="${homePeriod === d ? 'on' : ''}" data-p="${d}">${l}</button>`).join('')}</div></div></div>
    <div class="quick">
      <a href="#/buy">${ico('cart', 20)}<span>Qué comprar</span></a>
      <a href="#/scan">${ico('camera', 20)}<span>Escanear</span></a>
      <a href="#/calendario">${ico('calendar', 20)}<span>Lanzamientos</span></a>
      <a href="#/stats">${ico('stats', 20)}<span>Números</span></a></div>
    ${total ? `<div class="card col" style="gap:10px"><b>Reparto</b>
      <div class="bar" style="display:flex;gap:2px;background:none">${[[intV, 'var(--up)'], [jpV, 'var(--down)'], [sealedV, 'var(--blue)']].filter(x => x[0] > 0).map(x => `<div style="width:${x[0] / total * 100}%;background:${x[1]};border-radius:3px"></div>`).join('')}</div>
      <div class="row muted" style="gap:18px;flex-wrap:wrap"><span>Español/inglés <b style="color:var(--tx)">${eur(intV)}</b></span><span>Japonés y otros <b style="color:var(--tx)">${eur(jpV)}</b></span><span>Sellado <b style="color:var(--tx)">${eur(sealedV)}</b></span></div></div>` : ''}
    ${top.length ? `<div class="col" style="gap:8px"><div class="between"><h2>Tus cartas más valiosas</h2>${owned.length > 8 ? `<button class="pill" id="topmore">${topN > 8 ? 'Ver menos' : 'Ver 25'}</button>` : ''}</div>
      <div class="list">${top.map((t, i) => { const r = names[t.id] || {}; return `<a class="item" href="#/card/${encodeURIComponent(t.id)}"><span class="muted" style="width:22px;text-align:right;font-weight:700">${i + 1}</span>${img(r.image_base, 'thumb', '', t.id)}<div class="col" style="flex:1"><b>${esc(r.name)} · ${esc(r.local_id)}</b><span class="muted">${esc(r.set_name)} · ${esc(vLabel(t.v))}${t.qty > 1 ? ' · ' + t.qty + ' uds' : ''}${t.badge ? ' · ' + esc(t.badge) : ''}</span></div><div class="col" style="align-items:flex-end"><b>${eur(t.tv)}</b>${t.qty > 1 ? `<span class="muted" style="font-size:12px">${eur(t.p)}/ud</span>` : ''}</div></a>`; }).join('')}</div></div>` : ''}
    ${allMoves.length ? `<div class="col" style="gap:8px"><div class="between" style="flex-wrap:wrap;gap:8px"><h2>${moveTitle} <span class="muted">(${moveBase})</span></h2>
      <div class="pills">${[['up', 'Subidas'], ['down', 'Bajadas'], ['abs', 'Variación €']].map(([k, l]) => `<button class="pill ${homeMoves === k ? 'on' : ''}" data-mv2="${k}">${l}</button>`).join('')}</div></div>
      <div class="list">${movers.map(m => {
      const r = names[m.id] || {}; return `<a class="item" href="#/card/${encodeURIComponent(m.id)}">${img(r.image_base, 'thumb', '', m.id)}<div class="col" style="flex:1"><b>${esc(r.name)} · ${esc(r.local_id)}</b><span class="muted">${esc(r.set_name)}${m.qty > 1 ? ' · ' + m.qty + ' uds' : ''}</span></div><div class="col" style="align-items:flex-end"><b>${eur(m.p)}</b><span class="${m.ch >= 0 ? 'up' : 'down'}" style="font-size:13px">${pct(m.ch)} · ${m.chE >= 0 ? '+' : '−'}${eur(Math.abs(m.chE))}</span></div></a>`;
    }).join('') || `<p class="muted">Ninguna carta tuya ${homeMoves === 'down' ? 'ha bajado' : 'ha subido'} en este periodo.</p>`}</div></div>` : ''}
    ${!ids.length && !sealedIds.length ? `<div class="card col" style="gap:10px"><b>Empieza tu colección</b><span class="muted">Entra en Colección, abre un set y toca el botón ＋ de cada carta que tengas.</span><a class="btn" style="display:flex;align-items:center;justify-content:center" href="#/sets">Ver sets</a></div>` : ''}
  </div>`;
  $view.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { homePeriod = +b.dataset.p; viewHome(); });
  { const hv = document.getElementById('hval'), hc = document.getElementById('hchg'), v0 = hv.textContent, c0 = hc.innerHTML;
    wireChart(document.getElementById('hchart'), (p, first) => { if (!p) { hv.textContent = v0; hc.innerHTML = c0; return; }
      const d = p[1] - first[1]; hv.textContent = eur(p[1]); hc.innerHTML = `<div class="${d >= 0 ? 'up' : 'down'}" style="font-weight:600">${d >= 0 ? '+' : '−'}${eur(Math.abs(d))} (${pct(first[1] ? d / first[1] * 100 : 0)}) · ${dayToStr(p[0])}</div>`; }); }
  $view.querySelectorAll('[data-mv2]').forEach(b => b.onclick = () => { homeMoves = b.dataset.mv2; viewHome(); });
  const tm = document.getElementById('topmore'); if (tm) tm.onclick = () => { topN = topN > 8 ? 8 : 25; viewHome(); };
}

const LANGS = { es: 'Español', en: 'Inglés', fr: 'Francés', ja: 'Japonés', ko: 'Coreano', 'zh-tw': 'Chino (trad.)', 'zh-cn': 'Chino (simpl.)', id: 'Indonesio', th: 'Tailandés' };
const NAME = 'COALESCE(CASE WHEN en9(c.card_id) THEN c.name_en END,c.name_es,c.name_en,c.name_ja,c.name_local)';

let setsFilter = 'es', setsQuery = '', moneyDraw = 0;
const ILL_LANG = 'ja';
let SETS_LANG = (() => { try { const l = localStorage.getItem('9b.setsLang'); return ['es', 'en', 'ja'].includes(l) ? l : 'es'; } catch (e) { return 'es'; } })();
// Por defecto cada set es Base (numeración oficial + tus ★); solo son máster los que marques tú, set a set
const isMasterSet = id => (COL.setMode || {})[id] === 'master';
const versionsOf = (c, vs, stamps) => uniqVariants(vs).filter(v => (stamps || !(v && v.stamp)) && !hiddenVariant(c, v));
const cardRoute = (id, k) => '#/card/' + encodeURIComponent(id) + (k && k !== 'std' ? '/' + encodeURIComponent(k) : '');
// Modo base: el objetivo es la numeración oficial del set (001 a card_count), una de cada y sin reverse,
// más las raras de fuera de la numeración que marques con ★ (o que ya tengas)
const SET_COUNT = {};
const setCount = id => { if (!(id in SET_COUNT)) SET_COUNT[id] = ((q('SELECT card_count FROM sets WHERE set_id=?', [id])[0]) || {}).card_count || 0; return SET_COUNT[id]; };
const isBaseCard = (c, count = setCount(c.set_id)) => !count || (/^\d+$/.test(c.local_id || '') && parseInt(c.local_id, 10) <= count);
// Cartas en tu lista de deseos (marcadas una a una): cuentan en tu objetivo igual que las ★
let _WANT = { t: null, s: new Set() };
const wantIds = () => { const t = COL.updatedAt || 0; if (_WANT.t !== t) _WANT = { t, s: new Set(Object.values(COL.alerts || {}).filter(a => a && !a.bulk && a.card).map(a => a.card)) }; return _WANT.s; };
const isWant = id => wantIds().has(id);
const isPick = id => !!(COL.picks || {})[id] || isWant(id);
const inGoal = (c, count) => isBaseCard(c, count) || isPick(c.card_id) || !!COL.cards[c.card_id];
// Las versiones con sello (torneos, réplicas de mazos del Mundial…) son otro producto: no marcan el precio de la carta normal
const baseVs = vs => { const n = (vs || []).filter(v => !isRevHolo(v)), s = n.filter(v => !v.stamp); return s.length ? s : n.length ? n : (vs || []); };
const bestBaseV = vs => baseVs(vs).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0];
// Progreso del máster set: versiones que tienes de todas las que cuentan en ese set
function masterProgress(setId) {
  const cards = q(`SELECT c.card_id, c.set_id, (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))) no_es FROM cards c JOIN sets s USING(set_id) WHERE c.set_id=?`, [setId]).filter(c => !hiddenCard(c));
  const vm = variantsOf(cards.map(c => c.card_id));
  let have = 0, total = 0;
  cards.forEach(c => { const ks = ownedKeys(c.card_id, vm[c.card_id]);
    uniqVariants(vm[c.card_id]).filter(v => !(v && v.stamp) && !hiddenVariant(c, v)).forEach(v => { total++; if (ks.has(vkey(v))) have++; }); });
  return { have, total };
}
// Dinero que cuesta cada set entero a precio de hoy y cuánto llevas ya (básico: la versión más barata o la tuya; máster: cada versión)
let SET_MONEY = { stamp: null, map: {} };
function setMoney(setIds) {
  const stamp = (COL.updatedAt || 0) + '|' + JSON.stringify(COL.setMode || {}) + '|' + Object.keys(COL.picks || {}).length + '|' + wantIds().size;
  if (SET_MONEY.stamp !== stamp) SET_MONEY = { stamp, map: {} };
  const need = setIds.filter(id => !(id in SET_MONEY.map));
  if (need.length) {
    const cards = q(`SELECT c.card_id, c.set_id, c.local_id, (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))) no_es FROM cards c JOIN sets s USING(set_id)
      WHERE c.set_id IN (${need.map(() => '?').join(',')})`, need).filter(c => !hiddenCard(c) && (isMasterSet(c.set_id) || inGoal(c)));
    const vm = variantsOf(cards.map(c => c.card_id));
    need.forEach(id => SET_MONEY.map[id] = { total: 0, have: 0, n: 0, rareMiss: 0 });
    cards.forEach(c => {
      const m = SET_MONEY.map[c.set_id], vs = vm[c.card_id];
      if (isMasterSet(c.set_id)) {
        const ks = ownedKeys(c.card_id, vs);
        uniqVariants(vs).filter(v => !(v && v.stamp) && !hiddenVariant(c, v)).forEach(v => { const pr = vPrice(v) || 0; m.n++; m.total += pr; if (ks.has(vkey(v))) m.have += pr; });
      } else {
        const own = !!COL.cards[c.card_id], pr = (own ? ownPrice(c.card_id, vs) : cheapest(baseVs(vs), c.card_id)) || 0;
        m.total += pr; if (own) m.have += pr; else if (!isBaseCard(c)) m.rareMiss += pr;
      }
    });
  }
  return SET_MONEY.map;
}
const setsPills = () => `<div class="pills onerow">${[['es', 'Todos los sets'], ['mine', 'Mis sets'], ['sealed', 'Mi sellado']].map(([k, l]) => `<button class="pill ${setsFilter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>`;
// Siglas oficiales del set (p. ej. CRI). Las bases antiguas no tienen la columna.
let _abbrOk;
const ABBR = () => { if (_abbrOk === undefined) { try { q('SELECT abbr FROM sets LIMIT 1'); _abbrOk = true; } catch (e) { _abbrOk = false; } } return _abbrOk ? 's.abbr' : 'NULL'; };
const abbrTag = a => a ? `<span class="abbr" title="Siglas del set">${esc(a)}</span>` : '';
function viewSets() {
  if (setsFilter !== 'mine' && setsFilter !== 'sealed') setsFilter = 'es';
  if (setsFilter === 'sealed') { viewSealed(true); return; }
  const rows = q(`SELECT s.set_id, s.lang, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) name, s.serie, s.release_date, ${ABBR()} abbr,
    (SELECT COUNT(*) FROM cards c WHERE c.set_id = s.set_id) n, s.card_count cc,
    (SELECT COUNT(*) FROM cards c WHERE c.set_id = s.set_id AND (s.card_count = 0 OR (c.local_id GLOB '[0-9]*' AND CAST(c.local_id AS INTEGER) <= s.card_count))
      AND (? OR NOT (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))))) nb,
    (SELECT COUNT(*) FROM cards c WHERE c.set_id = s.set_id AND (? OR NOT (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))))) nv,
    (SELECT image_base FROM cards c WHERE c.set_id = s.set_id LIMIT 1) ib
    FROM sets s WHERE n > 0 AND nv > 0 ORDER BY s.release_date DESC, s.set_id`, [SHOW_NON_ES ? 1 : 0, SHOW_NON_ES ? 1 : 0]);
  // Sets que no salieron en español (sin nombre en español y sin ninguna carta en español, p. ej. McDonald's 2019 en inglés o en francés)
  // no se listan si ocultas esas cartas. Si el set sí salió en español pero TCGdex no tiene sus cartas traducidas
  // (Destinos Ocultos, Celebraciones…), no se oculta ninguna.
  const ownCount = {}; Object.values(COL.cards).forEach(e => ownCount[e.set] = (ownCount[e.set] || 0) + 1);
  // Base: las que tienes dentro de la numeración; raras: las de fuera que tienes o has marcado con ★
  const G = {}, gid = [...new Set(Object.keys(COL.cards).concat(Object.keys(COL.picks || {}), [...wantIds()]))];
  for (let i = 0; i < gid.length; i += 400) { const ch = gid.slice(i, i + 400);
    q(`SELECT c.card_id, c.set_id, c.local_id, s.card_count FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ch.map(() => '?').join(',')})`, ch).forEach(c => {
      const g = G[c.set_id] ||= { bh: 0, xh: 0, xg: 0 }, own = !!COL.cards[c.card_id];
      if (isBaseCard(c, c.card_count)) { if (own) g.bh++; } else { g.xg++; if (own) g.xh++; } }); }
  const draw = () => {
    const ql = setsQuery.toLowerCase();
    // Colecciones por set, un idioma cada vez; «Mis sets» enseña los de los tres. Los ilustradores van en japonés (ILL_LANG).
    const okLang = r => setsFilter === 'mine' ? LANG_TAG[r.lang] && ownCount[r.set_id] : r.lang === SETS_LANG;
    const list = rows.filter(r => okLang(r) && (!ql || (r.name || '').toLowerCase().includes(ql) || (r.abbr || '').toLowerCase() === ql || (r.serie || '').toLowerCase().includes(ql)));
    document.getElementById('setlist').innerHTML = list.map(r => {
      const m = isMasterSet(r.set_id), mp = m ? (ownCount[r.set_id] ? masterProgress(r.set_id) : { have: 0, total: (SET_MONEY.map[r.set_id] || {}).n || 0 }) : null;
      const g = G[r.set_id] || { bh: 0, xh: 0, xg: 0 };
      // En Base el set está completo con toda la numeración; las raras ★ son un extra y no restan
      const o = m ? mp.have : r.nb ? g.bh : g.xh, tot = m ? mp.total : r.nb || g.xg, done = tot > 0 && o >= tot;
      const p = done ? 100 : tot ? Math.min(99, Math.round(o / tot * 100)) : 0;
      const tag = m ? `<span class="modetag master">${ico('crown', 11)} Máster</span>` : (ownCount[r.set_id] ? '<span class="modetag">Base</span>' : '');
      const cntTxt = m ? (o ? `${o}/${tot}` : tot) : (g.bh || g.xg ? `${g.bh}/${r.nb}${g.xg ? ` · ★${g.xh}/${g.xg}` : ''}` : r.nb);
      const sc = setColCached(r.set_id);
      return `<a class="setrow ${m ? 'master' : ''}${sc ? ' setcol' : ''}${done ? ' complete' : ''}" ${sc ? `style="--sc1:${sc[0].join(',')};--sc2:${sc[1].join(',')}"` : ''} href="#/set/${encodeURIComponent(r.set_id)}"><div class="logobox">${setLogo(r.ib, 'setlogo', r.name, r.set_id)}${m ? `<span class="crown">${ico('crown', 12)}</span>` : ''}</div><div class="col" style="flex:1;min-width:0;gap:3px"><div class="row" style="gap:6px;min-width:0"><b class="ell">${esc(r.name)}</b>${done && !m ? '' : tag}${abbrTag(r.abbr)}</div><div class="between" style="gap:8px;min-width:0"><span class="muted ell">${esc(r.serie)} · ${r.release_date ? esc(r.release_date.slice(0, 4)) : ''}${setsFilter === 'otros' || setsFilter === 'mine' ? ' · ' + esc(LANGS[r.lang] || r.lang) : ''}</span>${done ? '<span class="donebadge">✓ Completo</span>' : ''}</div>
        <div class="between" style="gap:8px;margin-top:3px"><div class="bar thin ${done ? 'gold' : ''}" style="flex:1"><div style="width:${p}%"></div></div><span class="cnt ${o || g.xh ? 'has' : ''}" ${m && !o ? `data-sn="${esc(r.set_id)}"` : ''}>${done ? '✓ ' : ''}${cntTxt || ''}</span></div><span class="setmoney" data-sm="${esc(r.set_id)}" data-done="${done ? 1 : ''}">&nbsp;</span></div></a>`;
    }).join('') || '<p class="muted">No hay sets que coincidan.</p>';
    const myDraw = ++moneyDraw;
    setTimeout(() => { if (myDraw !== moneyDraw) return; const ids = list.map(r => r.set_id); let M; try { M = setMoney(ids); } catch (e) { return; }
      document.querySelectorAll('[data-sn]').forEach(el => { const m = M[el.dataset.sn]; if (m && m.n) el.textContent = m.n; });
      document.querySelectorAll('[data-sm]').forEach(el => { const m = M[el.dataset.sm]; if (!m || !m.total) { el.textContent = ''; return; }
        if (m.have && !isMasterSet(el.dataset.sm) && (m.rareMiss || el.dataset.done)) {
          const rare = m.rareMiss ? ` · raras ★ <b>${eur(m.rareMiss)}</b>` : '';
          el.innerHTML = `Llevas <b>${eur(m.have)}</b> · ${el.dataset.done ? 'base completa' : `faltan <b>${eur(Math.max(0, m.total - m.have - m.rareMiss))}</b>`}${rare}`; return; }
        el.innerHTML = m.have ? `Llevas <b>${eur(m.have)}</b> de ${eur(m.total)} · faltan <b>${eur(m.total - m.have)}</b>` : `Coleccionarlo entero: <b>${eur(m.total)}</b>`; }); }, 30);
  };
  $view.innerHTML = `<div class="stack"><div class="between"><h1>Colección</h1></div>
    <div class="collinks"><a class="pill" href="#/pokedex">${ico('dex', 17)}Pokédex</a><a class="pill" href="#/pokemon">${ico('star', 17)}Pokémon</a><a class="pill" href="#/illustrators">${ico('brush', 17)}Ilustradores</a></div>
    <input type="search" id="sq" placeholder="Buscar set…" value="${esc(setsQuery)}">
    ${setsPills()}
    ${setsFilter === 'mine' ? '' : seg('sl', Object.entries(LANG_TAG).map(([k, x]) => [k, x[2]]), SETS_LANG)}
    <div class="list" id="setlist"></div></div>`;
  $view.querySelectorAll('[data-sl]').forEach(b => b.onclick = () => { SETS_LANG = b.dataset.sl; try { localStorage.setItem('9b.setsLang', SETS_LANG); } catch (e) {} viewSets(); });
  document.getElementById('sq').oninput = e => { setsQuery = e.target.value; draw(); };
  $view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { setsFilter = b.dataset.f; viewSets(); });
  draw();
}

/* ---------- navegador de cartas compartido: cuadrícula o álbum de 9 bolsillos ---------- */
let browseFilter = 'all', browseMode = 'grid', ALB_PART = 'base';
// Raras elegidas de cada set, en el orden en que las marcas (★ o ♥): así van en tu álbum de raras
const rareList = setId => ((COL.rareOrder ||= {})[setId] ||= []);
function rareAdd(cardId, setId) { if (!setId) setId = (q('SELECT set_id FROM cards WHERE card_id=?', [cardId])[0] || {}).set_id; if (!setId) return; const L = rareList(setId);
  // Primera vez en este set: las que ya tenías elegidas de antes van delante, por número
  if (!L.length) q('SELECT card_id, set_id, local_id FROM cards WHERE set_id=? ORDER BY CAST(local_id AS INTEGER), local_id', [setId]).forEach(c => { if (c.card_id !== cardId && !isBaseCard(c) && isPick(c.card_id)) L.push(c.card_id); });
  if (!L.includes(cardId)) L.push(cardId); }
function rareDrop(cardId, setId) { if (COL.cards[cardId] || isPick(cardId)) return; const L = (COL.rareOrder || {})[setId]; if (L) { const i = L.indexOf(cardId); if (i >= 0) L.splice(i, 1); } }
const SORT = { set: 'num', ill: 'old', dex: 'old' };
const SORTS = { set: [['num', 'Número'], ['price_desc', 'Precio: mayor primero'], ['price_asc', 'Precio: menor primero'], ['name', 'Nombre']],
  ill: [['old', 'Lanzamiento: antiguas primero'], ['new', 'Lanzamiento: recientes primero'], ['price_desc', 'Precio: mayor primero'], ['price_asc', 'Precio: menor primero'], ['name', 'Nombre']] };
SORTS.dex = SORTS.ill;
const albumPage = {}, albumAnim = {};
// Pasar páginas del álbum deslizando el dedo: a la izquierda avanza y a la derecha vuelve, como una carpeta.
// Las flechas del teclado también pasan página en el ordenador.
let pageTurn = null;
function swipePages(el, turn) {
  pageTurn = turn;
  let x0 = null, y0 = 0, t0 = 0;
  el.ontouchstart = e => { if (e.touches.length !== 1) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); };
  el.ontouchend = e => {
    if (x0 == null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.4 || Date.now() - t0 > 800) return;
    const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };   // que el gesto no abra la carta que tenías debajo
    el.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => el.removeEventListener('click', stop, { capture: true }), 400);
    turn(dx < 0 ? 1 : -1);
  };
}
document.addEventListener('keydown', e => {
  if (!pageTurn || !document.querySelector('.spread') || /INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) return;
  if (e.key === 'ArrowRight') pageTurn(1); else if (e.key === 'ArrowLeft') pageTurn(-1);
});
/* ---------- máster set: cada versión (normal, reverse, 1ª edición…) cuenta aparte ---------- */
let MASTER = false;
// Mostrar o no lo que no existe en español (cartas solo inglesas, versiones de otros idiomas, lo que ocultes a mano)
let SHOW_NON_ES = (() => { try { return localStorage.getItem('9b.showNonEs') === '1'; } catch (e) { return false; } })();
const hiddenCard = c => !SHOW_NON_ES && ((COL.hide || {})[c.card_id] || c.no_es);
const hiddenVariant = (c, v) => !SHOW_NON_ES && v && ((COL.hide || {})[c.card_id + '|' + vkey(v)] || v.notEs || ((COL.setHide || {})[c.set_id] || []).includes(vLabel(v)));
// Clave de un deseo: producto de Cardmarket y versión; las inglesas llevan |en para no mezclarse con la española (comparten producto)
const wishKey = (v, id) => v.cm_product_id + '|' + (v.variant || '') + (String(id || v.card_id || '').includes('~en-') ? '|en' : '');
const vkey = v => v ? `${v.cm_product_id}|${v.variant || ''}|${v.subtype || ''}|${v.stamp || ''}` : 'std';
function uniqVariants(vs) { const seen = new Set(), out = []; (vs || []).forEach(v => { const k = vkey(v); if (!seen.has(k)) { seen.add(k); out.push(v); } }); return out.length ? out : [null]; }
function ownedKeys(id, vs) {
  const ks = new Set(Object.keys((COL.master || {})[id] || {}));
  if (COL.cards[id]) ks.add(vkey(ownedVariant(id, vs)));
  return ks;
}
function toggleVariant(id, setId, v, vs) {
  const k = vkey(v), ks = ownedKeys(id, vs), base = COL.cards[id] ? vkey(ownedVariant(id, vs)) : null;
  COL.master ||= {};
  if (ks.has(k)) {
    if (k === base) {
      delete COL.cards[id];
      const rest = Object.keys(COL.master[id] || {});
      if (rest.length) { const nv = uniqVariants(vs).find(x => vkey(x) === rest[0]); COL.cards[id] = { set: setId, cm: nv ? nv.cm_product_id : null, variant: nv ? nv.variant : null, qty: 1 }; delete COL.master[id][rest[0]]; }
    } else delete COL.master[id][k];
    if (COL.master[id] && !Object.keys(COL.master[id]).length) delete COL.master[id];
  } else if (!COL.cards[id]) COL.cards[id] = { set: setId, cm: v ? v.cm_product_id : null, variant: v ? v.variant : null, qty: 1 };
  else (COL.master[id] ||= {})[k] = 1;
  saveCol();
}
/* ---------- Archivador real: dónde va cada carta en tus páginas de 9 bolsillos ---------- */
// COL.binders[clave] = { off: bolsillos libres al principio, keys: orden de la última vez que lo recolocaste }
const binderCfg = akey => ((COL.binders ||= {})[akey] ||= { off: 0 });
function binderSpot(akey, idx) { const n = idx + (((COL.binders || {})[akey] || {}).off || 0), s = n % 9; return { page: Math.floor(n / 9) + 1, row: Math.floor(s / 3) + 1, col: s % 3 + 1 }; }
const spotTxt = s => `página ${s.page} · fila ${s.row} · bolsillo ${s.col}`;
// Orden físico de un set: por número, sin lo que tienes oculto
function setBinderIds(setId) {
  return q(`SELECT c.card_id, (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))) no_es FROM cards c JOIN sets s USING(set_id) WHERE c.set_id=?
    ORDER BY CAST(c.local_id AS INTEGER), c.local_id`, [setId]).filter(c => !hiddenCard(c)).map(c => c.card_id);
}
function binderChanges(akey, ids, label) {
  const cfg = binderCfg(akey);
  if (!cfg.keys) { cfg.keys = ids; saveCol(); return ''; }
  const old = cfg.keys; if (old.length === ids.length && old.every((k, i) => k === ids[i])) return '';
  let f = 0; while (f < old.length && f < ids.length && old[f] === ids[f]) f++;
  const was = new Set(old), now = new Set(ids), add = ids.filter(k => !was.has(k)), gone = old.filter(k => !now.has(k)), d = ids.length - old.length, sp = binderSpot(akey, f);
  return `<div class="card col binderchg" style="gap:6px;border:1px solid var(--accent, #3DDC97)"><b>📒 Tu archivador ha cambiado</b>
    ${add.length ? `<span>Entran ${add.length}: ${add.slice(0, 6).map(k => `${esc(label(k))} → <b>${spotTxt(binderSpot(akey, ids.indexOf(k)))}</b>`).join('; ')}${add.length > 6 ? '…' : ''}</span>` : ''}
    ${gone.length ? `<span>Salen ${gone.length}: ${gone.slice(0, 6).map(k => esc(label(k))).join(', ')}${gone.length > 6 ? '…' : ''}</span>` : ''}
    <span class="muted">Desde la ${spotTxt(sp)}, ${d > 0 ? `todo avanza ${d} bolsillo${d === 1 ? '' : 's'}` : d < 0 ? `todo retrocede ${-d} bolsillo${d === -1 ? '' : 's'}` : 'cambian cartas de sitio'}.</span>
    <button class="pill" data-binderok style="align-self:flex-start">Ya lo he recolocado</button></div>`;
}
// Pinta las páginas del álbum. binder: true si es tu archivador físico (sets y Mi orden)
function renderBinder({ akey, E, tile, el, draw, ids, label }) {
  const off = ids ? (binderCfg(akey).off || 0) : 0, total = E.length + off;
  const pages = Math.max(1, Math.ceil(total / 9)), per = window.innerWidth >= 760 ? 2 : 1;
  let pg = albumPage[akey] || 0; pg = Math.min(pg - pg % per, (pages - 1) - (pages - 1) % per); albumPage[akey] = pg;
  let html = (ids ? binderChanges(akey, ids, label) : '') + `<div class="between pgnav"><button class="pill pgbtn" data-pg="-1" ${pg === 0 ? 'disabled' : ''} aria-label="Página anterior">←</button>
    <span class="pgtxt">Página ${pg + 1}${per === 2 && pg + 2 <= pages ? '–' + (pg + 2) : ''} de ${pages}</span>
    <button class="pill pgbtn" data-pg="1" ${pg + per >= pages ? 'disabled' : ''} aria-label="Página siguiente">→</button></div><div class="spread ${albumAnim[akey] || ''}">`;
  for (let k = pg; k < Math.min(pg + per, pages); k++) {
    html += `<div class="page"><div class="pgnum">Página ${k + 1}</div><div class="pockets">`;
    for (let i = 0; i < 9; i++) { const n = k * 9 + i, idx = n - off, e = E[idx];
      html += n < off ? '<div class="tile empty reserved"><div class="img"><span class="fbn">Libre</span></div></div>' : e ? tile(e, idx, `Página ${k + 1}, fila ${Math.floor(i / 3) + 1}, bolsillo ${i % 3 + 1}`) : '<div class="tile empty"><div class="img"></div></div>'; }
    html += '</div></div>';
  }
  if (ids) html += `<button class="pill" data-boff style="font-size:13px;margin-top:10px">Bolsillos libres al principio: ${off} · cambiar</button>`;
  el.innerHTML = html + '</div>';
  const turn = d => { const nx = (albumPage[akey] || 0) + d * per; if (nx < 0 || nx >= pages) return; albumPage[akey] = nx; albumAnim[akey] = d > 0 ? 'fromR' : 'fromL'; draw(); albumAnim[akey] = ''; };
  el.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => turn(+b.dataset.pg));
  const ok = el.querySelector('[data-binderok]'); if (ok) ok.onclick = () => { binderCfg(akey).keys = ids; saveCol(); draw(); };
  const bo = el.querySelector('[data-boff]'); if (bo) bo.onclick = () => { const v = prompt('¿Cuántos bolsillos dejas libres al principio del archivador (portada, logo, una carta especial…)?', off); if (v === null) return;
    binderCfg(akey).off = Math.max(0, Math.min(99, parseInt(v, 10) || 0)); saveCol(); draw(); };
  swipePages(el, turn);
}
// «Con 50 €/mes lo acabas en marzo de 2027» (presupuesto de Qué comprar)
function finishLine(cost, n) {
  const bud = parseFloat(lsGet('buy_budget', '50')) || 0;
  if (!bud) return `<span class="muted" style="font-size:13px">Te faltan ${n} · pon un presupuesto en <a href="#/buy">Qué comprar</a> y te digo cuándo lo acabas.</span>`;
  const m = Math.max(1, Math.ceil(cost / bud)), d = new Date(); d.setMonth(d.getMonth() + m);
  const mes = d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return `<span class="finish">${ico('calendar', 15)} Te faltan ${n}. Con ${eur(bud)}/mes lo acabas en ${m === 1 ? 'un mes' : m + ' meses'} (${mes}). <a href="#/buy">Cambiar</a></span>`;
}
function cardBrowser(key, cards0, vmap, el, headEl, opts = {}) {
  const kind = opts.kind || 'set', mode = SORT[kind];
  const pr = c => { const p = COL.cards[c.card_id] ? ownPrice(c.card_id, vmap[c.card_id]) : cheapest(vmap[c.card_id], c.card_id); return p ?? -1; };
  const num = c => [(/^\d/.test(c.local_id || '') ? 0 : 1e5) + parseInt((String(c.local_id || '').match(/\d+/) || [0])[0], 10), c.local_id || ''];
  const byRel = (a, b) => (a.release_date || '').localeCompare(b.release_date || '') || (a.set_id || '').localeCompare(b.set_id || '') || num(a)[0] - num(b)[0];
  const cards = cards0.filter(c => !hiddenCard(c)).sort(mode === 'new' ? (a, b) => byRel(b, a) : mode === 'old' ? byRel : mode === 'price_desc' ? (a, b) => pr(b) - pr(a) : mode === 'price_asc' ? (a, b) => (pr(a) < 0) - (pr(b) < 0) || pr(a) - pr(b) : mode === 'name' ? (a, b) => (a.name || '').localeCompare(b.name || '', 'es') : (a, b) => num(a)[0] - num(b)[0] || num(a)[1].localeCompare(num(b)[1]));
  // Entradas: una por carta (set básico) o una por versión (máster set)
  const numSort = (a, b) => num(a)[0] - num(b)[0] || num(a)[1].localeCompare(num(b)[1]);
  const physical = kind === 'set';   // un set es un archivador: en álbum siempre va por número
  const byPrice = L => physical && browseMode === 'album' || !/^price/.test(mode) ? L : L.sort((a, b) => { const x = vPrice(a.v), y = vPrice(b.v); return (x == null) - (y == null) || (mode === 'price_desc' ? y - x : x - y); });
  const entries = (list = (physical && browseMode === 'album' ? cards.slice().sort(numSort) : cards)) => MASTER
    ? byPrice(list.flatMap(c => versionsOf(c, vmap[c.card_id], opts.stamps).map(v => ({ c, v, k: vkey(v) }))))
    : list.map(c => ({ c, v: null, k: null }));
  const ekey = e => e.c.card_id + (e.k ? '|' + e.k : '');
  const akey = key + (MASTER ? ':m' : '');
  const owns = e => e.k ? ownedKeys(e.c.card_id, vmap[e.c.card_id]).has(e.k) : !!COL.cards[e.c.card_id];
  const priceOf = e => e.k ? vPrice(e.v) : (COL.cards[e.c.card_id] ? ownPrice(e.c.card_id, vmap[e.c.card_id]) : cheapest(baseVs(vmap[e.c.card_id]), e.c.card_id));
  // Modo base (sets que no son máster): la numeración oficial + las raras elegidas con ★
  const useGoal = () => kind === 'set' && !MASTER && opts.count > 0;
  const isB = c => isBaseCard(c, opts.count);
  // Raras elegidas (★ o ♥, y las que ya tienes de esas) en el orden en que las marcaste; las antiguas, por número
  const rareEntries = X => { const sid = key.slice(4), L = rareList(sid);
    const inL = e => L.includes(e.c.card_id), mem = X.filter(e => isPick(e.c.card_id) || (owns(e) && inL(e)));
    mem.filter(e => !inL(e)).sort((a, b) => numSort(a.c, b.c)).forEach(e => L.push(e.c.card_id));
    return mem.sort((a, b) => L.indexOf(a.c.card_id) - L.indexOf(b.c.card_id)); };
  const draw = () => {
    const ALL = entries(), goal = useGoal();
    const E = goal ? ALL.filter(e => inGoal(e.c, opts.count)) : ALL;
    const X = goal ? ALL.filter(e => !isB(e.c)) : [];
    if (goal && X.length) { const L = rareList(key.slice(4)), n0 = L.length; rareEntries(X); if (L.length !== n0) saveCol(); }
    const T = E.concat(X.filter(x => !E.includes(x)));   // índice común para los botones
    LIST_CTX = [...new Set(E.map(e => cardRoute(e.c.card_id, e.k)))];
    // Lo que hace falta para completarlo: en Base, solo la numeración (las raras ★ son un extra)
    const B = goal ? E.filter(e => isB(e.c)) : E, need = B.length ? B : E, needS = new Set(need);
    let have = 0, missCost = 0, val = 0;
    E.forEach(e => { const p = priceOf(e) || 0, n = needS.has(e); if (owns(e)) { if (n) have++; val += e.k ? p : cardValue(e.c.card_id, p); } else if (n) missCost += p; });
    const p = need.length ? have / need.length * 100 : 0;
    const xg = X.filter(e => inGoal(e.c, opts.count)), xh = xg.filter(owns).length;
    const done = need.length > 0 && have >= need.length, pk = key + (MASTER ? ':m' : '');
    if (done && PCT_SEEN[pk] != null && PCT_SEEN[pk] < 100) setTimeout(() => { const st = headEl.closest('.stack'); celebrate(st && getComputedStyle(st).getPropertyValue('--sc1').trim() ? `rgb(${getComputedStyle(st).getPropertyValue('--sc1').trim()})` : null); }, 120);
    PCT_SEEN[pk] = p; headEl.classList.toggle('done', done);
    headEl.innerHTML = `<div class="between"><b>${MASTER && physical ? 'Máster set: ' : ''}Tienes ${have} de ${need.length}${MASTER ? ' versiones' : ''}${done ? ' <span class="donebadge">✓ Completo</span>' : ''}</b><b class="up" style="font-size:22px">${done ? 100 : Math.min(99, Math.round(p))} %</b></div>
      ${goal ? (() => { const part = (L, raras) => { const h = L.filter(owns), m = L.filter(e => !owns(e)), c = m.reduce((t, e) => t + (priceOf(e) || 0), 0);
          return `<div class="part${L.length && !m.length ? ' ok' : ''}"><span>${raras ? '★ Raras elegidas' : 'Base · ' + opts.count}</span><b>${h.length}/${L.length}</b><em>${!L.length ? (X.length ? `Marca con ★ las que quieras (hay ${X.length})` : 'Este set no tiene') : m.length ? `Te faltan ${m.length} · ${eur(c)}` : '✓ Completas'}</em></div>`; };
        return `<div class="parts">${part(E.filter(e => isB(e.c)), false)}${X.length ? part(xg, true) : ''}</div>`; })() : ''}
      <div class="bar"><div style="width:${p}%"></div></div>
      <div class="between muted" style="flex-wrap:wrap"><span>Tu parte vale <b style="color:var(--tx)">${eur(val)}</b></span><span>Completarlo hoy: <b style="color:var(--tx)">${eur(missCost)}</b></span></div>
      ${key.startsWith('set:') && missCost > 0 ? finishLine(missCost, need.length - have) : ''}
      ${budgetButton()}
      ${key.startsWith('set:') ? `<div class="row" style="gap:8px;flex-wrap:wrap"><a class="pill" href="#/abrir/${encodeURIComponent(key.slice(4))}" style="font-size:13px;display:inline-flex;align-items:center">Apuntar una apertura</a><a class="pill" href="#/faltas/${encodeURIComponent(key.slice(4))}" style="font-size:13px;display:inline-flex;align-items:center">Lista de faltas</a><a class="pill" href="#/simulador/${encodeURIComponent(key.slice(4))}" style="font-size:13px;display:inline-flex;align-items:center">Simular sobres</a></div>` : ''}`;
    const bb = headEl.querySelector('[data-bulk]'); if (bb) bb.onclick = () => bulkAlerts(key, cards.filter(c => !COL.cards[c.card_id] && (!goal || inGoal(c, opts.count))).map(c => { const v = (goal ? bestBaseV : (vs => (vs || []).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0]))(vmap[c.card_id]); return v && vPrice(v) ? { key: wishKey(v, c.card_id), card: c.card_id, cm: v.cm_product_id, variant: v.variant, price: vPrice(v), name: c.name } : null; }).filter(Boolean), draw);
    // Cartas que has marcado en tu lista de deseos (una a una, no las añadidas en bloque)
    const wantK = new Set(), wantC = new Set();
    Object.entries(COL.alerts || {}).forEach(([k, al]) => { if (al && !al.bulk && al.card) { wantK.add(k); wantC.add(al.card); } });
    const wanted = e => e.k && e.v ? wantK.has(wishKey(e.v, e.c.card_id)) || (wantC.has(e.c.card_id) && ![...wantK].some(k => (vmap[e.c.card_id] || []).some(v => wishKey(v, e.c.card_id) === k))) : wantC.has(e.c.card_id);
    const tile = (e, i, pocket) => {
      const c = e.c, has = owns(e), pr = priceOf(e), want = !has && wanted(e);
      const ext = goal && !isB(c), picked = ext && (isPick(c.card_id) || has);
      const vl = e.k ? (e.v ? vLabel(e.v) : 'Estándar') : '';
      return `<div class="tile ${has ? 'has' : 'miss'}${want ? ' want' : ''}${ext && !picked ? ' nopick' : ''}${key.startsWith('set:') && !isB(c) ? ' xr' : ''}" data-open="${esc(c.card_id)}" data-route="${esc(cardRoute(c.card_id, e.k))}" title="${pocket ? esc(pocket) : ''}${want ? (pocket ? ' · ' : '') + 'En tu lista de deseos' : ''}">
        <div class="img"><span class="fbn" ${c.image_base || CUSTOM_IMG[c.card_id] || fbImg(c.card_id) ? 'style="display:none"' : ''}>${esc(c.name)}</span>${cardImg(c, 'low', '', '')}
          ${e.v && e.v.pattern ? `<span class="vtag">${esc(e.v.pattern)}</span>` : e.v && e.v.variant === 'reverse' ? '<span class="vtag">Reverse</span>' : e.k && e.v && e.v.variant === 'holo' ? '<span class="vtag">Holo</span>' : ''}
          <button class="own" data-own="${i}" aria-label="${has ? 'Quitar de' : 'Añadir a'} mi colección: ${esc(c.name)} ${esc(vl)}">${has ? '✓' : '＋'}</button>${want ? '<span class="wantb" aria-label="En tu lista de deseos">♥</span>' : ''}${ext ? `<button class="pickb ${picked ? 'on' : ''}" data-pick="${esc(c.card_id)}" ${has || isWant(c.card_id) ? 'disabled' : ''} aria-pressed="${picked}" aria-label="${picked ? 'Quitar de' : 'Añadir a'} mi objetivo: ${esc(c.name)}">${picked ? '★' : '☆'}</button>` : ''}${opts.fav ? `<button class="pickb ${opts.fav.is(c.card_id) ? 'on' : ''}" data-fav="${esc(c.card_id)}" aria-pressed="${opts.fav.is(c.card_id)}" aria-label="${opts.fav.is(c.card_id) ? 'Quitar de' : 'Poner en'} mi Pokédex: ${esc(c.name)}, ${esc(c.set_name)} ${esc(c.local_id)}">${opts.fav.is(c.card_id) ? '★' : '☆'}</button>` : ''}</div>
        <span class="num">${esc(opts.sub ? opts.sub(c) : c.local_id)}</span>${opts.date ? `<span class="num" style="font-weight:600">${esc(opts.date(c))}</span>` : ''}
        <span class="nm">${esc(c.name)}</span>${vl ? `<span class="num" style="font-weight:600">${esc(vl)}</span>` : ''}<span class="pr">${eur(pr)}</span></div>`;
    };
    if (browseMode === 'album') {
      const byKey = {}; T.forEach(e => byKey[ekey(e)] = e);
      const split = goal && X.length, part = split ? ALB_PART : 'base';
      const AE = !split ? E : part === 'raras' ? rareEntries(X) : E.filter(e => isB(e.c)), ak = part === 'raras' ? akey + ':raras' : akey;
      renderBinder({ akey: ak, E: AE, tile: (e, i, pk) => tile(e, T.indexOf(e), pk), el, draw, ids: physical ? AE.map(ekey) : null, label: k => { const e = byKey[k]; return e ? `${e.c.local_id} ${e.c.name}${e.k && e.v ? ' (' + vLabel(e.v) + ')' : ''}` : k; } });
      if (split) {
        el.insertAdjacentHTML('afterbegin', `<div class="col" style="gap:6px;margin-bottom:10px">${seg('ap', [['base', `Base · ${E.filter(e => isB(e.c)).length}`], ['raras', `★ Raras · ${rareEntries(X).length}`]], part)}
          ${part === 'raras' ? `<span class="muted" style="font-size:13px">${AE.length ? 'Solo las que has marcado con ★ o ♥, en el orden en que las marcaste. La siguiente que marques va detrás.' : 'Aún no has elegido ninguna. Marca con ★ las raras que quieras en Cuadrícula.'}</span>` : ''}</div>`);
        el.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => { ALB_PART = b.dataset.ap; draw(); });
      }
    } else {
      const okF = i => browseFilter === 'all' || (browseFilter === 'have' ? owns(T[i]) : !owns(T[i]));
      const idx = T.map((e, i) => i).filter(i => (!goal || isB(T[i].c)) && okF(i));
      const xi = goal ? T.map((e, i) => i).filter(i => !isB(T[i].c) && (browseFilter !== 'miss' || !owns(T[i]))).sort((a, b) => numSort(T[a].c, T[b].c)) : [];
      el.innerHTML = `<div class="grid">${idx.map(i => tile(T[i], i)).join('')}</div>` + (idx.length || xi.length ? '' : '<p class="muted">Nada que mostrar con este filtro.</p>')
        + (xi.length ? `<div class="col" id="rarasec" style="gap:4px;margin:22px 0 10px"><h2 style="margin:0">Raras del set</h2><span class="muted" style="font-size:13px">Fuera de la numeración. Toca ☆ en las que te gusten para que cuenten en tu objetivo; las de tu lista de deseos (♥) cuentan solas. Las demás no cuentan.</span></div>
          <div class="grid">${xi.map(i => tile(T[i], i)).join('')}</div>` : '');
      // Botón para saltar directamente a las raras (las de fuera de la numeración del set)
      const nr = new Set([...el.querySelectorAll('.tile.xr')].map(t => t.dataset.open)).size;
      if (nr) {
        el.insertAdjacentHTML('afterbegin', `<button class="pill rarego" id="rarego">✨ Ir a las raras · ${nr}</button>`);
        el.querySelector('#rarego').onclick = () => {
          const t = el.querySelector('#rarasec') || el.querySelector('.tile.xr'); if (!t) return;
          t.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
          el.querySelectorAll('.tile.xr').forEach(x => { x.classList.remove('xrflash'); void x.offsetWidth; x.classList.add('xrflash'); });
        };
      }
    }
    el.querySelectorAll('[data-own]').forEach(b => b.onclick = ev => {
      ev.stopPropagation(); const e = T[+b.dataset.own], id = e.c.card_id, was = owns(e);
      if (e.k) toggleVariant(id, e.c.set_id, e.v, vmap[id]);
      else {
        if (COL.cards[id]) { delete COL.cards[id]; if (COL.master) delete COL.master[id]; }
        else { const v = bestBaseV(vmap[id]); if (isPick(id)) rareAdd(id, e.c.set_id); COL.cards[id] = { set: e.c.set_id, cm: v ? v.cm_product_id : null, variant: v ? v.variant : null, qty: 1 }; }
        saveCol();
      }
      if (physical && owns(e)) { const all = entries(cards.slice().sort(numSort)), sp = useGoal() && !isB(e.c);
        const L = !useGoal() ? all : sp ? rareEntries(all.filter(x => !isB(x.c))) : all.filter(x => isB(x.c));
        const i = L.findIndex(x => ekey(x) === ekey(e)); if (i >= 0) toast((sp ? '📒 Álbum de raras: va en la ' : '📒 Va en la ') + spotTxt(binderSpot(sp ? akey + ':raras' : akey, i))); }
      draw();
      if (!was && owns(e)) { const t = el.querySelector(`[data-own="${b.dataset.own}"]`); const tl = t && t.closest('.tile'); if (tl) { tl.classList.add('gotfx'); setTimeout(() => tl.classList.remove('gotfx'), 1300); } }
    });
    el.querySelectorAll('[data-fav]').forEach(b => b.onclick = ev => { ev.stopPropagation(); opts.fav.toggle(b.dataset.fav); draw(); });
    el.querySelectorAll('[data-pick]').forEach(b => b.onclick = ev => { ev.stopPropagation(); const id = b.dataset.pick; COL.picks ||= {};
      const sid = key.slice(4);
      if (COL.picks[id]) { delete COL.picks[id]; rareDrop(id, sid); } else { COL.picks[id] = 1; rareAdd(id, sid); } saveCol(); draw(); });
    el.querySelectorAll('[data-open]').forEach(t => t.onclick = () => location.hash = t.dataset.route);
  };
  return draw;
}
// Control segmentado compacto: un grupo de opciones que se ven como una sola pieza
const seg = (attr, opts, cur) => `<div class="seg" role="group">${opts.map(([k, l]) => `<button class="${String(cur) === String(k) ? 'on' : ''}" data-${attr}="${k}" aria-pressed="${String(cur) === String(k)}">${l}</button>`).join('')}</div>`;
function browserControls(kind = 'set', extra = '') {
  return `<div class="toolbar">
    <div class="tbrow">${kind === 'none' || kind === 'dex' ? '' : seg('ms', [[false, 'Base'], [true, 'Máster']], MASTER)}${seg('bm', [['grid', 'Cuadrícula'], ['album', 'Álbum']], browseMode)}</div>
    <div class="tbrow">${browseMode === 'grid' ? seg('sf', [['all', 'Todas'], ['have', 'Tengo'], ['miss', 'Faltan']], browseFilter) : '<span></span>'}
      ${kind === 'none' ? '' : `<label class="sortsel"><span class="sr">Ordenar</span><select data-sort="${kind}" aria-label="Ordenar">${SORTS[kind].map(([k, l]) => `<option value="${k}" ${SORT[kind] === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`}${extra}</div></div>`;
}
function wireControls(rerender) {
  $view.querySelectorAll('[data-bm]').forEach(b => b.onclick = () => { browseMode = b.dataset.bm; rerender(); });
  $view.querySelectorAll('[data-sf]').forEach(b => b.onclick = () => { browseFilter = b.dataset.sf; rerender(); });
  $view.querySelectorAll('[data-sort]').forEach(s => s.onchange = () => { SORT[s.dataset.sort] = s.value; rerender(); });
  $view.querySelectorAll('[data-ms]').forEach(b => b.onclick = () => {
    MASTER = b.dataset.ms === 'true';
    // En un set, lo que eliges se recuerda: es el set que estás haciendo (básico o máster)
    const m = location.hash.match(/^#\/set\/([^?]+)/);
    if (m) { const id = decodeURIComponent(m[1]); COL.setMode ||= {}; COL.setMode[id] = MASTER ? 'master' : 'base'; saveCol(); }
    rerender(); });
}

let SET_TAB = 'cards';
function viewSet(setId) {
  const s = q(`SELECT set_id, lang, COALESCE(name_es,name_en,name_ja,name_local) name, serie, release_date, card_count, cm_expansion_id, ${ABBR()} abbr FROM sets s WHERE set_id=?`, [setId])[0];
  if (!s) { $view.innerHTML = '<p>Set no encontrado.</p>'; return; }
  const cards = q(`SELECT c.card_id, c.set_id, c.local_id, ${NAME} name, c.rarity, c.image_base,
    (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))) no_es FROM cards c JOIN sets s USING(set_id) WHERE c.set_id=?
    ORDER BY CAST(c.local_id AS INTEGER), c.local_id`, [setId]);
  const ib = (cards.find(c => c.image_base) || {}).image_base;
  const vmap = variantsOf(cards.map(c => c.card_id));
  MASTER = isMasterSet(setId);
  const sealed = s.cm_expansion_id ? q(`SELECT p.cm_product_id, p.name, p.category, pr.trend, pr.avg30, pr.low FROM cm_products p LEFT JOIN prices pr USING(cm_product_id)
    WHERE p.kind='sealed' AND p.cm_expansion_id=? ORDER BY pr.trend DESC`, [s.cm_expansion_id]) : [];
  const vtypes = [...new Set(cards.flatMap(c => uniqVariants(vmap[c.card_id]).filter(v => v && !v.stamp).map(vLabel)))];
  const hidT = (COL.setHide || {})[setId] || [];
  const nHidden = cards.filter(c => (COL.hide || {})[c.card_id] || c.no_es).length;
  $view.innerHTML = `<div class="stack">
    <div class="row"><a href="#/sets" class="pill" style="display:flex;align-items:center">←</a></div>
    <div class="sethero ${MASTER ? 'master' : ''}"><div class="herologo">${setLogo(ib, 'biglogo', s.name, s.set_id)}${MASTER ? `<span class="mbadge">${ico('crown', 14)} Máster set</span>` : ''}</div><div class="col" style="align-items:center;text-align:center"><h1>${esc(s.name)}${s.abbr ? ` <span class="abbr big">${esc(s.abbr)}</span>` : ''}</h1><span class="muted">${esc(s.serie)} · ${relDate(s.release_date, true)} · ${esc(LANGS[s.lang] || s.lang)}</span></div></div>
    ${sealed.length ? `<div class="tbrow">${seg('stab', [['cards', 'Cartas'], ['sealed', `Sellado · ${sealed.filter(x => { const t = cmSealedType(x); return t && t !== 'other'; }).length}`]], SET_TAB)}<span></span></div>` : ''}
    ${SET_TAB === 'sealed' && sealed.length ? `<div class="sgal sgal1">${sealedGallery(sealed.map(x => Object.assign(x, { cm_expansion_id: s.cm_expansion_id, set_id: x.set_id || s.set_id })), ib, s.name)}</div>
      <p class="muted">Fotos: WikiDex. Precio: tendencia en Cardmarket. Toca un producto para ver su evolución, poner tu foto o lo que pagaste.</p></div>` : `
    <div class="card col" style="gap:8px" id="sethead"></div>
    <div id="setcost"></div>
    ${browserControls()}
    ${MASTER ? `<div class="col" style="gap:6px"><span class="muted" style="font-size:13px">Versiones que cuentan en este set (desmarca las que no existen en tu idioma):</span>
      <div class="pills">${vtypes.map(t => `<button class="pill ${hidT.includes(t) ? '' : 'on'}" data-vt="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>` : ''}
    ${!SHOW_NON_ES && nHidden ? `<span class="muted" style="font-size:13px">${nHidden} carta${nHidden > 1 ? 's' : ''} oculta${nHidden > 1 ? 's' : ''} por ti. <a href="#/settings">Cambiar en Ajustes</a></span>` : ''}
    <div id="grid"></div>
    <p class="muted">Precios: ${PRICE_LABEL().toLowerCase()}${s.lang === 'es' || s.lang === 'en' ? ' (Cardmarket da un solo precio para todos los idiomas)' : ''}.</p></div>`}`;
  $view.querySelectorAll('[data-stab]').forEach(b => b.onclick = () => { SET_TAB = b.dataset.stab; viewSet(setId); });
  paintSet(setId);
  setTimeout(() => { const el = document.getElementById('setcost'); if (el) try { el.innerHTML = setCostCard(setId); } catch (e) {} }, 60);
  if (SET_TAB === 'sealed' && sealed.length) { wireSealedTiles(() => viewSet(setId)); return; }
  wireControls(() => viewSet(setId));
  $view.querySelectorAll('[data-vt]').forEach(b => b.onclick = () => { COL.setHide ||= {}; const l = COL.setHide[setId] ||= []; const t = b.dataset.vt; const i = l.indexOf(t); if (i >= 0) l.splice(i, 1); else l.push(t); if (!l.length) delete COL.setHide[setId]; saveCol(); viewSet(setId); });
  wireSealedTiles(() => viewSet(setId));
  cardBrowser('set:' + setId, cards, vmap, document.getElementById('grid'), document.getElementById('sethead'),
    { kind: 'set', count: s.card_count || 0, sub: c => `${c.local_id}${s.card_count ? '/' + s.card_count : ''}${c.rarity && c.rarity !== 'None' ? ' · ' + c.rarity : ''}` })();
}


/* ---------- producto sellado: casillas con dibujo según el tipo + logo del set ---------- */
const SEALED_ORDER = ['Pokémon Booster', 'Pokémon Display', 'Pokémon Elite Trainer Boxes', 'Pokémon Box Set', 'Pokémon Tins', 'Pokémon Blisters', 'Pokémon Theme Decks', 'Pokémon Trainer Kits', 'Pokémon Coins', 'PCG Set', 'Pokémon Lot'];
const SEALED_LABEL = { 'Pokémon Booster': 'Sobre', 'Pokémon Display': 'Caja de sobres', 'Pokémon Elite Trainer Boxes': 'Elite Trainer Box', 'Pokémon Box Set': 'Caja / colección', 'Pokémon Tins': 'Lata', 'Pokémon Blisters': 'Blíster', 'Pokémon Theme Decks': 'Baraja', 'Pokémon Trainer Kits': 'Kit de entrenador', 'Pokémon Coins': 'Moneda', 'PCG Set': 'Set', 'Pokémon Lot': 'Lote' };
function sealedShape(cat) {
  const st = 'fill="#1E2630" stroke="#3B4B5C" stroke-width="2"';
  switch (cat) {
    case 'Pokémon Booster': return `<path ${st} d="M30 8 L90 8 L94 16 L90 22 L90 118 L94 124 L90 132 L30 132 L26 124 L30 118 L30 22 L26 16 Z"/><path d="M30 22 L90 22 M30 118 L90 118" stroke="#3B4B5C" stroke-width="1.5" stroke-dasharray="3 3"/>`;
    case 'Pokémon Display': return `<path ${st} d="M10 40 L60 22 L110 40 L110 116 L60 134 L10 116 Z"/><path d="M10 40 L60 58 L110 40 M60 58 L60 134" stroke="#3B4B5C" stroke-width="2" fill="none"/>`;
    case 'Pokémon Elite Trainer Boxes': return `<rect ${st} x="14" y="34" width="92" height="96" rx="4"/><rect ${st} x="10" y="24" width="100" height="22" rx="4"/>`;
    case 'Pokémon Tins': return `<rect ${st} x="16" y="20" width="88" height="110" rx="22"/><rect x="22" y="26" width="76" height="98" rx="18" fill="none" stroke="#3B4B5C" stroke-width="1.5"/>`;
    case 'Pokémon Blisters': return `<rect ${st} x="16" y="10" width="88" height="124" rx="6"/><circle cx="60" cy="22" r="5" fill="#0E1116"/><rect x="26" y="40" width="68" height="84" rx="6" fill="none" stroke="#3B4B5C" stroke-width="1.5"/>`;
    case 'Pokémon Coins': return `<circle ${st} cx="60" cy="72" r="46"/><circle cx="60" cy="72" r="36" fill="none" stroke="#3B4B5C" stroke-width="1.5"/>`;
    default: return `<rect ${st} x="10" y="28" width="100" height="92" rx="6"/><path d="M10 50 L110 50" stroke="#3B4B5C" stroke-width="2"/>`;
  }
}
function sealedArt(x, logoBase, cls = 'sealart') {
  const key = 'sealed:' + x.cm_product_id;
  if (CUSTOM_IMG[key]) return `<div class="${cls}"><img src="${CUSTOM_IMG[key]}" alt="" style="width:100%;height:100%;object-fit:contain"></div>`;
  return `<div class="${cls}"><svg viewBox="0 0 120 142" aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%">${sealedShape(x.category)}</svg>
    <div class="seallogo">${setLogo(logoBase, 'setlogo', x.set_name || '', x.set_id || '')}</div>
    <span class="sealtype">${esc(SEALED_LABEL[x.category] || x.category.replace('Pokémon ', ''))}</span></div>`;
}
/* ---------- producto sellado del set: tipos, nombres en español y fotos (WikiDex, ver sellado.py) ---------- */
const STYPE = { etb: 'Caja de Entrenador Élite', etbpc: 'Caja de Entrenador Élite', bb: 'Caja Combina y Combate', box: 'Caja de sobres', bundle: 'Lote de sobres',
  premium: 'Colección', tin: 'Lata', blister: 'Blíster', booster: 'Sobre', deck: 'Baraja', other: 'Otros' };
const STYPE_ORDER = ['etb', 'etbpc', 'box', 'bundle', 'bb', 'premium', 'tin', 'blister', 'booster', 'deck', 'other'];
function cmSealedType(x) {
  const n = x.name || '', c = x.category || '';
  if (/\bCase\b/i.test(n) || c === 'Pokémon Coins' || c === 'Pokémon Lot') return null;   // cajas de cajas, monedas y lotes: fuera
  if (c === 'Pokémon Elite Trainer Boxes') return /Pok[ée]mon Center/i.test(n) ? 'etbpc' : 'etb';
  if (/Build & Battle/i.test(n)) return /Display/i.test(n) ? null : 'bb';
  if (/Booster Bundle/i.test(n)) return 'bundle';
  if (c === 'Pokémon Display' || /Booster Box/i.test(n)) return 'box';
  if (c === 'Pokémon Blisters') return 'blister';
  if (c === 'Pokémon Tins') return 'tin';
  if (c === 'Pokémon Theme Decks' || c === 'Pokémon Trainer Kits') return 'deck';
  if (c === 'Pokémon Booster') return /Fun Pack|Code Card/i.test(n) ? 'other' : 'booster';
  if (c === 'Pokémon Box Set') return 'premium';
  return 'other';
}
let EXP_PHOTOS = null;
function photosFor(expId) {
  if (!EXP_PHOTOS) { EXP_PHOTOS = {}; const S = window.SELLADO || {}, ids = Object.keys(S);
    if (ids.length) q(`SELECT set_id, cm_expansion_id FROM sets WHERE set_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => { if (r.cm_expansion_id) EXP_PHOTOS[r.cm_expansion_id] = (EXP_PHOTOS[r.cm_expansion_id] || []).concat(S[r.set_id] || []); }); }   // varios sets pueden compartir expansión (p. ej. 30.º Aniversario y su Colección Clásica): se juntan sus fotos
  return EXP_PHOTOS[expId] || [];
}
function photoScore(x, f) {
  const words = (x.name || '').replace(/[:()\-]/g, ' ').split(/\s+/).filter(w => w.length > 3 && /^[A-ZÉ]/.test(w) && !/^(Pack|Blister|Premium|Checklane|Booster|Elite|Trainer|Collection|Build|Battle|Sleeved|Bundle|Display)$/i.test(w)).map(w => w.toLowerCase());
  const en = (q('SELECT name_en FROM sets WHERE cm_expansion_id = ? AND name_en IS NOT NULL LIMIT 1', [x.cm_expansion_id])[0] || {}).name_en || '';
  const packs = ((x.name || '').match(/(\d+)-Pack/i) || [])[1];
  return (words.some(w => !en.toLowerCase().includes(w) && f.n.toLowerCase().includes(w)) ? 2 : 0) + (packs && new RegExp('\\b' + packs + ' sobres?\\b', 'i').test(f.n) ? 1 : 0);
}
// Busca la foto que mejor encaja: mismo tipo y, si puede, mismo Pokémon o número de sobres
function sealedPhoto(x) {
  const t = cmSealedType(x) || 'other', ph = photosFor(x.cm_expansion_id); if (!ph.length) return null;
  const score = f => photoScore(x, f);
  const strict = ['blister', 'tin', 'premium', 'deck'].includes(t);   // aquí cada producto es distinto: solo foto si coincide el Pokémon
  const pick = (ty) => ph.filter(f => f.t === ty && (!strict || ty !== t || score(f) >= 2)).sort((a, b) => score(b) - score(a) || (a.en || 0) - (b.en || 0))[0];   // a igualdad, la foto española
  return pick(t) || (t === 'etbpc' ? pick('etb') : null) || (['box', 'bundle'].includes(t) ? pick('booster') : null);
}
function sealedEsName(x, setName) {
  const t = cmSealedType(x) || 'other', n = x.name || '', ph = sealedPhoto(x);
  const specific = ['blister', 'tin', 'premium', 'booster', 'deck'].includes(t);
  if (ph && !ph.en && ph.t === t && (!specific || photoScore(x, ph) >= 2) && !/Pok[ée]mon Center|Sleeved/i.test(n)) return ph.n;
  const extra = [];
  let who = (n.includes(':') ? n.split(':').slice(1).join(':') : '').replace(/Premium Checklane|Blister|\d+-Pack|Mini Tin|Tin|Premium Collection|Collection|Box|Pok[ée]mon Center/gi, '').replace(/\s{2,}/g, ' ').trim();
  if (who) extra.push(who);
  if (/Pok[ée]mon Center/i.test(n)) extra.push('Pokémon Center');
  if (/Sleeved/i.test(n)) extra.push('con funda');
  const bx = n.match(/\((\d+) Boosters?\)/i); if (bx) extra.push(bx[1] + ' sobres');
  const pk = n.match(/(\d+)-Pack/i); if (pk) extra.push(pk[1] === '1' ? '1 sobre' : pk[1] + ' sobres');
  if (/Premium Checklane/i.test(n)) extra.push('prémium');
  const label = t === 'tin' && /Mini Tin/i.test(n) ? 'Minilata' : STYPE[t];
  return `${label}${setName ? ' ' + setName : ''}${extra.length ? ' · ' + extra.join(' · ') : ''}`;
}
function sealedPhotoTag(x, logoBase, cls = '') {
  if (CUSTOM_IMG['sealed:' + x.cm_product_id]) return `<img class="${cls}" src="${CUSTOM_IMG['sealed:' + x.cm_product_id]}" alt="">`;
  const ph = sealedPhoto(x);
  return ph ? `<img class="${cls} wdx" loading="lazy" src="${esc(ph.u)}" alt="${esc(ph.n)}">` : sealedArt(x, logoBase);
}
// Dentro del set sobra repetir su nombre: «Blíster de 1 sobre Caos Creciente Toxel» → «Blíster de 1 sobre Toxel»
const shortSealed = (n, setName) => setName ? n.replace(new RegExp('\\s*(de\\s+)?' + setName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '').replace(/\s{2,}/g, ' ').replace(/^\s*·\s*|\s*·\s*$/g, '').trim() : n;
function sealedGallery(list, logoBase, setName) {
  const rows = list.map(x => ({ x, t: cmSealedType(x) })).filter(r => r.t && r.t !== 'other').sort((a, b) => STYPE_ORDER.indexOf(a.t) - STYPE_ORDER.indexOf(b.t) || (rPrice(b.x) || 0) - (rPrice(a.x) || 0));
  if (!rows.length) return '<p class="muted">No hay producto sellado de este set en Cardmarket.</p>';
  let last = null;
  return rows.map(({ x, t }) => { const own = COL.sealed[x.cm_product_id], head = STYPE[t] !== last ? (last = STYPE[t], `<h3 class="shead">${esc(STYPE[t])}</h3>`) : '';
    return `${head}<a class="scard srow" href="#/sealeditem/${x.cm_product_id}">
      <div class="sphoto">${sealedPhotoTag(x, logoBase)}${own ? `<span class="sqty">✓${own.qty > 1 ? ' ×' + own.qty : ''}</span>` : ''}</div>
      <div class="sinfo"><b class="sname">${esc(shortSealed(sealedEsName(x, ''), setName))}</b><div class="between" style="align-items:center"><b class="sprice">${eur(rPrice(x))}</b>
      <button class="sadd ${own ? 'on' : ''}" data-sealed="${x.cm_product_id}" aria-label="${own ? 'Cambiar unidades' : 'La tengo'}" onclick="event.preventDefault()">${own ? (own.qty > 1 ? own.qty : '✓') : '＋'}</button></div></div></a>`; }).join('');
}
function sealedTiles(list, logoBase) {
  const sorted = list.slice().sort((a, b) => (SEALED_ORDER.indexOf(a.category) + 1 || 99) - (SEALED_ORDER.indexOf(b.category) + 1 || 99) || (rPrice(b) || 0) - (rPrice(a) || 0));
  return `<div class="grid">${sorted.map(x => { const own = COL.sealed[x.cm_product_id];
    return `<div class="tile ${own ? 'has' : 'miss'} stile" data-sopen="${x.cm_product_id}">
      <div class="img" style="aspect-ratio:120/142">${sealedArt(x, logoBase)}
        <button class="own" data-sealed="${x.cm_product_id}" aria-label="${own ? 'Cambiar unidades de' : 'Añadir'} ${esc(x.name)}">${own ? (own.qty > 1 ? own.qty : '✓') : '＋'}</button></div>
      <span class="nm" style="white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">${esc(x.name)}</span><span class="pr">${eur(rPrice(x))}</span></div>`; }).join('')}</div>`;
}
function wireSealedTiles(back) {
  $view.querySelectorAll('[data-sealed]').forEach(b => b.onclick = ev => {
    ev.stopPropagation(); const id = b.dataset.sealed, cur = COL.sealed[id];
    if (!cur) COL.sealed[id] = { qty: 1 };
    else { const n = prompt('¿Cuántas unidades tienes? (0 para quitarlo)', cur.qty || 1); if (n === null) return; const k = parseInt(n, 10); if (!k) delete COL.sealed[id]; else cur.qty = k; }
    saveCol(); back();
  });
  $view.querySelectorAll('[data-sopen]').forEach(t => t.onclick = () => location.hash = '#/sealeditem/' + t.dataset.sopen);
}
function viewSealedItem(id) {
  const x = q(`SELECT p.cm_product_id, p.name, p.category, p.cm_expansion_id, pr.trend, pr.avg30, pr.avg7, pr.low,
     s.set_id, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name,
     (SELECT image_base FROM cards c WHERE c.set_id = s.set_id LIMIT 1) ib
     FROM cm_products p LEFT JOIN prices pr USING(cm_product_id) LEFT JOIN sets s ON s.set_id = (SELECT MIN(set_id) FROM sets z WHERE z.cm_expansion_id = p.cm_expansion_id)
     WHERE p.cm_product_id = ?`, [+id])[0];
  if (!x) { $view.innerHTML = '<p>Producto no encontrado.</p>'; return; }
  const e = COL.sealed[id], p = rPrice(x);
  const h = historyFor([+id]).filter(r => r.trend_c != null).map(r => [r.day, r.trend_c / 100]);
  const gain = e && e.buy != null && p != null ? (p - e.buy) * (e.qty || 1) : null;
  const cm = cmSealedLink(x), rl = realOf(+id, false);
  $view.innerHTML = `<div class="stack">
    <div class="row"><a href="${COL.sealed[id] ? (setsFilter === 'sealed' ? '#/sets' : '#/sealed') : x.set_id ? '#/set/' + encodeURIComponent(x.set_id) : '#/sealed'}" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><span class="muted">${esc(x.set_name || '')} · ${esc(SEALED_LABEL[x.category] || x.category)}</span></div>
    <div class="row" style="align-items:flex-start;gap:16px;flex-wrap:wrap">
      <div class="col" style="gap:8px;align-items:flex-start"><div class="sdetail">${CUSTOM_IMG['sealed:' + id] ? `<img src="${CUSTOM_IMG['sealed:' + id]}" alt="" style="width:100%;height:100%;object-fit:cover">` : sealedPhoto(x) ? sealedPhotoTag(x, x.ib) : sealedArt(x, x.ib, 'sealart big')}</div>
        <div class="row" style="flex-wrap:wrap;gap:6px;max-width:180px"><label class="pill" style="display:flex;align-items:center;cursor:pointer;font-size:13px">${CUSTOM_IMG['sealed:' + id] ? 'Cambiar foto' : 'Poner mi foto'}<input type="file" id="simg" accept="image/*" hidden></label>${CUSTOM_IMG['sealed:' + id] ? '<button class="pill" id="sdel" style="font-size:13px">Quitar</button>' : ''}</div></div>
      <div class="col" style="gap:8px;flex:1;min-width:200px"><h1>${esc(x.name)}</h1>
        <div class="big">${eur(p)}</div>${realFresh(rl) || noOffers(rl) ? `<span class="realtag">✓ ${esc(realLabel(rl).replace(/ \(.*?\)/, ''))}</span>` : `<span class="muted">${PRICE_LABEL()}</span>`}
        <div class="actions"><a class="btn cmbtn" id="scmgo" target="_blank" rel="noopener" href="${esc(cm)}">Ver en Cardmarket ${ico('external', 17)}</a>
          <button class="iconbtn lg" id="srealset" aria-label="Cambiar el precio">${ico('pencil', 20)}</button></div></div></div>
    <div class="card"><table><tr><th>Cardmarket</th><th>Mínimo</th><th>Tendencia</th><th>Media 30 d</th></tr><tr><td>Precio</td><td>${eur(x.low)}</td><td>${eur(x.trend)}</td><td>${eur(x.avg30)}</td></tr></table></div>
    <div id="shops">${shopsSection(x)}</div>
    <div id="openev">${openSection(x)}</div>
    ${sealedAlertCard(x)}
    <div class="col" style="gap:8px"><h2>Evolución del precio</h2>${chartSvg(h, 700, 140)}</div>
    <div class="card col" style="gap:12px"><b>${e ? 'Lo tienes' : 'No lo tienes'}</b>
      ${e ? `<div class="row" style="flex-wrap:wrap"><label class="f">Unidades<input type="number" id="sq" min="1" value="${e.qty || 1}" style="width:90px"></label>
        <label class="f">Precio de compra (€/ud)<input type="number" id="sb" step="0.01" min="0" value="${e.buy ?? ''}" style="width:150px"></label></div>
        ${gain != null ? `<span class="${gain >= 0 ? 'up' : 'down'}" style="font-weight:700">${gain >= 0 ? '+' : '−'}${eur(Math.abs(gain))} (${pct((p - e.buy) / e.buy * 100)})</span>` : ''}
        <div class="row"><button class="btn" id="ssave">Guardar</button><button class="btn warn" id="sdelc">Quitar</button></div>` : '<button class="btn" id="sadd">＋ Lo tengo</button>'}</div></div>`;
  const g = k => document.getElementById(k);
  if (g('sadd')) g('sadd').onclick = () => { COL.sealed[id] = { qty: 1 }; saveCol(); viewSealedItem(id); };
  g('srealset').onclick = () => askRealPrice(+id, false, 'ES', () => viewSealedItem(id), true);
  if (!SHOPS) loadShops().then(() => { const el = document.getElementById('shops'); if (el && location.hash === '#/sealeditem/' + id) { el.innerHTML = shopsSection(x); document.getElementById('openev').innerHTML = openSection(x); } });
  wireSealedAlert(+id, () => viewSealedItem(id));
  g('scmgo').addEventListener('click', () => armAskReal(+id, false, 'ES', true));
  if (g('ssave')) g('ssave').onclick = () => { COL.sealed[id].qty = Math.max(1, parseInt(g('sq').value, 10) || 1); COL.sealed[id].buy = parseNum(g('sb').value); saveCol(); toast('Guardado'); viewSealedItem(id); };
  if (g('sdelc')) g('sdelc').onclick = () => { delete COL.sealed[id]; saveCol(); viewSealedItem(id); };
  if (g('simg')) g('simg').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; const u = await resizeImage(f); CUSTOM_IMG['sealed:' + id] = u; await idbPut('img:sealed:' + id, u); imgsDirty = true; saveCol(); viewSealedItem(id); };
  if (g('sdel')) g('sdel').onclick = async () => { delete CUSTOM_IMG['sealed:' + id]; await idbDel('img:sealed:' + id); imgsDirty = true; saveCol(); viewSealedItem(id); };
}

/* ---------- ilustradores ---------- */
let illLang = ILL_LANG, illQuery = '', illOrden = true;
const langCond = l => l === 'all' ? "s.lang IN ('es','en','ja')" : l === 'en' ? "s.lang='en'" : l === 'es' ? "s.lang='es'" : "s.lang='ja'";
function viewIllustrators() {
  const rows = q(`SELECT c.illustrator name, COUNT(*) n FROM cards c JOIN sets s USING(set_id)
    WHERE c.illustrator IS NOT NULL AND ${langCond(illLang)} GROUP BY c.illustrator COLLATE NOCASE ORDER BY n DESC`);
  const favs = Object.keys(COL.illustrators);
  const ownBy = {};
  if (favs.length) {
    const ids = Object.keys(COL.cards);
    if (ids.length) q(`SELECT c.illustrator FROM cards c JOIN sets s USING(set_id) WHERE ${langCond(illLang)} AND c.card_id IN (${ids.map(() => '?').join(',')})`, ids)
      .forEach(r => { const k = (r.illustrator || '').toLowerCase(); ownBy[k] = (ownBy[k] || 0) + 1; });
  }
  const total = {}; rows.forEach(r => total[r.name.toLowerCase()] = r.n);
  // Si el ilustrador tiene lista "Mi orden", el total y el progreso salen de esa lista (una carta por ilustración)
  const ordOf = name => { const o = (window.ORDEN || {})[name.toLowerCase()]; return o && o.lang === illLang ? o : null; };
  const item = (name, n) => { const od = ordOf(name); let o = ownBy[name.toLowerCase()] || 0;
    if (od) { n = od.cartas.length; o = od.cartas.filter(e => ordenOwned(name, e)).length; } return `<a class="item" href="#/illustrator/${encodeURIComponent(name)}"><div class="col" style="flex:1"><b>${esc(name)} ${COL.illustrators[name] ? '<span class="up">★</span>' : ''}</b><span class="muted">${n} ${ordOf(name) ? 'ilustraciones' : 'cartas'}</span>
    ${o ? `<div class="bar" style="margin-top:4px"><div style="width:${o / n * 100}%"></div></div>` : ''}</div><span class="muted">${o ? o + '/' + n : ''}</span></a>`; };
  const draw = () => {
    const ql = illQuery.toLowerCase();
    document.getElementById('ills').innerHTML = rows.filter(r => !ql || r.name.toLowerCase().includes(ql)).slice(0, 300).map(r => item(r.name, r.n)).join('') || '<p class="muted">Sin resultados.</p>';
  };
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/sets" class="pill" style="display:flex;align-items:center">←</a><h1>Ilustradores</h1></div>
    ${favs.length ? `<div class="col"><h2>Mis colecciones</h2><div class="list">${favs.map(f => item(f, total[f.toLowerCase()] || 0)).join('')}</div></div>` : '<div class="card muted">Entra en un ilustrador y pulsa "Seguir" para tenerlo aquí como colección.</div>'}
    <input type="search" id="iq" placeholder="Buscar ilustrador…" value="${esc(illQuery)}">
    <div class="list" id="ills"></div></div>`;
  $view.querySelectorAll('[data-il]').forEach(b => b.onclick = () => { illLang = b.dataset.il; viewIllustrators(); });
  document.getElementById('iq').oninput = e => { illQuery = e.target.value; draw(); };
  draw();
}
function viewIllustrator(name) {
  const ord = (window.ORDEN || {})[name.toLowerCase()];
  if (ord && illLang === ord.lang && illOrden) { viewOrden(name, ord); const sim = similarSection(name); if (sim) $view.querySelector('.stack').insertAdjacentHTML('beforeend', sim); return; }
  const cards = q(`SELECT c.card_id, c.set_id, c.local_id, ${NAME} name, c.rarity, c.image_base, s.lang, ${RD()} release_date,
    (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))) no_es,
    COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id)
    WHERE c.illustrator = ? COLLATE NOCASE AND ${langCond(illLang)} ORDER BY ${RD()}, s.set_id, CAST(c.local_id AS INTEGER)`, [name]);
  const vmap = variantsOf(cards.map(c => c.card_id));
  const fav = !!COL.illustrators[name];
  $view.innerHTML = `<div class="stack">
    <div class="row"><a href="#/illustrators" class="pill" style="display:flex;align-items:center">←</a><div class="col" style="flex:1"><h1>${esc(name)}</h1><span class="muted">Ilustrador · ${cards.length} cartas</span></div>
      <button class="pill ${fav ? 'on' : ''}" id="fav">${fav ? '★ Siguiendo' : '☆ Seguir'}</button></div>
    ${ord && illLang === ord.lang ? ordenTabs(false) : ''}
    <div class="card col" style="gap:8px" id="ihead"></div>
    ${browserControls('ill')}
    <div id="grid"></div>
    <p class="muted">Ordenadas por fecha de salida del set. Precios: ${PRICE_LABEL().toLowerCase()}.${illLang === 'ja' ? ' En japonés la lista está incompleta: a la base de datos le faltan muchos sets antiguos (DP, BW, XY…) y el ilustrador de algunas cartas.' : ''}</p></div>`;
  document.getElementById('fav').onclick = () => { if (fav) delete COL.illustrators[name]; else COL.illustrators[name] = { since: PRICE_DATE }; saveCol(); viewIllustrator(name); };
  $view.querySelectorAll('[data-il]').forEach(b => b.onclick = () => { illLang = b.dataset.il; viewIllustrator(name); });
  $view.querySelectorAll('[data-ord]').forEach(b => b.onclick = () => { illOrden = b.dataset.ord === '1'; viewIllustrator(name); });
  wireControls(() => viewIllustrator(name));
  cardBrowser('ill:' + name + ':' + illLang, cards, vmap, document.getElementById('grid'), document.getElementById('ihead'),
    { kind: 'ill', sub: c => `${c.set_name} · ${c.local_id}${illLang === 'all' ? ' · ' + (c.lang === 'ja' ? 'JP' : c.lang.toUpperCase()) : ''}` })();
  if (HAS_EXTRA && illLang !== 'es') extraSection(name);
  const sim = similarSection(name); if (sim) $view.querySelector('.stack').insertAdjacentHTML('beforeend', sim);
}
/* ---------- "Mi orden": lista hecha a mano, una carta por ilustración en orden de lanzamiento (app/orden.js) ---------- */
// Cada carta se guarda donde ya lo hace la app: COL.cards si está en la base de datos, COL.extra si es un producto
// de Cardmarket, y COL.extra con una clave negativa si no hay forma de enlazarla (cuenta como carta, sin precio).
const ordenTabs = on => `<div class="pills">${[[1, 'Mi orden · 1 por ilustración'], [0, 'Todas las cartas']].map(([k, l]) => `<button class="pill ${(k === 1) === on ? 'on' : ''}" data-ord="${k}">${l}</button>`).join('')}</div>`;
const ordenKey = (name, e) => e.id ? 'c:' + e.id : e.cm ? 'x:' + e.cm : 'x:' + (-(ordenHash(name) * 1000 + e.o));
const ordenHash = s => { let h = 7; for (const ch of s.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 9000; return h + 1; };
function ordenOwned(name, e) { const k = ordenKey(name, e); return k[0] === 'c' ? !!COL.cards[e.id] : !!COL.extra[k.slice(2)]; }
function ordenToggle(name, e, vmap) {
  const k = ordenKey(name, e);
  if (k[0] === 'c') {
    if (COL.cards[e.id]) { delete COL.cards[e.id]; if (COL.master) delete COL.master[e.id]; }
    else { const v = (vmap[e.id] || []).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0]; COL.cards[e.id] = { set: e.set_id, cm: v ? v.cm_product_id : null, variant: v ? v.variant : null, qty: 1 }; }
  } else { const id = k.slice(2); if (COL.extra[id]) delete COL.extra[id]; else COL.extra[id] = { qty: 1, added: PRICE_DATE, orden: e.n + ' · ' + e.s }; }
  saveCol();
}
function ordenData(ord) {
  const E = ord.cartas.map(x => Object.assign({}, x));
  const ids = E.filter(e => e.id).map(e => e.id), cms = E.filter(e => e.cm).map(e => e.cm);
  const info = {}; if (ids.length) q(`SELECT c.card_id, c.set_id, c.image_base, ${NAME} name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => info[r.card_id] = r);
  const pr = {}; if (cms.length) q(`SELECT cm_product_id, trend, avg30, low FROM prices WHERE cm_product_id IN (${cms.map(() => '?').join(',')})`, cms).forEach(r => pr[r.cm_product_id] = r);
  const vmap = variantsOf(ids.filter(id => info[id]));
  E.forEach(e => { const r = e.id && info[e.id]; if (e.id && !r) delete e.id; if (r) { e.set_id = r.set_id; e.image_base = r.image_base; e.card_id = r.card_id; } e.pr = e.cm ? pr[e.cm] : null; });
  return { E, vmap };
}
function ordenPrice(name, e, vmap) { if (e.id) return COL.cards[e.id] ? ownPrice(e.id, vmap[e.id]) : cheapest(vmap[e.id], e.id); const m = manualOf(ordenKey(name, e)); if (!e.cm) return m; const r = realOf(e.cm), p = realFresh(r) ? r.p : rPrice(e.pr); return p != null ? p : m; }
const ordenImgKey = (name, e) => 'orden:' + name.toLowerCase() + ':' + e.o;
function ordenImg(e, cls = '', name = '') { const mine = name && CUSTOM_IMG[ordenImgKey(name, e)]; if (mine) return `<img ${cls ? `class="${cls}"` : ''} loading="lazy" alt="${esc(e.n)}" src="${esc(mine)}">`; return e.id ? cardImg(e, cls ? 'high' : 'low', cls, e.n) : e.img ? `<img ${cls ? `class="${cls}"` : ''} loading="lazy" alt="${esc(e.n)}" src="${esc((window.ORDEN_IMGS || {})[e.img] || ORDEN_IMG + e.img)}" onerror="this.remove()">` : ''; }
function viewOrden(name, ord) {
  const { E, vmap } = ordenData(ord);
  $view.innerHTML = `<div class="stack">
    <div class="row"><a href="#/illustrators" class="pill" style="display:flex;align-items:center">←</a><div class="col" style="flex:1"><h1>${esc(name)}</h1><span class="muted">${esc(ord.titulo)} · ${E.length} ilustraciones</span></div>
      <button class="pill ${COL.illustrators[name] ? 'on' : ''}" id="fav">${COL.illustrators[name] ? '★ Siguiendo' : '☆ Seguir'}</button></div>
    ${ordenTabs(true)}
    <div class="card col" style="gap:8px" id="ohead"></div>
    ${browserControls('none')}
    <div id="ogrid"></div>
    <p class="muted">Una carta por ilustración, la primera vez que salió en japonés, en orden de lanzamiento. Las reimpresiones con el mismo dibujo están en la nota de cada carta. Fotos de las cartas que no están en la base de datos: CollectHolo.</p></div>`;
  document.getElementById('fav').onclick = () => { if (COL.illustrators[name]) delete COL.illustrators[name]; else COL.illustrators[name] = { since: PRICE_DATE }; saveCol(); viewOrden(name, ord); };
  $view.querySelectorAll('[data-il]').forEach(b => b.onclick = () => { illLang = b.dataset.il; viewIllustrator(name); });
  $view.querySelectorAll('[data-ord]').forEach(b => b.onclick = () => { illOrden = b.dataset.ord === '1'; viewIllustrator(name); });
  wireControls(() => viewOrden(name, ord));
  const el = document.getElementById('ogrid'), headEl = document.getElementById('ohead'), akey = 'orden:' + name;
  const tile = (e, i, pocket) => { const has = ordenOwned(name, e), p = ordenPrice(name, e, vmap);
    return `<div class="tile ${has ? 'has' : 'miss'}" data-oi="${i}" title="${pocket ? esc(pocket) : ''}">
      <div class="img"><span class="fbn">${esc(e.n)}</span>${ordenImg(e, '', name)}<span class="vtag">#${e.o}</span>
        <button class="own" data-oown="${i}" aria-label="${has ? 'Quitar de' : 'Añadir a'} mi colección: ${esc(e.n)}">${has ? '✓' : '＋'}</button></div>
      <span class="num">${esc(e.d.slice(0, 4))} · ${esc(e.s)}</span><span class="nm">${esc(e.n)}</span><span class="pr">${eur(p)}</span></div>`; };
  const draw = () => {
    LIST_CTX = E.map(e => ordenRoute(name, e));
    let have = 0, val = 0, miss = 0;
    E.forEach(e => { const p = ordenPrice(name, e, vmap) || 0; if (ordenOwned(name, e)) { have++; val += e.id ? cardValue(e.id, p) : p * ((COL.extra[ordenKey(name, e).slice(2)] || {}).qty || 1); } else miss += p; });
    const pc = have / E.length * 100, next = E.find(e => !ordenOwned(name, e));
    headEl.innerHTML = `<div class="between"><b>Tienes ${have} de ${E.length}</b><b class="up" style="font-size:22px">${Math.round(pc)} %</b></div>
      <div class="bar"><div style="width:${pc}%"></div></div>
      <div class="between muted" style="flex-wrap:wrap"><span>Tu parte vale <b style="color:var(--tx)">${eur(val)}</b></span><span>Lo que falta (con precio): <b style="color:var(--tx)">${eur(miss)}</b></span></div>
      ${budgetButton()}
      ${next ? `<span class="muted">Siguiente en tu orden: <b style="color:var(--tx)">#${next.o} ${esc(next.n)}</b> · ${esc(next.s)} (${esc(next.d.slice(0, 4))})</span>` : ''}`;
    const ob = headEl.querySelector('[data-bulk]'); if (ob) ob.onclick = () => bulkAlerts('orden:' + name.toLowerCase(), E.filter(e => !ordenOwned(name, e)).map(e => { const p = ordenPrice(name, e, vmap); if (!p) return null;
      if (e.id) { const v = (vmap[e.id] || []).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0]; return v ? { key: v.cm_product_id + '|' + (v.variant || ''), card: e.id, cm: v.cm_product_id, variant: v.variant, price: p, name: e.n } : null; }
      return e.cm ? { key: e.cm + '|', cm: e.cm, price: p, name: e.n + ' · ' + e.s, route: ordenRoute(name, e), img: ((ordenImg(e, '', name).match(/src="([^"]+)"/) || [])[1] || '').replace(/^data:.*/, '') || undefined } : null; }).filter(Boolean), draw);
    if (browseMode === 'album') {
      renderBinder({ akey, E, tile, el, draw, ids: E.map(e => String(e.o) + ':' + e.n), label: k => '#' + k.replace(':', ' ') });
    } else {
      const idx = E.map((e, i) => i).filter(i => browseFilter === 'all' || (browseFilter === 'have') === ordenOwned(name, E[i]));
      const years = {}; idx.forEach(i => (years[E[i].d.slice(0, 4)] ||= []).push(i));
      el.innerHTML = Object.entries(years).map(([y, is]) => { const tot = E.filter(e => e.d.startsWith(y)), got = tot.filter(e => ordenOwned(name, e)).length;
        return `<div class="between" style="margin:14px 0 8px"><h2>${esc(y)}</h2><span class="muted">${got}/${tot.length}</span></div><div class="grid">${is.map(i => tile(E[i], i)).join('')}</div>`; }).join('')
        || '<p class="muted">Nada que mostrar con este filtro.</p>';
    }
    el.querySelectorAll('[data-oown]').forEach(b => b.onclick = ev => { ev.stopPropagation(); const i = +b.dataset.oown; ordenToggle(name, E[i], vmap); if (ordenOwned(name, E[i])) toast('📒 Va en la ' + spotTxt(binderSpot(akey, i))); draw(); });
    el.querySelectorAll('[data-oi]').forEach(t => t.onclick = () => { location.hash = ordenRoute(name, E[+t.dataset.oi]); });
  };
  draw();
}
const ordenRoute = (name, e) => e.id ? '#/card/' + encodeURIComponent(e.id) : '#/ocard/' + encodeURIComponent(name.toLowerCase()) + '/' + e.o;
// Ficha de una carta de "Mi orden" que no está en la base de datos: foto grande, datos, Cardmarket y gestos como en las demás
function viewOrdenCard(key, o) {
  const ord = (window.ORDEN || {})[key]; if (!ord) { $view.innerHTML = '<p>Carta no encontrada.</p>'; return; }
  const name = (q(`SELECT illustrator FROM cards WHERE illustrator = ? COLLATE NOCASE LIMIT 1`, [key])[0] || {}).illustrator || key;
  const { E, vmap } = ordenData(ord), e = E.find(x => String(x.o) === String(o)); if (!e) { $view.innerHTML = '<p>Carta no encontrada.</p>'; return; }
  const p = ordenPrice(name, e, vmap), ik = ordenImgKey(name, e);
  const cmUrl = e.cm ? cmProductLink(e.cm, 'asia') : e.id ? cmLink(null, { card_id: e.id, name: e.n }) : toSafari('https://www.cardmarket.com/es/Pokemon/Products/Singles?searchString=' + encodeURIComponent(e.n));
  const dex = (q(`SELECT dex_id FROM cards WHERE dex_id IS NOT NULL AND (name_en = ? OR name_en = ?) LIMIT 1`, [e.n, e.n.replace(/^(Dark|Light|Janine's) /, '')])[0] || {}).dex_id;
  const nav = cardNav(location.hash, null, null);
  const okey = ordenKey(name, e), mkey = e.id ? e.id : okey;
  const ent = () => e.id ? COL.cards[e.id] : COL.extra[okey.slice(2)];
  const paint = () => { const has = ordenOwned(name, e), p = ordenPrice(name, e, vmap), man = manualOf(mkey);
    const cmP = man != null && p === man ? null : p;
    const cp0 = has ? (e.id ? (copiesOf(e.id)[0] || {}) : ent()) : null, ncp = e.id && has ? copiesOf(e.id).length : 1;
    $view.innerHTML = `<div class="stack cardpage"><div class="grabber" aria-hidden="true"></div>
      <div class="row"><a href="#/illustrator/${encodeURIComponent(name)}" class="pill" id="cback" style="display:flex;align-items:center" aria-label="Volver">←</a><span class="muted">${esc(name)} · #${e.o} de ${E.length}</span></div>
      <div class="cardhero">${ordenImg(e, 'hero', name) || `<div class="hero" style="display:flex;align-items:center;justify-content:center;padding:12px;text-align:center">${esc(e.n)}<br>Sin foto</div>`}
        <h1>${esc(e.n)}</h1><span class="muted">${esc(e.s)} · ${esc(e.no)} · ${esc(e.d)}</span>
        ${cmP != null ? `<div class="big">${eur(p)}</div>${realFresh(realOf(e.cm)) || noOffers(realOf(e.cm)) ? `<span class="realtag">✓ ${esc(realLabel(realOf(e.cm)))}</span>` : `<span class="muted">${PRICE_LABEL()}</span>`}`
          : manualTag(mkey) ? `<div class="big">${eur(man)}</div>${manualTag(mkey)}`
          : `<span class="muted">${e.cm ? 'Sin precio hoy en Cardmarket' : 'Sin precio: no está enlazada con Cardmarket'}</span><button class="btn sec" id="mpset" style="display:flex;align-items:center;gap:8px">${ico('pencil', 17)} Poner precio de mercado a mano</button>`}
        <div class="actions"><a class="btn cmbtn" id="ocmgo" target="_blank" rel="noopener" href="${esc(cmUrl)}">Ver en Cardmarket ${ico('external', 17)}</a>
          ${e.cm ? `<button class="iconbtn lg" id="orealset" aria-label="Precio real">${ico('pencil', 20)}</button>` : ''}</div>
        ${e.note ? `<span class="muted" style="color:var(--down)">${esc(e.note)}</span>` : ''}
        <span class="meta">${ico('binder', 16)}${spotTxt(binderSpot('orden:' + name, E.indexOf(e)))}</span>
        ${has ? `<div class="copy" style="width:100%;max-width:340px;justify-content:center"><label class="f">Estado<select id="ocond">${CONDS.map(c => `<option ${c === (cp0.cond || 'NM') ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label class="f">Pagaste (€)<input type="number" step="0.01" min="0" id="obuy" value="${cp0.buy ?? ''}" style="width:110px"></label></div>
          ${ncp > 1 ? `<a class="pill" href="#/card/${encodeURIComponent(e.id)}" style="font-size:13px">Tienes ${ncp} copias: editarlas una a una</a>` : ''}
          ${cp0.buy != null && p != null ? (() => { const d = p - cp0.buy; return `<span class="${d >= 0 ? 'up' : 'down'}" style="font-weight:700">${d >= 0 ? '+' : '−'}${eur(Math.abs(d))}${cp0.buy ? ` (${pct(d / cp0.buy * 100)})` : ''} sobre lo que pagaste</span>`; })() : ''}` : ''}
        <button class="btn ${has ? 'warn' : ''}" id="stog" style="width:100%;max-width:340px">${has ? 'Quitar de la colección' : '＋ La tengo'}</button>
        <div class="row" style="flex-wrap:wrap;gap:6px;justify-content:center"><label class="pill" style="display:flex;align-items:center;cursor:pointer;font-size:13px">${CUSTOM_IMG[ik] ? 'Cambiar foto' : 'Poner mi foto'}<input type="file" id="oimg" accept="image/*" hidden></label>
          <button class="pill" id="ourl" style="font-size:13px">Enlace</button>${CUSTOM_IMG[ik] ? '<button class="pill" id="odel" style="font-size:13px">Quitar</button>' : ''}</div></div>
      ${nav.html}
      ${dex ? `<div class="card col pinfo" id="pinfo">${pokeInfoHTML(dex, e.n)}</div>` : ''}</div>`;
    const setImg = async u => { CUSTOM_IMG[ik] = u; await idbPut('img:' + ik, u); imgsDirty = true; saveCol(); paint(); };
    document.getElementById('oimg').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; try { await setImg(await resizeImage(f)); toast('Foto guardada'); } catch (er) { alert(er.message); } };
    document.getElementById('ourl').onclick = async () => { const u = prompt('Pega el enlace de una imagen de la carta (https://…)'); if (u && /^https:\/\//.test(u.trim())) await setImg(u.trim()); };
    const od = document.getElementById('odel'); if (od) od.onclick = async () => { delete CUSTOM_IMG[ik]; await idbDel('img:' + ik); imgsDirty = true; saveCol(); paint(); };
    document.getElementById('stog').onclick = () => { ordenToggle(name, e, vmap); paint(); };
    const mps = document.getElementById('mpset'); if (mps) mps.onclick = () => manualSheet(mkey, paint);
    const putCopy = (k, v) => { if (e.id) { const en = COL.cards[e.id], cps = copiesOf(e.id).map(x => Object.assign({}, x)); cps[0][k] = v; en.copies = cps; en.qty = cps.length; if (k === 'buy') en.buy = v; }
      else ent()[k] = v; saveCol(); };
    const oc = document.getElementById('ocond'); if (oc) oc.onchange = () => { putCopy('cond', oc.value); toast('Guardado'); };
    const ob = document.getElementById('obuy'); if (ob) ob.onchange = () => { const v = parseNum(ob.value); putCopy('buy', v != null && v >= 0 ? v : null); setTimeout(paint, 0); };
    const ors = document.getElementById('orealset'); if (ors) ors.onclick = () => askRealPrice(e.cm, false, 'JP', paint);
    const ocg = document.getElementById('ocmgo'); if (ocg && e.cm) ocg.addEventListener('click', () => armAskReal(e.cm, false, 'JP'));
  };
  paint();
  if (dex) pokeAfter(dex, e.n);
}
// Cartas que Cardmarket vende pero que no están en la base de datos (sobre todo japonesas antiguas).
// Se emparejan con su versión inglesa por nombre + ataques, así que conviene revisarlas.
function extraSection(name) {
  const rows = q(`SELECT e.cm_product_id, e.name, e.cm_expansion_id, e.date_added, c.image_base, p.trend, p.avg30, p.low
    FROM cm_extra e LEFT JOIN cards c ON c.card_id = e.ref_card_id LEFT JOIN prices p ON p.cm_product_id = e.cm_product_id
    WHERE e.illustrator = ? COLLATE NOCASE ORDER BY e.date_added IS NULL, e.date_added, e.name`, [name]);
  if (!rows.length) return;
  const box = document.createElement('div'); box.className = 'stack'; box.id = 'xtra';
  $view.querySelector('.stack').appendChild(box);
  const draw = () => {
    const own = rows.filter(r => COL.extra[r.cm_product_id]).length;
    box.innerHTML = `<div class="between"><h2>Más cartas (vía Cardmarket)</h2><span class="muted">${own}/${rows.length}</span></div>
      <p class="muted">Cartas de ${esc(name)} que Cardmarket vende y no están en la guía (sobre todo japonesas). Se han emparejado por nombre y ataques con su versión inglesa: la imagen es la inglesa y puede colarse alguna promo o carta china. Toca para marcarla como tuya.</p>
      <div class="grid">${rows.map(r => { const o = COL.extra[r.cm_product_id], p = rPrice(r);
        return `<div class="tile ${o ? 'has' : 'miss'}" data-x="${r.cm_product_id}">
          <div class="img"><span class="fbn" ${r.image_base ? 'style="display:none"' : ''}>${esc(r.name)}</span>${imgTag(r.image_base, 'low', '', r.name)}
            <span class="vtag">CM</span><button class="own" aria-label="${o ? 'Quitar' : 'Añadir'}: ${esc(r.name)}">${o ? (o.qty > 1 ? '×' + o.qty : '✓') : '＋'}</button></div>
          <span class="num">${r.date_added ? r.date_added.slice(0, 4) : 's/f'} · <a target="_blank" rel="noopener" href="${esc(toSafari('https://www.cardmarket.com/es/Pokemon/Products/Singles?' + (r.cm_expansion_id ? 'idExpansion=' + r.cm_expansion_id + '&' : '') + 'searchString=' + encodeURIComponent(r.name)))}">Cardmarket ↗</a></span>
          <span class="nm">${esc(r.name)}</span><span class="pr">${eur(p)}</span></div>`; }).join('')}</div>`;
    box.querySelectorAll('[data-x]').forEach(t => t.onclick = ev => {
      if (ev.target.closest('a')) return;
      const id = t.dataset.x, cur = COL.extra[id];
      if (!cur) COL.extra[id] = { qty: 1, added: PRICE_DATE };
      else if (confirm('¿Quitar esta carta de tu colección? (Cancelar = añadir otra copia)')) delete COL.extra[id]; else cur.qty = (cur.qty || 1) + 1;
      saveCol(); draw();
    });
  };
  draw();
}

/* ---------- contexto de navegación: desde una lista (set, ilustrador, Mi orden) se pasa de carta en carta en ese orden ---------- */
let LIST_CTX = null, NAV_CTX = null;
function cardNav(hash, setOrder, setLabel) {
  let list = NAV_CTX && NAV_CTX.includes(hash) ? NAV_CTX : null;
  if (!list && setOrder) list = setOrder.map(x => x.startsWith('#') ? x : cardRoute(x));
  if (!list) { CARD_NAV = null; return { html: '' }; }
  const i = list.indexOf(hash), prev = i > 0 ? list[i - 1] : null, next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
  CARD_NAV = { prev, next, set: setLabel };
  if (i < 0) return { html: '' };
  return { html: `<div class="cardnav">${prev ? `<a class="pill navb" href="${prev}" data-nav="prev" aria-label="Carta anterior">${ico('chev', 16, 'flip')}Anterior</a>` : '<span></span>'}
    <span class="muted">${i + 1} de ${list.length} · desliza para cambiar</span>
    ${next ? `<a class="pill navb" href="${next}" data-nav="next" aria-label="Carta siguiente">Siguiente${ico('chev', 16)}</a>` : '<span></span>'}</div>` };
}
function pokeAfter(dex, nm) {
  const fill = () => { const el = document.getElementById('pinfo'); if (!el) return; const h = pokeInfoHTML(dex, nm); if (h) { el.innerHTML = h; wirePoke(dex, nm); const hero = document.querySelector('.cardhero'); if (hero && typeGlow(dex)) hero.setAttribute('style', typeGlow(dex)); } else el.remove(); };
  if (POKE[dex] === undefined || (POKE[dex] && !POKE[dex].evo)) { if (POKE[dex]) fill(); loadPoke(dex).then(fill); } else fill();
}
/* ---------- avisos en bloque: todo lo que te falta de un set o de "Mi orden", con un % de bajada ---------- */
function budgetButton() {
  const bud = parseFloat(lsGet('buy_budget', '50')) || 0, left = Math.max(0, bud - monthSpent());
  return `<a class="pill" href="#/buy" style="align-self:flex-start;font-size:13px;display:flex;align-items:center;gap:6px">${ico('wallet', 16)}Qué me compro con lo que me queda (${eur(left)})</a>`;
}
function bulkAlertButton(tag) {
  const n = Object.values(COL.alerts).filter(a => a.bulk === tag).length;
  return `<button class="pill" data-bulk="${esc(tag)}" style="align-self:flex-start;font-size:13px;display:flex;align-items:center;gap:6px">${ico('bell', 16)}${n ? `Avisos activos en ${n} cartas · cambiar` : 'Avisarme si baja lo que me falta'}</button>`;
}
function bulkAlerts(tag, items, rerender) {
  // items: [{key, card, cm, variant, price, name, route}] de cartas que te faltan y tienen precio
  const had = Object.entries(COL.alerts).filter(([, a]) => a.bulk === tag);
  items = items.filter(it => it.price >= 1); // por debajo de 1 € una bajada no merece aviso
  const v = prompt(had.length ? `Tienes avisos en ${had.length} cartas. ¿Qué bajada quieres (en %)? Escribe 0 para quitarlos.` : `Te avisaré cuando alguna de las ${items.length} cartas que te faltan (de 1 € para arriba) baje este % respecto a hoy:`, '15');
  if (v === null) return;
  const pc = parseFloat(String(v).replace(',', '.'));
  had.forEach(([k]) => delete COL.alerts[k]);
  if (pc > 0) items.forEach(it => { if (COL.alerts[it.key] && !COL.alerts[it.key].bulk) return;
    COL.alerts[it.key] = { card: it.card || null, cm: it.cm, variant: it.variant || null, target: Math.round(it.price * (1 - pc / 100) * 100) / 100, created: PRICE_DATE, bulk: tag, name: it.name, route: it.route, img: it.img }; });
  saveCol(); toast(pc > 0 ? `Avisos puestos en ${items.length} cartas (−${pc} %)` : 'Avisos quitados'); rerender();
}
/* ---------- información del Pokémon (PokéAPI, en español; se guarda para no volver a pedirla) ---------- */
const POKE = {};
try { Object.assign(POKE, JSON.parse(localStorage.getItem('poke_cache') || '{}')); } catch (e) {}
const TIPOS = { normal: 'Normal', fire: 'Fuego', water: 'Agua', grass: 'Planta', electric: 'Eléctrico', ice: 'Hielo', fighting: 'Lucha', poison: 'Veneno', ground: 'Tierra', flying: 'Volador', psychic: 'Psíquico', bug: 'Bicho', rock: 'Roca', ghost: 'Fantasma', dragon: 'Dragón', dark: 'Siniestro', steel: 'Acero', fairy: 'Hada' };
async function loadPoke(dex) {
  try {
    const [sp, pk] = await Promise.all([fetch(`https://pokeapi.co/api/v2/pokemon-species/${dex}`).then(r => r.json()), fetch(`https://pokeapi.co/api/v2/pokemon/${dex}`).then(r => r.json())]);
    const fl = sp.flavor_text_entries.filter(f => f.language.name === 'es'), fe = sp.flavor_text_entries.filter(f => f.language.name === 'en');
    POKE[dex] = { gen: ((sp.genera.find(g => g.language.name === 'es') || sp.genera.find(g => g.language.name === 'en') || {}).genus) || '',
      txt: ((fl[fl.length - 1] || fe[fe.length - 1] || {}).flavor_text || '').replace(/[\f\n\r]+/g, ' ').replace(/\s+/g, ' ').trim(),
      types: pk.types.map(t => TIPOS[t.type.name] || t.type.name), h: pk.height / 10, w: pk.weight / 10,
      gn: (sp.generation && sp.generation.name || '').replace('generation-', '').toUpperCase(), leg: sp.is_legendary, myth: sp.is_mythical, en: sp.name, evo: [] };
    try {   // cadena evolutiva: una lista por fase, con el nº y el nombre inglés de cada Pokémon
      const ch = await fetch(sp.evolution_chain.url).then(r => r.json()), st = [];
      const walk = (n, d) => { (st[d] ||= []).push({ id: +n.species.url.split('/').slice(-2)[0], en: n.species.name }); n.evolves_to.forEach(x => walk(x, d + 1)); };
      walk(ch.chain, 0); POKE[dex].evo = st;
    } catch (e) {}
    try { localStorage.setItem('poke_cache', JSON.stringify(POKE)); } catch (e) {}
  } catch (e) { POKE[dex] = null; }
}
const SPR = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/';
// Sprite animado (Showdown); si no hay, el animado de Negro/Blanco y si no, el dibujo de HOME
const spriteList = (id, shiny) => { const sh = shiny ? 'shiny/' : ''; return [`${SPR}other/showdown/${sh}${id}.gif`, `${SPR}versions/generation-v/black-white/animated/${sh}${id}.gif`, `${SPR}other/home/${sh}${id}.png`]; };
const spriteTag = (id, shiny, cls, alt) => { const l = spriteList(id, shiny); return `<img class="${cls}" alt="${esc(alt)}" src="${l[0]}" data-fb="${l.slice(1).join(' ')}" onerror="const f=(this.dataset.fb||'').split(' ').filter(Boolean);if(f.length){this.dataset.fb=f.slice(1).join(' ');this.src=f[0]}else this.remove()">`; };
function dexName(id, en) {   // nombre oficial en España (pokedex.js); si faltara, la forma bonita de la base de datos
  const of = (window.DEX_ES || [])[id - 1]; if (of) return of;
  if (!en) en = (POKE[id] && POKE[id].en) || '';
  const norm = t => (t || '').toLowerCase().replace(/[.'’]/g, '').replace(/[\s_]+/g, '-').replace(/♀/g, '-f').replace(/♂/g, '-m').replace(/--+/g, '-');
  const names = q(`SELECT name_en, count(*) n FROM cards WHERE dex_id = ? AND name_en IS NOT NULL GROUP BY name_en ORDER BY n DESC`, [id]).map(r => r.name_en);
  if (en) { const hit = names.find(n => norm(n) === norm(en)); if (hit) return hit; return en.replace(/(^|-)\w/g, m => m.toUpperCase()).replace(/-/g, ' '); }
  return names.find(n => !/\s(ex|EX|V|VMAX|VSTAR|GX|BREAK)$/.test(n) && !/^(Galarian|Alolan|Hisuian|Paldean|Dark|Light|Shining|Radiant)\s/.test(n)) || names[0] || '';
}
let SHINY = false;
function pokeInfoHTML(dex, name) {
  const p = POKE[dex];
  if (p === undefined) return `<span class="muted">Cargando información de ${esc(name)}…</span>`;
  if (!p) return '';
  const n = String(dex).padStart(4, '0');
  // Comparador de tamaño: tú (1,70 m) al lado del Pokémon, a la misma escala
  const H = 1.7, top = Math.max(p.h, H), px = 130, ph = Math.max(6, p.h / top * px), yh = H / top * px;
  const person = `<svg viewBox="0 0 40 100" style="height:${yh}px;width:auto" aria-hidden="true"><circle cx="20" cy="11" r="9" fill="currentColor"/><path d="M8 24 Q20 19 32 24 L35 58 L29 58 L28 40 L27 98 L21 98 L20 64 L19 98 L13 98 L12 40 L11 58 L5 58 Z" fill="currentColor"/></svg>`;
  const evo = (p.evo || []).filter(x => x.length);
  return `<div class="between"><b>Nº ${n}${p.gen ? ' · ' + esc(p.gen) : ''}</b><span class="row" style="gap:6px">${p.types.map(t => `<span class="tchip">${esc(t)}</span>`).join('')}</span></div>
    <div class="psprite">${spriteTag(dex, SHINY, 'anim', name)}<button class="pill ${SHINY ? 'on' : ''}" id="shiny" aria-pressed="${SHINY}" style="font-size:12px;display:flex;align-items:center;gap:5px;min-height:32px">${ico('sparkle', 14)}${SHINY ? 'Shiny' : 'Ver shiny'}</button></div>
    ${p.txt ? `<p style="margin:0;line-height:1.45">${esc(p.txt)}</p>` : ''}
    <span class="muted">${p.h.toLocaleString('es-ES')} m · ${p.w.toLocaleString('es-ES')} kg${p.gn ? ' · Generación ' + esc(p.gn) : ''}${p.leg ? ' · Legendario' : p.myth ? ' · Singular' : ''}</span>
    <details class="fold"><summary>Tamaño comparado contigo</summary><div class="sizecmp" aria-label="Comparación de tamaño">
      <div class="col" style="align-items:center"><div class="sz" style="height:${px}px;color:var(--tx3, #6b7280)">${person}</div><span class="muted">Tú · 1,70 m</span></div>
      <div class="col" style="align-items:center"><div class="sz" style="height:${px}px"><img alt="${esc(name)}" src="${SPR}other/official-artwork/${SHINY ? 'shiny/' : ''}${dex}.png" style="height:${ph}px;width:auto;max-width:${Math.max(ph, 40) * 1.4}px;object-fit:contain" onerror="this.remove()"></div><span class="muted">${esc(dexName(dex, p.en) || name)} · ${p.h.toLocaleString('es-ES')} m</span></div></div></details>
    ${evo.length > 1 ? `<details class="fold" open><summary>Cadena evolutiva</summary><div class="evo">${evo.map(st => `<div class="evost">${st.map(x => `<a href="#/dex/${x.id}" class="evomon ${x.id === dex ? 'on' : ''}">${spriteTag(x.id, false, 'mini', x.en).replace(/other\/showdown\/|versions\/generation-v\/black-white\/animated\//g, '').replace(/\.gif/g, '.png')}<span>${esc(dexName(x.id, x.en))}</span></a>`).join('')}</div>`).join('<span class="evoarr">›</span>')}</div></div>` : ''}`;
}
function wirePoke(dex, name) {
  const b = document.getElementById('shiny'); if (b) b.onclick = () => { SHINY = !SHINY; const el = document.getElementById('pinfo'); if (el) { el.innerHTML = pokeInfoHTML(dex, name); wirePoke(dex, name); } };
}
/* ---------- Pokémon: Pokédex con tu carta favorita de cada uno y colecciones por Pokémon ----------
   COL.dexPick[nº] = card_id → la carta que has elegido para ese hueco de la Pokédex (la tengas o no)
   COL.pokes[nº] = { since, lang } → Pokémon que sigues como colección */
const DEX_N = 1025;
const GENS = [[1, 151, 'Kanto'], [152, 251, 'Johto'], [252, 386, 'Hoenn'], [387, 493, 'Sinnoh'], [494, 649, 'Teselia'], [650, 721, 'Kalos'], [722, 809, 'Alola'], [810, 905, 'Galar'], [906, 1025, 'Paldea']];
const dexNo = id => String(id).padStart(4, '0');
const dexPickOf = id => (COL.dexPick || {})[id] || null;
const dexEn = id => (window.DEX_EN || {})[id] || (window.DEX_ES || [])[id - 1] || '';
const dexPng = id => `${SPR}${id}.png`;
const plain = t => (t || '').replace(/’/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function dexSearch(txt) {   // por nombre (español o inglés) o por número
  const t = plain(txt).trim(); if (!t) return [];
  if (/^#?\d+$/.test(t)) { const n = +t.replace('#', ''); return n >= 1 && n <= DEX_N ? [n] : []; }
  const out = []; for (let i = 1; i <= DEX_N; i++) if (plain(dexName(i, '')).includes(t) || plain(dexEn(i)).includes(t)) out.push(i);
  return out.sort((a, b) => plain(dexName(b, '')).startsWith(t) - plain(dexName(a, '')).startsWith(t) || a - b);
}
// La base solo guarda un Pokémon por carta. Las de varios (Reshiram y Charizard GX) y las que no traen número
// (Unown A, Kyurem Blanco…) se reparten por su nombre en inglés.
let DEX_X = null;
function dexExtra() {
  if (DEX_X && DEX_X.db === DB) return DEX_X;
  const by = {}, of = {}, names = [];
  for (let i = 1; i <= DEX_N; i++) { const n = dexEn(i); if (n) names.push([i, new RegExp('(^|[^\\p{L}\\p{N}])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}\\p{N}])', 'u')]); }
  q(`SELECT card_id, name_en, dex_id FROM cards WHERE kind = 'Pokemon' AND name_en IS NOT NULL AND (dex_id IS NULL OR name_en LIKE '%&%')`).forEach(c =>
    names.forEach(([i, re]) => { if (i !== c.dex_id && re.test(c.name_en)) { (by[i] ||= []).push(c.card_id); (of[c.card_id] ||= []).push(i); } }));
  // Cartas japonesas de varios Pokémon (エーフィ&デオキシスGX): se reparten con los nombres japoneses que ya hay en la base
  const jaDex = {};
  q(`SELECT name_ja, dex_id, COUNT(*) n FROM cards WHERE dex_id IS NOT NULL AND name_ja IS NOT NULL AND name_ja NOT LIKE '%&%' AND name_ja NOT LIKE '%＆%' GROUP BY name_ja, dex_id ORDER BY n`).forEach(r => { jaDex[r.name_ja] = r.dex_id; });
  q(`SELECT card_id, name_ja, dex_id FROM cards WHERE kind = 'Pokemon' AND name_en IS NULL AND (name_ja LIKE '%&%' OR name_ja LIKE '%＆%')`).forEach(c =>
    c.name_ja.replace(/\s*(GX|ＧＸ|LEGEND|EX|ex)$/, '').split(/[&＆]/).forEach(p => { const i = jaDex[p.trim()]; if (i && i !== c.dex_id) { (by[i] ||= []).push(c.card_id); (of[c.card_id] ||= []).push(i); } }));
  return (DEX_X = { db: DB, by, of });
}
const dexesOf = c => c.kind && c.kind !== 'Pokemon' ? [] : [...new Set([c.dex_id].concat(dexExtra().of[c.card_id] || []).filter(Boolean))];
function dexToggle(id, cardId) {
  COL.dexPick ||= {}; const old = COL.dexPick[id], nm = dexName(id, '');
  if (old === cardId) delete COL.dexPick[id]; else COL.dexPick[id] = cardId;
  saveCol(); toast(old === cardId ? `Quitada de tu Pokédex` : old ? `★ Nueva carta de ${nm} en tu Pokédex` : `★ ${nm} ya está en tu Pokédex`);
}
const chunked = (ids, fn) => { for (let i = 0; i < ids.length; i += 400) fn(ids.slice(i, i + 400)); };
function ownedByDex() {   // nº de Pokédex → tus cartas de ese Pokémon
  const by = {}, X = dexExtra();
  chunked(Object.keys(COL.cards), ch => q(`SELECT card_id, dex_id, kind FROM cards WHERE card_id IN (${ch.map(() => '?').join(',')})`, ch).forEach(c => dexesOf(c).forEach(d => (by[d] ||= []).push(c.card_id))));
  return by;
}

let dexGen = Math.max(0, Math.min(GENS.length, parseInt(lsGet0('9b.dexgen', '1'), 10) || 0)), dexF = 'all', dexMode = 'grid', dexQ = '', DEX_BACK = 0;
function lsGet0(k, d) { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } }
const pokeTabs = cur => `<div class="seg numtabs" role="tablist">${[['#/pokedex', 'Pokédex'], ['#/pokemon', 'Por Pokémon']].map(([h, l]) => `<a role="tab" aria-selected="${h === cur}" class="${h === cur ? 'on' : ''}" href="${h}">${l}</a>`).join('')}</div>`;
const backSets = `<a href="#/sets" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a>`;

function viewPokedex() {
  const own = ownedByDex(), info = {}, ids = [...new Set(Object.values(COL.dexPick || {}))];
  chunked(ids, ch => q(`SELECT c.card_id, c.set_id, c.local_id, ${NAME} name, c.image_base, s.lang, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ch.map(() => '?').join(',')})`, ch).forEach(c => info[c.card_id] = c));
  const vm = variantsOf(ids), price = c => COL.cards[c.card_id] ? ownPrice(c.card_id, vm[c.card_id]) : cheapest(baseVs(vm[c.card_id]), c.card_id);
  const cardOf = d => info[dexPickOf(d)] || null, has = d => { const c = cardOf(d); return !!(c && COL.cards[c.card_id]); };
  const range = g => g ? GENS[g - 1] : [1, DEX_N, 'Todas'];
  $view.innerHTML = `<div class="stack"><div class="row">${backSets}<h1 style="flex:1">Pokédex</h1></div>${pokeTabs('#/pokedex')}
    <div class="card col" style="gap:8px" id="dhead"></div>
    <input type="search" id="dq" placeholder="Buscar por nombre o número…" value="${esc(dexQ)}" autocomplete="off">
    <div class="pills onerow" id="dgens">${[0].concat(GENS.map((x, i) => i + 1)).map(g => `<button class="pill ${g === dexGen ? 'on' : ''}" data-g="${g}" aria-pressed="${g === dexGen}">${g ? g + '. ' : ''}${range(g)[2]}</button>`).join('')}</div>
    <div class="toolbar"><div class="tbrow">${seg('dm', [['grid', 'Cuadrícula'], ['album', 'Álbum']], dexMode)}</div>
      <div class="tbrow">${seg('df', [['all', 'Todas'], ['have', 'Tengo'], ['miss', 'Faltan'], ['none', 'Sin elegir']], dexF)}</div></div>
    <div id="dgrid"></div></div>`;
  const el = document.getElementById('dgrid');
  const tile = (d, i, pocket) => {
    const c = cardOf(d), h = has(d), n = (own[d] || []).length, nm = dexName(d, '');
    return `<a class="tile ${c ? (h ? 'has' : 'miss') : 'dexe'}" href="#/dex/${d}" data-d="${d}" ${pocket ? `title="${esc(pocket)}"` : ''}>
      <div class="img">${c ? `<span class="fbn" ${c.image_base || CUSTOM_IMG[c.card_id] || fbImg(c.card_id) ? 'style="display:none"' : ''}>${esc(c.name)}</span>${cardImg(c, 'low', '', c.name)}${h ? '<span class="own" aria-label="La tienes">✓</span>' : ''}`
        : `<img loading="lazy" alt="" src="${dexPng(d)}" onerror="this.remove()">${n ? `<span class="dexn">tienes ${n}</span>` : ''}`}</div>
      <span class="num">Nº ${dexNo(d)}</span><span class="nm">${esc(nm)}</span><span class="pr">${c ? eur(price(c)) : 'Elegir carta'}</span></a>`;
  };
  const draw = () => {
    const [a, b, reg] = range(dexGen), all = Array.from({ length: b - a + 1 }, (_, i) => a + i);
    const pk = all.filter(cardOf), hv = pk.filter(has), sum = l => l.reduce((t, d) => t + (price(cardOf(d)) || 0), 0), pc = hv.length / all.length * 100;
    const fill = all.filter(d => !dexPickOf(d) && (own[d] || []).length);
    document.getElementById('dhead').innerHTML = `<div class="between"><b>${dexGen ? reg : 'Nacional'}: tienes ${hv.length} de ${all.length}</b><b class="up" style="font-size:22px;white-space:nowrap">${Math.floor(pc)} %</b></div>
      <div class="bar"><div style="width:${pc}%"></div></div>
      <div class="between muted" style="flex-wrap:wrap"><span>Elegidas <b style="color:var(--tx)">${pk.length}</b> · las que tienes valen <b style="color:var(--tx)">${eur(sum(hv))}</b></span>${pk.length > hv.length ? `<span>Te faltan <b style="color:var(--tx)">${pk.length - hv.length}</b> de las elegidas · ${eur(sum(pk.filter(d => !has(d))))}</span>` : ''}</div>
      ${fill.length ? `<button class="pill" id="dfill" style="align-self:flex-start;font-size:13px">Rellenar ${fill.length} con cartas que ya tengo</button>` : ''}`;
    const fb = document.getElementById('dfill'); if (fb) fb.onclick = () => {
      if (!confirm(`Pondré tu carta más cara en ${fill.length === 1 ? 'el Pokémon' : `los ${fill.length} Pokémon`} sin elegir de los que ya tienes alguna. Luego puedes cambiarlas una a una.`)) return;
      const vo = variantsOf([...new Set(fill.flatMap(d => own[d]))]); COL.dexPick ||= {};
      fill.forEach(d => { COL.dexPick[d] = own[d].slice().sort((x, y) => (ownPrice(y, vo[y]) || 0) - (ownPrice(x, vo[x]) || 0))[0]; });
      saveCol(); viewPokedex(); toastUndo(`${fill.length} ${fill.length === 1 ? 'carta puesta' : 'cartas puestas'}`, () => { fill.forEach(d => delete COL.dexPick[d]); saveCol(); if (location.hash === '#/pokedex') viewPokedex(); }); };
    const ok = d => dexF === 'all' || (dexF === 'have' ? has(d) : dexF === 'miss' ? cardOf(d) && !has(d) : !cardOf(d));
    const E = (dexQ.trim() ? dexSearch(dexQ) : all).filter(ok);
    document.getElementById('dgens').style.display = dexQ.trim() ? 'none' : '';
    if (dexMode === 'album' && E.length) renderBinder({ akey: `dex:${dexQ ? 'q' : dexGen}:${dexF}`, E, tile, el, draw });
    else el.innerHTML = E.length ? `<div class="grid">${E.map(d => tile(d)).join('')}</div>` : `<p class="muted">${dexQ.trim() ? 'Ningún Pokémon coincide.' : 'Nada con este filtro.'}</p>`;
    el.querySelectorAll('[data-d]').forEach(t => t.addEventListener('click', () => { DEX_BACK = +t.dataset.d; }));
  };
  document.getElementById('dq').oninput = e => { dexQ = e.target.value; draw(); };
  $view.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { dexGen = +b.dataset.g; lsSet('9b.dexgen', dexGen); $view.querySelectorAll('[data-g]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); draw(); });
  $view.querySelectorAll('[data-dm]').forEach(b => b.onclick = () => { dexMode = b.dataset.dm; viewPokedex(); });
  $view.querySelectorAll('[data-df]').forEach(b => b.onclick = () => { dexF = b.dataset.df; viewPokedex(); });
  draw();
  const on = $view.querySelector('#dgens .on'); if (on) on.parentNode.scrollLeft = on.offsetLeft - 60;
  // Al volver de un Pokémon, la Pokédex se queda donde estabas
  if (DEX_BACK) { const t = el.querySelector(`[data-d="${DEX_BACK}"]`); DEX_BACK = 0; if (t) t.scrollIntoView({ block: 'center' }); }
}

let pokeQ = '';
function viewPokemon() {
  const fav = Object.keys(COL.pokes || {}).map(Number), tot = {};
  fav.forEach(d => { const r = dexCards(d, (COL.pokes[d] || {}).lang || 'en'); tot[d] = dexTotal(r, variantsOf(r.map(c => c.card_id))); });
  const own = ownedByDex();
  const item = d => { const t = tot[d], n = (own[d] || []).length; return `<a class="item" href="#/dex/${d}"><img class="pokeimg" loading="lazy" alt="" src="${dexPng(d)}" onerror="this.style.visibility='hidden'"><div class="col" style="flex:1;min-width:0"><b>${esc(dexName(d, ''))} ${t ? '<span class="up">★</span>' : ''}</b><span class="muted">Nº ${dexNo(d)}${t ? ' · ' + (DEX_LANGS.find(x => x[0] === ((COL.pokes[d] || {}).lang || 'en')) || DEX_LANGS[3])[1] : n ? ` · tienes ${n}` : ''}</span>
    ${t && t[0] ? `<div class="bar thin" style="margin-top:4px"><div style="width:${t[0] / t[1] * 100}%"></div></div>` : ''}</div>${t ? `<span class="cnt ${t[0] ? 'has' : ''}">${t[0]}/${t[1]}</span>` : ''}</a>`; };
  $view.innerHTML = `<div class="stack"><div class="row">${backSets}<h1 style="flex:1">Por Pokémon</h1></div>${pokeTabs('#/pokemon')}
    ${fav.length ? `<div class="col"><h2>Mis colecciones</h2><div class="list">${fav.map(item).join('')}</div></div>` : '<div class="card muted">Entra en un Pokémon y pulsa «Seguir» para coleccionar todas sus cartas.</div>'}
    <input type="search" id="pq" placeholder="Buscar Pokémon…" value="${esc(pokeQ)}" autocomplete="off"><div class="list" id="plist"></div></div>`;
  const draw = () => {
    // Sin buscar nada: los Pokémon de los que más cartas tienes
    const l = pokeQ.trim() ? dexSearch(pokeQ).slice(0, 60) : Object.keys(own).map(Number).filter(d => !tot[d]).sort((a, b) => own[b].length - own[a].length).slice(0, 20);
    document.getElementById('plist').innerHTML = (pokeQ.trim() || !l.length ? '' : '<h2 style="margin-bottom:4px">Los que más tienes</h2>') + l.map(item).join('') || (pokeQ.trim() ? '<p class="muted">Ningún Pokémon coincide.</p>' : '');
  };
  document.getElementById('pq').oninput = e => { pokeQ = e.target.value; draw(); };
  draw();
}

// Todas las cartas de un Pokémon: se coleccionan como un set y aquí se elige la de la Pokédex
const DEX_LANGS = [['en', 'Inglés'], ['es', 'Español'], ['ja', 'Japonés'], ['all', 'Todas']];
let dexLang = 'en', dexLangFor = 0;
const dexLangCond = l => ['en', 'es', 'ja'].includes(l) ? `s.lang='${l}'` : "s.lang IN ('es','en','ja')";
function dexCards(id, lang) {
  const x = dexExtra().by[id] || [];
  return q(`SELECT c.card_id, c.set_id, c.local_id, ${NAME} name, c.rarity, c.image_base, s.lang, ${RD()} release_date, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name
    FROM cards c JOIN sets s USING(set_id) WHERE (c.dex_id = ? ${x.length ? `OR c.card_id IN (${x.map(() => '?').join(',')})` : ''}) AND ${dexLangCond(lang)}`, [id, ...x]).filter(c => !hiddenCard(c));
}
// [las que tienes, las que hay], contando cada versión
const dexTotal = (cards, vm) => { let h = 0, n = 0; cards.forEach(c => { const ks = ownedKeys(c.card_id, vm[c.card_id]); versionsOf(c, vm[c.card_id], true).forEach(v => { n++; if (ks.has(vkey(v))) h++; }); }); return [h, n]; };
function viewDex(id) {
  if (!(id >= 1 && id <= DEX_N)) { $view.innerHTML = '<p>Pokémon no encontrado.</p>'; return; }
  const fav = (COL.pokes || {})[id];
  if (dexLangFor !== id) { dexLangFor = id; if (fav && fav.lang) dexLang = fav.lang; }
  MASTER = true;   // cada versión (normal, holo, reverse, con sello…) es una carta aparte
  if (!DEX_LANGS.some(x => x[0] === dexLang)) dexLang = 'all';
  const nm = dexName(id, ''), cards = dexCards(id, dexLang), vmap = variantsOf(cards.map(c => c.card_id));
  const toEn = dexLang === 'en' ? dexCards(id, 'es').filter(c => COL.cards[c.card_id]).map(c => [c.card_id, otherLang(c.card_id)]).filter(x => x[1] && !COL.cards[x[1]]) : [];
  if (DEX_BACK) DEX_BACK = id;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="${history.length > 1 ? 'javascript:history.back()' : '#/pokedex'}" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a>
      <div style="width:56px;height:56px;display:flex;align-items:center;justify-content:center;flex:none">${spriteTag(id, false, 'anim', nm).replace('class="anim"', 'class="anim" style="max-width:56px;max-height:56px"')}</div><div class="col" style="flex:1;min-width:0"><h1 class="ell">${esc(nm)}</h1><span class="muted">Nº ${dexNo(id)} · ${cards.length} ${cards.length === 1 ? 'carta' : 'cartas'} · ${dexTotal(cards, vmap)[1]} versiones</span></div>
      <button class="pill ${fav ? 'on' : ''}" id="fav" aria-pressed="${!!fav}">${fav ? '★ Siguiendo' : '☆ Seguir'}</button></div>
    <div class="card dexslot" id="dslot"></div>
    <div class="card col" style="gap:8px" id="ihead"></div>
    <div class="tbrow">${seg('dl', DEX_LANGS, dexLang)}<span></span></div>
    ${toEn.length ? `<div class="card col" style="gap:8px"><span>${toEn.length === 1 ? 'Tienes 1 carta apuntada' : `Tienes ${toEn.length} cartas apuntadas`} en español que también ${toEn.length === 1 ? 'existe' : 'existen'} en inglés.</span><button class="pill" id="dtoen" style="align-self:flex-start">Son inglesas: pasarlas a inglés</button></div>` : ''}
    ${browserControls('dex')}
    <div id="grid"></div>
    <div class="cardnav">${id > 1 ? `<a class="pill navb" href="#/dex/${id - 1}" data-dn>${ico('chev', 16, 'flip')}${esc(dexName(id - 1, ''))}</a>` : '<span></span>'}${id < DEX_N ? `<a class="pill navb" href="#/dex/${id + 1}" data-dn>${esc(dexName(id + 1, ''))}${ico('chev', 16)}</a>` : '<span></span>'}</div></div>`;
  const slot = () => {
    const pid = dexPickOf(id), c = pid && q(`SELECT c.card_id, c.local_id, ${NAME} name, c.image_base, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id=?`, [pid])[0];
    const el = document.getElementById('dslot'), p = c && (COL.cards[pid] ? ownPrice(pid, variantsOf([pid])[pid]) : cheapest(baseVs(variantsOf([pid])[pid]), pid));
    el.innerHTML = c ? `<a href="#/card/${encodeURIComponent(pid)}">${cardImg(c, 'low', 'thumb', c.name)}</a><div class="col" style="flex:1;min-width:0"><b>★ Tu carta en la Pokédex</b><span class="muted ell">${esc(c.name)} · ${esc(c.set_name)} · ${esc(c.local_id)}</span><span class="muted">${COL.cards[pid] ? '✓ La tienes' : 'Te falta'} · ${eur(p)}</span></div><button class="pill" id="dunpick">Quitar</button>`
      : `<span class="slot0" aria-hidden="true">☆</span><div class="col" style="flex:1"><b>Elige tu carta para la Pokédex</b><span class="muted">Toca ☆ en la que más te guste, la tengas o no.</span></div>`;
    const u = document.getElementById('dunpick'); if (u) u.onclick = () => { dexToggle(id, pid); slot(); draw(); };
  };
  { const b = document.getElementById('dtoen'); if (b) b.onclick = () => { toEn.forEach(([a, t]) => moveCard(a, t)); saveMoved(); toast(`${toEn.length} ${toEn.length === 1 ? 'carta pasada' : 'cartas pasadas'} a inglés`); viewDex(id); }; }
  document.getElementById('fav').onclick = () => { COL.pokes ||= {}; if (COL.pokes[id]) delete COL.pokes[id]; else COL.pokes[id] = { since: PRICE_DATE, lang: dexLang }; saveCol(); viewDex(id); };
  $view.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => { dexLang = b.dataset.dl; if ((COL.pokes || {})[id]) { COL.pokes[id].lang = dexLang; saveCol(); } viewDex(id); });
  // Anterior / siguiente sin llenar el historial: «←» vuelve a la Pokédex
  $view.querySelectorAll('[data-dn]').forEach(a => a.onclick = ev => { ev.preventDefault(); location.replace(a.getAttribute('href')); });
  wireControls(() => viewDex(id));
  const draw = cardBrowser(`dex:${id}:${dexLang}`, cards, vmap, document.getElementById('grid'), document.getElementById('ihead'),
    { kind: 'dex', stamps: true, sub: c => `${c.set_name} · ${c.local_id}`, date: c => `${LANG_TAG[c.lang][0]} · ${relDate(c.release_date)}`, fav: { is: cid => dexPickOf(id) === cid, toggle: cid => { dexToggle(id, cid); slot(); } } });
  slot(); draw();
}

/* ---------- gestos en la ficha de una carta: deslizar hacia abajo para volver, a los lados para cambiar de carta ---------- */
let CARD_NAV = null;
(() => {
  let x0 = 0, y0 = 0, mode = '', dx = 0, dy = 0, ok = false;
  const onCard = () => location.hash.startsWith('#/card/') || location.hash.startsWith('#/ocard/');
  const reset = anim => { $view.style.transition = anim ? 'transform .2s, opacity .2s' : ''; $view.style.transform = ''; $view.style.opacity = ''; };
  document.addEventListener('touchstart', e => {
    ok = onCard() && e.touches.length === 1 && !e.target.closest('input,select,textarea,.chart,svg');
    if (!ok) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; mode = ''; dx = dy = 0; $view.style.transition = '';
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!ok) return; dx = e.touches[0].clientX - x0; dy = e.touches[0].clientY - y0;
    if (!mode) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) mode = 'h';
      else if (dy > 12 && window.scrollY <= 0 && dy > Math.abs(dx) * 1.3) mode = 'v';
      else if (Math.abs(dy) > 12) { ok = false; return; }
    }
    if (mode === 'v') { e.preventDefault(); $view.style.transform = `translateY(${Math.max(0, dy) * 0.55}px)`; $view.style.opacity = String(Math.max(0.4, 1 - dy / 600)); }
    if (mode === 'h') { e.preventDefault(); const edge = (dx > 0 && !CARD_NAV?.prev) || (dx < 0 && !CARD_NAV?.next); $view.style.transform = `translateX(${dx * (edge ? 0.15 : 0.5)}px)`; }
  }, { passive: false });
  document.addEventListener('touchend', () => {
    if (!ok || !mode) return; ok = false;
    const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', stop, { capture: true }), 400);
    if (mode === 'v' && dy > 110) {
      $view.style.transition = 'transform .18s, opacity .18s'; $view.style.transform = 'translateY(60vh)'; $view.style.opacity = '0';
      setTimeout(() => { reset(false); if (history.length > 1) history.back(); else location.hash = CARD_NAV && CARD_NAV.set ? '#/set/' + encodeURIComponent(CARD_NAV.set) : '#/sets'; }, 170);
    } else if (mode === 'h' && Math.abs(dx) > 70 && CARD_NAV && (dx < 0 ? CARD_NAV.next : CARD_NAV.prev)) {
      const id = dx < 0 ? CARD_NAV.next : CARD_NAV.prev;
      $view.style.transition = 'transform .15s, opacity .15s'; $view.style.transform = `translateX(${dx < 0 ? -40 : 40}vw)`; $view.style.opacity = '0';
      setTimeout(() => { reset(false); location.replace(id); $view.style.transform = `translateX(${dx < 0 ? 30 : -30}vw)`; $view.style.opacity = '0';
        requestAnimationFrame(() => requestAnimationFrame(() => reset(true))); }, 140);
    } else reset(true);
  });
})();
/* ---------- quién es o dónde está: partidarios y estadios (resúmenes de WikiDex, se generan cada día en GitHub) ---------- */
const TRAINER_KIND = { Supporter: 'Partidario', Stadium: 'Estadio' };
let TRAINERS = null, TRAINERS_P = null;
const loadTrainers = () => TRAINERS_P ||= fetch('entrenadores.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(d => (TRAINERS = d));
function trainerInfoHTML(c) {
  const t = TRAINERS && TRAINERS[c.name_es || c.name];
  if (!t || t.miss) return '';
  return `<div class="between"><b>${t.k === 'p' ? '👤 Quién es' : '📍 Dónde está'}</b><span class="row" style="gap:6px"><span class="tchip">${TRAINER_KIND[c.kind]}</span>${t.r ? `<span class="tchip">${esc(t.r)}</span>` : ''}</span></div>
    ${t.t !== c.name ? `<b style="font-size:17px">${esc(t.t)}</b>` : ''}
    <p style="margin:0;line-height:1.45">${esc(t.x)}</p>
    <a class="muted" style="font-size:13px" target="_blank" rel="noopener" href="https://www.wikidex.net/wiki/${encodeURIComponent(t.t.replace(/ /g, '_'))}">Fuente: WikiDex ↗</a>`;
}
function trainerAfter(c) {
  if (TRAINERS) return;
  loadTrainers().then(() => { const el = document.getElementById('tinfo'); if (!el) return; const h = trainerInfoHTML(c); if (h) { el.innerHTML = h; el.style.display = ''; } });
}
// Cada versión (normal, holo, reverse…) tiene su propia ficha: vk es la clave de la versión
function viewCard(cardId, vk) {
  const c = q(`SELECT c.*, COALESCE(CASE WHEN en9(c.card_id) THEN c.name_en END,c.name_es,c.name_en,c.name_ja,c.name_local) name, s.region, s.lang, s.card_count, ${RD()} set_date, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE card_id=?`, [cardId])[0];
  if (!c) { $view.innerHTML = '<p>Carta no encontrada.</p>'; return; }
  const vs = variantsOf([cardId])[cardId] || [];
  const sel = (vk && vs.find(v => vkey(v) === vk)) || ownedVariant(cardId, vs) || vs.slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0] || null;
  const key = sel ? vkey(sel) : 'std', e0 = COL.cards[cardId], e = e0 && vkey(ownedVariant(cardId, vs)) === key ? e0 : null, extra = !e && ownedKeys(cardId, vs).has(key);
  // El orden del set, con cada versión en su sitio si lo ves como máster set
  const setM = isMasterSet(c.set_id), bids = setBinderIds(c.set_id), here = cardRoute(cardId, key), byV = setM || !!vk;
  const ovm = byV ? variantsOf(bids) : {}, order = byV ? bids.flatMap(id => versionsOf({ card_id: id, set_id: c.set_id }, ovm[id]).map(v => cardRoute(id, vkey(v)))) : bids.map(id => cardRoute(id));
  const nav = cardNav(NAV_CTX && NAV_CTX.includes(location.hash) ? location.hash : byV ? here : cardRoute(cardId), order, c.set_id);
  const bidx = byV && !setM ? -1 : order.indexOf(byV ? here : cardRoute(cardId));
  const dexIds = dexesOf(c);
  const albumPos = bidx >= 0 ? `📒 En tu archivador: ${spotTxt(binderSpot('set:' + c.set_id + (setM ? ':m' : ''), bidx))}` : '';
  // Con una sola versión se oculta la carta; con varias, solo esta
  const hk = (COL.hide || {})[cardId] || uniqVariants(vs).length < 2 ? cardId : cardId + '|' + key;
  const draw = () => {
    const h = sel && !sel.noPrice ? historyFor([sel.cm_product_id]).map(r => [r.day, (isRevHolo(sel) ? r.trend_holo_c : r.trend_c)]).filter(r => r[1] != null).map(r => [r[0], r[1] / 100]) : [];
    const pcm = vPriceCM(sel), mk = manKey(cardId, sel), p = pcm != null ? pcm : manualOf(mk), hol = isRevHolo(sel);
    const al = sel ? COL.alerts[wishKey(sel, cardId)] : null;
    const sl = COL.sell[cardId];
    const [pc, pv] = e ? cardCost(cardId, p) : [0, 0], profit = pc ? pv - pc : null;
    const en = isEn(cardId), other = c.region !== 'asia' ? otherLang(cardId) : null;
    const defLang = c.region === 'asia' ? asiaOf(cardId)[0] : en ? 'EN' : 'ES', lgCode = c.region === 'asia' ? asiaOf(cardId)[0] : en ? 'EN' : 'ES';
    const cps = e ? copiesOf(cardId).map(x => Object.assign({ lang: defLang, cond: 'NM' }, x, { lang: x.lang || defLang, cond: x.cond || 'NM' })) : [];
    const sel_ = (name, i, opts, val, extra = '') => `<select data-cp="${i}" data-k="${name}" ${extra}>${opts.map(o => `<option ${o === val ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
    $view.innerHTML = `<div class="stack cardpage">
      <div class="grabber" aria-hidden="true"></div>
      <div class="row"><a href="#/set/${encodeURIComponent(c.set_id)}" class="pill" id="cback" style="display:flex;align-items:center" aria-label="Volver">←</a><span class="muted">${esc(c.set_name)} · ${esc(c.local_id)}${c.card_count ? '/' + c.card_count : ''}${c.rarity && c.rarity !== 'None' ? ' · ' + esc(c.rarity) : ''}</span></div>
      <div class="cardhero" style="${(!c.kind || c.kind === 'Pokemon') ? typeGlow(c.dex_id) : ''}">${cardImg(c, 'high', 'hero', c.name).replace('<img ', `<img data-holo="${holoStyle(c, sel)}" data-box="${artBox(c.set_date)}" `)}
        <span class="flnote" hidden></span>
        <h1>${esc(c.name)}</h1>${c.name_ja && c.name_ja !== c.name ? `<span class="muted">${esc(c.name_ja)}</span>` : ''}${en && c.name_es && c.name_es !== c.name ? `<span class="muted">${esc(c.name_es)}</span>` : !en && c.name_en && c.name_en !== c.name ? `<span class="muted">${esc(c.name_en)}</span>` : ''}
        <span class="muted">${LANG_TAG[c.lang] ? LANG_TAG[c.lang][1] + ' ' + LANG_TAG[c.lang][2] + ' · ' : ''}${sel && sel.variant ? `<b style="color:var(--tx)">${esc(vLabel(sel))}</b> · ` : ''}${c.set_date ? 'Salió ' + (/^\d{4}-\d\d-\d\d$/.test(c.set_date) ? 'el ' : 'en ') + relDate(c.set_date, true) : 'Fecha de salida desconocida'}</span>
        <div class="big">${eur(p)}</div>${pcm == null && sel && !sel.noPrice && noOffers(realOf(realCm(sel), hol)) ? `<span class="realtag">✎ ${esc(realLabel(realOf(realCm(sel), hol)))}</span>` : ''}${pcm == null ? (manualTag(mk) ? manualTag(mk)
          : `<span class="muted">Cardmarket no tiene precio para esta carta.</span><button class="btn sec" id="mpset" style="display:flex;align-items:center;gap:8px">${ico('pencil', 17)} Poner precio de mercado a mano</button>`) : ''}${pcm == null ? '' : (() => { const r = sel && realOf(realCm(sel), hol); return realFresh(r) || noOffers(r)
          ? `<span class="realtag">${r.none ? '✎' : '✓'} ${esc(realLabel(r))}${hol ? ' · reverse holo' : ''}</span>${realFresh(r) ? '' : `<span class="muted">El precio que ves es la ${PRICE_LABEL().replace(/^./, m => m.toLowerCase())}</span>`}`
          : `<span class="muted">${PRICE_LABEL()}${hol ? ' (reverse holo)' : ''}${c.region !== 'asia' || PRICE_MODE === 'low' ? ' · cualquier idioma' + (PRICE_MODE === 'low' ? ' y estado' : '') : ''}${r ? ` · tu precio real es antiguo (${ageTxt(realAge(r))})` : ''}</span>`; })()}
        ${sel && sel.ambiguous ? '<span class="down" style="font-size:13px">Ojo: este precio podría corresponder a otra versión de la carta.</span>' : ''}
        ${sel ? `<div class="actions"><a class="btn cmbtn" id="cmgo" target="_blank" rel="noopener" href="${cmLink(sel, c)}">Ver en Cardmarket ${ico('external', 17)}</a>
          <button class="iconbtn lg ${al ? 'wishon' : ''}" id="wishtg" aria-pressed="${!!al}" aria-label="${al ? 'Quitar de' : 'Añadir a'} tu lista de deseos">${ico('heart', 22)}</button></div>
          ${sel.cm_product_id && !sel.noPrice && (pcm != null || noOffers(realOf(realCm(sel), hol))) ? `<button class="linkbtn" id="realset" style="display:flex;align-items:center;gap:6px;font-size:13px">${ico('pencil', 14)} ${realFresh(realOf(realCm(sel), hol)) || noOffers(realOf(realCm(sel), hol)) ? 'Cambiar precio real' : 'Poner precio real o sin ofertas'}</button>` : ''}` : ''}
        ${sel ? '' : '<span class="muted">Sin precio en Cardmarket</span>'}
        <div class="metarow">${c.illustrator ? `<a class="meta" href="#/illustrator/${encodeURIComponent(c.illustrator)}">${ico('brush', 16)}${esc(c.illustrator)}</a>` : ''}${albumPos ? `<span class="meta">${ico('binder', 16)}${albumPos.replace(/^📒 En tu archivador: /, '')}</span>` : ''}${dexIds.map(d => { const on = dexPickOf(d) === cardId, nm = dexName(d, ''); return `<a class="meta" href="#/dex/${d}">${ico('dex', 16)}${esc(nm)}</a><button class="meta dexb ${on ? 'on' : ''}" data-dexpick="${d}" aria-pressed="${on}">${on ? '★ En tu Pokédex' : '☆ Poner en mi Pokédex'}${dexIds.length > 1 ? ' · ' + esc(nm) : ''}</button>`; }).join('')}</div>
        <div class="row" style="flex-wrap:wrap;gap:6px;justify-content:center"><label class="pill" style="display:flex;align-items:center;cursor:pointer;font-size:13px">${CUSTOM_IMG[cardId] ? 'Cambiar foto' : 'Poner mi foto'}<input type="file" id="cimg" accept="image/*" hidden></label>
          <button class="pill" id="curl" style="font-size:13px">Enlace</button>${CUSTOM_IMG[cardId] ? '<button class="pill" id="cdel" style="font-size:13px">Quitar</button>' : ''}</div></div>
      ${nav.html}
      <div class="card col" style="gap:12px"><b>${e || extra ? 'En tu colección' : 'No la tienes'}</b>
        ${e ? `<span class="muted">Tus copias (${cps.length}). Si una está gradeada, pon su valor: la app no tiene precios de cartas gradeadas.</span>
          <div class="col" style="gap:10px">${cps.map((x, i) => `<div class="copy"><b class="muted" style="min-width:22px">#${i + 1}</b>
            ${x.lang !== defLang ? `<label class="f">Idioma${sel_('lang', i, COPY_LANGS, x.lang)}</label>` : ''}
            <label class="f">Estado${sel_('cond', i, CONDS, x.cond, x.grader ? 'disabled' : '')}</label>
            <label class="f">Gradeo${sel_('grader', i, ['No'].concat(GRADERS), x.grader || 'No')}</label>
            ${x.grader ? `<label class="f">Nota<input type="text" data-cp="${i}" data-k="grade" value="${esc(x.grade || '')}" placeholder="10" style="width:64px"></label>
              <label class="f">Valor (€)<input type="number" step="0.01" min="0" data-cp="${i}" data-k="gval" value="${x.gval ?? ''}" style="width:100px"></label>` : ''}
            <label class="f">Pagaste (€)<input type="number" step="0.01" min="0" data-cp="${i}" data-k="buy" value="${x.buy ?? ''}" style="width:100px"></label>
            <button class="pill" data-cpph="${i}" aria-label="Añadir foto de la copia ${i + 1}">${ico('camera', 18)}</button><button class="pill" data-cpdel="${i}" aria-label="Quitar copia ${i + 1}">✕</button>
            <div class="cpthumbs" data-cpt="${esc(x.pid || '')}"></div></div>`).join('')}</div>
          ${e.added ? `<span class="muted">La tienes desde el ${esc(e.added.split('-').reverse().join('/'))}</span>` : ''}
          ${profit != null ? `<span class="${profit >= 0 ? 'up' : 'down'}" style="font-weight:700">${profit >= 0 ? '+' : '−'}${eur(Math.abs(profit))} (${pct(profit / pc * 100)}) sobre lo que pagaste</span>` : ''}
          <div class="row" style="flex-wrap:wrap"><button class="btn sec" id="cpadd">＋ Añadir copia</button><button class="btn" id="save">Guardar</button><button class="btn warn" id="del">Quitar de la colección</button></div>`
        : extra ? '<span class="muted">✓ Tienes esta versión.</span><button class="btn warn" id="delx" style="align-self:flex-start">Quitar de la colección</button>' : `<button class="btn" id="add">＋ La tengo</button>`}</div>
      ${sel ? `<div class="card col" style="gap:12px"><b>${al ? '♥ En tu lista de deseos' : 'Lista de deseos'}</b>
        <label class="f" for="tg">Precio objetivo (opcional): te avisa si esta versión baja de</label>
        <div class="row" style="flex-wrap:wrap"><input type="number" id="tg" step="0.01" min="0" value="${al && al.target ? al.target : ''}" placeholder="${p != null ? (Math.floor(p * 0.9 * 100) / 100) : ''}" style="flex:1;min-width:120px">
        <button class="btn" id="setal">${al ? 'Guardar' : '♡ La quiero'}</button>${al ? '<button class="btn sec" id="delal">Quitar</button>' : ''}</div></div>` : ''}
      <div class="col" style="gap:8px"><h2>Evolución del precio</h2>${chartSvg(h, 700, 140)}</div>
      <details class="more" id="cardmore" ${lsGet('cardmore', '0') === '1' ? 'open' : ''}><summary>Más información</summary><div class="stack">
      <a class="pill" href="#/centrado/${encodeURIComponent(cardId)}" style="align-self:flex-start">¿Merece la pena gradearla? Medir el centrado</a>
      ${c.dex_id && (!c.kind || c.kind === 'Pokemon') && POKE[c.dex_id] !== null ? `<div class="card col pinfo" id="pinfo">${pokeInfoHTML(c.dex_id, c.name)}</div>` : ''}
      ${TRAINER_KIND[c.kind] ? `<div class="card col pinfo" id="tinfo" ${trainerInfoHTML(c) ? '' : 'style="display:none"'}>${trainerInfoHTML(c)}</div>` : ''}
      ${sel && !sel.noPrice ? `<div class="card col" style="gap:12px"><b>Cardmarket${hol ? ' · reverse holo' : ''}</b><div class="kpis">
        <div><span>Mínimo</span><b>${eur(hol ? sel.low_holo : sel.low)}</b></div><div><span>Tendencia</span><b>${eur(hol ? sel.trend_holo : sel.trend)}</b></div>
        <div><span>Media 7 días</span><b>${eur(hol ? sel.avg7_holo : sel.avg7)}</b></div><div><span>Media 30 días</span><b>${eur(hol ? sel.avg30_holo : sel.avg30)}</b></div></div>
        <span class="muted" style="font-size:12px;display:block;margin-top:8px">El botón de Cardmarket abre las ofertas de esta carta en ${c.region === 'asia' ? asiaOf(cardId)[1] : en ? 'inglés' : 'español'} en estado ${condTxt(cmCond())}. El estado mínimo se cambia en Ajustes.</span></div>` : ''}
      ${e && other ? `<button class="pill" id="mvlang" style="align-self:flex-start;font-size:13px">La mía es ${en ? 'española: pasarla a español' : 'inglesa: pasarla a inglés'}</button>` : ''}
      <button class="pill" id="hidecard" style="align-self:flex-start;font-size:13px">${(COL.hide || {})[hk] ? 'Volver a mostrar esta versión' : 'Esta versión no existe: ocultarla'}</button>
      ${e ? `<div class="card col" style="gap:12px"><b>${sl ? 'A la venta' : 'Vender'}</b>
        ${sl ? `<span class="muted">Pides ${eur(sl.price)} · ${esc(sl.cond)} · ${esc(sl.lang)} · ${sl.qty} ud.</span><div class="row"><a class="btn sec" style="display:flex;align-items:center" href="#/sell">Ver lista de venta</a><button class="btn warn" id="unsell">Quitar de venta</button></div>`
        : `<span class="muted">Precio sugerido: ${eur(p)} (tendencia) · mínimo actual ${eur(hol ? sel && sel.low_holo : sel && sel.low)}</span><button class="btn sec" id="sell">Poner a la venta</button>`}</div>` : ''}
      </div></details>
    </div>`;
    { const mv = document.getElementById('mvlang'); if (mv) mv.onclick = () => { moveCard(cardId, other); saveMoved(); toast(en ? 'Pasada a español' : 'Pasada a inglés'); location.replace('#/card/' + encodeURIComponent(other)); }; }
    $view.querySelectorAll('[data-dexpick]').forEach(b => b.onclick = () => { dexToggle(+b.dataset.dexpick, cardId); draw(); });
    { const cmo = document.getElementById('cardmore'); if (cmo) cmo.ontoggle = () => lsSet('cardmore', cmo.open ? '1' : '0'); }
    const hc = document.getElementById('hidecard'); if (hc) hc.onclick = () => { COL.hide ||= {}; if (COL.hide[hk]) delete COL.hide[hk]; else COL.hide[hk] = 1; saveCol(); toast(COL.hide[hk] ? 'Oculta' : 'Visible de nuevo'); viewCard(cardId, vk); };
    const ci = document.getElementById('cimg'); if (ci) ci.onchange = async ev => { const f = ev.target.files[0]; if (!f) return; try { const u = await resizeImage(f); CUSTOM_IMG[cardId] = u; await idbPut('img:' + cardId, u); imgsDirty = true; saveCol(); toast('Imagen guardada'); draw(); } catch (e) { alert(e.message); } };
    const rs = document.getElementById('realset'); if (rs) rs.onclick = () => askRealPrice(realCm(sel), hol, lgCode, draw);
    const cg = document.getElementById('cmgo'); if (cg && sel && sel.cm_product_id && !sel.noPrice) cg.addEventListener('click', () => armAskReal(realCm(sel), hol, lgCode));
    const cu = document.getElementById('curl'); if (cu) cu.onclick = async () => { const u = prompt('Pega el enlace de una imagen de la carta (https://…)'); if (!u || !/^https:\/\//.test(u.trim())) return; CUSTOM_IMG[cardId] = u.trim(); await idbPut('img:' + cardId, u.trim()); imgsDirty = true; saveCol(); draw(); };
    const cd = document.getElementById('cdel'); if (cd) cd.onclick = async () => { delete CUSTOM_IMG[cardId]; await idbDel('img:' + cardId); imgsDirty = true; saveCol(); draw(); };
    for (const x of ['add', 'delx']) { const b = document.getElementById(x); if (b) b.onclick = () => { toggleVariant(cardId, c.set_id, sel, vs); viewCard(cardId, vk || key); }; }
    // Copias: se editan sobre "cps" y se guardan con el botón Guardar (o al añadir/quitar)
    const readCopies = () => { $view.querySelectorAll('[data-cp]').forEach(el => { const i = +el.dataset.cp, k = el.dataset.k; let v = el.value;
      if (k === 'buy' || k === 'gval') v = v === '' ? null : parseFloat(v); if (k === 'grader' && v === 'No') v = null; cps[i][k] = v; }); };
    const storeCopies = () => { const ent = COL.cards[cardId]; ent.copies = cps.map(x => Object.assign({}, x, x.grader ? {} : { grade: undefined, gval: undefined })); ent.qty = cps.length;
      const buys = cps.map(x => x.buy).filter(x => x != null); ent.buy = buys.length ? Math.round(buys.reduce((t, x) => t + x, 0) / buys.length * 100) / 100 : null; saveCol(); };
    $view.querySelectorAll('select[data-k="grader"]').forEach(el => el.onchange = () => { readCopies(); storeCopies(); draw(); });
    // Idioma, estado, lo que pagaste y el valor se guardan solos al cambiarlos
    $view.querySelectorAll('[data-cp]:not([data-k="grader"])').forEach(el => el.onchange = () => { readCopies(); storeCopies(); if (/^(buy|gval)$/.test(el.dataset.k)) setTimeout(() => { if ($view.contains(el)) draw(); }, 0); else toast('Guardado'); });
    const mps = document.getElementById('mpset'); if (mps) mps.onclick = () => manualSheet(manKey(cardId, sel), draw);
    const cpadd = document.getElementById('cpadd'); if (cpadd) cpadd.onclick = () => { readCopies(); cps.push({ lang: defLang, cond: 'NM', buy: null }); storeCopies(); draw(); };
    fillCopyThumbs($view);
    $view.querySelectorAll('[data-cpph]').forEach(b => b.onclick = () => { const i = +b.dataset.cpph; readCopies(); cps[i].pid ||= Date.now().toString(36) + Math.random().toString(36).slice(2, 6); storeCopies();
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
      inp.onchange = async () => { const f = inp.files[0]; if (!f) return; const pid = cps[i].pid, n = (await idbGet('cp:' + pid + ':0')) ? 1 : 0;
        await idbPut('cp:' + pid + ':' + n, await photoSmall(f)); toast(n ? 'Foto de detrás guardada' : 'Foto de delante guardada'); draw(); };
      inp.click(); });
    $view.querySelectorAll('[data-cpdel]').forEach(b => b.onclick = () => { readCopies(); cps.splice(+b.dataset.cpdel, 1); if (!cps.length) { toggleVariant(cardId, c.set_id, sel, vs); viewCard(cardId, vk || key); return; } storeCopies(); draw(); });
    const save = document.getElementById('save'); if (save) save.onclick = () => { readCopies(); storeCopies(); toast('Guardado'); draw(); };
    const del = document.getElementById('del'); if (del) del.onclick = () => { toggleVariant(cardId, c.set_id, sel, vs); viewCard(cardId, vk || key); };
    const sa = document.getElementById('setal'); if (sa) sa.onclick = () => { const v = document.getElementById('tg').value, t = v === '' ? null : parseFloat(v); COL.alerts[wishKey(sel, cardId)] = { card: cardId, cm: sel.cm_product_id, variant: sel.variant, target: t > 0 ? t : null, created: (al && al.created) || PRICE_DATE }; rareAdd(cardId); saveCol(); toast('Guardada en tu lista de deseos'); draw(); };
    const wt = document.getElementById('wishtg'); if (wt) wt.onclick = () => { const k = wishKey(sel, cardId);
      if (COL.alerts[k]) { delete COL.alerts[k]; saveCol(); toast('Quitada de tu lista de deseos'); }
      else { COL.alerts[k] = { card: cardId, cm: sel.cm_product_id, variant: sel.variant, target: null, created: PRICE_DATE }; rareAdd(cardId); saveCol(); toast('♥ Añadida a tu lista de deseos'); }
      draw(); };
    const da = document.getElementById('delal'); if (da) da.onclick = () => { delete COL.alerts[wishKey(sel, cardId)]; saveCol(); draw(); };
    const se = document.getElementById('sell'); if (se) se.onclick = () => { COL.sell[cardId] = { qty: 1, price: p != null ? Math.round(p * 100) / 100 : null, cond: 'NM', lang: lgCode, cm: sel ? sel.cm_product_id : null, variant: sel ? sel.variant : null }; saveCol(); toast('Añadida a tu lista de venta'); draw(); };
    const us = document.getElementById('unsell'); if (us) us.onclick = () => { delete COL.sell[cardId]; saveCol(); draw(); };
  };
  draw();
  if (c.dex_id && (!c.kind || c.kind === 'Pokemon')) pokeAfter(c.dex_id, c.name);
  if (TRAINER_KIND[c.kind]) trainerAfter(c);
}

/* ---------- lista de deseos (con precio objetivo = alerta) ---------- */
function alertStatus() {
  const list = Object.entries(COL.alerts).map(([k, a]) => Object.assign({ key: k }, a));
  if (!list.length || !DB) return [];
  const ids = [...new Set(list.map(a => a.cm))];
  const pr = {}; q(`SELECT * FROM prices WHERE cm_product_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => pr[r.cm_product_id] = r);
  const info = {}; q(`SELECT c.card_id, ${NAME} name, c.local_id, c.image_base, c.name_en, s.card_count, s.lang, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${list.map(() => '?').join(',')})`, list.map(a => a.card)).forEach(r => info[r.card_id] = r);
  const vm = variantsOf([...new Set(list.map(a => a.card))]);
  return list.map(a => {
    const vr = (vm[a.card] || []).find(v => v.cm_product_id === a.cm && (v.variant || '') === (a.variant || '')) || Object.assign({ variant: a.variant }, pr[a.cm] || {});
    const now = vPrice(vr), low = isRevHolo(vr) ? vr.low_holo : vr.low; a.vr = vr;
    const ratio = a.target && now != null ? now / a.target : null;
    return Object.assign(a, { now, low, ratio, hit: !!a.target && now != null && now <= a.target, lowHit: !!a.target && low != null && low <= a.target, info: info[a.card] || { name: (a.name || 'Carta').split(' · ')[0], local_id: '', set_name: (a.name || '').split(' · ').slice(1).join(' · '), image_base: null, img: a.img } });
  }).sort((x, y) => (x.ratio == null) - (y.ratio == null) || (x.ratio ?? 0) - (y.ratio ?? 0) || (x.now ?? 1e9) - (y.now ?? 1e9));
}
/* Alertas vistas: al abrir Deseos se dan por vistas y se quitan el aviso de la portada y las notificaciones del móvil */
function seenAlerts() { try { return JSON.parse(localStorage.getItem('9b.alertSeen') || '{}'); } catch (e) { return {}; } }
function alertSeen(a) { const p = seenAlerts()[a.key]; return p != null && a.now != null && a.now >= p - 0.005; }
function markAlertsSeen(list) {
  const s = {}; list.filter(a => a.hit && a.now != null).forEach(a => { s[a.key] = a.now; });
  try { localStorage.setItem('9b.alertSeen', JSON.stringify(s)); } catch (e) {}
  try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (e) {}
  if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistration().then(r => r && r.getNotifications ? r.getNotifications() : []).then(ns => ns.forEach(n => { const u = (n.data && n.data.url) || ''; if (!u || /#\/(wish|alerts)/.test(u)) n.close(); })).catch(() => {});
}
function sealedWatchSection() {
  const ids = Object.keys(COL.sealedAlerts || {}).map(Number); if (!ids.length) return '';
  const info = sealedPrices(ids);
  return `<div id="swl" class="col" style="gap:8px"><h2>Sellado con precio objetivo</h2><div class="list">${ids.filter(id => info[id]).map(id => { const x = info[id], t = COL.sealedAlerts[id].target, b = sealedBestNow(x), hit = b && b.p <= t;
    return `<a class="item" href="#/sealeditem/${id}"><div class="sthumb">${sealedPhotoTag(x, x.ib)}</div><div class="col" style="flex:1;min-width:0;gap:2px"><b class="ell">${esc(sealedEsName(x, x.set_name))}</b><span class="muted ell">Objetivo ${eur(t)}${b ? ' · ahora en ' + esc(b.s) : ''}</span>${hit ? rateChip('good', ' · ya está') : ''}</div><b>${b ? eur(b.p) : '—'}</b></a>`; }).join('')}</div></div>`;
}
/* ---------- cazachollos: rebajas de tus deseos y búsqueda en webs de segunda mano ----------
   Los avisos los mandan notify_extra.py (Cardmarket, cada mañana) y cazachollos.py (eBay, cada 3 horas) */
const cazaPct = () => +COL.cazaPct || 15;
function wishDrop(a) {   // cuánto está hoy por debajo de su media de 30 días (0,2 = 20 %)
  const v = a.vr || {}, h = isRevHolo(v), t = h ? v.trend_holo : v.trend, m = h ? v.avg30_holo : v.avg30;
  return t >= 2 && m ? 1 - t / m : 0;
}
function huntLinks(a) {
  const i = a.info, en = isEn(a.card), nm = (en || i.lang === 'ja' ? i.name_en : i.name) || i.name, n = /^\d+$/.test(i.local_id || '') && i.card_count && !/promo/i.test(i.set_name || '') ? `${+i.local_id}/${i.card_count}` : i.local_id || '';
  const max = a.target || (a.now ? a.now * (1 - cazaPct() / 100) : null), e = encodeURIComponent, cap = max ? Math.max(1, Math.round(max)) : null;
  return { max: cap, l: [['Wallapop', `https://es.wallapop.com/search?keywords=${e(`pokemon ${nm} ${n}`.trim())}${cap ? '&max_sale_price=' + cap : ''}&order_by=newest`],
    ['Vinted', `https://www.vinted.es/catalog?search_text=${e(`${nm} ${n}`.trim())}${cap ? '&price_to=' + cap + '&currency=EUR' : ''}&order=newest_first`],
    ['eBay', `https://www.ebay.es/sch/i.html?_nkw=${e(`${nm} ${n}`.trim())}${cap ? '&_udhi=' + cap : ''}&_sop=15`],
    ['Cardmarket', a.card ? cmLink(a.vr, { card_id: a.card, region: i.lang === 'ja' ? 'asia' : 'int', name: i.name, name_en: i.name_en }) : cmProductLink(a.cm, 'asia')]] };
}
let HUNT_OPEN = null;
function viewWishlist() {
  const list = alertStatus();
  markAlertsSeen(list);
  const total = list.reduce((t, a) => t + (a.now || 0), 0);
  const hits = list.filter(a => a.hit), hitsCost = hits.reduce((t, a) => t + (a.now || 0), 0);
  const lowTotal = list.reduce((t, a) => t + (a.low ?? a.now ?? 0), 0);
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Lista de deseos</h1></div>
    ${(() => { const nb = Object.values(COL.alerts).filter(a => a.bulk).length; return nb ? `<button class="pill" id="unbulk" style="align-self:flex-start">Quitar las ${nb} que se añadieron de golpe (sin precio objetivo propio)</button>` : ''; })()}
    ${list.length ? `<div class="card col" style="gap:6px"><span class="muted">${list.length} carta${list.length > 1 ? 's' : ''} · comprarlo todo hoy</span>
      <div class="big">${eur(total)}</div>
      <span class="muted">Al precio mínimo publicado: <b style="color:var(--tx)">${eur(lowTotal)}</b>${hits.length ? ` · <span class="up">${hits.length} ya ${hits.length > 1 ? 'están' : 'está'} en tu objetivo (${eur(hitsCost)})</span>` : ''}</span></div>
      ${(() => { const dr = list.filter(a => !a.bulk && wishDrop(a) >= cazaPct() / 100).length;
        return `<div class="card col" style="gap:4px"><b>🔥 Cazachollos</b><span>${dr ? `Hoy ${dr === 1 ? 'hay 1 carta rebajada' : `hay ${dr} cartas rebajadas`} un ${cazaPct()} % o más.` : `Hoy ninguna está un ${cazaPct()} % por debajo de su media.`}</span><a href="#/avisos" style="font-size:13px">Cambiar el descuento o los avisos</a></div>`; })()}
      <div class="list">${list.map(a => {
        const drop = wishDrop(a), hl = HUNT_OPEN === a.key ? huntLinks(a) : null;
        const near = a.ratio == null ? 'Sin precio objetivo' : a.hit ? '¡Ya está en tu objetivo!' : `A un ${Math.round((a.ratio - 1) * 100)} % de tu objetivo`;
        return `<div class="item" style="flex-wrap:wrap;${a.hit ? 'background:rgba(61,220,151,.13);border-radius:10px;padding:10px' : ''}">
        <a href="${a.card ? '#/card/' + encodeURIComponent(a.card) : esc(a.route || '#/wish')}" style="display:flex;gap:12px;align-items:center;flex:1;color:var(--tx)">${a.card ? img(a.info.image_base, 'thumb', '', a.card) : a.info.img ? `<img class="thumb" loading="lazy" src="${esc(a.info.img)}" alt="">` : '<div class="thumb"></div>'}<div class="col" style="flex:1"><b>${esc(a.info.name)}${a.info.local_id ? ' · ' + esc(a.info.local_id) : ''}</b><span class="muted">${a.card ? esc(a.info.set_name) + ' · ' + esc(vLabel(a.vr || { variant: a.variant })) : esc(a.info.set_name) + ' · Japonesa'}</span>
        <span style="font-size:13px" class="${a.hit ? 'up' : ''}">${near}${a.target ? ` · objetivo ${eur(a.target)}` : ''}${!a.hit && a.lowHit ? ` · <span class="up">hay ofertas desde ${eur(a.low)}</span>` : ''}</span>${drop >= cazaPct() / 100 ? `<span class="rate good" style="align-self:flex-start">Rebajada un ${Math.round(drop * 100)} %</span>` : ''}</div>
        <b>${eur(a.now)}</b></a><button class="pill" data-hunt="${esc(a.key)}" aria-expanded="${!!hl}" aria-label="Buscar ${esc(a.info.name)} en otras webs">${ico('search', 17)}</button><button class="pill" data-bought="${esc(a.key)}" title="La he comprado">✓</button>${hl ? `<div class="col" style="flex-basis:100%;gap:6px"><span class="muted">Buscar${hl.max ? ` por ${hl.max} € o menos` : ''} en:</span><div class="chips">${hl.l.map(([w, u]) => `<a class="chip" target="_blank" rel="noopener" href="${esc(u)}">${w} ${ico('external', 13)}</a>`).join('')}</div></div>` : ''}</div>`;
      }).join('')}</div>`
      : `<div class="card muted">Tu lista está vacía. Abre cualquier carta y pulsa "♡ La quiero". Si le pones un precio objetivo, te avisa cuando baje.</div>`}
    <p class="muted">Ordenadas de la más cercana a tu objetivo a la más lejana. "✓" la pasa a tu colección y apunta la compra en tus gastos.</p>
    ${sealedWatchSection()}</div>`;
  if (!SHOPS && Object.keys(COL.sealedAlerts || {}).length) loadShops().then(() => { const el = document.getElementById('swl'); if (el && location.hash === '#/wish') el.outerHTML = sealedWatchSection(); });
  $view.querySelectorAll('[data-hunt]').forEach(b => b.onclick = () => { const y = scrollY; HUNT_OPEN = HUNT_OPEN === b.dataset.hunt ? null : b.dataset.hunt; viewWishlist(); scrollTo(0, y); });
  const ub = document.getElementById('unbulk'); if (ub) ub.onclick = () => { const ks = Object.keys(COL.alerts).filter(k => COL.alerts[k].bulk); if (!confirm(`¿Quitar ${ks.length} cartas de tu lista de deseos? Las que añadiste una a una se quedan.`)) return; ks.forEach(k => delete COL.alerts[k]); saveCol(); toast('Lista de deseos limpia'); viewWishlist(); };
  $view.querySelectorAll('[data-bought]').forEach(b => b.onclick = () => {
    const a = list.find(x => x.key === b.dataset.bought); if (!a) return;
    const v = prompt(`¿Cuánto has pagado por ${a.info.name}? (€)`, a.now != null ? a.now.toFixed(2).replace('.', ',') : '');
    if (v === null) return;
    const price = parseFloat(String(v).replace(',', '.')) || null;
    if (!a.card) { COL.extra[a.cm] = { qty: 1, added: PRICE_DATE, buy: price }; COL.purchases.push({ id: Date.now(), date: new Date().toISOString().slice(0, 10), type: 'single', desc: a.info.name, qty: 1, price, shop: '', cm: a.cm }); if (a.card) rareAdd(a.card); delete COL.alerts[a.key]; saveCol(); toast('Añadida a tu colección y a tus gastos'); viewWishlist(); return; }
    const cur = COL.cards[a.card];
    if (cur) { cur.qty = (cur.qty || 1) + 1; if (cur.copies) cur.copies.push({ lang: null, cond: 'NM', buy: price }); } else COL.cards[a.card] = { set: a.card.slice(0, a.card.lastIndexOf('-')), cm: a.cm, variant: a.variant, qty: 1, buy: price };
    COL.purchases.push({ id: Date.now(), date: new Date().toISOString().slice(0, 10), type: 'single', desc: a.info.name + ' · ' + a.info.set_name, qty: 1, price, shop: '', card: a.card, cm: a.cm, variant: a.variant });
    if (a.card) rareAdd(a.card); delete COL.alerts[a.key]; saveCol(); toast('Añadida a tu colección y a tus gastos'); viewWishlist();
  });
}

/* ---------- utilidades de productos ---------- */
const TYPES = { single: 'Carta suelta', sobres: 'Sobres', etb: 'ETB', caja: 'Caja / display', lata: 'Lata / colección', otro: 'Otro' };
function sealedPrices(ids) {
  const out = {}; if (!ids.length) return out;
  q(`SELECT p.cm_product_id, p.name, p.category, pr.trend, pr.avg30, pr.avg7, pr.low, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name, s.set_id, p.cm_expansion_id,
     (SELECT image_base FROM cards c WHERE c.set_id = s.set_id LIMIT 1) ib
     FROM cm_products p LEFT JOIN prices pr USING(cm_product_id) LEFT JOIN sets s ON s.set_id = (SELECT MIN(set_id) FROM sets x WHERE x.cm_expansion_id = p.cm_expansion_id)
     WHERE p.cm_product_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => out[r.cm_product_id] = r);
  return out;
}
function purchaseValue(pu, cardPrice, sealed) {
  if (pu.card) { const v = cardPrice[pu.card]; return v != null ? v * (pu.qty || 1) : null; }
  if (pu.cm && sealed[pu.cm]) { const r = sealed[pu.cm]; const p = rPrice(r); return p != null ? p * (pu.qty || 1) : null; }
  return null;
}
function parseNum(v) { if (v == null) return null; v = String(v).replace(/[€\s]/g, ''); if (/,\d{1,2}$/.test(v)) v = v.replace(/\./g, '').replace(',', '.'); const n = parseFloat(v); return isNaN(n) ? null : n; }
function parseDate(v) {
  v = String(v || '').trim(); let m;
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return null;
}
function parseCsv(text) {
  const first = text.split(/\r?\n/)[0] || ''; const d = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.includes('\t') ? '\t' : ',');
  const rows = []; let row = [], cur = '', inq = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inq) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') inq = false; else cur += ch; }
    else if (ch === '"') inq = true; else if (ch === d) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
function downloadFile(name, text, type = 'text/csv') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: type + ';charset=utf-8' })); a.download = name; a.click();
}
const csvCell = v => { v = v == null ? '' : String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };

/* ---------- gastos ---------- */
let linkPick = null;
/* ---------- importar compras de Cardmarket (CSV de cada envío) ---------- */
const CMI_LANG = { 1: 'EN', 2: 'FR', 3: 'DE', 4: 'ES', 5: 'IT', 6: 'ZH', 7: 'JP', 8: 'PT', 10: 'KO', 11: 'ZH' };
const CMI_COND = { 1: 'MT', 2: 'NM', 3: 'EX', 4: 'GD', 5: 'LP', 6: 'PL', 7: 'PO' };
let CMIMP = null;   // filas leídas, pendientes de confirmar
function parseCmCsv(text) {
  text = text.replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter(l => l.trim()); if (lines.length < 2) return [];
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
  const split = l => { const out = []; let cur = '', qt = false; for (const ch of l) { if (ch === '"') qt = !qt; else if (ch === sep && !qt) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(x => x.trim()); };
  const H = split(lines[0]).map(h => h.toLowerCase().replace(/[^a-z]/g, ''));
  const col = (...names) => H.findIndex(h => names.includes(h));
  const ci = { id: col('idproduct', 'productid', 'idproducto'), qty: col('groupcount', 'amount', 'quantity', 'count', 'cantidad'), price: col('price', 'priceeur', 'articlevalue', 'precio'),
    lang: col('idlanguage', 'language', 'idioma'), cond: col('condition', 'estado'), rev: col('isreverseholo', 'reverseholo'), name: col('name', 'productname', 'nombre') };
  if (ci.id < 0 || ci.price < 0) return null;
  return lines.slice(1).map(split).map(r => {
    const lg = ci.lang >= 0 ? r[ci.lang] : '', cd = ci.cond >= 0 ? r[ci.cond] : '';
    return { cm: parseInt(r[ci.id], 10), qty: Math.max(1, parseInt(ci.qty >= 0 ? r[ci.qty] : '1', 10) || 1), price: parseNum(r[ci.price]),
      lang: CMI_LANG[+lg] || (COPY_LANGS.includes(lg.toUpperCase()) ? lg.toUpperCase() : null), cond: CMI_COND[+cd] || (CONDS.includes(cd.toUpperCase()) ? cd.toUpperCase() : null),
      rev: ci.rev >= 0 && /^(1|x|true|y)$/i.test(r[ci.rev] || ''), csvName: ci.name >= 0 ? r[ci.name] : '' };
  }).filter(r => r.cm);
}
function matchCmRow(r) {
  const vs = q(`SELECT v.card_id, v.cm_product_id, v.variant, v.subtype, v.foil, ${NAME} name, c.local_id, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name
    FROM card_variants v JOIN cards c USING(card_id) JOIN sets s USING(set_id) WHERE v.cm_product_id=? ORDER BY (s.lang = ?) DESC, (s.lang = 'es') DESC`, [r.cm, r.lang === 'EN' ? 'en' : 'es']);
  if (vs.length) {
    const mine = vs.filter(x => setOf(x.card_id) === setOf(vs[0].card_id)), v = mine.find(x => isRevHolo(x) === r.rev) || vs[0], cur = COL.cards[v.card_id];
    const free = cur ? copiesOf(v.card_id).filter(c => c.buy == null).length : 0;
    return { ...r, kind: 'card', card: v.card_id, variant: v.variant, desc: `${v.name} · ${v.set_name} ${v.local_id}`, status: !cur ? 'Nueva en tu colección' : free >= r.qty ? 'Ya la tienes: se le pone el precio' : free ? `Se pone el precio a ${free} y se ${r.qty - free === 1 ? 'añade 1 copia' : `añaden ${r.qty - free} copias`}` : `Ya la tienes con precio: +${r.qty} copia${r.qty > 1 ? 's' : ''}` };
  }
  const sp = q('SELECT name FROM cm_products WHERE cm_product_id=? AND kind=?', [r.cm, 'sealed'])[0];
  if (sp) return { ...r, kind: 'sealed', desc: sp.name, status: COL.sealed[r.cm] ? (COL.sealed[r.cm].buy == null ? 'Ya lo tienes: se le pone el precio' : `+${r.qty} ud.`) : 'Sellado nuevo en tu colección' };
  const ex = q('SELECT name FROM cm_extra WHERE cm_product_id=?', [r.cm])[0];
  if (ex) return { ...r, kind: 'extra', desc: ex.name, status: COL.extra && COL.extra[r.cm] ? `+${r.qty} ud.` : 'Nueva en tu colección' };
  return { ...r, kind: null, desc: r.csvName || `Producto ${r.cm} de Cardmarket`, status: 'No está en 9B: solo se apunta el gasto' };
}
function sealedType(name) { const n = (name || '').toLowerCase(); return /elite trainer|etb/.test(n) ? 'etb' : /display|booster box|caja/.test(n) ? 'caja' : /tin|lata|collection|colecci/.test(n) ? 'lata' : /booster|sobre/.test(n) ? 'sobres' : 'otro'; }
function importCmRow(r, date) {
  const tot = r.price != null ? Math.round(r.price * r.qty * 100) / 100 : null;
  if (r.kind === 'card') {
    let cur = COL.cards[r.card];
    if (!cur) cur = COL.cards[r.card] = { set: r.card.slice(0, r.card.lastIndexOf('-')), cm: r.cm, variant: r.variant, qty: 0, copies: [] };
    else if (!cur.copies || !cur.copies.length) cur.copies = copiesOf(r.card).map(c => ({ ...c }));
    let left = r.qty;
    for (const c of cur.copies) { if (!left) break; if (c.buy == null) { c.buy = r.price; c.lang ||= r.lang; c.cond ||= r.cond; left--; } }
    for (; left > 0; left--) cur.copies.push({ lang: r.lang, cond: r.cond || 'NM', buy: r.price });
    cur.qty = cur.copies.length; delete cur.buy;
  } else if (r.kind === 'sealed' || r.kind === 'extra') {
    const box = r.kind === 'sealed' ? COL.sealed : (COL.extra ||= {}), cur = box[r.cm];
    if (!cur) box[r.cm] = { qty: r.qty, buy: r.price, ...(r.kind === 'extra' ? { added: PRICE_DATE } : {}) };
    else if (cur.buy == null) cur.buy = r.price;
    else { cur.buy = r.price != null ? Math.round((cur.buy * (cur.qty || 1) + r.price * r.qty) / ((cur.qty || 1) + r.qty) * 100) / 100 : cur.buy; cur.qty = (cur.qty || 1) + r.qty; }
  }
  COL.purchases.push({ id: Date.now() + Math.random(), date, type: r.kind === 'sealed' ? sealedType(r.desc) : 'single', desc: r.desc, qty: r.qty, price: tot, shop: 'Cardmarket',
    ...(r.card ? { card: r.card, variant: r.variant } : {}), ...(r.kind ? { cm: r.cm } : {}) });
}
function viewImportCm() {
  const back = `<div class="row"><a href="#/expenses" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Importar de Cardmarket</h1></div>`;
  if (!CMIMP) {
    $view.innerHTML = `<div class="stack">${back}
      <div class="card col" style="gap:8px"><b>Cómo sacar el archivo</b>
        <span class="muted">En Cardmarket, entra en Mis compras, abre un pedido recibido y descarga la lista de artículos en CSV (se llama ArticlesFromShipment…csv). Puedes subir varios a la vez.</span>
        <span class="muted">Las cartas que ya tienes sin precio de compra reciben el precio del pedido; las que no tienes se añaden a tu colección. Todo se apunta también en Gastos.</span></div>
      <label class="btn" style="text-align:center;cursor:pointer">Elegir archivos CSV<input type="file" id="cmf" accept=".csv,text/csv" multiple hidden></label></div>`;
    document.getElementById('cmf').onchange = async ev => {
      const rows = [], bad = [], dup = []; COL.cmImports ||= {};
      for (const f of ev.target.files) {
        const txt = await f.text(), key = (f.name.match(/\d{5,}/) || [])[0] || ('h' + [...txt].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7));
        const R = parseCmCsv(txt); if (!R || !R.length) { bad.push(f.name); continue; }
        if (COL.cmImports[key]) dup.push(f.name);
        R.forEach(r => rows.push({ ...matchCmRow(r), file: f.name, key, on: !COL.cmImports[key] }));
      }
      if (bad.length && !rows.length) { alert(`No he entendido ${bad.length === 1 ? 'este archivo' : 'estos archivos'}: ${bad.join(', ')}.\nSi me lo pasas, adapto el importador a su formato.`); return; }
      CMIMP = { rows, bad, dup, date: todayISO(), ship: null }; viewImportCm();
    };
    return;
  }
  const R = CMIMP.rows, sel = R.filter(r => r.on), tot = sel.reduce((t, r) => t + (r.price || 0) * r.qty, 0);
  $view.innerHTML = `<div class="stack">${back}
    ${CMIMP.dup.length ? `<div class="card" style="border-color:#E3B341"><b>Ojo:</b> ya importaste ${esc(CMIMP.dup.join(', '))}. Esas filas van desmarcadas para no apuntarlas dos veces.</div>` : ''}
    ${CMIMP.bad.length ? `<div class="card muted">No he podido leer: ${esc(CMIMP.bad.join(', '))}</div>` : ''}
    <div class="card col" style="gap:8px"><span class="muted">${sel.length} de ${R.length} artículos marcados</span><div class="big">${eur(tot)}</div>
      <div class="row" style="flex-wrap:wrap"><label class="f">Fecha de la compra<input type="date" id="cmd" value="${CMIMP.date}"></label>
        <label class="f">Envío del pedido (€, opcional)<input type="number" step="0.01" min="0" id="cms" value="${CMIMP.ship ?? ''}" style="width:120px"></label></div></div>
    <div class="list">${R.map((r, i) => `<label class="item" style="cursor:pointer"><input type="checkbox" data-ci="${i}" ${r.on ? 'checked' : ''}>
      <div class="col" style="flex:1;min-width:0;gap:2px"><b class="ell">${esc(r.desc)}${r.qty > 1 ? ` ×${r.qty}` : ''}</b><span class="muted ell">${esc(r.status)}${r.lang ? ' · ' + r.lang : ''}${r.cond ? ' · ' + r.cond : ''}</span></div>
      <b>${r.price != null ? eur(r.price) : '—'}</b></label>`).join('')}</div>
    <div class="row"><button class="btn sec" id="cmx" style="flex:1">Cancelar</button><button class="btn" id="cmok" style="flex:2" ${sel.length ? '' : 'disabled'}>Importar ${sel.length}</button></div></div>`;
  $view.querySelectorAll('[data-ci]').forEach(c => c.onchange = () => { R[+c.dataset.ci].on = c.checked; viewImportCm(); });
  document.getElementById('cmd').onchange = ev => CMIMP.date = ev.target.value;
  document.getElementById('cms').onchange = ev => CMIMP.ship = parseNum(ev.target.value);
  document.getElementById('cmx').onclick = () => { CMIMP = null; location.hash = '#/expenses'; };
  document.getElementById('cmok').onclick = () => {
    const d = CMIMP.date || todayISO();
    sel.forEach(r => importCmRow(matchCmRow(r), d));   // se recalcula por si dos filas son la misma carta
    if (CMIMP.ship) COL.purchases.push({ id: Date.now() + Math.random(), date: d, type: 'otro', desc: 'Envío de pedido de Cardmarket', qty: 1, price: CMIMP.ship, shop: 'Cardmarket' });
    [...new Set(sel.map(r => r.key))].forEach(k => COL.cmImports[k] = d);
    const n = sel.length; CMIMP = null; saveCol(); toast(`${n} artículo${n === 1 ? '' : 's'} importado${n === 1 ? '' : 's'}`); location.hash = '#/expenses';
  };
}

function viewExpenses() {
  const P = COL.purchases.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id);
  const cardIds = [...new Set(P.filter(p => p.card).map(p => p.card))], vm = variantsOf(cardIds), cardPrice = {};
  cardIds.forEach(id => { const vs = vm[id] || []; const pu = P.find(p => p.card === id); const v = vs.find(x => x.cm_product_id === pu.cm && (x.variant || '') === (pu.variant || '')) || vs[0]; cardPrice[id] = vPrice(v); });
  const sealed = sealedPrices([...new Set(P.filter(p => !p.card && p.cm).map(p => p.cm))]);
  const total = P.reduce((t, p) => t + (p.price || 0), 0);
  const month = new Date().toISOString().slice(0, 7), mTotal = P.filter(p => (p.date || '').startsWith(month)).reduce((t, p) => t + (p.price || 0), 0);
  let linkedCost = 0, linkedVal = 0;
  P.forEach(p => { const v = purchaseValue(p, cardPrice, sealed); if (v != null && p.price) { linkedCost += p.price; linkedVal += v; } });
  const months = []; const d0 = new Date(); d0.setDate(1);
  for (let i = 11; i >= 0; i--) { const d = new Date(d0); d.setMonth(d0.getMonth() - i); const k = d.toISOString().slice(0, 7); months.push([k, P.filter(p => (p.date || '').startsWith(k)).reduce((t, p) => t + (p.price || 0), 0)]); }
  const mx = Math.max(1, ...months.map(m => m[1]));
  const byType = {}; P.forEach(p => byType[p.type] = (byType[p.type] || 0) + (p.price || 0));
  const shops = [...new Set(P.map(p => p.shop).filter(Boolean))];
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center">←</a><h1>Gastos</h1></div>
    <div class="card col" style="gap:6px"><span class="muted">Gastado en total</span><div class="big">${eur(total)}</div>
      <span class="muted">Este mes: <b style="color:var(--tx)">${eur(mTotal)}</b>${linkedCost ? ` · Lo que compraste (cartas y sellado con precio) hoy vale <b style="color:var(--tx)">${eur(linkedVal)}</b> <span class="${linkedVal >= linkedCost ? 'up' : 'down'}">(${pct((linkedVal - linkedCost) / linkedCost * 100)})</span>` : ''}</span></div>
    <div class="card col" style="gap:8px"><b>Por mes</b>
      <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:4px;align-items:end;height:120px">${months.map(([k, v]) => `<div title="${k}: ${eur(v)}" style="height:${Math.max(2, v / mx * 100)}%;background:${k === month ? 'var(--up)' : '#2D5A45'};border-radius:3px"></div>`).join('')}</div>
      <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:4px" class="muted">${months.map(([k]) => `<span style="font-size:10px;text-align:center">${'EFMAMJJASOND'[+k.slice(5) - 1]}</span>`).join('')}</div>
      ${Object.keys(byType).length ? `<div class="row muted" style="flex-wrap:wrap;gap:14px">${Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([t, v]) => `<span>${esc(TYPES[t] || t)} <b style="color:var(--tx)">${eur(v)}</b></span>`).join('')}</div>` : ''}</div>
    <a class="btn sec" href="#/importarcm" style="text-align:center">Importar compras de Cardmarket (CSV)</a>
    <div class="card col" style="gap:10px" id="newp"><b>Nueva compra</b>
      <div class="row" style="flex-wrap:wrap">
        <label class="f">Fecha<input type="date" id="pd" value="${new Date().toISOString().slice(0, 10)}"></label>
        <label class="f">Tipo<select id="pt">${Object.entries(TYPES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label class="f">Cantidad<input type="number" id="pq" value="1" min="1" style="width:80px"></label>
        <label class="f">Precio total (€)<input type="number" id="pp" step="0.01" min="0" style="width:120px"></label>
        <label class="f">Tienda<input type="text" id="ps" list="shops" placeholder="Cardmarket, Padis…" style="width:160px"><datalist id="shops">${shops.map(s => `<option value="${esc(s)}">`).join('')}</datalist></label></div>
      <label class="f">Qué es<input type="text" id="pdesc" placeholder="Ej.: 3 sobres de Oscuridad Absoluta"></label>
      <label class="f">Vincular a una carta o producto sellado (opcional, para saber cuánto vale hoy)<input type="search" id="plink" placeholder="Busca por nombre…"></label>
      <div id="plinkres" class="list"></div><div id="plinked"></div>
      <button class="btn" id="padd">Guardar compra</button></div>
    <div class="col"><div class="between"><h2>Compras</h2><div class="row">
      <label class="pill" style="display:flex;align-items:center;cursor:pointer">Importar CSV<input type="file" id="pimp" accept=".csv,.txt" hidden></label>
      <button class="pill" id="pexp">Exportar CSV</button></div></div>
      <div class="list">${P.map(p => { const v = purchaseValue(p, cardPrice, sealed); return `<div class="item"><div class="col" style="flex:1"><b>${esc(p.desc || TYPES[p.type])}</b><span class="muted">${esc(p.date ? p.date.split('-').reverse().join('/') : '')} · ${esc(TYPES[p.type] || p.type)}${p.qty > 1 ? ' · ' + p.qty + ' ud.' : ''}${p.shop ? ' · ' + esc(p.shop) : ''}</span>
        ${v != null ? `<span style="font-size:13px" class="${p.price && v < p.price ? 'down' : 'up'}">Hoy vale ${eur(v)}</span>` : ''}</div><b>${eur(p.price)}</b><button class="pill" data-delp="${p.id}" aria-label="Borrar compra">✕</button></div>`; }).join('') || '<p class="muted">Aún no has apuntado compras. Puedes importar tu Excel guardándolo como CSV (columnas: fecha, descripción, tipo, cantidad, precio, tienda).</p>'}</div></div></div>`;
  const pl = document.getElementById('plink'); let t = null;
  const showLinked = () => { document.getElementById('plinked').innerHTML = linkPick ? `<div class="row card" style="padding:10px"><span style="flex:1">Vinculada: <b>${esc(linkPick.label)}</b></span>${linkPick.card ? '<label class="row muted"><input type="checkbox" id="padcol" checked> Añadir a mi colección</label>' : '<label class="row muted"><input type="checkbox" id="padcol" checked> Añadir a mi sellado</label>'}<button class="pill" id="punlink">✕</button></div>` : '';
    const u = document.getElementById('punlink'); if (u) u.onclick = () => { linkPick = null; showLinked(); }; };
  pl.oninput = () => { clearTimeout(t); t = setTimeout(() => {
    const v = pl.value.trim(); const box = document.getElementById('plinkres');
    if (v.length < 2) { box.innerHTML = ''; return; }
    const like = '%' + v + '%';
    const cs = q(`SELECT c.card_id, ${NAME} name, c.local_id, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.name_es LIKE ? OR c.name_en LIKE ? OR c.name_ja LIKE ? ORDER BY s.release_date DESC LIMIT 8`, [like, like, like]);
    const ss = q(`SELECT cm_product_id, name, category FROM cm_products WHERE kind='sealed' AND name LIKE ? ORDER BY cm_product_id DESC LIMIT 8`, [like]);
    box.innerHTML = cs.map(c => `<button class="item pill" style="width:100%;justify-content:flex-start;margin:2px 0" data-lc="${esc(c.card_id)}" data-ll="${esc(c.name + ' · ' + c.set_name + ' · ' + c.local_id)}">${esc(c.name)} · ${esc(c.set_name)} · ${esc(c.local_id)}</button>`).join('')
      + ss.map(x => `<button class="item pill" style="width:100%;justify-content:flex-start;margin:2px 0" data-ls="${x.cm_product_id}" data-ll="${esc(x.name)}">${esc(x.name)} <span class="muted">· ${esc(x.category.replace('Pokémon ', ''))}</span></button>`).join('');
    box.querySelectorAll('[data-ll]').forEach(b => b.onclick = () => {
      if (b.dataset.lc) { const vs = variantsOf([b.dataset.lc])[b.dataset.lc] || []; const vv = vs.slice().sort((a, c) => (vPrice(a) ?? 1e9) - (vPrice(c) ?? 1e9))[0]; linkPick = { card: b.dataset.lc, cm: vv ? vv.cm_product_id : null, variant: vv ? vv.variant : null, label: b.dataset.ll }; document.getElementById('pt').value = 'single'; }
      else { linkPick = { cm: +b.dataset.ls, label: b.dataset.ll }; const n = b.dataset.ll.toLowerCase(); document.getElementById('pt').value = n.includes('elite trainer') ? 'etb' : n.includes('booster box') || n.includes('display') ? 'caja' : n.includes('tin') ? 'lata' : n.includes('booster') ? 'sobres' : 'otro'; }
      if (!document.getElementById('pdesc').value) document.getElementById('pdesc').value = b.dataset.ll;
      box.innerHTML = ''; pl.value = ''; showLinked();
    });
  }, 200); };
  showLinked();
  document.getElementById('padd').onclick = () => {
    const price = parseNum(document.getElementById('pp').value), qty = Math.max(1, parseInt(document.getElementById('pq').value, 10) || 1);
    const desc = document.getElementById('pdesc').value.trim();
    if (price == null && !desc) { toast('Pon al menos qué es y el precio'); return; }
    const pu = { id: Date.now(), date: document.getElementById('pd').value, type: document.getElementById('pt').value, desc, qty, price, shop: document.getElementById('ps').value.trim() };
    if (linkPick) Object.assign(pu, { card: linkPick.card || null, cm: linkPick.cm || null, variant: linkPick.variant || null });
    const addc = document.getElementById('padcol');
    if (linkPick && addc && addc.checked) {
      const unit = price != null ? Math.round(price / qty * 100) / 100 : null;
      if (linkPick.card) { const cur = COL.cards[linkPick.card]; if (cur) { cur.qty = (cur.qty || 1) + qty; if (cur.copies) for (let i = 0; i < qty; i++) cur.copies.push({ lang: null, cond: 'NM', buy: unit }); } else COL.cards[linkPick.card] = { set: linkPick.card.slice(0, linkPick.card.lastIndexOf('-')), cm: linkPick.cm, variant: linkPick.variant, qty, buy: unit }; }
      else { const cur = COL.sealed[linkPick.cm]; if (cur) { cur.buy = cur.buy && unit ? Math.round(((cur.buy * (cur.qty || 1)) + unit * qty) / ((cur.qty || 1) + qty) * 100) / 100 : (cur.buy || unit); cur.qty = (cur.qty || 1) + qty; } else COL.sealed[linkPick.cm] = { qty, buy: unit }; }
    }
    COL.purchases.push(pu); linkPick = null; saveCol(); toast('Compra guardada'); viewExpenses();
  };
  $view.querySelectorAll('[data-delp]').forEach(b => b.onclick = () => { if (!confirm('¿Borrar esta compra? (no quita la carta de tu colección)')) return; COL.purchases = COL.purchases.filter(p => p.id !== +b.dataset.delp); saveCol(); viewExpenses(); });
  document.getElementById('pexp').onclick = () => downloadFile(`9bolsillos-gastos-${new Date().toISOString().slice(0, 10)}.csv`,
    ['fecha;descripcion;tipo;cantidad;precio;tienda'].concat(P.map(p => [p.date, p.desc, TYPES[p.type] || p.type, p.qty, p.price != null ? String(p.price).replace('.', ',') : '', p.shop].map(csvCell).join(';'))).join('\n'));
  document.getElementById('pimp').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    const rows = parseCsv(await f.text()); if (rows.length < 2) { alert('El archivo está vacío'); return; }
    const H = rows[0].map(h => h.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim());
    const col = (...names) => H.findIndex(h => names.some(n => h.includes(n)));
    const ci = { date: col('fecha', 'date', 'dia'), desc: col('descrip', 'concepto', 'producto', 'articulo', 'nombre', 'item'), type: col('tipo', 'categoria', 'type'), qty: col('cantidad', 'unidades', 'qty', 'uds'), price: col('precio', 'importe', 'total', 'coste', 'price', 'euros'), shop: col('tienda', 'lugar', 'shop', 'vendedor', 'donde') };
    if (ci.price < 0 || (ci.date < 0 && ci.desc < 0)) { alert('No encuentro las columnas. La primera fila tiene que tener nombres como: fecha, descripción, tipo, cantidad, precio, tienda.'); return; }
    const guessType = t => { t = (t || '').toLowerCase(); return /etb|elite/.test(t) ? 'etb' : /caja|display|box/.test(t) ? 'caja' : /lata|tin|colecc/.test(t) ? 'lata' : /sobre|booster|pack/.test(t) ? 'sobres' : /carta|single|suelta/.test(t) ? 'single' : 'otro'; };
    let n = 0; const base = Date.now();
    rows.slice(1).forEach((r, i) => {
      const price = ci.price >= 0 ? parseNum(r[ci.price]) : null, desc = ci.desc >= 0 ? (r[ci.desc] || '').trim() : '';
      if (price == null && !desc) return;
      COL.purchases.push({ id: base + i, date: ci.date >= 0 ? parseDate(r[ci.date]) : null, type: guessType(ci.type >= 0 ? r[ci.type] : desc), desc, qty: ci.qty >= 0 ? (parseInt(r[ci.qty], 10) || 1) : 1, price, shop: ci.shop >= 0 ? (r[ci.shop] || '').trim() : '' }); n++;
    });
    saveCol(); toast(`${n} compras importadas`); viewExpenses();
  };
}

/* ---------- sellado ---------- */
function viewSealed(embed = false) {   // embed: dentro de Colección, en la pestaña «Mi sellado»
  const ids = Object.keys(COL.sealed).map(Number), info = sealedPrices(ids);
  const hist = {}; historyFor(ids).forEach(h => { if (h.trend_c != null) (hist[h.cm_product_id] ||= []).push([h.day, h.trend_c / 100]); });
  let cost = 0, val = 0, units = 0;
  const rows = ids.map(id => { const e = COL.sealed[id], r = info[id] || {}, now = rPrice(r), qty = e.qty || 1;
    units += qty; if (now != null) val += now * qty; if (e.buy != null && now != null) cost += e.buy * qty;
    const g = e.buy != null && now != null ? (now - e.buy) * qty : null;
    return { id, e, r, now, qty, g }; }).sort((a, b) => (b.now || 0) * b.qty - (a.now || 0) * a.qty);
  const withBuy = rows.filter(x => x.g != null), gain = withBuy.reduce((t, x) => t + x.g, 0);
  // valor del sellado día a día (solo días con precio de todos los productos que tenían precio)
  const days = {}; Object.entries(hist).forEach(([id, h]) => h.forEach(([d, v]) => days[d] = (days[d] || 0) + v * ((COL.sealed[id] || {}).qty || 1)));
  const series = Object.entries(days).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([d, v]) => [d, v]);
  $view.innerHTML = `<div class="stack">${embed ? `<div class="between"><h1>Colección</h1><button class="pill" id="sadd2" style="display:flex;align-items:center;gap:6px">＋ Añadir</button></div>
      ${setsPills()}`
    : `<div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Sellado</h1>
      <button class="pill" id="sadd2" style="display:flex;align-items:center;gap:6px">＋ Añadir</button></div>`}
    <div class="sealhero"><span class="sk">Valor de tu sellado</span><span class="sv">${eur(val)}</span>
      <span class="sk">${units} producto${units === 1 ? '' : 's'}${withBuy.length ? ` · pagaste ${eur(cost)} · <b style="color:${gain >= 0 ? '#3DDC97' : '#F2A65A'}">${gain >= 0 ? '+' : '−'}${eur(Math.abs(gain))} (${pct(cost ? gain / cost * 100 : 0)})</b>` : ''}</span>
      ${series.length > 1 ? `<div style="margin-top:8px">${chartSvg(series, 700, 90)}</div>` : ''}</div>
    <div id="sfind" class="col" style="gap:8px;display:none"><input type="search" id="sq2" placeholder="Busca: Elite Trainer Box Fulgor Negro, caja de sobres…"><div class="list" id="sres"></div></div>
    ${rows.length ? `<div class="sgal">${rows.map(x => `<a class="scard" href="#/sealeditem/${x.id}">
        <div class="sphoto">${CUSTOM_IMG['sealed:' + x.id] ? `<img src="${CUSTOM_IMG['sealed:' + x.id]}" alt="">` : sealedPhoto(x.r) ? sealedPhotoTag(x.r, x.r.ib) : sealedArt(x.r, x.r.ib)}
          ${x.qty > 1 ? `<span class="sqty">×${x.qty}</span>` : ''}
          ${CUSTOM_IMG['sealed:' + x.id] || sealedPhoto(x.r) ? '' : `<label class="sphotobtn" aria-label="Hacer foto" onclick="event.stopPropagation()">${ico('camera', 18)}<input type="file" accept="image/*" capture="environment" data-sphoto="${x.id}" hidden></label>`}</div>
        <div class="sinfo"><span class="stype">${esc(SEALED_LABEL[x.r.category] || (x.r.category || '').replace('Pokémon ', ''))}${x.r.set_name ? ' · ' + esc(x.r.set_name) : ''}</span>
          <b class="sname">${esc(x.r.name || 'Producto ' + x.id)}</b>
          <div class="between"><b>${eur(x.now)}</b>${x.g != null ? `<span class="schip ${x.g >= 0 ? 'up' : 'down'}">${pct((x.now - x.e.buy) / x.e.buy * 100)}</span>` : ''}</div></div></a>`).join('')}</div>`
      : '<div class="card col" style="gap:8px;align-items:flex-start"><b>Aún no tienes producto sellado</b><span class="muted">Pulsa «＋ Añadir» y busca tus ETB, cajas o latas. Luego hazles una foto con 📷.</span></div>'}
    <p class="muted">La foto es tuya: hazla con buena luz y de frente. Toca un producto para cambiar la foto, las unidades o lo que pagaste.</p></div>`;
  if (embed) $view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { setsFilter = b.dataset.f; viewSets(); });
  const find = document.getElementById('sfind');
  document.getElementById('sadd2').onclick = () => { find.style.display = find.style.display === 'none' ? 'flex' : 'none'; if (find.style.display !== 'none') document.getElementById('sq2').focus(); };
  $view.querySelectorAll('[data-sphoto]').forEach(inp => { inp.onclick = ev => ev.stopPropagation(); inp.onchange = async ev => { const f = ev.target.files[0]; if (!f) return; const id = inp.dataset.sphoto;
    const u = await resizeImage(f); CUSTOM_IMG['sealed:' + id] = u; await idbPut('img:sealed:' + id, u); imgsDirty = true; saveCol(); toast('Foto guardada'); viewSealed(embed); }; });
  const sq = document.getElementById('sq2'); let t = null;
  sq.oninput = () => { clearTimeout(t); t = setTimeout(() => {
    const v = sq.value.trim(), box = document.getElementById('sres'); if (v.length < 2) { box.innerHTML = ''; return; }
    const rs = q(`SELECT p.cm_product_id, p.name, p.category, pr.trend FROM cm_products p LEFT JOIN prices pr USING(cm_product_id) WHERE p.kind='sealed' AND p.name LIKE ? ORDER BY p.cm_product_id DESC LIMIT 15`, ['%' + v + '%']);
    box.innerHTML = rs.map(r => `<div class="item"><div class="col" style="flex:1"><b>${esc(r.name)}</b><span class="muted">${esc(SEALED_LABEL[r.category] || r.category.replace('Pokémon ', ''))}</span></div><b>${eur(r.trend)}</b><button class="pill" data-sadd="${r.cm_product_id}" aria-label="Añadir">＋</button></div>`).join('') || '<p class="muted">Nada con ese nombre.</p>';
    box.querySelectorAll('[data-sadd]').forEach(b => b.onclick = () => { const id = b.dataset.sadd; if (COL.sealed[id]) COL.sealed[id].qty = (COL.sealed[id].qty || 1) + 1; else COL.sealed[id] = { qty: 1 }; saveCol(); toast('Añadido'); viewSealed(embed); });
  }, 200); };
}

/* ---------- precios del sellado en tiendas españolas (tiendas.py, cada día) ---------- */
let SHOPS = null, SHOPS_P = null;
const loadShops = () => SHOPS_P ||= Promise.all([fetch('tiendas.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})), loadShopsHist()]).then(([d]) => (SHOPS = d));
// Gastos de envío a península (Madrid). c = coste, f = gratis desde. Los que no publica la tienda son aproximados y los puedes corregir.
const ENVIO_DEF = { 'Toy Planet': { c: 4.95, f: 59.99, e: 0 }, 'Metamorph Center': { c: 4.95, f: 200, e: 1 }, 'CardZone': { c: 4.95, f: 200, e: 1 }, 'Central TCG': { c: 4.95, f: 150, e: 1 },
  'AllinTCG': { c: 4.95, f: 200, e: 1 }, 'Pokemillon': { c: 4.95, f: 180, e: 1 }, 'Alfriki': { c: 4.95, f: 180, e: 1 }, 'JJCollection': { c: 4.95, f: 150, e: 1 }, 'Darizard9': { c: 9.99, f: null, e: 1 } };
const CM_SHIP = { c: 6, e: 1 };   // Cardmarket: depende del vendedor; envío con seguimiento de una caja, aproximado
const envioOf = shop => Object.assign({ c: 4.95, f: null, e: 1 }, ENVIO_DEF[shop] || {}, ((COL.envio || {})[shop]) ? Object.assign({ e: 0 }, COL.envio[shop]) : {});
const shipFor = (shop, p) => { const e = envioOf(shop); return e.f != null && p >= e.f ? 0 : e.c; };
const median = a => { const b = a.filter(x => x != null).sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : null; };
// Lo normal hoy: la mediana entre la tendencia de Cardmarket y lo que piden las tiendas con stock
function shopInfo(x) {
  // Un precio muy lejos de Cardmarket suele ser otro producto (un lote, una caja de 10…): fuera
  const tr = x.trend ?? x.avg30 ?? null;
  const offers = ((SHOPS || {})[x.cm_product_id] || []).filter(o => tr == null || (o.p <= tr * 2.5 && o.p >= tr * 0.4))
    .map(o => Object.assign({}, o, { env: shipFor(o.s, o.p), tot: Math.round((o.p + shipFor(o.s, o.p)) * 100) / 100 }))
    .sort((a, b) => (!a.a) - (!b.a) || a.tot - b.tot);
  const inStock = offers.filter(o => o.a);
  // todo con envío a casa: lo que de verdad te cuesta
  const ref = median([tr != null ? tr + CM_SHIP.c : null, ...inStock.map(o => o.tot)]);
  return { offers, inStock, ref, best: inStock[0] || null };
}
const RATE = { good: ['Buen precio', 'good'], mid: ['Precio medio', 'mid'], high: ['Sobreprecio', 'high'] };
function rateOf(p, ref) { if (p == null || !ref) return null; return p <= ref * 0.92 ? 'good' : p >= ref * 1.12 ? 'high' : 'mid'; }
const rateChip = (r, extra = '') => r ? `<span class="rate ${RATE[r][1]}">${RATE[r][0]}${extra}</span>` : '';
function shopsSection(x) {
  if (!SHOPS) return '<div class="card"><span class="muted">Cargando precios de tiendas…</span></div>';
  const { offers, ref, best } = shopInfo(x);
  const cmTot = x.low != null ? x.low + CM_SHIP.c : null;
  const cmRow = x.low != null ? `<a class="shoprow" target="_blank" rel="noopener" href="${esc(cmSealedLink(x))}"><div class="col" style="flex:1;min-width:0"><b>Cardmarket</b><span class="muted ell">Oferta más baja (cualquier idioma) · ${eur(x.low)} + ≈${eur(CM_SHIP.c)} envío</span></div><div class="col" style="align-items:flex-end;gap:3px"><b>${eur(cmTot)}</b>${rateChip(rateOf(cmTot, ref))}</div></a>` : '';
  const envTxt = o => { const e = envioOf(o.s); return o.env ? `${eur(o.p)} + ${e.e ? '≈' : ''}${eur(o.env)} envío` : 'envío gratis'; };
  const nT = Object.keys(SHOPS._tiendas || {}).length;
  if (!offers.length) return `<div class="card col" style="gap:8px"><b>Dónde comprarlo en España</b><span class="muted">Ninguna de las ${nT} tiendas que miro lo anuncia en español.</span>${cmRow ? `<div class="list">${cmRow}</div>` : ''}</div>`;
  const rb2 = best ? rateOf(best.tot, ref) : null;
  const verdict = best ? `<div class="verdict ${RATE[rb2][1]}"><b>${RATE[rb2][0]}</b><span>${eur(best.tot)} en casa con ${esc(best.s)} (${envTxt(best)})${ref ? ` · lo normal hoy: ${eur(ref)}` : ''}</span>${histNote(x.cm_product_id, best.p)}</div>`
    : '<div class="verdict none"><b>Agotado en todas</b><span>Ninguna tienda lo tiene en stock ahora mismo</span></div>';
  return `<div class="card col" style="gap:10px"><div class="between"><b>Dónde comprarlo en España</b><span class="muted" style="font-size:12px">${esc((SHOPS._d || '').split('-').reverse().join('/'))}</span></div>
    ${verdict}
    <div class="list">${offers.map(o => `<a class="shoprow ${o.a ? '' : 'out'}" target="_blank" rel="noopener" href="${esc(toSafari(o.u))}"><div class="col" style="flex:1;min-width:0"><b>${esc(o.s)}</b><span class="muted ell">${o.a ? envTxt(o) : 'Agotado'} · ${esc(o.t)}</span></div>
      <div class="col" style="align-items:flex-end;gap:3px"><b>${eur(o.tot)}</b>${o.a ? rateChip(rateOf(o.tot, ref)) : ''}</div></a>`).join('')}${cmRow}</div>
    <span class="muted" style="font-size:12px">Buen precio: un 8 % o más por debajo de lo normal. Sobreprecio: un 12 % o más por encima. Precios con envío a península; ≈ es un envío aproximado. Lo normal es la mediana entre Cardmarket y lo que cuesta hoy en las tiendas con stock. Se actualiza cada día. <a href="#/envios">Corregir gastos de envío</a></span></div>`;
}
function viewEnvios() {
  const shops = Object.keys((SHOPS || {})._tiendas || {}).length ? Object.keys(SHOPS._tiendas) : Object.keys(ENVIO_DEF);
  $view.innerHTML = `<div class="stack"><div class="row"><a href="javascript:history.back()" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Gastos de envío</h1></div>
    <span class="muted">A península (Madrid). Si una tienda no lo publica, pongo ${eur(4.95)} aproximado (≈). Cámbialo con lo que veas al pagar y se usará en todas las comparaciones.</span>
    <div class="card list">${shops.sort((a, b) => a.localeCompare(b, 'es')).map(sh => { const e = envioOf(sh); return `<div class="item" style="gap:8px"><b style="flex:1">${esc(sh)}${e.e ? ' <span class="muted">≈</span>' : ''}</b>
      <label class="f" style="width:84px">Envío €<input type="text" inputmode="decimal" data-ec="${esc(sh)}" value="${String(e.c).replace('.', ',')}"></label>
      <label class="f" style="width:100px">Gratis desde<input type="text" inputmode="decimal" data-ef="${esc(sh)}" value="${e.f != null ? String(e.f).replace('.', ',') : ''}" placeholder="nunca"></label></div>`; }).join('')}</div>
    <button class="btn" id="envok">Guardar</button></div>`;
  if (!SHOPS) loadShops().then(() => location.hash === '#/envios' && viewEnvios());
  document.getElementById('envok').onclick = () => {
    COL.envio ||= {};
    $view.querySelectorAll('[data-ec]').forEach(i => { const sh = i.dataset.ec, f = $view.querySelector(`[data-ef="${CSS.escape(sh)}"]`), c = parseNum(i.value), fv = parseNum(f.value), d = envioOf(sh);
      if (c != null && (c !== d.c || (fv ?? null) !== (d.f ?? null))) COL.envio[sh] = { c, f: fv ?? null }; });
    saveCol(); toast('Gastos de envío guardados'); history.back(); };
}
function viewOffers() {
  if (!SHOPS) { $view.innerHTML = '<div class="stack"><h1>Ofertas de sellado</h1><p class="muted">Cargando precios de tiendas…</p></div>'; loadShops().then(() => location.hash === '#/ofertas' && viewOffers()); return; }
  const ids = Object.keys(SHOPS).filter(k => !k.startsWith('_')).map(Number), info = sealedPrices(ids);
  const rows = ids.map(id => { const x = info[id]; if (!x) return null; const si = shopInfo(x); if (!si.best || !si.ref) return null;
    return Object.assign({ id, x, r: rateOf(si.best.tot, si.ref), off: 1 - si.best.tot / si.ref }, si); }).filter(Boolean);
  const good = rows.filter(r => r.r === 'good').sort((a, b) => b.off - a.off);
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Ofertas de sellado</h1></div>
    ${preventasSection()}
    ${(SHOPS._preventas || []).length ? '<h2>Más baratas que lo normal</h2>' : ''}
    <span class="muted">Producto en español que hoy está por debajo de lo normal en alguna tienda española con stock, contando el envío a casa. Vigilo ${rows.length} productos en ${Object.keys(SHOPS._tiendas || {}).length} tiendas.</span>
    ${good.length ? `<div class="list">${good.map(r => `<a class="item" href="#/sealeditem/${r.id}"><div class="sthumb">${sealedPhotoTag(r.x, r.x.ib)}</div>
      <div class="col" style="flex:1;min-width:0;gap:3px"><b class="ell">${esc(sealedEsName(r.x, r.x.set_name))}</b><span class="muted ell">${esc(r.best.s)}${r.offers.length < 2 ? ' · solo 1 tienda' : ''} · lo normal ${eur(r.ref)}</span><span>${rateChip('good', ` · −${Math.round(r.off * 100)} %`)}</span></div>
      <div class="col" style="align-items:flex-end;gap:2px"><b>${eur(r.best.tot)}</b><span class="muted" style="font-size:11px">${r.best.env ? 'con envío' : 'envío gratis'}</span></div></a>`).join('')}</div>` : '<div class="card"><span class="muted">Hoy no hay nada por debajo de lo normal. Mañana se vuelve a mirar.</span></div>'}</div>`;
}

/* ---------- ¿Abrir o guardar? Valor medio de lo que sale al abrir ---------- */
// Probabilidad aproximada por sobre (Escarlata y Púrpura / Megaevolución). El resto del hueco raro es «Rare».
const PULL = { 'Double rare': 1 / 6, 'Ultra Rare': 1 / 15, 'Illustration rare': 1 / 9, 'Special illustration rare': 1 / 86, 'Hyper rare': 1 / 140,
  'Mega Hyper Rare': 1 / 400, 'ACE SPEC Rare': 1 / 20, 'Shiny rare': 1 / 12, 'Shiny Ultra Rare': 1 / 60 };
const PACK_BASE = 0.3;   // comunes, infrecuentes y reverse de un sobre, de media
const EV_CACHE = {};
function packEV(setId) {
  if (EV_CACHE[setId] !== undefined) return EV_CACHE[setId];
  const s = q('SELECT release_date FROM sets WHERE set_id=?', [setId])[0];
  if (!s || (s.release_date || '') < '2023-03') return (EV_CACHE[setId] = null);
  const cards = q('SELECT card_id, rarity FROM cards WHERE set_id=?', [setId]);
  const vm = variantsOf(cards.map(c => c.card_id)), by = {};
  cards.forEach(c => { const p = (vm[c.card_id] || []).filter(v => v && !isRevHolo(v) && !v.stamp).map(vPrice).filter(x => x != null).sort((a, b) => a - b)[0];
    if (p != null) (by[c.rarity] ||= []).push(p); });
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  let ev = PACK_BASE, used = 0;
  for (const [r, pr] of Object.entries(PULL)) if (by[r]) { ev += pr * avg(by[r]); used += pr; }
  if (!used) return (EV_CACHE[setId] = null);
  if (by.Rare) ev += Math.max(0, 1 - used) * avg(by.Rare);
  return (EV_CACHE[setId] = ev);
}
function packsOf(x) {
  const n = x.name || '', t = cmSealedType(x), m = n.match(/\((\d+) Boosters?\)/i);
  if (m) return +m[1];
  if (t === 'etb') return 9;
  if (t === 'etbpc') return 11;
  if (t === 'box') return /Sleeved|Case/i.test(n) ? null : 36;
  if (t === 'bundle') return 6;
  if (t === 'bb') return 4;
  if (t === 'blister') { const k = n.match(/(\d)-Pack/i); return k ? +k[1] : null; }
  if (/Booster$/i.test(n) || /Sleeved Booster$/i.test(n)) return 1;
  return null;
}
function openSection(x) {
  if (!x.set_id) return '';
  const ev = packEV(x.set_id), n = packsOf(x);
  if (!ev || !n) return '';
  const bn = sealedBestNow(x), price = bn ? bn.p : rPrice(x);   // lo más barato que te costaría ahora, con envío
  if (!price) return '';
  const val = ev * n, r = val / price;
  const [cls, t, sub] = r >= 1.15 ? ['good', 'Abrir sale a cuenta', 'De media, lo que sale vale más de lo que pagas.']
    : r >= 0.85 ? ['mid', 'Más o menos lo mismo', 'Abrir o no es cuestión de suerte y de ganas.']
      : ['high', 'Mejor guardarla o comprar sueltas', 'De media, lo que sale vale menos de lo que pagas.'];
  return `<div class="card col" style="gap:10px"><b>¿Abrir o guardar?</b>
    <div class="verdict ${cls}"><b>${t}</b><span>${sub}</span></div>
    <div class="kpis"><div><span class="muted">Valor medio al abrir</span><b>${eur(val)}</b></div><div><span class="muted">Te cuesta${bn ? ' (' + esc(bn.s) + ')' : ''}</span><b>${eur(price)}</b></div><div><span class="muted">Por sobre</span><b>${eur(ev)}</b></div><div><span class="muted">Sobres</span><b>${n}</b></div></div>
    <span class="muted" style="font-size:12px">Aproximado: probabilidades típicas de cada rareza y el precio medio en Cardmarket de las cartas del set (mezcla idiomas; en español suelen valer algo menos). No cuenta la promo ni los accesorios. ${COL.sealed[x.cm_product_id] ? '' : ''}</span></div>`;
}

/* ---------- avisos de un producto sellado: chollos y precio objetivo ---------- */
function sealedAlertCard(x) {
  const id = x.cm_product_id, mode = COL.chollos || 'all', w = !!(COL.chollosWatch || {})[id], t = ((COL.sealedAlerts || {})[id] || {}).target;
  return `<div class="card col" style="gap:10px"><b>Avisos de este producto</b>
    ${mode === 'off' ? '<span class="muted">Tienes apagados los avisos de chollos (Ajustes).</span>'
      : mode === 'all' ? '<span class="muted">Te aviso si se pone a buen precio en alguna tienda (tienes activados los avisos de todos los chollos).</span>'
        : `<label class="row" style="gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="swatch" ${w ? 'checked' : ''}> <span>Avisarme cuando esté a buen precio</span></label>`}
    <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><span>Avísame si baja de</span><input id="stgt" type="text" inputmode="decimal" placeholder="Ej.: 55" value="${t != null ? String(t).replace('.', ',') : ''}" style="width:90px"><b>€</b>
      <button class="btn sec" id="stgtok">${t != null ? 'Cambiar' : 'Guardar'}</button>${t != null ? '<button class="pill" id="stgtdel">Quitar</button>' : ''}</div>
    <span class="muted" style="font-size:12px">Cuenta lo que te costaría en casa: precio con envío en las tiendas o Cardmarket.</span>
    <a class="btn sec" href="#/abrir/${id}" style="text-align:center">Apuntar que lo he abierto</a></div>`;
}
function wireSealedAlert(id, rerender) {
  const g = k => document.getElementById(k);
  if (g('swatch')) g('swatch').onchange = () => { COL.chollosWatch ||= {}; if (g('swatch').checked) COL.chollosWatch[id] = 1; else delete COL.chollosWatch[id]; saveCol(); toast(g('swatch').checked ? 'Te avisaré de sus chollos' : 'Sin avisos de chollos de este producto'); };
  if (g('stgtok')) g('stgtok').onclick = () => { const v = parseNum(g('stgt').value); if (!(v > 0)) { g('stgt').focus(); return; } COL.sealedAlerts ||= {}; COL.sealedAlerts[id] = { target: v, created: todayISO() }; saveCol(); toast('Te avisaré si baja de ' + eur(v)); rerender(); };
  if (g('stgtdel')) g('stgtdel').onclick = () => { delete (COL.sealedAlerts || {})[id]; saveCol(); rerender(); };
}
// Lo que te costaría en casa lo más barato ahora mismo (tiendas con stock o Cardmarket)
function sealedBestNow(x) {
  const si = SHOPS ? shopInfo(x) : null, opts = [];
  if (si && si.best) opts.push({ p: si.best.tot, s: si.best.s });
  if (x.low != null) opts.push({ p: x.low + CM_SHIP.c, s: 'Cardmarket' });
  return opts.sort((a, b) => a.p - b.p)[0] || null;
}

/* ---------- registro de aperturas ---------- */
function viewOpen(arg) {
  const isProd = /^\d+$/.test(arg);
  const x = isProd ? sealedPrices([+arg])[+arg] : null;
  const setId = x ? x.set_id : arg;
  if (!setId) { $view.innerHTML = '<p>No sé de qué set es este producto.</p>'; return; }
  const s = q('SELECT set_id, COALESCE(name_es,name_en,name_ja,name_local) name FROM sets WHERE set_id=?', [setId])[0];
  const cards = q(`SELECT c.card_id, c.local_id, ${NAME} name, c.rarity, c.image_base FROM cards c WHERE c.set_id=? AND COALESCE(c.rarity,'') NOT IN ('Common','Uncommon','Común','Poco común') ORDER BY CAST(c.local_id AS INTEGER), c.local_id`, [setId]);
  const hits = {}, packs0 = x ? packsOf(x) || 1 : 1, own = x && COL.sealed[x.cm_product_id];
  const cost0 = own && own.buy != null ? own.buy : x ? (sealedBestNow(x) || {}).p : null;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="javascript:history.back()" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Apuntar apertura</h1></div>
    <div class="card col" style="gap:10px"><b>${esc(x ? sealedEsName(x, x.set_name) : s.name)}</b>
      <div class="row" style="gap:10px;flex-wrap:wrap"><label class="f">Fecha<input type="date" id="od" value="${todayISO()}"></label>
      <label class="f" style="width:90px">Sobres<input type="number" id="op" min="1" value="${packs0}"></label>
      <label class="f" style="width:120px">Te costó (€)<input type="text" inputmode="decimal" id="oc" value="${cost0 != null ? String(Math.round(cost0 * 100) / 100).replace('.', ',') : ''}"></label></div>
      <label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="oadd" checked> <span>Añadir a mi colección las cartas que me han salido</span></label>
      ${own ? `<label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="osub" checked> <span>Quitar 1 de mi sellado (lo tenías guardado)</span></label>` : ''}</div>
    <div class="between"><b>¿Qué te ha salido? <span class="muted" style="font-weight:400">(raras y mejores)</span></b><span class="muted" id="ocount">0</span></div>
    <span class="muted" style="font-size:13px">Toca una carta para marcarla; tócala otra vez para sumar otra copia. Mantén pulsado para quitarla.</span>
    <div class="grid" id="ogrid">${cards.map(c => `<div class="tile" data-oc="${esc(c.card_id)}"><div class="img">${img(c.image_base, '', '', c.card_id)}</div><span class="ttl">${esc(c.local_id)} · ${esc(c.name)}</span><span class="oq" hidden>×1</span></div>`).join('')}</div>
    <button class="btn" id="osave">Guardar apertura</button></div>`;
  const upd = el => { const n = hits[el.dataset.oc] || 0, b = el.querySelector('.oq'); el.classList.toggle('on', n > 0); b.hidden = !n; b.textContent = '×' + n;
    document.getElementById('ocount').textContent = Object.values(hits).reduce((a, b) => a + b, 0) + ' marcadas'; };
  $view.querySelectorAll('[data-oc]').forEach(el => {
    let t = null, long = false;
    el.onpointerdown = () => { long = false; t = setTimeout(() => { long = true; delete hits[el.dataset.oc]; upd(el); }, 550); };
    el.onpointerup = el.onpointerleave = () => clearTimeout(t);
    el.onclick = () => { if (long) return; hits[el.dataset.oc] = (hits[el.dataset.oc] || 0) + 1; upd(el); };
  });
  document.getElementById('osave').onclick = () => {
    const packs = Math.max(1, parseInt(document.getElementById('op').value, 10) || 1), cost = parseNum(document.getElementById('oc').value);
    COL.openings ||= [];
    COL.openings.push({ id: Date.now(), d: document.getElementById('od').value || todayISO(), cm: x ? x.cm_product_id : null, set: setId, packs, cost, hits });
    if (document.getElementById('oadd').checked) { const vm = variantsOf(Object.keys(hits));
      for (const [id, n] of Object.entries(hits)) { if (COL.cards[id]) COL.cards[id].qty = (COL.cards[id].qty || 1) + n;
        else { const v = (vm[id] || []).find(v => v && !isRevHolo(v) && !v.stamp) || (vm[id] || [])[0]; COL.cards[id] = { set: setId, cm: v ? v.cm_product_id : null, variant: v ? v.variant : null, qty: n }; } } }
    const sub = document.getElementById('osub');
    if (sub && sub.checked && own) { own.qty = (own.qty || 1) - 1; if (own.qty <= 0) delete COL.sealed[x.cm_product_id]; }
    saveCol(); toast('Apertura guardada'); location.hash = '#/aperturas';
  };
}
function openingValue(o) {
  const ids = Object.keys(o.hits || {}); if (!ids.length) return 0;
  const vm = variantsOf(ids);
  return ids.reduce((t, id) => { const p = (vm[id] || []).filter(v => v && !isRevHolo(v) && !v.stamp).map(vPrice).filter(x => x != null).sort((a, b) => a - b)[0]; return t + (p || 0) * o.hits[id]; }, 0);
}
function viewOpenings() {
  const L = (COL.openings || []).slice().sort((a, b) => (b.d || '').localeCompare(a.d || '') || b.id - a.id);
  let spent = 0, got = 0, exp = 0, packs = 0;
  const rows = L.map(o => { const v = openingValue(o), e = (packEV(o.set) || PACK_BASE) * o.packs; spent += o.cost || 0; got += v; exp += e; packs += o.packs;
    const s = q('SELECT COALESCE(name_es,name_en,name_ja,name_local) name FROM sets WHERE set_id=?', [o.set])[0] || {};
    const p = o.cm ? sealedPrices([o.cm])[o.cm] : null;
    const ids = Object.keys(o.hits || {}), vm = variantsOf(ids);
    const top = ids.map(id => [id, (vm[id] || []).filter(v => v && !isRevHolo(v)).map(vPrice).filter(x => x != null).sort((a, b) => a - b)[0] || 0]).sort((a, b) => b[1] - a[1])[0];
    const tc = top ? q('SELECT card_id, image_base FROM cards WHERE card_id=?', [top[0]])[0] : null;
    return `<div class="item"><div class="thumb">${tc ? img(tc.image_base, '', '', tc.card_id) : ''}</div><div class="col" style="flex:1;min-width:0;gap:2px">
      <b class="ell">${esc(p ? sealedEsName(p, p.set_name) : (s.name || o.set))}</b><span class="muted ell">${esc((o.d || '').split('-').reverse().join('/'))} · ${o.packs} sobre${o.packs > 1 ? 's' : ''}${o.cost != null ? ' · pagaste ' + eur(o.cost) : ''}</span>
      <span class="muted ell">Sacaste ${eur(v)} · lo normal ${eur(e)}</span></div>
      <div class="col" style="align-items:flex-end;gap:4px"><b class="${o.cost == null ? '' : v >= o.cost ? 'up' : 'down'}">${o.cost != null ? (v >= o.cost ? '+' : '−') + eur(Math.abs(v - o.cost)) : eur(v)}</b><button class="pill" data-odel="${o.id}" style="font-size:12px">Borrar</button></div></div>`; });
  const luck = exp ? got / exp : null;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Aperturas</h1></div>
    ${L.length ? `<div class="card col" style="gap:8px"><div class="kpis"><div><span class="muted">Sobres abiertos</span><b>${packs}</b></div><div><span class="muted">Pagaste</span><b>${eur(spent)}</b></div><div><span class="muted">Te salió</span><b>${eur(got)}</b></div><div><span class="muted">Tu suerte</span><b class="${luck >= 1 ? 'up' : 'down'}">${luck != null ? Math.round(luck * 100) + ' %' : '—'}</b></div></div>
      <span class="muted" style="font-size:12px">Tu suerte compara lo que te ha salido con lo que sale de media en esos sobres (100 % = lo normal). Valores de hoy en Cardmarket.</span></div>
      <div class="list">${rows.join('')}</div>`
    : '<div class="card col" style="gap:6px;align-items:flex-start"><b>Aún no has apuntado ninguna apertura</b><span class="muted">En la ficha de un producto sellado, toca «Apuntar que lo he abierto». También desde la página de un set.</span></div>'}</div>`;
  $view.querySelectorAll('[data-odel]').forEach(b => b.onclick = () => { if (!confirm('¿Borrar esta apertura? Las cartas siguen en tu colección.')) return; COL.openings = (COL.openings || []).filter(o => String(o.id) !== b.dataset.odel); saveCol(); viewOpenings(); });
}

/* ---------- lista de intercambio: un enlace con tus repetidas y lo que buscas, sin precios ---------- */
const b64e = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64e = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function packShare(obj) {
  const data = new TextEncoder().encode(JSON.stringify(obj));
  try { const cs = new CompressionStream('deflate-raw'); const out = await new Response(new Blob([data]).stream().pipeThrough(cs)).arrayBuffer(); return 'z' + b64e(new Uint8Array(out)); }
  catch (e) { return 'j' + b64e(data); }
}
async function unpackShare(s) {
  const bytes = unb64e(s.slice(1));
  if (s[0] === 'z') { const ds = new DecompressionStream('deflate-raw'); return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).text()); }
  return JSON.parse(new TextDecoder().decode(bytes));
}
function tradeLists() {
  const dup = dupRows().map(r => r.id);
  const want = [...new Set(Object.values(COL.alerts || {}).map(a => a.card).filter(id => id && !COL.cards[id]))];
  return { d: dup, w: want };
}
const tradeGrid = ids => { if (!ids.length) return '<span class="muted">Nada por ahora.</span>';
  const info = {}; q(`SELECT c.card_id, ${NAME} name, c.local_id, c.image_base, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => info[r.card_id] = r);
  return `<div class="grid">${ids.filter(id => info[id]).map(id => { const r = info[id]; return `<div class="tile"><div class="img">${img(r.image_base, '', '', id)}</div><span class="ttl">${esc(r.name)}</span><span class="muted" style="font-size:11px">${esc(r.set_name)} · ${esc(r.local_id)}</span></div>`; }).join('')}</div>`; };
async function viewTrade() {
  const L = tradeLists(), name = lsGet('trade_name', '');
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Lista de intercambio</h1></div>
    <span class="muted">Un enlace con tus repetidas y lo que buscas (tus deseos), sin precios ni nada más de tu colección. Quien lo abra lo ve sin cuenta.</span>
    <label class="f">Tu nombre (opcional)<input id="tn" value="${esc(name)}" placeholder="Ej.: Pablo"></label>
    <div class="row" style="gap:8px"><button class="btn" id="tshare" style="flex:1">Compartir enlace</button><button class="btn sec" id="tcopy">Copiar</button></div>
    <h2>Te sobran · ${L.d.length}</h2>${tradeGrid(L.d)}
    <h2>Buscas · ${L.w.length}</h2>${tradeGrid(L.w)}</div>`;
  const link = async () => location.origin + location.pathname + '#/i/' + await packShare({ n: document.getElementById('tn').value.trim(), d: L.d, w: L.w });
  document.getElementById('tn').onchange = e => lsSet('trade_name', e.target.value.trim());
  document.getElementById('tcopy').onclick = async () => { try { await navigator.clipboard.writeText(await link()); toast('Enlace copiado'); } catch (e) { prompt('Copia el enlace:', await link()); } };
  document.getElementById('tshare').onclick = async () => { const u = await link(); if (navigator.share) { try { await navigator.share({ title: 'Mi lista de intercambio Pokémon', url: u }); } catch (e) {} } else { try { await navigator.clipboard.writeText(u); toast('Enlace copiado'); } catch (e) { prompt('Copia el enlace:', u); } } };
}
async function viewTradeShared(data) {
  let o = null; try { o = await unpackShare(data); } catch (e) {}
  if (!o) { $view.innerHTML = '<div class="stack"><h1>Lista de intercambio</h1><p class="muted">El enlace no es válido o está incompleto.</p></div>'; return; }
  $view.innerHTML = `<div class="stack"><h1>${o.n ? esc(o.n) + ': lista' : 'Lista'} de intercambio</h1><span class="muted">Cartas Pokémon que le sobran y que busca. Si tienes algo que le interese, escríbele.</span>
    <h2>Le sobran · ${(o.d || []).length}</h2>${tradeGrid(o.d || [])}
    <h2>Busca · ${(o.w || []).length}</h2>${tradeGrid(o.w || [])}</div>`;
}

/* ---------- Komiya: cartas nuevas que aún no están en la lista hecha a mano ---------- */
function ordenAuto() {
  const o = (window.ORDEN || {})['tomokazu komiya']; if (!o || o._auto || !DB) return; o._auto = true;
  const last = o.cartas.reduce((m, e) => (e.d || '') > m ? e.d : m, '');
  const have = new Set(o.cartas.map(e => e.id).filter(Boolean)), names = new Set(o.cartas.map(e => (e.n || '').toLowerCase()));
  const rows = q(`SELECT c.card_id, COALESCE(c.name_en, c.name_ja, c.name_local) n, c.name_ja, c.local_id, s.set_id, COALESCE(s.name_en, s.name_ja, s.name_local) sn, s.release_date d
    FROM cards c JOIN sets s USING(set_id) WHERE c.illustrator LIKE 'Tomokazu Komiya' AND s.lang='ja' AND s.release_date > ? ORDER BY s.release_date, c.local_id`, [last]);
  let k = o.cartas.reduce((m, e) => Math.max(m, e.o || 0), 0);
  rows.filter(r => !have.has(r.card_id)).forEach(r => o.cartas.push({ o: ++k, d: r.d, n: r.n, s: r.sn, c: r.set_id, no: r.local_id, id: r.card_id, nueva: 1,
    note: names.has((r.n || '').toLowerCase()) ? 'Nueva · puede ser una reimpresión' : 'Nueva' }));
}

/* ---------- Radar: lo que te falta, rebajado o subiendo ---------- */
function radarOf(items) {
  const cms = [...new Set(items.map(x => x.cm).filter(Boolean))];
  if (!cms.length) return { cheap: [], rising: [] };
  const P = {}; q(`SELECT cm_product_id, trend, avg7, avg30, trend_holo, avg7_holo, avg30_holo FROM prices WHERE cm_product_id IN (${cms.map(() => '?').join(',')})`, cms).forEach(r => P[r.cm_product_id] = r);
  const cheap = [], rising = [];
  items.forEach(it => { const r = P[it.cm]; if (!r || it.price < 1) return;
    const a30 = it.rev ? r.avg30_holo : r.avg30, a7 = it.rev ? r.avg7_holo : r.avg7, tr = it.rev ? r.trend_holo : r.trend;
    if (!a30 || !tr) return;
    if (tr <= a30 * 0.85) cheap.push(Object.assign({}, it, { dif: tr / a30 - 1 }));
    else if (a7 && a7 >= a30 * 1.15 && tr >= a30 * 1.1) rising.push(Object.assign({}, it, { dif: tr / a30 - 1 })); });
  return { cheap: cheap.sort((a, b) => a.dif - b.dif), rising: rising.sort((a, b) => b.dif - a.dif) };
}

/* ---------- mínimo histórico del sellado en tiendas ---------- */
let SHOPS_H = null, SHOPS_HP = null;
const loadShopsHist = () => SHOPS_HP ||= fetch('tiendas_hist.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(d => (SHOPS_H = d));
function histNote(cm, p) {
  const h = (SHOPS_H || {})[cm]; if (!h || p == null) return '';
  const today = (SHOPS && SHOPS._d || '').replace(/-/g, ''), prev = Object.entries(h).filter(([d]) => d !== today);
  if (prev.length < 7) return '';
  const days = prev.length + 1, min = Math.min(...prev.map(x => x[1])), max = Math.max(...prev.map(x => x[1]));
  if (p <= min) return `<span class="hnote good">El precio más bajo de los últimos ${days} días</span>`;
  if (p >= max) return `<span class="hnote high">El más caro de los últimos ${days} días (llegó a estar a ${eur(min)})</span>`;
  return `<span class="hnote">En los últimos ${days} días ha estado entre ${eur(min)} y ${eur(max)}</span>`;
}

/* ---------- preventas ---------- */
function preventasSection() {
  const L = (SHOPS || {})._preventas || []; if (!L.length) return '';
  const by = {}; L.forEach(x => { (by[x.set + '|' + x.f] ||= []).push(x); });
  return Object.entries(by).map(([k, xs]) => { const [set, f] = k.split('|');
    const tipos = {}; xs.forEach(x => (tipos[x.ty] ||= []).push(x));
    return `<h2>Preventa · ${esc(set)}</h2><span class="muted">Sale el ${esc(f.split('-').reverse().join('/'))}. Reserva donde te salga más barato con envío.</span>
      <div class="card list">${Object.entries(tipos).sort((a, b) => STYPE_ORDER.indexOf(a[0]) - STYPE_ORDER.indexOf(b[0])).map(([ty, ys]) => { const ws = ys.map(y => Object.assign({}, y, { tot: Math.round((y.p + shipFor(y.s, y.p)) * 100) / 100 })).sort((a, b) => (!a.a) - (!b.a) || a.tot - b.tot);
        return `<div class="col" style="gap:4px;padding:8px 0"><b>${esc(STYPE[ty] || ty)}</b>${ws.slice(0, 4).map(y => `<a class="shoprow ${y.a ? '' : 'out'}" target="_blank" rel="noopener" href="${esc(toSafari(y.u))}"><div class="col" style="flex:1;min-width:0"><b>${esc(y.s)}</b><span class="muted ell">${y.a ? '' : 'Sin plazas · '}${esc(y.t)}</span></div><b>${eur(y.tot)}</b></a>`).join('')}</div>`; }).join('')}</div>`; }).join('');
}

/* ---------- modo feria ---------- */
let FERIA_Q = '';
function viewFeria() {
  const pct = parseInt(lsGet('feria_pct', '85'), 10) || 85;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Modo feria</h1>
      <a class="iconbtn" href="#/scan" aria-label="Escanear">${ico('camera', 20)}</a></div>
    <input id="fq" class="feriaq" placeholder="Número (116/132) o nombre" value="${esc(FERIA_Q)}" autocomplete="off" inputmode="search" enterkeyhint="search">
    <div class="row" style="gap:8px;align-items:center"><span class="muted">Paga como mucho el</span><input id="fpct" type="number" min="30" max="120" step="5" value="${pct}" style="width:70px"><span class="muted">% de Cardmarket</span></div>
    <div id="fres" class="list"></div>
    <span class="muted" style="font-size:12px">Funciona sin conexión con los precios de la última vez que abriste la app (${esc(PRICE_DATE || '')}).</span></div>`;
  const fq = document.getElementById('fq'), res = document.getElementById('fres');
  const draw = () => {
    FERIA_Q = fq.value.trim(); const t = FERIA_Q; if (t.length < 2) { res.innerHTML = '<p class="muted">Escribe el número que sale abajo en la carta, o el nombre.</p>'; return; }
    const m = t.match(/^(\d{1,3})(?:\s*\/\s*(\d{1,3}))?$/);
    let rows;
    if (m) {
      const n = String(+m[1]).padStart(3, '0'), tot = m[2] ? +m[2] : null;
      rows = q(`SELECT c.card_id, ${NAME} name, c.local_id, c.image_base, c.set_id, s.card_count, s.release_date, s.region, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name
        FROM cards c JOIN sets s USING(set_id) WHERE (c.local_id = ? OR c.local_id = ?) ${tot ? 'AND s.card_count = ?' : ''} ORDER BY s.release_date DESC LIMIT 30`, tot ? [n, String(+m[1]), tot] : [n, String(+m[1])]);
    } else rows = q(`SELECT c.card_id, ${NAME} name, c.local_id, c.image_base, c.set_id, s.card_count, s.release_date, s.region, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name
        FROM cards c JOIN sets s USING(set_id) WHERE ${NAME} LIKE ? ORDER BY s.release_date DESC LIMIT 30`, ['%' + t + '%']);
    const mine = new Set(Object.values(COL.cards).map(x => x.set));
    rows.sort((a, b) => mine.has(b.set_id) - mine.has(a.set_id));
    const vm = variantsOf(rows.map(r => r.card_id)), p2 = (parseInt(document.getElementById('fpct').value, 10) || 85) / 100;
    res.innerHTML = rows.map(r => { const has = COL.cards[r.card_id], v = has ? ownedVariant(r.card_id, vm[r.card_id]) : (vm[r.card_id] || []).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0], p = v ? vPrice(v) : null;
      return `<a class="item" href="#/card/${encodeURIComponent(r.card_id)}"><div class="thumb">${img(r.image_base, '', '', r.card_id)}</div><div class="col" style="flex:1;min-width:0;gap:2px"><b class="ell">${esc(r.name)}</b><span class="muted ell">${esc(r.set_name)} · ${esc(r.local_id)}${r.card_count ? '/' + r.card_count : ''}</span>
        ${has ? `<span class="rate good">La tienes${(has.qty || 1) > 1 ? ' ×' + has.qty : ''}</span>` : '<span class="rate high">No la tienes</span>'}</div>
        <div class="col" style="align-items:flex-end;gap:2px"><b>${p != null ? eur(p) : '—'}</b>${p != null ? `<span class="muted" style="font-size:12px">paga hasta ${eur(p * p2)}</span>` : ''}</div></a>`; }).join('') || '<p class="muted">No encuentro esa carta.</p>';
  };
  fq.oninput = draw; document.getElementById('fpct').onchange = e => { lsSet('feria_pct', e.target.value); draw(); };
  draw(); setTimeout(() => fq.focus(), 50);
}

/* ---------- lista de regalos (enlace para la familia) ---------- */
function giftLists() {
  const wish = [...new Set(Object.values(COL.alerts || {}).filter(a => !a.bulk).map(a => a.card).filter(id => id && !COL.cards[id]))];
  const orden = buyCandidates({ orden: true, sets: false }).sort((a, b) => a.rank - b.rank).filter(x => x.cardId).slice(0, 10).map(x => x.cardId);
  const sealed = [...new Set(Object.keys(COL.sealedAlerts || {}).concat(Object.keys(COL.chollosWatch || {})).map(Number))];
  return { c: [...new Set(wish.concat(orden))], s: sealed };
}
function giftView(o) {
  const items = [];
  const vm = variantsOf(o.c || []);
  if ((o.c || []).length) q(`SELECT c.card_id, COALESCE(CASE WHEN en9(c.card_id) THEN c.name_en END,c.name_es,c.name_en,c.name_ja,c.name_local) name, c.local_id, c.image_base, s.region, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${o.c.map(() => '?').join(',')})`, o.c)
    .forEach(c => { const v = (vm[c.card_id] || []).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0], p = v && vPrice(v); if (!p) return;
      items.push({ p, html: `<div class="thumb">${img(c.image_base, '', '', c.card_id)}</div><div class="col" style="flex:1;min-width:0;gap:2px"><b class="ell">${esc(c.name)}</b><span class="muted ell">Carta · ${esc(c.set_name)} · ${esc(c.local_id)}${c.region === 'asia' ? ' · japonesa' : ' · en español'}</span></div>`, u: cmLink(v, c), shop: 'Cardmarket' }); });
  const si = sealedPrices(o.s || []);
  (o.s || []).forEach(id => { const x = si[id]; if (!x) return; const b = sealedBestNow(x); const best = SHOPS && shopInfo(x).best;
    items.push({ p: b ? b.p : rPrice(x), html: `<div class="sthumb">${sealedPhotoTag(x, x.ib)}</div><div class="col" style="flex:1;min-width:0;gap:2px"><b class="ell">${esc(sealedEsName(x, x.set_name))}</b><span class="muted ell">Producto sellado en español</span></div>`, u: best ? best.u : cmSealedLink(x), shop: best ? best.s : 'Cardmarket' }); });
  const bands = [['Hasta 10 €', 0, 10], ['De 10 a 30 €', 10, 30], ['Más de 30 €', 30, 1e9]];
  return bands.map(([t, a, b]) => { const xs = items.filter(i => i.p != null && i.p > a && i.p <= b).sort((x, y) => x.p - y.p); if (!xs.length) return '';
    return `<h2>${t}</h2><div class="list">${xs.map(i => `<a class="item" target="_blank" rel="noopener" href="${esc(toSafari(i.u))}">${i.html}<div class="col" style="align-items:flex-end;gap:2px"><b>${eur(i.p)}</b><span class="muted" style="font-size:11px">${esc(i.shop)} ↗</span></div></a>`).join('')}</div>`; }).join('') || '<p class="muted">Esta lista está vacía.</p>';
}
async function viewGifts() {
  const L = giftLists(), name = lsGet('trade_name', '');
  if (!SHOPS) await loadShops();
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Lista de regalos</h1></div>
    <span class="muted">Un enlace para familia o pareja con ideas para regalarte, por precio y con la tienda más barata. Sale de tus deseos, las siguientes de Mi orden y el sellado que vigilas. Sin nada más de tu colección.</span>
    <label class="f">Tu nombre (opcional)<input id="gn" value="${esc(name)}" placeholder="Ej.: Pablo"></label>
    <div class="row" style="gap:8px"><button class="btn" id="gshare" style="flex:1">Compartir enlace</button><button class="btn sec" id="gcopy">Copiar</button></div>
    ${giftView(L)}</div>`;
  const link = async () => location.origin + location.pathname + '#/g/' + await packShare({ n: document.getElementById('gn').value.trim(), c: L.c, s: L.s });
  document.getElementById('gn').onchange = e => lsSet('trade_name', e.target.value.trim());
  document.getElementById('gcopy').onclick = async () => { try { await navigator.clipboard.writeText(await link()); toast('Enlace copiado'); } catch (e) { prompt('Copia el enlace:', await link()); } };
  document.getElementById('gshare').onclick = async () => { const u = await link(); if (navigator.share) { try { await navigator.share({ title: 'Ideas para regalarme (Pokémon)', url: u }); } catch (e) {} } else { try { await navigator.clipboard.writeText(u); toast('Enlace copiado'); } catch (e) { prompt('Copia el enlace:', u); } } };
}
async function viewGiftsShared(data) {
  let o = null; try { o = await unpackShare(data); } catch (e) {}
  if (!o) { $view.innerHTML = '<div class="stack"><h1>Lista de regalos</h1><p class="muted">El enlace no es válido o está incompleto.</p></div>'; return; }
  if (!SHOPS) await loadShops();
  $view.innerHTML = `<div class="stack"><h1>Ideas para regalar${o.n ? ' a ' + esc(o.n) : ''}</h1><span class="muted">Cartas y producto de Pokémon que le gustaría tener, con el precio de hoy y la tienda más barata. Toca para comprarlo.</span>
    ${giftView(o)}<span class="muted" style="font-size:12px">Las cartas sueltas se compran en Cardmarket (una web de compraventa entre particulares y tiendas). Fíjate en el idioma que pone.</span></div>`;
}

/* ---------- informe de valoración (para imprimir o guardar en PDF) ---------- */
function viewReport() {
  const ids = Object.keys(COL.cards), vm = variantsOf(ids), info = {};
  if (ids.length) q(`SELECT c.card_id, ${NAME} name, c.local_id, c.image_base, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name, s.region FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => info[r.card_id] = r);
  const rows = ids.filter(id => info[id]).map(id => { const v = ownedVariant(id, vm[id]), p = vPrice(v), qn = COL.cards[id].qty || 1; return { id, i: info[id], v, p, qn, tv: p != null ? cardValue(id, p) : 0 }; }).sort((a, b) => b.tv - a.tv);
  const sids = Object.keys(COL.sealed || {}).map(Number), si = sealedPrices(sids);
  const srows = sids.filter(id => si[id]).map(id => { const x = si[id], p = rPrice(x), qn = COL.sealed[id].qty || 1; return { x, p, qn, tv: (p || 0) * qn }; }).sort((a, b) => b.tv - a.tv);
  const totC = rows.reduce((t, r) => t + r.tv, 0), totS = srows.reduce((t, r) => t + r.tv, 0), nC = rows.reduce((t, r) => t + r.qn, 0);
  const fecha = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  $view.innerHTML = `<div class="stack report"><div class="row noprint"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Números y valor</h1></div><div class="noprint">${numTabs('#/informe')}</div><button class="btn noprint" id="rprint">Guardar en PDF</button>
    <div class="rhead"><h1>Colección de cartas Pokémon${lsGet('trade_name', '') ? ' de ' + esc(lsGet('trade_name', '')) : ''}</h1><span>Valoración a ${esc(fecha)} · precios de mercado de Cardmarket (tendencia) del ${esc(PRICE_DATE || '')}</span></div>
    <div class="kpis"><div><span class="muted">Valor total</span><b>${eur(totC + totS)}</b></div><div><span class="muted">Cartas (${nC})</span><b>${eur(totC)}</b></div><div><span class="muted">Producto sellado (${srows.reduce((t, r) => t + r.qn, 0)})</span><b>${eur(totS)}</b></div></div>
    <h2>Las más valiosas</h2><div class="rtop">${rows.slice(0, 12).map(r => `<div><div class="img">${img(r.i.image_base, '', '', r.id)}</div><b>${esc(r.i.name)}</b><span>${esc(r.i.set_name)} · ${esc(r.i.local_id)}</span><b>${eur(r.tv)}</b></div>`).join('')}</div>
    <h2>Todas las cartas</h2><table class="rtab"><thead><tr><th>Carta</th><th>Set</th><th>Nº</th><th>Versión</th><th>Uds.</th><th>Valor</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.i.name)}</td><td>${esc(r.i.set_name)}</td><td>${esc(r.i.local_id)}</td><td>${esc(r.v ? vLabel(r.v) : '')}</td><td>${r.qn}</td><td>${r.p != null ? eur(r.tv) : '—'}</td></tr>`).join('')}</tbody></table>
    ${srows.length ? `<h2>Producto sellado</h2><table class="rtab"><thead><tr><th>Producto</th><th>Uds.</th><th>Valor</th></tr></thead><tbody>${srows.map(r => `<tr><td>${esc(sealedEsName(r.x, r.x.set_name))}</td><td>${r.qn}</td><td>${r.p != null ? eur(r.tv) : '—'}</td></tr>`).join('')}</tbody></table>` : ''}
    <span class="muted" style="font-size:12px">Valores orientativos según el precio de tendencia de Cardmarket; el precio real de venta depende del estado de cada carta.</span></div>`;
  document.getElementById('rprint').onclick = () => window.print();
}

/* ---------- rentabilidad ---------- */
function viewProfit() {
  const P = COL.purchases || [], spent = P.reduce((t, p) => t + (p.price || 0), 0);
  const byType = {}; P.forEach(p => { const k = p.type === 'sealed' ? 'sealed' : 'cards'; byType[k] = (byType[k] || 0) + (p.price || 0); });
  const ids = Object.keys(COL.cards), vm = variantsOf(ids);
  const kom = new Set(); Object.values(window.ORDEN || {}).forEach(o => (o.cartas || []).forEach(e => e.id && kom.add(e.id)));
  let vCards = 0, vKom = 0;
  ids.forEach(id => { const p = ownPrice(id, vm[id]); if (p == null) return; const v = cardValue(id, p); if (kom.has(id)) vKom += v; else vCards += v; });
  const xids = Object.keys(COL.extra || {}).map(Number);
  { const xp = {}; if (xids.length) q(`SELECT cm_product_id, trend, avg30, low FROM prices WHERE cm_product_id IN (${xids.map(() => '?').join(',')})`, xids).forEach(r => xp[r.cm_product_id] = rPrice(r));
    xids.forEach(x => { const p = xp[x] ?? manualOf('x:' + x); if (p != null) vKom += p * (COL.extra[x].qty || 1); }); }
  const sids = Object.keys(COL.sealed || {}).map(Number), si = sealedPrices(sids);
  let vSealed = 0; sids.forEach(id => { const p = si[id] && rPrice(si[id]); if (p != null) vSealed += p * (COL.sealed[id].qty || 1); });
  const value = vCards + vKom + vSealed, gain = value - spent;
  // gasto acumulado por día
  const byDay = {}; P.forEach(p => { if (p.date && p.price) byDay[p.date] = (byDay[p.date] || 0) + p.price; });
  let acc = 0; const pts = Object.keys(byDay).sort().map(d => [+d.replace(/-/g, ''), (acc += byDay[d])]);
  if (pts.length) pts.push([+todayISO().replace(/-/g, ''), acc]);
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Números y valor</h1></div>${numTabs('#/rentabilidad')}
    <div class="herocard"><div class="col"><span class="hk">${gain >= 0 ? 'Ganas' : 'Pierdes'} sobre lo que has metido</span><div class="big ${gain >= 0 ? 'up' : 'down'}">${gain >= 0 ? '+' : '−'}${eur(Math.abs(gain))}</div>
      <span class="muted">Has metido ${eur(spent)} · hoy vale ${eur(value)}${spent ? ` · ${gain >= 0 ? '+' : '−'}${Math.round(Math.abs(gain) / spent * 100)} %` : ''}</span></div></div>
    <div class="kpis"><div><span class="muted">Cartas</span><b>${eur(vCards)}</b></div><div><span class="muted">Komiya y japonesas</span><b>${eur(vKom)}</b></div><div><span class="muted">Sellado</span><b>${eur(vSealed)}</b></div><div><span class="muted">Metido en sellado</span><b>${eur(byType.sealed || 0)}</b></div></div>
    ${pts.length >= 2 ? `<div class="col" style="gap:8px"><h2>Lo que has ido metiendo</h2>${chartSvg(pts, 700, 150)}<span class="muted" style="font-size:12px">Gasto acumulado según tus gastos apuntados. Hoy tu colección vale ${eur(value)}.</span></div>` : ''}
    <span class="muted" style="font-size:12px">"Has metido" es la suma de lo que tienes apuntado en Gastos. Si añadiste cartas sin apuntar lo que pagaste, la ganancia sale más alta de lo real.</span>
    <a class="pill" href="#/expenses" style="align-self:flex-start">Ver y apuntar gastos</a></div>`;
}

/* ---------- metas del año ---------- */
function komiyaOwnedCount() {
  const o = (window.ORDEN || {})['tomokazu komiya']; if (!o) return 0;
  return o.cartas.filter(e => ordenOwned('Tomokazu Komiya', e)).length;
}
function setProgress(setId) {
  let cards = q(`SELECT c.card_id, c.set_id, c.local_id, (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))) no_es FROM cards c JOIN sets s USING(set_id) WHERE c.set_id=?`, [setId]).filter(c => !hiddenCard(c));
  if (!isMasterSet(setId)) { const b = cards.filter(c => isBaseCard(c)); if (b.length) cards = b; }   // en Base basta con la numeración
  const vm = variantsOf(cards.map(c => c.card_id)); let have = 0, miss = 0;
  cards.forEach(c => { if (COL.cards[c.card_id]) have++; else { const p = (vm[c.card_id] || []).map(vPrice).filter(x => x != null).sort((a, b) => a - b)[0]; miss += p || 0; } });
  return { have, total: cards.length, miss };
}
function goalStatus(g) {
  const now = new Date(), end = new Date(g.year, 11, 31), start = new Date(g.year, 0, 1);
  const monthsLeft = Math.max(0, (end.getFullYear() - now.getFullYear()) * 12 + end.getMonth() - now.getMonth() + 1);
  const bud = parseFloat(lsGet('buy_budget', '50')) || 0;
  if (g.type === 'set') {
    const p = setProgress(g.set), s = q('SELECT COALESCE(name_es,name_en) n FROM sets WHERE set_id=?', [g.set])[0] || {};
    const done = p.have >= p.total, need = monthsLeft ? p.miss / monthsLeft : p.miss;
    return { title: `Acabar ${s.n || g.set} en ${g.year}`, pct: p.total ? p.have / p.total : 0, line: `${p.have} de ${p.total} · te faltan ${eur(p.miss)}`,
      ok: done || need <= bud, msg: done ? '¡Conseguido!' : need <= bud ? `Vas bien: necesitas ${eur(need)}/mes y tu presupuesto es ${eur(bud)}` : `No llegas con ${eur(bud)}/mes: necesitarías ${eur(need)}/mes` };
  }
  const got = komiyaOwnedCount() - (g.base || 0), frac = Math.min(1, Math.max(0, (now - start) / (end - start))), exp = g.target * frac;
  return { title: `${g.target} Komiya nuevas en ${g.year}`, pct: Math.min(1, got / g.target), line: `${got} de ${g.target}`, ok: got >= exp - 0.5,
    msg: got >= g.target ? '¡Conseguido!' : got >= exp - 0.5 ? `Vas al día (a estas alturas tocaban ${Math.floor(exp)})` : `Vas por detrás: a estas alturas tocaban ${Math.ceil(exp)}` };
}
function viewGoals() {
  const G = COL.goals || [], y = new Date().getFullYear();
  const mySets = q(`SELECT set_id, COALESCE(name_es,name_en) || CASE lang WHEN 'en' THEN ' (inglés)' ELSE '' END n FROM sets WHERE lang IN ('es','en') AND set_id IN (${[...new Set(Object.values(COL.cards).map(x => x.set))].map(s => `'${String(s).replace(/'/g, "''")}'`).join(',') || "''"}) ORDER BY release_date DESC`);
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Metas</h1></div>
    ${G.length ? G.map((g, i) => { const s = goalStatus(g); return `<div class="card col" style="gap:8px"><div class="between"><b>${esc(s.title)}</b><button class="pill" data-gdel="${i}" style="font-size:12px">Quitar</button></div>
      <div class="bar"><div style="width:${Math.round(s.pct * 100)}%"></div></div><span class="muted">${esc(s.line)}</span><span class="${s.ok ? 'up' : 'down'}" style="font-weight:600">${esc(s.msg)}</span></div>`; }).join('')
      : '<div class="card muted">Aún no tienes metas. Ponte una abajo y te digo cada mes cómo vas.</div>'}
    <div class="card col" style="gap:10px"><b>Nueva meta</b>
      <div class="seg" id="gtype"><button class="on" data-gt="set">Acabar un set</button><button data-gt="kom">Komiya del año</button></div>
      <div id="gset" class="row" style="gap:8px;flex-wrap:wrap"><select id="gs" style="flex:1">${mySets.map(s => `<option value="${esc(s.set_id)}">${esc(s.n)}</option>`).join('')}</select><select id="gy">${[y, y + 1, y + 2].map(v => `<option>${v}</option>`).join('')}</select></div>
      <div id="gkom" class="row" style="gap:8px;align-items:center" hidden><input id="gk" type="number" min="1" value="10" style="width:80px"><span>cartas nuevas de Komiya en</span><select id="gky">${[y, y + 1].map(v => `<option>${v}</option>`).join('')}</select></div>
      <button class="btn" id="gadd">Añadir meta</button></div>
    <span class="muted" style="font-size:12px">El día 1 de cada mes te llega un aviso con cómo vas (lo puedes apagar en Ajustes). Para los sets uso tu presupuesto de la pestaña Presupuesto.</span></div>`;
  let gt = 'set';
  $view.querySelectorAll('[data-gt]').forEach(b => b.onclick = () => { gt = b.dataset.gt; $view.querySelectorAll('[data-gt]').forEach(x => x.classList.toggle('on', x === b)); document.getElementById('gset').hidden = gt !== 'set'; document.getElementById('gkom').hidden = gt !== 'kom'; });
  document.getElementById('gadd').onclick = () => {
    COL.goals ||= [];
    if (gt === 'set') { const s = document.getElementById('gs').value; if (!s) return toast('Empieza antes algún set en español'); COL.goals.push({ type: 'set', set: s, year: +document.getElementById('gy').value }); }
    else COL.goals.push({ type: 'kom', target: Math.max(1, +document.getElementById('gk').value || 10), year: +document.getElementById('gky').value, base: komiyaOwnedCount() });
    saveCol(); toast('Meta añadida'); viewGoals(); };
  $view.querySelectorAll('[data-gdel]').forEach(b => b.onclick = () => { COL.goals.splice(+b.dataset.gdel, 1); saveCol(); viewGoals(); });
}

/* ---------- momento de vender ---------- */
function sellNowRows() {
  const ids = Object.keys(COL.cards); if (!ids.length) return [];
  const vm = variantsOf(ids), info = {};
  q(`SELECT c.card_id, ${NAME} name, c.local_id, c.image_base, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => info[r.card_id] = r);
  const cms = []; const own = {};
  ids.forEach(id => { const v = ownedVariant(id, vm[id]); if (v && v.cm_product_id) { own[id] = v; cms.push(v.cm_product_id); } });
  const P = {}; if (cms.length) q(`SELECT cm_product_id, trend, avg30, trend_holo, avg30_holo FROM prices WHERE cm_product_id IN (${[...new Set(cms)].map(() => '?').join(',')})`, [...new Set(cms)]).forEach(r => P[r.cm_product_id] = r);
  const out = [];
  ids.forEach(id => { const v = own[id], i = info[id]; if (!v || !i) return; const p = vPrice(v); if (p == null || p < 2) return;
    const r = P[v.cm_product_id] || {}, rev = isRevHolo(v), a30 = rev ? r.avg30_holo : r.avg30, tr = rev ? r.trend_holo : r.trend;
    const cps = copiesOf(id), qn = cps.length, buys = cps.map(x => x.buy).filter(x => x != null), buy = buys.length ? buys.reduce((t, x) => t + x, 0) / buys.length : null;
    const why = [];
    if (qn > 1) why.push(['dup', `Repetida (×${qn})`]);
    if (a30 && tr && tr >= a30 * 1.2) why.push(['up', `+${Math.round((tr / a30 - 1) * 100)} % sobre su media del mes`]);
    if (buy && p >= buy * 2) why.push(['x', `Vale ${(p / buy).toLocaleString('es-ES', { maximumFractionDigits: 1 })} veces lo que pagaste`]);
    if (why.length) out.push({ id, i, v, p, qn, why, score: p * why.length * (why.some(w => w[0] === 'dup') ? 1.5 : 1) }); });
  return out.sort((a, b) => b.score - a.score);
}
function viewSellNow() {
  const R = sellNowRows();
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Momento de vender</h1></div>
    <span class="muted">Cartas tuyas de 2 € o más que conviene mirar: repetidas, las que han subido mucho este mes y las que valen el doble o más de lo que pagaste.</span>
    ${R.length ? `<div class="list">${R.map(r => { const inSell = !!(COL.sell || {})[r.id]; return `<div class="item"><a href="#/card/${encodeURIComponent(r.id)}" style="display:flex;gap:12px;align-items:center;flex:1;min-width:0;color:var(--tx)"><div class="thumb">${img(r.i.image_base, '', '', r.id)}</div>
      <div class="col" style="flex:1;min-width:0;gap:3px"><b class="ell">${esc(r.i.name)}</b><span class="muted ell">${esc(r.i.set_name)} · ${esc(r.i.local_id)}</span>${r.why.map(w => `<span class="rate ${w[0] === 'dup' ? 'mid' : 'good'}">${esc(w[1])}</span>`).join('')}</div><b>${eur(r.p)}</b></a>
      <button class="pill ${inSell ? 'on' : ''}" data-sn="${esc(r.id)}" ${inSell ? 'disabled' : ''}>${inSell ? 'En venta' : 'Vender'}</button></div>`; }).join('')}</div>
      <a class="btn sec" href="#/sell" style="text-align:center">Ir a tu lista de venta (exportar a Cardmarket)</a>`
      : '<div class="card muted">Ahora mismo no hay nada que destaque para vender.</div>'}</div>`;
  $view.querySelectorAll('[data-sn]').forEach(b => b.onclick = () => { const r = R.find(x => x.id === b.dataset.sn); if (!r) return;
    const c0 = copiesOf(r.id)[0] || {}; COL.sell ||= {};
    COL.sell[r.id] = { price: Math.round(r.p * 100) / 100, cond: c0.cond || 'NM', lang: c0.lang || (isEn(r.id) ? 'EN' : 'ES'), qty: r.qn > 1 ? r.qn - 1 : 1, cm: r.v.cm_product_id, variant: r.v.variant };
    saveCol(); toast('Añadida a tu lista de venta'); viewSellNow(); });
}

/* ---------- fotos de tus copias (se guardan en este dispositivo) ---------- */
async function photoSmall(file, max = 1400) {
  const bmp = await createImageBitmap(file), k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height); return cv.toDataURL('image/jpeg', 0.82);
}
async function fillCopyThumbs(root) {
  for (const el of root.querySelectorAll('[data-cpt]')) { const pid = el.dataset.cpt; if (!pid) continue;
    const ph = []; for (const n of [0, 1]) { const d = await idbGet('cp:' + pid + ':' + n); if (d) ph.push([n, d]); }
    el.innerHTML = ph.map(([n, d]) => `<button class="cpth" data-cpv="${pid}:${n}" aria-label="Ver foto ${n ? 'de detrás' : 'de delante'}"><img alt="" src="${d}"></button>`).join(''); }
  root.querySelectorAll('[data-cpv]').forEach(b => b.onclick = async () => { const [pid, n] = b.dataset.cpv.split(':'), d = await idbGet('cp:' + pid + ':' + n);
    const ov = document.createElement('div'); ov.className = 'phview'; ov.innerHTML = `<img alt="Foto de tu copia" src="${d}"><div class="row" style="gap:10px"><button class="btn sec" id="phx">Cerrar</button><button class="btn warn" id="phdel">Borrar foto</button></div>`;
    document.body.append(ov); ov.querySelector('#phx').onclick = () => ov.remove();
    ov.querySelector('#phdel').onclick = async () => { await idbDel('cp:' + pid + ':' + n); ov.remove(); fillCopyThumbs(root); }; });
}

/* ---------- centrado: ¿merece la pena gradearla? ---------- */
function viewCentering(cardId) {
  const c = cardId ? q(`SELECT c.card_id, ${NAME} name FROM cards c WHERE card_id=?`, [cardId])[0] : null;
  const v = c ? ownedVariant(cardId, variantsOf([cardId])[cardId]) || (variantsOf([cardId])[cardId] || [])[0] : null, p = v ? vPrice(v) : null;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="javascript:history.back()" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Centrado</h1></div>
    ${c ? `<b>${esc(c.name)}${p != null ? ' · ' + eur(p) : ''}</b>` : ''}
    <span class="muted">Haz una foto de frente, con la carta recta y entera. Luego arrastra las líneas: las rojas al borde de la carta y las verdes al marco del dibujo.</span>
    <label class="btn" style="display:flex;align-items:center;justify-content:center;gap:8px">${ico('camera', 18)} Hacer o elegir foto<input type="file" accept="image/*" capture="environment" id="cfile" hidden></label>
    <div id="cwrap" class="cwrap" hidden><canvas id="ccv"></canvas></div>
    <div id="cres"></div>
    <div class="row" style="gap:8px;align-items:center"><span class="muted">Gradear te cuesta unos</span><input id="cfee" type="number" min="0" step="1" value="${lsGet('grade_fee', '30')}" style="width:80px"><span class="muted">€ (con envío)</span></div></div>`;
  const cv = document.getElementById('ccv'), ctx = cv.getContext('2d'); let im = null, L = null;
  const fee = () => parseFloat(document.getElementById('cfee').value) || 30;
  const draw = () => { if (!im) return; ctx.drawImage(im, 0, 0, cv.width, cv.height);
    const line = (x1, y1, x2, y2, col) => { ctx.strokeStyle = col; ctx.lineWidth = Math.max(2, cv.width / 250); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
    [['ol', '#F04438'], ['or', '#F04438'], ['il', '#12B76A'], ['ir', '#12B76A']].forEach(([k, col]) => line(L[k], 0, L[k], cv.height, col));
    [['ot', '#F04438'], ['ob', '#F04438'], ['it', '#12B76A'], ['ib', '#12B76A']].forEach(([k, col]) => line(0, L[k], cv.width, L[k], col));
    const l = L.il - L.ol, r = L.or - L.ir, t = L.it - L.ot, b = L.ob - L.ib;
    if (l <= 0 || r <= 0 || t <= 0 || b <= 0) { document.getElementById('cres').innerHTML = '<span class="muted">Coloca las verdes dentro de las rojas.</span>'; return; }
    const lr = Math.round(l / (l + r) * 100), tb = Math.round(t / (t + b) * 100), worst = Math.max(lr, 100 - lr, tb, 100 - tb);
    const g = worst <= 55 ? ['good', 'Centrado de 10', 'Por centrado podría sacar un 10 en PSA (máx. 55/45 delante).'] : worst <= 60 ? ['mid', 'Centrado de 9', 'Por centrado, lo más alto sería un 9 (máx. 60/40).'] : worst <= 65 ? ['mid', 'Centrado de 8', 'Por centrado, como mucho un 8 (máx. 65/35).'] : ['high', 'Descentrada', 'Por centrado se quedaría en 7 o menos.'];
    const val = p || 0, worth = g[0] === 'good' && val >= fee() * 3;
    document.getElementById('cres').innerHTML = `<div class="kpis"><div><span class="muted">Izquierda / derecha</span><b>${lr}/${100 - lr}</b></div><div><span class="muted">Arriba / abajo</span><b>${tb}/${100 - tb}</b></div></div>
      <div class="verdict ${g[0]}"><b>${g[1]}</b><span>${g[2]}</span></div>
      ${p != null ? `<div class="verdict ${worth ? 'good' : 'mid'}" style="margin-top:8px"><b>${worth ? 'Puede compensar gradearla' : 'Probablemente no compensa'}</b><span>${worth ? `Vale ${eur(val)}, más de 3 veces lo que cuesta gradear. Mira bien esquinas, bordes y superficie: el centrado es solo una parte.` : g[0] !== 'good' ? 'Sin centrado de 10, la nota baja y el precio también.' : `Vale ${eur(val)}: gradear (${eur(fee())}) se come gran parte de lo que podría subir.`}</span></div>` : ''}
      <span class="muted" style="font-size:12px">Orientativo. Mide también la parte de atrás (PSA admite hasta 75/25 detrás para un 10).</span>`; };
  document.getElementById('cfee').onchange = e => { lsSet('grade_fee', e.target.value); draw(); };
  document.getElementById('cfile').onchange = async e => { const f = e.target.files[0]; if (!f) return; const bmp = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k); im = bmp;
    const W = cv.width, H = cv.height; L = { ol: W * .05, or: W * .95, ot: H * .04, ob: H * .96, il: W * .1, ir: W * .9, it: H * .08, ib: H * .92 };
    document.getElementById('cwrap').hidden = false; draw(); };
  let drag = null;
  const pos = ev => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) * cv.width / r.width, (ev.clientY - r.top) * cv.height / r.height]; };
  cv.onpointerdown = ev => { if (!L) return; const [x, y] = pos(ev), tol = cv.width / 18;
    const cand = [['ol', Math.abs(x - L.ol)], ['or', Math.abs(x - L.or)], ['il', Math.abs(x - L.il)], ['ir', Math.abs(x - L.ir)], ['ot', Math.abs(y - L.ot)], ['ob', Math.abs(y - L.ob)], ['it', Math.abs(y - L.it)], ['ib', Math.abs(y - L.ib)]].sort((a, b) => a[1] - b[1])[0];
    if (cand[1] < tol) { drag = cand[0]; cv.setPointerCapture(ev.pointerId); ev.preventDefault(); } };
  cv.onpointermove = ev => { if (!drag) return; const [x, y] = pos(ev); L[drag] = /[lr]$/.test(drag) ? x : y; draw(); };
  cv.onpointerup = () => { drag = null; };
}

/* ---------- widget en la pantalla de inicio (Scriptable) ---------- */
const WIDGET_JS = url => `// 9Bolsillos · widget para Scriptable (se actualiza solo cada día)
const URL_DATOS = "${url}";
const d = await (new Request(URL_DATOS)).loadJSON();
const w = new ListWidget();
w.backgroundColor = new Color("#0E1116"); w.setPadding(14, 14, 12, 14);
w.url = "${location.origin + location.pathname}";
const t = w.addText("9Bolsillos"); t.font = Font.semiboldSystemFont(12); t.textColor = new Color("#9AA3AE");
w.addSpacer(4);
const v = w.addText(d.valor_txt); v.font = Font.boldRoundedSystemFont(26); v.textColor = Color.white(); v.minimumScaleFactor = 0.6;
const c = w.addText((d.cambio >= 0 ? "▲ +" : "▼ ") + d.cambio_txt + " hoy"); c.font = Font.semiboldSystemFont(12);
c.textColor = new Color(d.cambio >= 0 ? "#3DDC97" : "#F2A65A");
if (d.serie && d.serie.length > 1 && config.widgetFamily !== "small") {
  w.addSpacer(6);
  const W = 300, H = 50, dc = new DrawContext(); dc.size = new Size(W, H); dc.opaque = false; dc.respectScreenScale = true;
  const mn = Math.min(...d.serie), mx = Math.max(...d.serie), p = new Path();
  d.serie.forEach((y, i) => { const pt = new Point(i * W / (d.serie.length - 1), H - 4 - (mx > mn ? (y - mn) / (mx - mn) : .5) * (H - 8)); i ? p.addLine(pt) : p.move(pt); });
  dc.addPath(p); dc.setStrokeColor(new Color("#3DDC97")); dc.setLineWidth(3); dc.strokePath();
  w.addImage(dc.getImage()).imageSize = new Size(W, H);
}
w.addSpacer();
const f = w.addText(d.fecha_txt); f.font = Font.systemFont(10); f.textColor = new Color("#6B7280");
Script.setWidget(w); Script.complete();`;
function viewWidget() {
  if (!COL.widgetToken) { COL.widgetToken = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); saveCol(); }
  const url = location.origin + location.pathname.replace(/index\.html$/, '') + 'w/' + COL.widgetToken + '.json';
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/settings" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Widget</h1></div>
    <span class="muted">Un widget en la pantalla de inicio con el valor de tu colección, lo que ha cambiado hoy y la gráfica del último mes. Se actualiza solo cada mañana.</span>
    <div class="card col" style="gap:10px"><b>Cómo ponerlo (una sola vez)</b>
      <ol class="steps"><li>Instala <b>Scriptable</b> desde la App Store (es gratis).</li><li>Toca <b>Copiar el código</b> aquí abajo.</li><li>En Scriptable, toca <b>＋</b>, pega el código y ponle de nombre «9Bolsillos».</li>
      <li>En la pantalla de inicio, mantén pulsado, toca <b>＋</b> → Scriptable → elige el tamaño → <b>Añadir</b>.</li><li>Mantén pulsado el widget → Editar widget → Script: <b>9Bolsillos</b>.</li></ol>
      <button class="btn" id="wcopy">Copiar el código</button></div>
    <span class="muted">Tus datos del widget están en una dirección secreta que solo conoce tu app: solo el valor total y la gráfica, nada de tus cartas. Los primeros datos aparecen tras la próxima actualización diaria.</span>
    <button class="pill" id="wnew" style="align-self:flex-start">Cambiar la dirección secreta</button></div>`;
  document.getElementById('wcopy').onclick = async () => { const code = WIDGET_JS(url); try { await navigator.clipboard.writeText(code); toast('Código copiado'); } catch (e) { prompt('Copia el código:', code); } };
  document.getElementById('wnew').onclick = () => { if (!confirm('El widget que tengas puesto dejará de funcionar hasta que pegues el código nuevo. ¿Seguir?')) return; delete COL.widgetToken; saveCol(); viewWidget(); };
}

/* ---------- colores de cada set (sacados de su logo) ---------- */
const SETCOL_KEY = id => 'setcol_' + id;
const setColCached = id => { try { const v = JSON.parse(localStorage.getItem(SETCOL_KEY(id)) || 'null'); return v && v.length === 2 ? v : null; } catch (e) { return null; } };
function logoColors(src) {
  return new Promise(res => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => { try {
      const W = 64, H = Math.max(8, Math.round(64 * im.naturalHeight / (im.naturalWidth || 1))), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0, W, H);
      const d = cx.getImageData(0, 0, W, H).data, bins = {};
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3]; if (a < 200) continue;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 510, s = mx === mn ? 0 : (mx - mn) / (255 - Math.abs(mx + mn - 255));
        if (s < 0.35 || l < 0.15 || l > 0.85) continue;   // fuera blancos, negros y grises
        let h = 0; if (mx !== mn) { h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4; h = (h * 60 + 360) % 360; }
        const k = Math.round(h / 24) % 15, o = bins[k] ||= { w: 0, r: 0, g: 0, b: 0 };
        o.w += s; o.r += r * s; o.g += g * s; o.b += b * s;
      }
      const top = Object.entries(bins).sort((a, b) => b[1].w - a[1].w).map(([k, o]) => [Math.round(o.r / o.w), Math.round(o.g / o.w), Math.round(o.b / o.w), +k]);
      if (!top.length) return res(null);
      const c2 = top.find(t => Math.min(Math.abs(t[3] - top[0][3]), 15 - Math.abs(t[3] - top[0][3])) >= 3) || top[0];
      res([top[0].slice(0, 3), c2.slice(0, 3)]);
    } catch (e) { res(null); } };
    im.onerror = () => res(null); im.src = src;
  });
}
function applySetColors(el, cols) {
  if (!el || !cols) return;
  const [a, b] = cols, rgb = c => c.join(',');
  el.style.setProperty('--sc1', rgb(a)); el.style.setProperty('--sc2', rgb(b)); el.classList.add('setcol');
}
// Pinta la cabecera del set con los colores de su logo (se guardan para no recalcular)
function paintSet(setId) {
  const hero = $view.querySelector('.sethero'), page = $view.querySelector('.stack');
  const put = c => { applySetColors(hero, c); applySetColors(page, c); };
  const cached = setColCached(setId); if (cached) { put(cached); return; }
  const lg = hero && hero.querySelector('img.biglogo'); if (!lg) return;
  const go = () => { const src = lg.currentSrc || lg.src; if (!src || lg.style.display === 'none') return;
    logoColors(src).then(c => { if (!c) return; try { localStorage.setItem(SETCOL_KEY(setId), JSON.stringify(c)); } catch (e) {} if ($view.contains(hero)) put(c); }); };
  if (lg.complete && lg.naturalWidth) go(); else lg.addEventListener('load', go, { once: true });
}

/* ---------- lo que cuesta completar el set, día a día ---------- */
// Suma, para cada día del historial, el precio de las cartas de tu objetivo (base: la versión normal más barata hoy; máster: cada versión)
function setCostHistory(setId) {
  if (!HAS_HISTORY) return [];
  const cc = setCount(setId), master = isMasterSet(setId);
  const cards = q(`SELECT c.card_id, c.set_id, c.local_id, (c.name_es IS NULL AND s.lang='es' AND s.release_date >= '2019' AND (s.name_es IS NULL OR EXISTS (SELECT 1 FROM cards z WHERE z.set_id = s.set_id AND z.name_es IS NOT NULL))) no_es FROM cards c JOIN sets s USING(set_id) WHERE c.set_id = ?`, [setId])
    .filter(c => !hiddenCard(c) && (master || inGoal(c, cc)));
  const vm = variantsOf(cards.map(c => c.card_id)), items = [];
  cards.forEach(c => { const vs = vm[c.card_id] || [];
    if (master) uniqVariants(vs).filter(v => v && !v.stamp && !hiddenVariant(c, v)).forEach(v => items.push([v.cm_product_id, isRevHolo(v)]));
    else { const v = bestBaseV(vs); if (v) items.push([v.cm_product_id, isRevHolo(v)]); } });
  if (!items.length) return [];
  const rows = historyFor([...new Set(items.map(x => x[0]))]), by = {};
  rows.forEach(r => { (by[r.cm_product_id] ||= {})[r.day] = [r.trend_c, r.trend_holo_c]; });
  const days = [...new Set(rows.map(r => r.day))].sort((a, b) => a - b), last = {}, pts = [];
  const withH = items.filter(([cm]) => by[cm]).length; if (!withH) return [];
  for (const d of days) {
    let tot = 0, known = 0;
    items.forEach(([cm, rev], i) => { const h = (by[cm] || {})[d]; if (h) { const v = rev && h[1] != null ? h[1] : h[0]; if (v != null) last[i] = v; } if (last[i] != null) { tot += last[i]; known++; } });
    if (known >= withH * 0.8) pts.push([d, tot / 100]);   // hasta que no hay precio de casi todas, la suma engaña
  }
  return pts;
}
function setCostCard(setId) {
  const pts = setCostHistory(setId);
  if (pts.length < 2) return '';
  const now = pts[pts.length - 1][1], lo = pts.reduce((m, p) => p[1] < m[1] ? p : m, pts[0]);
  const ago = n => { const t = pts[pts.length - 1][0]; const dt = new Date(String(t).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')); dt.setDate(dt.getDate() - n);
    const k = +dt.toISOString().slice(0, 10).replace(/-/g, ''); return pts.filter(p => p[0] <= k).slice(-1)[0] || null; };
  const m1 = ago(30), d = m1 ? (now - m1[1]) / m1[1] * 100 : null;
  return `<div class="card col" style="gap:8px"><div class="between"><b>Lo que cuesta el set entero</b><b style="font-size:20px">${eur(now)}</b></div>
    ${chartSvg(pts, 700, 130)}
    <span class="muted" style="font-size:13px">${d != null ? `<b class="${d <= 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${pct(d)}</b> en un mes · ` : ''}mínimo ${eur(lo[1])} el ${dayToStr(lo[0])}${now <= lo[1] * 1.03 ? ' · <b class="up">ahora está en mínimos</b>' : ''}</span>
    <span class="muted" style="font-size:12.5px">Suma de ${isMasterSet(setId) ? 'todas las versiones' : 'tu objetivo (numeración + tus ★), versión normal'} a precio de cada día en Cardmarket.</span></div>`;
}
/* ---------- galería de raras elegidas (★) y etiquetas para los álbumes ---------- */
// Objetivo de un set en modo base: cuántas cartas hay y cuántas tienes (numeración + raras elegidas)
function goalProgress(setId) {
  const s = q(`SELECT set_id, card_count, release_date, ${ABBR()} abbr, COALESCE(name_es,name_en,name_ja,name_local) name,
    (SELECT image_base FROM cards c WHERE c.set_id = s.set_id LIMIT 1) ib FROM sets s WHERE set_id = ?`, [setId])[0];
  if (!s) return null;
  const cards = q(`SELECT c.card_id, c.set_id, c.local_id, (c.name_es IS NULL AND st.lang='es' AND st.release_date >= '2019') no_es FROM cards c JOIN sets st USING(set_id) WHERE c.set_id = ?`, [setId]).filter(c => !hiddenCard(c));
  const cc = s.card_count || 0, base = cards.filter(c => isBaseCard(c, cc)), extra = cards.filter(c => !isBaseCard(c, cc) && inGoal(c, cc));
  const has = c => !!COL.cards[c.card_id];
  const nums = base.map(c => parseInt(c.local_id, 10)).filter(n => !isNaN(n));
  return Object.assign(s, { nb: base.length, bh: base.filter(has).length, xg: extra.length, xh: extra.filter(has).length,
    n: base.length + extra.length, lo: nums.length ? Math.min(...nums) : null, hi: cc || (nums.length ? Math.max(...nums) : null) });
}
const pad3 = n => String(n).padStart(3, '0');

let PK_F = 'all';
function viewPicks() {
  const ids = [...new Set(Object.keys(COL.picks || {}).concat(Object.keys(COL.cards), [...wantIds()]))];
  let rows = [];
  for (let i = 0; i < ids.length; i += 400) { const ch = ids.slice(i, i + 400);
    rows = rows.concat(q(`SELECT c.card_id, c.set_id, c.local_id, c.rarity, c.image_base, ${NAME} name, s.card_count, s.lang, ${ABBR()} abbr,
      COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ch.map(() => '?').join(',')})`, ch)); }
  rows = rows.filter(c => (c.lang === 'es' || c.lang === 'en') && !isBaseCard(c, c.card_count || 0) && (isPick(c.card_id) || COL.cards[c.card_id]));
  const vm = variantsOf(rows.map(c => c.card_id));
  rows.forEach(c => { c.has = !!COL.cards[c.card_id]; c.p = (c.has ? ownPrice(c.card_id, vm[c.card_id]) : cheapest(baseVs(vm[c.card_id]), c.card_id)) || 0; });
  rows.sort((a, b) => b.p - a.p);
  const have = rows.filter(c => c.has), miss = rows.filter(c => !c.has);
  const sum = l => l.reduce((t, c) => t + c.p, 0);
  const list = PK_F === 'have' ? have : PK_F === 'miss' ? miss : rows;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Mis raras ★</h1></div>
    <div class="card col" style="gap:8px">
      <div class="between"><b>Tienes ${have.length} de ${rows.length}</b><b class="up" style="font-size:22px">${rows.length ? Math.round(have.length / rows.length * 100) : 0} %</b></div>
      <div class="bar"><div style="width:${rows.length ? have.length / rows.length * 100 : 0}%"></div></div>
      <div class="between muted" style="flex-wrap:wrap"><span>Valen <b style="color:var(--tx)">${eur(sum(have))}</b></span><span>Te faltan por <b style="color:var(--tx)">${eur(sum(miss))}</b></span></div>
      <span class="muted" style="font-size:13px">Las cartas de fuera de la numeración que has marcado con ★ en tus sets, las que tienes en tu lista de deseos (♥) y las que ya tienes. Ordenadas de más cara a más barata.</span></div>
    <div class="toolbar"><div class="tbrow">${seg('pkf', [['all', 'Todas'], ['have', 'Tengo'], ['miss', 'Faltan']], PK_F)}</div></div>
    ${list.length ? `<div class="grid">${list.map(c => `<div class="tile ${c.has ? 'has' : 'miss'}" data-open="${esc(c.card_id)}">
      <div class="img"><span class="fbn" ${c.image_base || CUSTOM_IMG[c.card_id] || fbImg(c.card_id) ? 'style="display:none"' : ''}>${esc(c.name)}</span>${cardImg(c, 'low', '', '')}
        ${c.has ? '<span class="own" style="pointer-events:none">✓</span>' : !(COL.picks || {})[c.card_id] ? '<span class="wantb" aria-label="En tu lista de deseos">♥</span>' : `<button class="pickb on" data-unpick="${esc(c.card_id)}" aria-label="Quitar ★ de ${esc(c.name)}">★</button>`}</div>
      <span class="num">${esc(c.abbr || c.set_name)} · ${esc(c.local_id)}${c.card_count ? '/' + c.card_count : ''}</span><span class="nm">${esc(c.name)}</span><span class="pr">${eur(c.p)}</span></div>`).join('')}</div>`
      : `<p class="muted">${rows.length ? 'Nada con este filtro.' : 'Aún no has elegido raras. Entra en un set y, en «Raras del set», toca ☆ en las que te gusten.'}</p>`}</div>`;
  $view.querySelectorAll('[data-pkf]').forEach(b => b.onclick = () => { PK_F = b.dataset.pkf; viewPicks(); });
  $view.querySelectorAll('[data-unpick]').forEach(b => b.onclick = ev => { ev.stopPropagation(); delete (COL.picks || {})[b.dataset.unpick]; saveCol(); viewPicks(); });
  $view.querySelectorAll('[data-open]').forEach(t => t.onclick = () => location.hash = '#/card/' + encodeURIComponent(t.dataset.open));
}

// Cartas sin imagen: las que no han cargado con ninguna fuente. Tócalas para ponerles tu foto o un enlace
let NOIMG_RUN = false;
function viewNoImg() {
  const o = noImgList(), ids = Object.keys(o).filter(id => !CUSTOM_IMG[id]);
  let rows = [];
  for (let i = 0; i < ids.length; i += 400) { const ch = ids.slice(i, i + 400);
    rows = rows.concat(q(`SELECT c.card_id, c.set_id, c.local_id, c.image_base, ${NAME} name, s.card_count, ${ABBR()} abbr,
      COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ch.map(() => '?').join(',')})`, ch)); }
  const mine = [...new Set(Object.keys(COL.cards).concat([...wantIds()]))];
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Cartas sin imagen</h1></div>
    <div class="card col" style="gap:8px">
      <b>${rows.length ? (rows.length === 1 ? 'Queda 1 carta sin imagen' : `Quedan ${rows.length} cartas sin imagen`) : 'Todas tus cartas tienen imagen'}</b>
      <span class="muted" style="font-size:13px">Cuando una foto no carga, la app prueba otros idiomas y la misma ilustración en otras ediciones. Las que aun así se quedan sin foto aparecen aquí: tócalas y pon tu foto o un enlace.</span>
      <button class="pill" id="nicheck" style="align-self:flex-start" ${NOIMG_RUN ? 'disabled' : ''}>${NOIMG_RUN ? 'Revisando…' : `Revisar mi colección y deseos (${mine.length})`}</button>
      <span class="muted" id="niprog" style="font-size:13px"></span></div>
    ${rows.length ? `<div class="grid">${rows.map(c => `<div class="tile miss" data-open="${esc(c.card_id)}">
      <div class="img"><span class="fbn">${esc(c.name)}</span></div>
      <span class="num">${esc(c.abbr || c.set_name)} · ${esc(c.local_id)}${c.card_count ? '/' + c.card_count : ''}</span><span class="nm">${esc(c.name)}</span><span class="pr">Poner foto</span></div>`).join('')}</div>` : ''}</div>`;
  $view.querySelectorAll('[data-open]').forEach(t => t.onclick = () => location.hash = '#/card/' + encodeURIComponent(t.dataset.open));
  const btn = document.getElementById('nicheck');
  if (btn) btn.onclick = async () => {
    if (NOIMG_RUN) return; NOIMG_RUN = true; btn.disabled = true; btn.textContent = 'Revisando…';
    let cards = [];
    for (let i = 0; i < mine.length; i += 400) { const ch = mine.slice(i, i + 400); cards = cards.concat(q(`SELECT card_id, image_base FROM cards WHERE card_id IN (${ch.map(() => '?').join(',')})`, ch)); }
    let done = 0, bad = 0; const res = noImgList(), queue = cards.slice();
    const work = async () => { for (let c; (c = queue.shift());) {
      const ok = await probeCard(c); done++;
      if (ok) delete res[c.card_id]; else { res[c.card_id] = Date.now(); bad++; }
      const pg = document.getElementById('niprog'); if (pg) pg.textContent = `${done} de ${cards.length} revisadas · ${bad} sin imagen`;
    } };
    await Promise.all(Array.from({ length: 6 }, work));
    noImgSave(res); NOIMG_RUN = false;
    if (location.hash === '#/sinimagen') viewNoImg();
    toast(bad ? `${bad} sin imagen` : 'Todas tienen imagen');
  };
}

// Etiquetas: lomo y portada de cada álbum físico (uno o varios sets por álbum)
function viewLabels() {
  COL.albums ||= [];
  const mine = q(`SELECT s.set_id, ${ABBR()} abbr, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) name, s.release_date FROM sets s WHERE s.lang IN ('es','en') ORDER BY s.release_date DESC`)
    .filter(s => Object.values(COL.cards).some(e => e.set === s.set_id) || COL.albums.some(a => a.sets.includes(s.set_id)));
  const spineW = parseFloat(lsGet('lbl_spine', '4')) || 4, gap = parseInt(lsGet('lbl_gap', '1'), 10) || 0;
  const albums = COL.albums.map((a, i) => {
    let page = 1; const sets = a.sets.map(id => goalProgress(id)).filter(Boolean).map(g => {
      const pages = Math.max(1, Math.ceil(g.n / 9)), from = page; page += pages + gap; return Object.assign(g, { from, to: from + pages - 1 }); });
    return { i, a, sets, pages: Math.max(0, page - 1 - gap) };
  });
  const setLine = g => `${g.lo != null ? pad3(g.lo) : '001'}–${g.hi != null ? pad3(g.hi) : '?'}${g.xg ? ` + ${g.xg} ★` : ''}`;
  const today = new Date().toLocaleDateString('es-ES');
  const cover = al => `<div class="lcover"><div class="lchead"><span>Álbum ${al.i + 1}</span><span>${al.pages} páginas</span></div>
    ${al.sets.map(g => `<div class="lcset">${setLogo(g.ib, 'lclogo', g.name, g.set_id)}
      <div class="lcname">${esc(g.name)}${g.abbr ? ` <span class="lcabbr">${esc(g.abbr)}</span>` : ''}</div>
      <div class="lcmeta">${esc((g.release_date || '').slice(0, 4))} · ${setLine(g)} · páginas ${g.from}–${g.to}</div>
      <div class="lcbar"><div style="width:${g.n ? (g.bh + g.xh) / g.n * 100 : 0}%"></div></div>
      <div class="lcmeta">Base ${g.bh}/${g.nb}${g.xg ? ` · ★ ${g.xh}/${g.xg}` : ''} · a ${today}</div></div>`).join('')}</div>`;
  const spine = al => `<div class="lspine" style="--w:${spineW}cm"><div class="lsin">
    ${al.sets.map(g => `<div class="lsset"><b>${esc(g.abbr || '')}</b><span>${esc(g.name)}</span><small>${setLine(g)}</small></div>`).join('<i></i>')}</div></div>`;
  $view.innerHTML = `<div class="stack"><div class="row noprint"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Etiquetas de álbumes</h1>${albums.length ? '<button class="btn" id="lprint">Imprimir</button>' : ''}</div>
    <div class="card col noprint" style="gap:10px"><span class="muted">Crea un álbum por cada carpeta física y elige qué sets van dentro. Te sale el lomo y la portada para imprimir y recortar.</span>
      <div class="row" style="gap:10px;flex-wrap:wrap"><label class="f">Ancho del lomo (cm)<input id="lsw" type="text" inputmode="decimal" value="${String(spineW).replace('.', ',')}" style="width:90px"></label>
      <label class="f">Páginas libres entre sets<input id="lgap" type="number" min="0" max="5" value="${gap}" style="width:90px"></label></div></div>
    ${albums.map(al => `<div class="card col noprint" style="gap:10px"><div class="between"><b>Álbum ${al.i + 1}</b><button class="linkbtn" data-ldel="${al.i}">Borrar</button></div>
      ${al.sets.map((g, j) => `<div class="between" style="gap:8px"><span class="ell"><b>${esc(g.name)}</b> ${abbrTag(g.abbr)} <span class="muted">· págs. ${g.from}–${g.to}</span></span><button class="pill" data-lrm="${al.i}:${j}" aria-label="Quitar ${esc(g.name)}">✕</button></div>`).join('')}
      <label class="f">Añadir un set<select data-ladd="${al.i}"><option value="">Elegir…</option>${mine.filter(s => !al.a.sets.includes(s.set_id)).map(s => `<option value="${esc(s.set_id)}">${esc(s.name)}${s.abbr ? ' (' + esc(s.abbr) + ')' : ''}</option>`).join('')}</select></label>
      ${al.sets.length ? `<div class="lprev">${spine(al)}${cover(al)}</div>` : ''}</div>`).join('')}
    <button class="btn sec noprint" id="lnew">＋ Nuevo álbum</button>
    <div class="lprint">${albums.filter(al => al.sets.length).map(al => `<div class="lpage">${spine(al)}${cover(al)}</div>`).join('')}</div></div>`;
  const save = () => { saveCol(); viewLabels(); };
  document.getElementById('lnew').onclick = () => { COL.albums.push({ id: Date.now(), sets: [] }); save(); };
  $view.querySelectorAll('[data-ldel]').forEach(b => b.onclick = () => { if (confirm('¿Borrar este álbum? Solo se borra la etiqueta, no tus cartas.')) { COL.albums.splice(+b.dataset.ldel, 1); save(); } });
  $view.querySelectorAll('[data-lrm]').forEach(b => b.onclick = () => { const [i, j] = b.dataset.lrm.split(':').map(Number); COL.albums[i].sets.splice(j, 1); save(); });
  $view.querySelectorAll('[data-ladd]').forEach(s => s.onchange = () => { if (s.value) { COL.albums[+s.dataset.ladd].sets.push(s.value); save(); } });
  document.getElementById('lsw').onchange = e => { const v = parseNum(e.target.value); if (v > 0 && v < 15) lsSet('lbl_spine', String(v)); viewLabels(); };
  document.getElementById('lgap').onchange = e => { lsSet('lbl_gap', String(Math.max(0, Math.min(5, parseInt(e.target.value, 10) || 0)))); viewLabels(); };
  const pb = document.getElementById('lprint'); if (pb) pb.onclick = () => window.print();
}
/* ---------- simulador de sobres ---------- */
// Probabilidades aproximadas de los sobres de Escarlata y Púrpura / Megaevolución (aperturas públicas de TCGplayer y otros).
// Sobre de 10 cartas: 4 comunes, 3 infrecuentes, 1 reverse, 1 reverse que puede ser «hit» y 1 rara que puede mejorar.
const SIM_MIN_DATE = '2023-03-01';
function simRates(release) {
  const late = (release || '') >= '2024-03-01';   // desde Fuerzas Temporales las SIR y las doradas son mucho más difíciles
  return {
    hit: [['Illustration rare', 1 / 13], ['Special illustration rare', late ? 1 / 87 : 1 / 32], ['Hyper rare', late ? 1 / 188 : 1 / 54],
      ['Mega Hyper Rare', 1 / 500], ['ACE SPEC Rare', 1 / 20], ['Shiny rare', 1 / 4], ['Shiny Ultra Rare', 1 / 13]],
    rare: [['Double rare', 1 / 6], ['Ultra Rare', 1 / 15]],
    other: 1 / 100   // rarezas especiales sin datos (p. ej. de sets de aniversario)
  };
}
const SIM_RAR_ES = { 'Common': 'Común', 'Uncommon': 'Infrecuente', 'Rare': 'Rara', 'Double rare': 'Doble rara', 'Ultra Rare': 'Ultra rara',
  'Illustration rare': 'Ilustración rara', 'Special illustration rare': 'Ilustración especial', 'Hyper rare': 'Hiper rara (dorada)',
  'Mega Hyper Rare': 'Mega hiper rara', 'ACE SPEC Rare': 'AS TÁCTICO', 'Shiny rare': 'Variocolor', 'Shiny Ultra Rare': 'Ultra variocolor' };
const simRar = r => SIM_RAR_ES[r] || r || '';
const SIM_BASE = new Set(['Common', 'Uncommon', 'Rare', 'Promo', 'None', null, '']);
function simPools(setId) {
  const s = q(`SELECT set_id, lang, release_date, cm_expansion_id, COALESCE(name_es,name_en,name_ja,name_local) name FROM sets WHERE set_id=?`, [setId])[0];
  if (!s) return null;
  const cards = q(`SELECT c.card_id, c.local_id, c.rarity, c.image_base, COALESCE(CASE WHEN en9(c.card_id) THEN c.name_en END,c.name_es,c.name_en,c.name_ja,c.name_local) name,
    (c.name_es IS NULL AND ? = 'es' AND ? >= '2019') no_es FROM cards c WHERE c.set_id = ?`, [s.lang, s.release_date || '', setId]).filter(c => !hiddenCard(c));
  const vm = variantsOf(cards.map(c => c.card_id));
  cards.forEach(c => { const vs = vm[c.card_id] || [];
    c.p = cheapest(vs.filter(v => !isRevHolo(v)), c.card_id) ?? cheapest(vs, c.card_id) ?? 0;
    const rv = vs.filter(isRevHolo).map(vPrice).filter(x => x != null);
    c.pr = rv.length ? Math.min(...rv) : c.p; });
  const by = {}; cards.forEach(c => (by[c.rarity] ||= []).push(c));
  // Precio del sobre: el sobre suelto más barato del set en Cardmarket
  let pack = null;
  if (s.cm_expansion_id) q(`SELECT p.name, p.category, pr.trend, pr.avg30, pr.low FROM cm_products p LEFT JOIN prices pr USING(cm_product_id)
    WHERE p.kind='sealed' AND p.cm_expansion_id = ? AND p.category = 'Pokémon Booster'`, [s.cm_expansion_id])
    .forEach(x => { if (cmSealedType(x) !== 'booster' || /\d+-Pack|Sleeved/i.test(x.name || '')) return; const p = rPrice(x); if (p != null && (pack == null || p < pack)) pack = p; });
  return { s, by, cards, pack };
}
// Cada ranura es una tabla [probabilidad, montón, ¿reverse?]; lo que sobra va a la opción por defecto
function simSlots(P) {
  const R = simRates(P.s.release_date), by = P.by;
  const base = ['Common', 'Uncommon', 'Rare'].flatMap(r => by[r] || []);
  const hit = [], rare = [];
  R.hit.forEach(([r, p]) => { if (by[r]) hit.push([p, by[r], false, r]); });
  Object.keys(by).forEach(r => { if (!SIM_BASE.has(r) && !R.hit.some(h => h[0] === r) && !R.rare.some(h => h[0] === r)) hit.push([R.other, by[r], false, r]); });
  R.rare.forEach(([r, p]) => { if (by[r]) rare.push([p, by[r], false, r]); });
  const fill = (t, def) => { const used = t.reduce((a, x) => a + x[0], 0); return used >= 1 ? t.map(x => [x[0] / used, x[1], x[2], x[3]]) : t.concat([[1 - used, def[0], def[1], def[2]]]); };
  const C = by.Common || [], U = by.Uncommon || [], Ra = by.Rare || U;
  return [
    ...Array(4).fill([[1, C, false, 'Common']]), ...Array(3).fill([[1, U, false, 'Uncommon']]),
    [[1, base, true, 'Reverse']],
    fill(hit, [base, true, 'Reverse']),
    fill(rare, [Ra, false, 'Rare'])
  ];
}
const simPrice = (c, rev) => (rev ? c.pr : c.p) || 0;
function simEV(slots) { return slots.reduce((t, sl) => t + sl.reduce((a, [p, pool, rev]) => a + (pool.length ? p * pool.reduce((x, c) => x + simPrice(c, rev), 0) / pool.length : 0), 0), 0); }
function simOpen(slots) {
  return slots.map(sl => { let r = Math.random(), pick = sl[sl.length - 1];
    for (const o of sl) { if (r < o[0]) { pick = o; break; } r -= o[0]; }
    const [, pool, rev, kind] = pick; if (!pool.length) return null;
    const c = pool[Math.floor(Math.random() * pool.length)];
    return { c, rev, kind, v: simPrice(c, rev), hit: !['Common', 'Uncommon', 'Rare', 'Reverse'].includes(kind) }; }).filter(Boolean);
}
let SIM = null;
function viewSimulador(setId) {
  if (!setId) {
    const sets = q(`SELECT s.set_id, s.release_date, ${ABBR()} abbr, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) name FROM sets s
      WHERE s.lang = 'es' AND s.release_date >= ? AND EXISTS (SELECT 1 FROM cards c WHERE c.set_id = s.set_id AND c.rarity = 'Common') ORDER BY s.release_date DESC`, [SIM_MIN_DATE]);
    $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Simulador de sobres</h1></div>
      <p class="muted">Abre sobres de mentira con las probabilidades reales aproximadas y mira qué sacarías y cuánto valdría. Elige un set:</p>
      <div class="card list">${sets.map(r => `<a class="item" href="#/simulador/${encodeURIComponent(r.set_id)}"><div class="col" style="flex:1;min-width:0"><b class="ell">${esc(r.name)}</b><span class="muted">${esc((r.release_date || '').slice(0, 4))}</span></div>${abbrTag(r.abbr)}</a>`).join('')}</div></div>`;
    return;
  }
  const P = simPools(setId);
  if (!P || !(P.by.Common || []).length || (P.s.release_date || '') < SIM_MIN_DATE) {
    $view.innerHTML = `<div class="stack"><div class="row"><a href="javascript:history.back()" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Simulador de sobres</h1></div>
      <p class="muted">Solo funciona con sets de Escarlata y Púrpura en adelante (desde 2023): los sobres antiguos tienen otra estructura y no hay datos fiables.</p><a class="btn sec" href="#/simulador">Elegir otro set</a></div>`;
    return;
  }
  const slots = simSlots(P), ev = simEV(slots);
  if (!SIM || SIM.set !== setId) SIM = { set: setId, n: 0, spent: 0, got: 0, hits: {}, best: null, last: [], packPrice: +lsGet('sim_pack_' + setId, '') || P.pack || 5 };
  const draw = (animate) => {
    const pp = SIM.packPrice, bal = SIM.got - SIM.spent, evb = ev - pp;
    $view.innerHTML = `<div class="stack"><div class="row"><a href="javascript:history.back()" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Simulador</h1></div>
      <div class="card col" style="gap:8px"><b style="font-size:18px">${esc(P.s.name)}</b>
        <div class="row" style="gap:10px;align-items:center"><label class="f" style="flex:0 0 auto">Precio del sobre (€)<input id="simpp" type="text" inputmode="decimal" value="${String(pp).replace('.', ',')}" style="width:110px"></label>${P.pack ? `<span class="muted" style="font-size:13px">Sobre suelto en Cardmarket: ${eur(P.pack)}</span>` : ''}</div>
        <span>De media un sobre te da <b>${eur(ev)}</b> en cartas: ${evb >= 0 ? `<b class="up">ganas ${eur(evb)}</b>` : `<b class="down">pierdes ${eur(-evb)}</b>`} por sobre.</span>
        ${(() => { const R = simRates(P.s.release_date), odd = Object.keys(P.by).filter(r => !SIM_BASE.has(r) && !R.hit.some(h => h[0] === r) && !R.rare.some(h => h[0] === r));
          return odd.length ? `<span style="font-size:13px;color:var(--warn,#E3B341)">Este set tiene rarezas especiales sin datos de apertura (${odd.map(esc).join(', ')}): para ellas uso una estimación, así que tómalo como orientativo.</span>` : ''; })()}
        <span class="muted" style="font-size:12.5px">Valor a precio de hoy de cada carta en Cardmarket. Probabilidades aproximadas, sacadas de miles de aperturas públicas: cada set varía un poco.</span></div>
      <div class="row" style="gap:8px"><button class="btn" data-sim="1" style="flex:1">Abrir 1 sobre</button><button class="btn sec" data-sim="10">10</button><button class="btn sec" data-sim="36">Caja (36)</button></div>
      ${SIM.n ? `<div class="card col" style="gap:6px"><div class="between"><b>${SIM.n} ${SIM.n === 1 ? 'sobre abierto' : 'sobres abiertos'}</b><button class="linkbtn" id="simreset">Empezar de cero</button></div>
        <div class="row" style="gap:16px;flex-wrap:wrap"><span>Gastado <b>${eur(SIM.spent)}</b></span><span>Sacado <b>${eur(SIM.got)}</b></span><span class="${bal >= 0 ? 'up' : 'down'}"><b>${bal >= 0 ? '+' : '−'}${eur(Math.abs(bal))}</b></span></div>
        ${Object.keys(SIM.hits).length ? `<span class="muted">${Object.entries(SIM.hits).map(([k, n]) => `${n}× ${esc(simRar(k))}`).join(' · ')}</span>` : ''}
        ${SIM.best ? `<span>Tu mejor carta: <a href="#/card/${encodeURIComponent(SIM.best.c.card_id)}"><b>${esc(SIM.best.c.name)}</b></a>${SIM.best.rev ? ' (reverse)' : ''} · ${eur(SIM.best.v)}</span>` : ''}</div>` : ''}
      ${SIM.last.length ? `<h2>${SIM.lastN > 1 ? `Último sobre de ${SIM.lastN}` : 'Tu sobre'} · ${eur(SIM.last.reduce((a, x) => a + x.v, 0))}</h2>
        <div class="simgrid">${SIM.last.map((x, i) => `<a class="simc ${x.hit ? 'hit' : ''} ${x.rev ? 'rev' : ''} ${animate ? 'simin' : ''}" style="--d:${i * 90}ms" href="#/card/${encodeURIComponent(x.c.card_id)}">
          ${cardImg(x.c, 'low', '', x.c.name)}<span class="simn">${esc(x.c.name)}</span><span class="simr">${x.rev ? 'Reverse · ' : ''}${esc(simRar(x.c.rarity))}</span><b>${eur(x.v)}</b></a>`).join('')}</div>` : ''}
      ${SIM.bigHits && SIM.bigHits.length ? `<h2>Lo mejor que has sacado</h2><div class="card list">${SIM.bigHits.slice(0, 8).map(x => `<a class="item" href="#/card/${encodeURIComponent(x.c.card_id)}"><div class="col" style="flex:1;min-width:0"><b class="ell">${esc(x.c.name)}</b><span class="muted">${esc(simRar(x.c.rarity))}${x.rev ? ' · reverse' : ''}</span></div><b>${eur(x.v)}</b></a>`).join('')}</div>` : ''}
    </div>`;
    $view.querySelectorAll('[data-sim]').forEach(b => b.onclick = () => {
      const k = +b.dataset.sim; let last = [];
      for (let i = 0; i < k; i++) { last = simOpen(slots); SIM.n++; SIM.spent += SIM.packPrice;
        last.forEach(x => { SIM.got += x.v; if (x.hit) SIM.hits[x.kind] = (SIM.hits[x.kind] || 0) + 1; if (!SIM.best || x.v > SIM.best.v) SIM.best = x;
          if (x.hit || x.v >= 5) { (SIM.bigHits ||= []).push(x); } }); }
      (SIM.bigHits ||= []).sort((a, b) => b.v - a.v); SIM.bigHits = SIM.bigHits.slice(0, 20);
      SIM.last = last; SIM.lastN = k; draw(true);
      const g = $view.querySelector('.simgrid'); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    const rs = document.getElementById('simreset'); if (rs) rs.onclick = () => { SIM = null; viewSimulador(setId); };
    document.getElementById('simpp').onchange = ev2 => { const v = parseNum(ev2.target.value); if (v != null && v > 0) { SIM.packPrice = v; lsSet('sim_pack_' + setId, String(v)); } draw(false); };
  };
  draw(false);
}
/* ---------- lista de faltas para imprimir o llevar a la feria ---------- */
function viewMissing(setId) {
  const s = q('SELECT set_id, COALESCE(name_es,name_en,name_ja,name_local) n, card_count FROM sets WHERE set_id=?', [setId])[0]; if (!s) { $view.innerHTML = '<p>Set no encontrado.</p>'; return; }
  const master = isMasterSet(setId);
  const cards = q(`SELECT c.card_id, c.set_id, ${NAME} name, c.local_id, c.rarity, (c.name_es IS NULL AND st.lang='es' AND st.release_date >= '2019') no_es FROM cards c JOIN sets st USING(set_id) WHERE c.set_id=? ORDER BY CAST(c.local_id AS INTEGER), c.local_id`, [setId]).filter(c => !hiddenCard(c));
  const vm = variantsOf(cards.map(c => c.card_id)), rows = [];
  cards.forEach(c => { const vs = vm[c.card_id] || [];
    if (master) { const ks = ownedKeys(c.card_id, vs); uniqVariants(vs).filter(v => !(v && v.stamp) && !hiddenVariant(c, v)).forEach(v => { if (!ks.has(vkey(v))) rows.push({ c, v, p: vPrice(v) }); }); }
    else if (!COL.cards[c.card_id] && inGoal(c, s.card_count || 0)) { const v = bestBaseV(vs); rows.push({ c, v, p: v ? vPrice(v) : null }); } });
  const tot = rows.reduce((t, r) => t + (r.p || 0), 0);
  $view.innerHTML = `<div class="stack report"><div class="row noprint"><a href="javascript:history.back()" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Lista de faltas</h1><button class="btn" id="mprint">Imprimir o PDF</button></div>
    <div class="rhead"><h1>${esc(s.n)}${master ? ' · máster set' : ''}</h1><span>Te faltan ${rows.length} · unos ${eur(tot)} · ${new Date().toLocaleDateString('es-ES')}</span></div>
    <table class="rtab mtab"><thead><tr><th></th><th>Nº</th><th>Carta</th>${master ? '<th>Versión</th>' : ''}<th>Rareza</th><th>Precio</th></tr></thead><tbody>
      ${rows.map(r => `<tr data-mk="${esc(r.c.card_id + (r.v ? '|' + vkey(r.v) : ''))}"><td><span class="box"></span></td><td>${esc(r.c.local_id)}${s.card_count ? '/' + s.card_count : ''}</td><td>${esc(r.c.name)}</td>${master ? `<td>${esc(r.v ? vLabel(r.v) : '')}</td>` : ''}<td>${esc(r.c.rarity || '')}</td><td>${r.p != null ? eur(r.p) : '—'}</td></tr>`).join('')}</tbody></table>
    <span class="muted noprint" style="font-size:12px">En el móvil puedes tocar una fila para tacharla mientras miras en la feria (no cambia tu colección).</span></div>`;
  document.getElementById('mprint').onclick = () => window.print();
  $view.querySelectorAll('[data-mk]').forEach(tr => tr.onclick = () => tr.classList.toggle('done'));
}

/* ---------- lista de venta ---------- */
/* ---------- ventas y beneficio (con contador DAC7) ---------- */
const DAC7_OPS = 30, DAC7_EUR = 2000, PLATS = ['Cardmarket', 'Wallapop', 'Vinted', 'eBay', 'En mano'];
const FEES = { Cardmarket: 0.05 };   // comisión aproximada al vendedor particular
function salePlatform() {
  const v = prompt(`¿Dónde? Escribe el número:\n${PLATS.map((x, i) => `${i + 1}. ${x}`).join('\n')}`, '1');
  if (v === null) return null;
  return PLATS[(parseInt(v, 10) || 1) - 1] || PLATS[0];
}
function saleDesc(id) {
  const r = q(`SELECT ${NAME} name, c.local_id, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id=?`, [id])[0];
  return r ? `${r.name} (${r.set_name} ${r.local_id})` : id;
}
function addSale(o) {
  COL.sales ||= [];
  const fee = o.price != null ? Math.round(o.price * o.qty * (FEES[o.platform] || 0) * 100) / 100 : 0;
  COL.sales.push({ id: Date.now(), date: new Date().toISOString().slice(0, 10), fee, ...o });
}
function viewSales(yr) {
  const S = COL.sales || [], years = [...new Set([new Date().getFullYear(), ...S.map(x => +x.date.slice(0, 4))])].sort((a, b) => b - a);
  const Y = +yr || years[0], L = S.filter(x => +x.date.slice(0, 4) === Y).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const inc = L.reduce((t, x) => t + (x.price || 0) * x.qty, 0), fees = L.reduce((t, x) => t + (x.fee || 0), 0);
  const known = L.filter(x => x.cost != null), gain = known.reduce((t, x) => t + ((x.price || 0) - x.cost) * x.qty - (x.fee || 0), 0);
  const byP = {}; L.forEach(x => { const b = byP[x.platform] ||= { ops: 0, eur: 0 }; b.ops += 1; b.eur += (x.price || 0) * x.qty; });
  const bar = (v, max) => `<div style="height:6px;border-radius:3px;background:var(--bg3);overflow:hidden"><div style="height:100%;width:${Math.min(100, v / max * 100)}%;background:${v >= max ? 'var(--down)' : v >= max * 0.8 ? '#E3B341' : 'var(--up)'}"></div></div>`;
  const dac = Object.entries(byP).filter(([p]) => p !== 'En mano').map(([p, b]) => {
    const over = b.ops >= DAC7_OPS || b.eur > DAC7_EUR, near = !over && (b.ops >= DAC7_OPS * 0.8 || b.eur > DAC7_EUR * 0.8);
    return `<div class="col" style="gap:4px"><div class="row"><b style="flex:1">${esc(p)}</b><span class="${over ? 'down' : near ? '' : 'muted'}">${over ? 'Informará a Hacienda' : near ? 'Cerca del límite' : 'Por debajo'}</span></div>
      <span class="muted">${b.ops} de ${DAC7_OPS} ventas</span>${bar(b.ops, DAC7_OPS)}<span class="muted">${eur(b.eur)} de ${eur(DAC7_EUR)}</span>${bar(b.eur, DAC7_EUR)}</div>`; }).join('');
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Ventas</h1>
      <select id="sy">${years.map(y => `<option ${y === Y ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
    <div class="card col" style="gap:6px"><span class="muted">Beneficio en ${Y}${known.length < L.length ? ` · de ${known.length} de ${L.length} ventas con precio de compra` : ''}</span>
      <div class="big ${gain >= 0 ? 'up' : 'down'}">${gain >= 0 ? '+' : '−'}${eur(Math.abs(gain))}</div>
      <span class="muted">${L.length} venta${L.length === 1 ? '' : 's'} · ingresos ${eur(inc)}${fees ? ` · comisiones ${eur(fees)}` : ''}</span></div>
    ${dac ? `<div class="card col" style="gap:12px"><b>Contador DAC7 de ${Y}</b>${dac}
      <span class="muted" style="font-size:13px">Cada plataforma informa a Hacienda si en el año llegas a ${DAC7_OPS} ventas o pasas de ${eur(DAC7_EUR)}. Eso no es un impuesto: solo tributa el beneficio (lo que ganas sobre lo que te costó), y se declara en la Renta. Las ventas "En mano" no cuentan.</span></div>` : ''}
    <button class="btn sec" id="addsale">Apuntar una venta</button>
    ${L.length ? `<div class="list">${L.map(x => { const g = x.cost != null ? ((x.price || 0) - x.cost) * x.qty - (x.fee || 0) : null;
      return `<div class="item"><div class="col" style="flex:1;min-width:0;gap:2px"><b class="ell">${esc(x.desc)}${x.qty > 1 ? ` ×${x.qty}` : ''}</b><span class="muted">${esc(x.date.split('-').reverse().join('/'))} · ${esc(x.platform)}${x.cost != null ? ` · te costó ${eur(x.cost * x.qty)}` : ''}</span></div>
        <div class="col" style="align-items:flex-end;gap:2px"><b>${eur((x.price || 0) * x.qty)}</b>${g != null ? `<span class="${g >= 0 ? 'up' : 'down'}">${g >= 0 ? '+' : '−'}${eur(Math.abs(g))}</span>` : ''}</div>
        <button class="pill" data-delsale="${x.id}" aria-label="Borrar">✕</button></div>`; }).join('')}</div>`
      : '<div class="card muted">Aún no has apuntado ventas este año. Cuando marques algo como "Vendida" en tu lista de venta se apunta aquí solo.</div>'}</div>`;
  document.getElementById('sy').onchange = ev => viewSales(ev.target.value);
  document.getElementById('addsale').onclick = () => {
    const d = prompt('¿Qué has vendido?'); if (!d) return;
    const pv = prompt('¿Por cuánto? (€ en total)'); if (pv === null) return;
    const cv = prompt('¿Cuánto te costó? (€ en total, déjalo vacío si no lo sabes)', ''); if (cv === null) return;
    const plat = salePlatform(); if (plat === null) return;
    addSale({ desc: d.trim(), qty: 1, price: parseNum(pv), cost: cv.trim() ? parseNum(cv) : null, platform: plat });
    saveCol(); toast('Venta apuntada'); viewSales(Y);
  };
  $view.querySelectorAll('[data-delsale]').forEach(b => b.onclick = () => { if (!confirm('¿Borrar esta venta? (no devuelve la carta a tu colección)')) return; COL.sales = (COL.sales || []).filter(x => String(x.id) !== b.dataset.delsale); saveCol(); viewSales(Y); });
}

function viewSell() {
  const ids = Object.keys(COL.sell), vm = variantsOf(ids);
  const info = {}; if (ids.length) q(`SELECT c.card_id, ${NAME} name, c.name_en, c.local_id, c.rarity, c.image_base, s.card_count, s.lang, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name, s.name_en set_en FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => info[r.card_id] = r);
  const rows = ids.map(id => { const e = COL.sell[id], vs = vm[id] || [], v = vs.find(x => x.cm_product_id === e.cm && (x.variant || '') === (e.variant || '')) || vs[0], sug = vPrice(v), low = v ? (isRevHolo(v) ? v.low_holo : v.low) : null; return { id, e, v, sug, low, i: info[id] || {} }; });
  const total = rows.reduce((t, r) => t + (r.e.price || 0) * (r.e.qty || 1), 0), sugT = rows.reduce((t, r) => t + (r.sug || 0) * (r.e.qty || 1), 0);
  const COND = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'], CL = { MT: 'Mint', NM: 'Near Mint', EX: 'Excelente', GD: 'Bueno', LP: 'Ligeramente jugada', PL: 'Jugada', PO: 'Pobre' };
  const wtext = r => `${r.i.name} ${r.i.local_id}${r.i.card_count ? '/' + r.i.card_count : ''} ${r.i.set_name} - ${r.e.lang} ${r.e.cond}\n\nCarta Pokémon TCG ${r.i.name} (${r.i.set_name}, ${r.i.local_id}${r.i.card_count ? '/' + r.i.card_count : ''}${r.i.rarity ? ', ' + r.i.rarity : ''}${r.v && r.v.variant === 'reverse' ? ', reverse holo' : ''}).\nIdioma: ${r.e.lang}. Estado: ${CL[r.e.cond] || r.e.cond}.\nSale de funda directamente. Envío protegido con top loader.\nPrecio: ${eur(r.e.price)}${r.e.qty > 1 ? ' por unidad (' + r.e.qty + ' disponibles)' : ''}.`;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center">←</a><h1>Lista de venta</h1></div>
    <div class="card col" style="gap:6px"><span class="muted">${rows.length} carta${rows.length === 1 ? '' : 's'} a la venta · lo que pides</span><div class="big">${eur(total)}</div><span class="muted">Según ${PRICE_MODE === 'low' ? 'la oferta más baja' : 'la tendencia'} de Cardmarket valdrían ${eur(sugT)}</span>
      <div class="row" style="flex-wrap:wrap"><button class="btn sec" id="xcsv">Exportar CSV</button></div></div>
    ${dupSection()}
    <div class="list">${rows.map(r => `<div class="item" style="flex-wrap:wrap;align-items:flex-start">${img(r.i.image_base, 'thumb', '', r.id)}<div class="col" style="flex:1;min-width:180px"><a href="#/card/${encodeURIComponent(r.id)}" style="color:var(--tx)"><b>${esc(r.i.name)} · ${esc(r.i.local_id)}</b></a><span class="muted">${esc(r.i.set_name)}${r.v ? ' · ' + esc(vLabel(r.v)) : ''}</span>
        <span style="font-size:13px">Sugerido ${eur(r.sug)} · mínimo publicado ${eur(r.low)}</span>
        <div class="row" style="flex-wrap:wrap;margin-top:6px">
          <label class="f">Tu precio €<input type="number" step="0.01" min="0" value="${r.e.price ?? ''}" data-sp="${esc(r.id)}" style="width:100px"></label>
          <label class="f">Uds<input type="number" min="1" value="${r.e.qty || 1}" data-sqty="${esc(r.id)}" style="width:70px"></label>
          <label class="f">Estado<select data-sc="${esc(r.id)}">${COND.map(c => `<option ${c === r.e.cond ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label class="f">Idioma<select data-sl="${esc(r.id)}">${COPY_LANGS.map(c => `<option ${c === r.e.lang ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
        <div class="row" style="flex-wrap:wrap;margin-top:6px"><button class="pill" data-wall="${esc(r.id)}">Copiar texto para Wallapop</button><button class="pill" data-sold="${esc(r.id)}">Vendida</button><button class="pill" data-rm="${esc(r.id)}">Quitar</button></div></div></div>`).join('') || '<p class="muted">No tienes cartas a la venta. Abre una carta de tu colección y pulsa "Poner a la venta".</p>'}</div>
    <p class="muted">El CSV lleva nombre, set, número, rareza, versión, idioma, estado, cantidad y precio, y lo puedes abrir en Excel. Si me pasas un ejemplo del formato que pide Cardmarket para subir stock, lo adapto exactamente.</p></div>`;
  const upd = (attr, key, conv) => $view.querySelectorAll(`[${attr}]`).forEach(i => i.onchange = () => { const id = i.getAttribute(attr); COL.sell[id][key] = conv(i.value); saveCol(); viewSell(); });
  wireDup();
  upd('data-sp', 'price', parseNum); upd('data-sqty', 'qty', v => Math.max(1, parseInt(v, 10) || 1)); upd('data-sc', 'cond', v => v); upd('data-sl', 'lang', v => v);
  $view.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { delete COL.sell[b.dataset.rm]; saveCol(); viewSell(); });
  $view.querySelectorAll('[data-sold]').forEach(b => b.onclick = () => {
    const id = b.dataset.sold, e = COL.sell[id], c = COL.cards[id];
    const qn = e.qty || 1, pv = prompt(`¿Por cuánto la has vendido? (€ por unidad${qn > 1 ? `, ${qn} uds` : ''})`, e.price != null ? String(e.price).replace('.', ',') : '');
    if (pv === null) return;
    const plat = salePlatform(); if (plat === null) return;
    const bs = (c ? copiesOf(id).slice(0, qn) : []).map(x => x.buy).filter(x => x != null);
    addSale({ desc: saleDesc(id), qty: qn, price: parseNum(pv), cost: bs.length ? bs.reduce((t, x) => t + x, 0) / bs.length : null, platform: plat, card: id });
    if (c) { c.qty = (c.qty || 1) - (e.qty || 1); if (c.copies) c.copies.splice(0, e.qty || 1); if (c.qty <= 0) delete COL.cards[id]; }
    delete COL.sell[id]; saveCol(); toast('Vendida y apuntada en Ventas'); viewSell();
  });
  $view.querySelectorAll('[data-wall]').forEach(b => b.onclick = async () => {
    const r = rows.find(x => x.id === b.dataset.wall);
    try { await navigator.clipboard.writeText(wtext(r)); toast('Texto copiado'); } catch (e) { prompt('Copia el texto:', wtext(r)); }
  });
  document.getElementById('xcsv').onclick = () => downloadFile(`9bolsillos-venta-${new Date().toISOString().slice(0, 10)}.csv`,
    ['nombre;nombre_ingles;set;numero;rareza;version;idioma;estado;cantidad;precio;precio_sugerido'].concat(rows.map(r => [r.i.name, r.i.name_en, r.i.set_name, r.i.local_id, r.i.rarity, r.v ? vLabel(r.v) : '', r.e.lang, r.e.cond, r.e.qty, r.e.price != null ? String(r.e.price).replace('.', ',') : '', r.sug != null ? String(r.sug).replace('.', ',') : ''].map(csvCell).join(';'))).join('\n'));
}

/* ---------- "Qué comprar este mes": reparte tu presupuesto entre lo que te falta ---------- */
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
function buyCandidates(src) {
  const out = [];
  if (src.orden) for (const [key, ord] of Object.entries(window.ORDEN || {})) {
    const name = (q(`SELECT illustrator FROM cards WHERE illustrator = ? COLLATE NOCASE LIMIT 1`, [key])[0] || {}).illustrator || key;
    if (!COL.illustrators[name]) continue;
    const { E, vmap } = ordenData(ord);
    E.forEach(e => { if (ordenOwned(name, e)) return; const p = ordenPrice(name, e, vmap); if (!p) return;
      const cv = e.id ? (vmap[e.id] || []).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0] : null;
      out.push({ k: 'o:' + key + ':' + e.o, src: 'orden', rank: e.o, col: 'o:' + key, colName: 'Mi orden · ' + name, cardId: e.id || null, cm: e.cm || (cv && cv.cm_product_id), rev: !!(cv && isRevHolo(cv)), name: e.n, sub: `${name} · #${e.o} · ${e.s}`, price: p, route: ordenRoute(name, e),
        link: e.cm ? cmProductLink(e.cm, 'asia') : e.id ? cmLink((vmap[e.id] || []).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0], { card_id: e.id, region: 'asia' }) : null,
        own: () => ordenToggle(name, e, vmap), img: ordenImg(e, '', name) }); });
  }
  if (src.sets) {
    const sets = [...new Set(Object.values(COL.cards).map(x => x.set))];
    if (sets.length) {
      const rows = q(`SELECT c.card_id, c.set_id, c.local_id, c.image_base, ${NAME} name, s.region, s.card_count, COALESCE(s.name_es,s.name_en) set_name FROM cards c JOIN sets s USING(set_id)
        WHERE s.lang IN ('es','en') AND c.set_id IN (${sets.map(() => '?').join(',')})`, sets).filter(c => !COL.cards[c.card_id] && !hiddenCard(c) && ((COL.setMode || {})[c.set_id] === 'master' || inGoal(c, c.card_count || 0)));   // aquí solo entra entero el set que hayas marcado tú como máster
      const vm = variantsOf(rows.map(r => r.card_id));
      rows.forEach(c => { const v = bestBaseV(vm[c.card_id]); const p = v && vPrice(v); if (!p) return;
        out.push({ k: 'c:' + c.card_id, src: 'sets', rank: 1e6, col: 's:' + c.set_id, colName: c.set_name, cardId: c.card_id, cm: v.cm_product_id, rev: isRevHolo(v), name: c.name, sub: `${c.set_name} · ${c.local_id}`, price: p, route: '#/card/' + encodeURIComponent(c.card_id), link: cmLink(v, c),
          own: () => { COL.cards[c.card_id] = { set: c.set_id, cm: v.cm_product_id, variant: v.variant, qty: 1 }; }, img: cardImg(c, 'low', '', '') }); });
    }
  }
  return out;
}
/* ---------- Presupuesto: combinaciones de cartas que te faltan que caben en lo que te queda este mes ---------- */
const OPEN_COMBO = new Set();
function monthSpent() {
  const m = todayISO().slice(0, 7);
  return (COL.purchases || []).filter(p => (p.date || '').startsWith(m)).reduce((t, p) => t + (p.price || 0) * (p.type === 'single' ? 1 : 1), 0);
}
function greedy(items, money, max = 40) { let left = money; const pick = []; for (const it of items) { if (it.price <= left) { pick.push(it); left -= it.price; if (pick.length >= max) break; } } return pick; }
function viewBuy() {
  const budget = parseFloat(lsGet('buy_budget', '50')) || 0, spent = monthSpent(), avail = Math.max(0, budget - spent);
  // las de céntimos no cuentan como propuesta: se compran en lote, aparte
  const BULK = 0.25, everything = buyCandidates({ orden: true, sets: true }), all = everything.filter(x => x.price >= BULK);
  const bulk = everything.filter(x => x.price < BULK && x.src === 'sets'), bulkTot = bulk.reduce((t, x) => t + x.price, 0);
  const cols = {}; all.forEach(it => { (cols[it.col] ||= { name: it.colName, items: [], bulk: 0, bulkN: 0 }).items.push(it); });
  bulk.forEach(it => { const c = (cols[it.col] ||= { name: it.colName, items: [], bulk: 0, bulkN: 0 }); c.bulk += it.price; c.bulkN++; });
  const fill = items => greedy(items.slice().sort((a, b) => b.price - a.price), avail);   // aprovechar el presupuesto con las que más pesan
  const combos = [];
  const add = (id, title, sub, items, cls = '') => { if (items.length) combos.push({ id, title, sub, items, cls, tot: items.reduce((t, x) => t + x.price, 0) }); };
  add('mas', 'Más cartas', `Las más baratas de todas tus colecciones (desde ${eur(BULK)})`, greedy(all.slice().sort((a, b) => a.price - b.price), avail));
  const ord = all.filter(x => x.src === 'orden').sort((a, b) => b.rank - a.rank);   // de la más reciente a la más antigua
  if (ord.length) { const p = []; let left = avail; for (const it of ord) { if (it.price <= left) { p.push(it); left -= it.price; } else break; }
    add('orden', 'Seguir Mi orden', 'Las siguientes de tu lista, de la más reciente a la más antigua', p.length ? p : []);
    if (!p.length) combos.push({ id: 'orden', title: 'Seguir Mi orden', sub: `La siguiente (${ord[0].name}) cuesta ${eur(ord[0].price)}: no cabe este mes`, items: [], tot: 0, cls: 'muted' }); }
  Object.entries(cols).sort((a, b) => a[1].name.localeCompare(b[1].name, 'es')).forEach(([k, c]) =>
    add('col:' + k, c.name, `Te faltan ${c.items.length + c.bulkN}${c.bulkN ? ` · ${c.bulkN} de céntimos (${eur(c.bulk)} en total)` : ''}${k.startsWith('o:') ? ' · de la más reciente a la más antigua' : ''}`,
      k.startsWith('o:') ? greedy(c.items.slice().sort((a, b) => b.rank - a.rank), avail) : fill(c.items)));
  const rad = radarOf(all);
  add('rebajadas', 'Rebajadas ahora', 'Te faltan y hoy están un 15 % o más por debajo de su media de 30 días', greedy(rad.cheap, avail), 'good');
  add('subiendo', 'Antes de que suban', 'Te faltan y llevan una semana subiendo', greedy(rad.rising, avail), 'warn');
  const big = all.filter(x => x.price <= avail).sort((a, b) => b.price - a.price)[0];
  if (big) add('capricho', 'Un capricho', 'La carta más cara que te falta y cabe', [big], 'gold');
  $view.innerHTML = `<div class="stack"><h1>Presupuesto</h1>
    <div class="card col" style="gap:10px">
      <div class="row" style="gap:10px;align-items:flex-end"><label class="f" style="flex:1">Presupuesto al mes (€)<input type="number" id="bud" min="0" step="5" value="${budget}" inputmode="decimal"></label></div>
      <div class="kpis"><div><span class="muted">Llevas gastado este mes</span><b>${eur(spent)}</b></div><div><span class="muted">Te queda</span><b class="${avail > 0 ? 'up' : 'down'}">${eur(avail)}</b></div></div>
      <span class="muted" style="font-size:12px">Lo gastado sale de tus gastos apuntados este mes. Propuestas con lo que te falta de tus sets en español empezados y de Mi orden. En cada colección, las que más pesan primero, hasta llenar lo que te queda.</span></div>
    ${bulk.length ? `<div class="card col" style="gap:4px"><b>${bulk.length} cartas de céntimos</b><span class="muted">Te faltan ${bulk.length} cartas de menos de ${eur(BULK)} en tus sets (${eur(bulkTot)} en total). Mejor añadirlas a un pedido grande o comprarlas en lote.</span></div>` : ''}
    ${avail <= 0 ? '<div class="card"><b>Este mes ya has llegado a tu presupuesto.</b><span class="muted"> Sube el presupuesto o espera al mes que viene.</span></div>' : ''}
    ${combos.map((c, i) => `<details class="combo ${c.cls}" data-ci="${i}" ${OPEN_COMBO.has(c.id) ? 'open' : ''}><summary><div class="col" style="flex:1;min-width:0;gap:2px"><b class="ell">${esc(c.title)}</b><span class="muted ell">${esc(c.sub)}</span></div>
      ${c.items.length ? `<div class="col" style="align-items:flex-end;gap:2px"><b>${c.items.length} carta${c.items.length > 1 ? 's' : ''}</b><span class="muted">${eur(c.tot)}</span></div>` : ''}${ico('chev', 16, 'flip')}</summary>
      ${c.items.length ? `<div class="list">${c.items.map((it, j) => `<div class="item"><a href="${esc(it.route)}" style="display:flex;gap:12px;align-items:center;flex:1;color:var(--tx);min-width:0">
        <div class="thumb">${it.img}</div><div class="col" style="flex:1;min-width:0"><b class="ell">${esc(it.name)}</b><span class="muted ell">${esc(it.sub)}</span>${it.dif != null ? `<span class="${it.dif < 0 ? 'up' : 'down'}" style="font-size:12px;font-weight:700">${it.dif < 0 ? '−' : '+'}${Math.round(Math.abs(it.dif) * 100)} % frente a su media</span>` : ''}</div><b>${eur(it.price)}</b></a>
        ${it.link ? `<a class="pill" target="_blank" rel="noopener" href="${esc(it.link)}" aria-label="Ver en Cardmarket" style="display:flex;align-items:center">↗</a>` : ''}
        <button class="pill" data-got="${i}:${j}" aria-label="La he comprado">✓</button></div>`).join('')}</div>
        <button class="btn sec" data-gotall="${i}">Las he comprado todas</button>` : ''}</details>`).join('')}
    ${!combos.length && avail > 0 ? '<p class="muted">No hay nada que proponer. Empieza un set en español o sigue a un ilustrador.</p>' : ''}
    <p class="muted" style="font-size:12px">"↗" abre la carta en Cardmarket filtrada por idioma y estado. "✓" la pasa a tu colección y apunta lo que pagaste en tus gastos. Precio: ${PRICE_LABEL().toLowerCase()}.</p>
    <a class="pill" href="#/wish" style="align-self:flex-start">Ver mi lista de deseos y avisos de precio</a></div>`;
  const bud = document.getElementById('bud'); bud.onchange = () => { lsSet('buy_budget', bud.value); viewBuy(); };
  $view.querySelectorAll('details.combo').forEach(d => d.ontoggle = () => { const id = combos[+d.dataset.ci].id; if (d.open) OPEN_COMBO.add(id); else OPEN_COMBO.delete(id); });
  const bought = (it, price) => { it.own(); COL.purchases.push({ id: Date.now() + Math.random(), date: todayISO(), type: 'single', desc: it.name + ' · ' + it.sub, qty: 1, price, shop: 'Cardmarket' }); };
  $view.querySelectorAll('[data-got]').forEach(b => b.onclick = () => { const [i, j] = b.dataset.got.split(':').map(Number), it = combos[i].items[j];
    const v = prompt(`¿Cuánto has pagado por ${it.name}? (€)`, it.price.toFixed(2).replace('.', ',')); if (v === null) return;
    bought(it, parseNum(v)); saveCol(); toast('Añadida a tu colección y a tus gastos'); viewBuy(); });
  $view.querySelectorAll('[data-gotall]').forEach(b => b.onclick = () => { const c = combos[+b.dataset.gotall];
    const v = prompt(`¿Cuánto has pagado en total por las ${c.items.length} cartas? (€)`, c.tot.toFixed(2).replace('.', ',')); if (v === null) return;
    const tot = parseNum(v) ?? c.tot, k = c.tot ? tot / c.tot : 1;
    c.items.forEach(it => bought(it, Math.round(it.price * k * 100) / 100)); saveCol(); toast(`${c.items.length} cartas añadidas a tu colección y a tus gastos`); viewBuy(); });
}
/* ---------- colores de tipo (Pokédex en español y tipos del juego de cartas) ---------- */
const TYPE_COLOR = { Normal: '#A8A77A', Fuego: '#EE8130', Agua: '#6390F0', Planta: '#7AC74C', 'Eléctrico': '#F7D02C', Hielo: '#96D9D6', Lucha: '#C22E28', Veneno: '#A33EA1',
  Tierra: '#E2BF65', Volador: '#A98FF3', 'Psíquico': '#F95587', Bicho: '#A6B91A', Roca: '#B6A136', Fantasma: '#735797', 'Dragón': '#6F35FC', Siniestro: '#705746', Acero: '#B7B7CE', Hada: '#D685AD' };
const TCG_TYPE = { Grass: ['Planta', '#7AC74C'], Fire: ['Fuego', '#EE8130'], Water: ['Agua', '#6390F0'], Lightning: ['Rayo', '#F7D02C'], Psychic: ['Psíquico', '#A66FD6'], Fighting: ['Lucha', '#C8743B'],
  Darkness: ['Oscuridad', '#4B5A6B'], Metal: ['Metal', '#9AA7B5'], Fairy: ['Hada', '#E58BC4'], Dragon: ['Dragón', '#C2A33E'], Colorless: ['Incoloro', '#C9C9C0'] };
// Halo del color del tipo detrás de la carta
function typeGlow(dex) {
  const p = dex && POKE[dex], t = p && p.types && p.types.map(x => TYPE_COLOR[x]).filter(Boolean);
  if (!t || !t.length) return '';
  const a = t[0], b = t[1] || t[0];
  return `background:radial-gradient(ellipse 70% 55% at 35% 40%, ${a}88, transparent 70%),radial-gradient(ellipse 70% 55% at 65% 60%, ${b}77, transparent 72%)`;
}

/* ---------- ilustradores que suelen aparecer en los mismos sets y en la misma época ---------- */
const SIMILAR = {};
function similarIllustrators(name) {
  const k = name.toLowerCase() + '|' + illLang;
  if (SIMILAR[k]) return SIMILAR[k];
  const cond = langCond(illLang);
  const mine = q(`SELECT DISTINCT c.set_id FROM cards c JOIN sets s USING(set_id) WHERE c.illustrator = ? COLLATE NOCASE AND ${cond}`, [name]).map(r => r.set_id);
  if (!mine.length) return (SIMILAR[k] = []);
  const ph = mine.map(() => '?').join(',');
  const rows = q(`SELECT c.illustrator, COUNT(DISTINCT c.set_id) common, COUNT(*) n FROM cards c WHERE c.set_id IN (${ph}) AND c.illustrator IS NOT NULL AND c.illustrator != ? COLLATE NOCASE
    AND c.illustrator NOT LIKE '%Graphics%' AND c.illustrator NOT LIKE '%Ltd%' AND c.illustrator NOT LIKE '%Inc.%' AND c.illustrator NOT LIKE '%,%' AND c.illustrator NOT LIKE '%/%' GROUP BY c.illustrator HAVING common >= 3`, [...mine, name]);
  if (!rows.length) return (SIMILAR[k] = []);
  const tot = {}; q(`SELECT c.illustrator, COUNT(DISTINCT c.set_id) t FROM cards c JOIN sets s USING(set_id) WHERE ${cond} AND c.illustrator IN (${rows.map(() => '?').join(',')}) GROUP BY c.illustrator`, rows.map(r => r.illustrator)).forEach(r => tot[r.illustrator] = r.t);
  return (SIMILAR[k] = rows.map(r => ({ name: r.illustrator, common: r.common, score: r.common / Math.sqrt((tot[r.illustrator] || r.common) * mine.length) }))
    .sort((a, b) => b.score - a.score).slice(0, 8));
}
function similarSection(name) {
  const l = similarIllustrators(name);
  if (!l.length) return '';
  return `<div class="card col" style="gap:8px"><b>Si te gusta ${esc(name)}…</b><span class="muted">Ilustradores que más coinciden con su época y sus sets.</span>
    <div class="row" style="flex-wrap:wrap;gap:8px">${l.map(x => `<a class="pill" href="#/illustrator/${encodeURIComponent(x.name)}">${esc(x.name)} <span class="muted">· ${x.common} sets</span></a>`).join('')}</div></div>`;
}

/* ---------- Tu colección en números ---------- */
const COLS = {};
// Fecha de una carta: la suya si se conoce (promos), si no la de su set
const RD = () => hasCol('cards', 'released') ? 'COALESCE(c.released, s.release_date)' : 's.release_date';
const hasCol = (t, c) => (COLS[t] ||= q(`PRAGMA table_info(${t})`).map(r => r.name)).includes(c);
function viewStats() {
  const ids = Object.keys(COL.cards), vm = variantsOf(ids);
  const rows = ids.length ? q(`SELECT c.card_id, ${NAME} name, c.illustrator, c.dex_id, ${hasCol('cards', 'ptype') ? 'c.ptype' : 'NULL ptype'}, ${hasCol('cards', 'kind') ? 'c.kind' : 'NULL kind'}, c.image_base, c.local_id, ${RD()} release_date, s.lang, c.set_id, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name
    FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ids.map(() => '?').join(',')})`, ids) : [];
  if (!rows.length) { $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1>Tu colección en números</h1></div><p class="muted">Aún no tienes cartas en tu colección.</p></div>`; return; }
  const qty = id => COL.cards[id].qty || 1;
  let copies = 0, value = 0; const price = {};
  rows.forEach(r => { const p = ownPrice(r.card_id, vm[r.card_id]); price[r.card_id] = p; copies += qty(r.card_id); value += cardValue(r.card_id, p) || 0; });
  const count = (f, filt = () => true) => { const m = {}; rows.filter(filt).forEach(r => { const k = f(r); if (k != null && k !== '') m[k] = (m[k] || 0) + qty(r.card_id); }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const top = rows.filter(r => price[r.card_id] != null).sort((a, b) => price[b.card_id] - price[a.card_id])[0];
  const ill = count(r => r.illustrator), types = count(r => r.ptype), dex = count(r => r.dex_id, r => r.dex_id && (!r.kind || r.kind === 'Pokemon'));
  const years = count(r => (r.release_date || '').slice(0, 4)), oldest = rows.slice().sort((a, b) => (a.release_date || '9') < (b.release_date || '9') ? -1 : 1)[0];
  const bySet = {}; rows.forEach(r => (bySet[r.set_id] ||= { name: r.set_name, n: 0, lang: r.lang }).n++);
  const sets = Object.entries(bySet).filter(([, v]) => v.lang === 'es' || v.lang === 'en').map(([id, v]) => { const g = isMasterSet(id) ? null : goalProgress(id); return g && g.nb ? { id, ...v, n: g.bh, tot: g.nb } : { id, ...v, tot: setBinderIds(id).length }; }).filter(x => x.tot).map(x => ({ ...x, pc: Math.min(100, Math.round(x.n / x.tot * 100)) })).sort((a, b) => b.pc - a.pc).slice(0, 3);
  const spent = (COL.purchases || []).reduce((t, p) => t + (p.price || 0) * (p.type === 'single' ? 1 : (p.qty || 1)), 0);
  const tmax = types.length ? types[0][1] : 1, ymax = years.length ? Math.max(...years.map(y => y[1])) : 1;
  const topDex = dex[0], topDexName = topDex ? dexName(+topDex[0], '') : '';
  const S = (grad, inner) => `<div class="stat" style="background:${grad}">${inner}</div>`;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1>Números y valor</h1></div>${numTabs('#/stats')}
    ${S('linear-gradient(135deg,#1f6f5c,#0f2f3a)', `<span class="sk">Tienes</span><span class="sv">${copies.toLocaleString('es-ES')} cartas</span><span class="sk">${rows.length.toLocaleString('es-ES')} distintas · valen ${eur(value)}${spent ? ` · has gastado ${eur(spent)}` : ''}</span>`)}
    ${top ? S('linear-gradient(135deg,#7a4b12,#2b1a08)', `<div class="row" style="gap:14px;align-items:center"><a href="#/card/${encodeURIComponent(top.card_id)}" style="width:96px;flex:none">${cardImg(top, 'low', 'hero', top.name)}</a><div class="col"><span class="sk">Tu carta más cara</span><span class="sv">${esc(top.name)}</span><span class="sk">${esc(top.set_name)} · ${eur(price[top.card_id])}</span></div></div>`) : ''}
    ${ill.length ? S('linear-gradient(135deg,#4a2a7a,#1a1030)', `<span class="sk">Tu ilustrador más repetido</span><a class="sv" style="color:#fff" href="#/illustrator/${encodeURIComponent(ill[0][0])}">${esc(ill[0][0])} →</a><span class="sk">${ill[0][1]} cartas${ill[1] ? ` · después ${esc(ill[1][0])} (${ill[1][1]})${ill[2] ? ` y ${esc(ill[2][0])} (${ill[2][1]})` : ''}` : ''}</span>`) : ''}
    ${topDex ? S('linear-gradient(135deg,#1c4f8a,#0b1d33)', `<div class="row" style="gap:14px;align-items:center"><a href="#/dex/${topDex[0]}" style="width:96px;height:96px;display:flex;align-items:center;justify-content:center;flex:none">${spriteTag(+topDex[0], false, 'anim', topDexName)}</a><div class="col"><span class="sk">El Pokémon que más tienes</span><span class="sv">${esc(topDexName)}</span><span class="sk">${topDex[1]} cartas${dex[1] ? ` · después ${esc(dexName(+dex[1][0], ''))} (${dex[1][1]})` : ''}</span></div></div>`) : ''}
    ${types.length ? S('linear-gradient(135deg,#2d3a1a,#11160a)', `<span class="sk">Tu tipo favorito</span><span class="sv">${esc((TCG_TYPE[types[0][0]] || [types[0][0]])[0])}</span>
      <div class="col" style="gap:5px;margin-top:8px">${types.slice(0, 6).map(([t, n]) => `<div class="row" style="gap:8px;align-items:center"><span style="width:78px;font-size:13px">${esc((TCG_TYPE[t] || [t])[0])}</span><div style="flex:1;height:10px;border-radius:5px;background:#ffffff14"><div style="width:${n / tmax * 100}%;height:100%;border-radius:5px;background:${(TCG_TYPE[t] || [, '#999'])[1]}"></div></div><span style="width:34px;text-align:right;font-size:13px">${n}</span></div>`).join('')}</div>`) : ''}
    ${years.length ? S('linear-gradient(135deg,#6b1f3a,#2a0c17)', `<span class="sk">Tu año favorito</span><span class="sv">${esc(years[0][0])}</span><span class="sk">${years[0][1]} cartas salieron ese año</span>
      <div class="years">${years.slice().sort((a, b) => a[0] - b[0]).map(([y, n]) => `<div title="${y}: ${n}" style="height:${Math.max(4, n / ymax * 56)}px;${y === years[0][0] ? 'background:#fff' : ''}"></div>`).join('')}</div>`) : ''}
    ${oldest ? S('linear-gradient(135deg,#3b3b3b,#141414)', `<div class="row" style="gap:14px;align-items:center"><a href="#/card/${encodeURIComponent(oldest.card_id)}" style="width:80px;flex:none">${cardImg(oldest, 'low', 'hero', oldest.name)}</a><div class="col"><span class="sk">Tu carta más antigua</span><span class="sv">${esc(oldest.name)}</span><span class="sk">${esc(oldest.set_name)} · ${esc((oldest.release_date || '').slice(0, 4))}</span></div></div>`) : ''}
    ${sets.length ? S('linear-gradient(135deg,#145a4a,#08201b)', `<span class="sk">Tus sets más completos</span>${sets.map(x => `<a href="#/set/${encodeURIComponent(x.id)}" style="color:#fff" class="col"><div class="between" style="margin-top:8px"><b>${esc(x.name)}</b><b>${x.pc} %</b></div><div style="height:8px;border-radius:4px;background:#ffffff1f"><div style="width:${x.pc}%;height:100%;border-radius:4px;background:#3DDC97"></div></div><span class="sk">${x.n} de ${x.tot}</span></a>`).join('')}`) : ''}
  </div>`;
}

/* ---------- Modo enseñar: tus archivadores a pantalla completa, sin precios ni botones ---------- */
function showBinders() {
  const out = [];
  const ids = Object.keys(COL.cards);
  if (ids.length) q(`SELECT c.set_id, COUNT(*) n, COALESCE(s.name_es,s.name_en) name, s.release_date FROM cards c JOIN sets s USING(set_id) WHERE s.lang IN ('es','en') AND c.card_id IN (${ids.map(() => '?').join(',')}) GROUP BY c.set_id ORDER BY n DESC`, ids)
    .forEach(r => out.push({ k: 'set:' + r.set_id, label: r.name, sub: `${r.n} cartas` }));
  for (const [key, ord] of Object.entries(window.ORDEN || {})) {
    const name = (q(`SELECT illustrator FROM cards WHERE illustrator = ? COLLATE NOCASE LIMIT 1`, [key])[0] || {}).illustrator || key;
    const { E } = ordenData(ord), n = E.filter(e => ordenOwned(name, e)).length;
    if (n) out.unshift({ k: 'orden:' + name, label: 'Mi orden · ' + name, sub: `${n} de ${E.length}` });
  }
  return out;
}
function showPages(k) {   // [{img, empty}] en orden físico, con los bolsillos libres del principio
  const off = ((COL.binders || {})[k] || {}).off || 0, pockets = Array(off).fill(null);
  if (k.startsWith('set:')) {
    const ids = setBinderIds(k.slice(4)), info = {};
    q(`SELECT c.card_id, c.set_id, c.local_id, c.image_base, ${NAME} name, s.region FROM cards c JOIN sets s USING(set_id) WHERE c.set_id = ?`, [k.slice(4)]).forEach(r => info[r.card_id] = r);
    ids.forEach(id => pockets.push(COL.cards[id] && info[id] ? cardImg(info[id], 'high', '', info[id].name) : null));
  } else {
    const name = k.slice(6), ord = (window.ORDEN || {})[name.toLowerCase()];
    if (ord) ordenData(ord).E.forEach(e => pockets.push(ordenOwned(name, e) ? ordenImg(e, '', name) : null));
  }
  return pockets;
}
let SHOW_PG = {};
function viewShow(k) {
  document.body.classList.remove('showmode');
  if (!k) {
    const l = showBinders();
    $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1>Enseñar colección</h1></div>
      <span class="muted">Elige un archivador. Se abre a pantalla completa, sin precios ni botones: desliza para pasar páginas y toca la ✕ para salir.</span>
      <div class="list">${l.map(x => `<a class="item" href="#/show/${encodeURIComponent(x.k)}"><div class="col" style="flex:1"><b>${esc(x.label)}</b><span class="muted">${esc(x.sub)}</span></div>▶</a>`).join('') || '<p class="muted">Marca cartas de algún set o de Mi orden y aparecerán aquí.</p>'}</div></div>`;
    return;
  }
  const P = showPages(k), pages = Math.max(1, Math.ceil(P.length / 9)), label = (showBinders().find(x => x.k === k) || { label: '' }).label;
  document.body.classList.add('showmode');
  try { const d = document.documentElement; if (d.requestFullscreen && !document.fullscreenElement) d.requestFullscreen().catch(() => {}); } catch (e) {}
  const draw = (dir = '') => {
    let pg = Math.min(SHOW_PG[k] || 0, pages - 1); SHOW_PG[k] = pg;
    let html = '';
    for (let i = 0; i < 9; i++) { const c = P[pg * 9 + i]; html += `<div class="spk ${c ? '' : 'none'}"><div class="pk">${c || ''}</div></div>`; }
    $view.innerHTML = `<div class="show"><div class="showtop"><span>${esc(label)} · página ${pg + 1} de ${pages}</span><button class="pill" id="showx" aria-label="Salir">✕</button></div>
      <div class="showpage spread ${dir}">${html}</div></div>`;
    document.getElementById('showx').onclick = () => { document.body.classList.remove('showmode'); try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {} location.hash = '#/show'; };
    swipePages($view.querySelector('.show'), d => { const nx = (SHOW_PG[k] || 0) + d; if (nx < 0 || nx >= pages) return; SHOW_PG[k] = nx; draw(d > 0 ? 'fromR' : 'fromL'); });
  };
  draw();
}

/* ---------- Repetidas: lo que tienes más de una vez y no está ya a la venta ---------- */
function dupRows() {
  const ids = Object.keys(COL.cards).filter(id => (COL.cards[id].qty || 1) - ((COL.sell[id] || {}).qty || 0) > 1);
  if (!ids.length) return [];
  const vm = variantsOf(ids), info = {};
  q(`SELECT c.card_id, ${NAME} name, c.local_id, c.image_base, s.card_count, s.region, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name FROM cards c JOIN sets s USING(set_id) WHERE c.card_id IN (${ids.map(() => '?').join(',')})`, ids).forEach(r => info[r.card_id] = r);
  return ids.filter(id => info[id]).map(id => { const v = ownedVariant(id, vm[id]); return { id, i: info[id], v, extra: (COL.cards[id].qty || 1) - ((COL.sell[id] || {}).qty || 0) - 1, sug: vPrice(v) }; })
    .sort((a, b) => (b.sug || 0) - (a.sug || 0));
}
function dupToSell(r) {
  const s = COL.sell[r.id];
  if (s) s.qty = (s.qty || 1) + r.extra;
  else COL.sell[r.id] = { qty: r.extra, price: r.sug != null ? Math.round(r.sug * 100) / 100 : null, cond: 'NM', lang: r.i.region === 'asia' ? asiaOf(r.id)[0] : isEn(r.id) ? 'EN' : 'ES', cm: r.v ? r.v.cm_product_id : null, variant: r.v ? r.v.variant : null };
}
function dupSection() {
  const D = dupRows();
  if (!D.length) return '';
  const tot = D.reduce((t, r) => t + (r.sug || 0) * r.extra, 0);
  return `<div class="card col" style="gap:8px"><div class="between"><b>Repetidas (${D.reduce((t, r) => t + r.extra, 0)})</b><b>${eur(tot)}</b></div>
    <span class="muted">Copias que tienes de más (te quedas una de cada) y aún no están a la venta.</span>
    <div class="list">${D.slice(0, 40).map(r => `<div class="item">${img(r.i.image_base, 'thumb', '', r.id)}<div class="col" style="flex:1;min-width:0"><a href="#/card/${encodeURIComponent(r.id)}" style="color:var(--tx)"><b>${esc(r.i.name)} · ${esc(r.i.local_id)}</b></a><span class="muted">${esc(r.i.set_name)} · ${r.extra} de más · ${eur(r.sug)} c/u</span></div><button class="pill" data-dup="${esc(r.id)}" style="font-size:13px">A la venta</button></div>`).join('')}</div>
    <div class="row" style="flex-wrap:wrap"><button class="btn" id="dupall">Poner todas a la venta</button><button class="btn sec" id="dupwall">Copiar lista para Wallapop</button></div></div>`;
}
function wireDup() {
  const D = dupRows();
  $view.querySelectorAll('[data-dup]').forEach(b => b.onclick = () => { const r = D.find(x => x.id === b.dataset.dup); if (r) { dupToSell(r); saveCol(); toast('Puesta a la venta'); viewSell(); } });
  const all = document.getElementById('dupall'); if (all) all.onclick = () => { D.forEach(dupToSell); saveCol(); toast(`${D.length} cartas puestas a la venta`); viewSell(); };
  const w = document.getElementById('dupwall'); if (w) w.onclick = async () => {
    const t = 'Vendo cartas Pokémon repetidas (en perfecto estado, de funda directa):\n\n' + D.map(r => `· ${r.i.name} ${r.i.local_id}${r.i.card_count ? '/' + r.i.card_count : ''} (${r.i.set_name}, ${r.i.region === 'asia' ? 'japonés' : isEn(r.id) ? 'inglés' : 'español'})${r.extra > 1 ? ' ×' + r.extra : ''} — ${eur(r.sug)}`).join('\n') + '\n\nEnvío protegido con top loader. Pregunta por packs.';
    try { await navigator.clipboard.writeText(t); toast('Lista copiada'); } catch (e) { prompt('Copia el texto:', t); }
  };
}

/* ---------- Calendario de lanzamientos: lo anunciado (app/calendario.js) + lo que ya trae la base de datos ---------- */
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const daysTo = f => Math.round((new Date(f + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 864e5);
const cdText = n => n === 0 ? '¡Sale hoy!' : n === 1 ? 'Sale mañana' : n > 1 ? `Faltan ${n} días` : n === -1 ? 'Salió ayer' : `Salió hace ${-n} días`;
function calEntries() {
  const hoy = todayISO(), desde = new Date(Date.now() - 75 * 864e5).toISOString().slice(0, 10);
  const db = q(`SELECT set_id, lang, release_date, COALESCE(name_es,name_en,name_ja,name_local) name, name_ja, name_en FROM sets WHERE lang IN ('es','ja') AND release_date >= ? ORDER BY release_date`, [desde])
    .filter(s => !/デッキ|Deck|スターター|ボックス|Box|Starter|Kit/i.test((s.name || '') + ' ' + (s.name_en || '')));
  const out = db.map(s => ({ id: 'set:' + s.set_id, fecha: s.release_date, idioma: s.lang, nombre: s.lang === 'ja' && s.name_en && s.name_ja ? `${s.name_ja} · ${s.name_en}` : s.name, set: s.set_id, tipo: 'Set' }));
  const seen = new Set(out.map(e => e.set).concat(out.map(e => e.idioma + e.fecha)));
  (window.CALENDARIO || []).forEach(c => { if (c.set && seen.has(c.set)) return; if (!c.set && seen.has(c.idioma + c.fecha)) return; if (c.fecha >= desde) out.push(c); });
  return out.filter(e => e.idioma === 'es' && e.fecha >= hoy).sort((a, b) => a.fecha < b.fecha ? -1 : 1).map(e => ({ ...e, dias: daysTo(e.fecha), pasado: false }));   // solo lo que va a salir en España
}
const calAviso = id => ((COL.cal || []).includes(id));
function viewCalendar() {
  const E = calEntries(), next = E.filter(e => !e.pasado), past = E.filter(e => e.pasado).reverse(), N = next[0];
  const day = e => { const [y, m, d] = e.fecha.split('-'); return `<div class="calday"><b>${+d}</b><span>${MESES[+m - 1]} ${y.slice(2)}</span></div>`; };
  const row = e => `<div class="item calrow">${day(e)}<a ${e.set ? `href="#/set/${encodeURIComponent(e.set)}"` : e.fuente ? `href="${esc(e.fuente)}" target="_blank" rel="noopener"` : ''} class="col" style="flex:1;min-width:0;color:var(--tx)">
      <b>${esc(e.nombre)}</b>
      <span class="muted">${esc(cdText(e.dias))}${e.codigo ? ' · ' + esc(e.codigo) : ''}${e.nota ? ' · ' + esc(e.nota) : ''}</span></a>
      ${!e.pasado ? `<button class="pill ${calAviso(e.id) ? 'on' : ''}" data-cal="${esc(e.id)}" aria-pressed="${calAviso(e.id)}" aria-label="Avisarme el día que salga" style="display:flex;align-items:center">${ico('bell', 18)}</button>` : ''}</div>`;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1>Lanzamientos</h1></div>
    ${N ? `<div class="calnext"><span style="opacity:.8">Próximo lanzamiento en España</span><b style="font-size:22px">${esc(N.nombre)}</b>
      <span class="cd">${N.dias === 0 ? '¡Hoy!' : N.dias === 1 ? 'Mañana' : N.dias + ' días'}</span><span style="opacity:.8">${+N.fecha.slice(8)} de ${MESES[+N.fecha.slice(5, 7) - 1]} de ${N.fecha.slice(0, 4)}${N.nota ? ' · ' + esc(N.nota) : ''}</span></div>` : ''}
    <h2>Próximos</h2><div class="list">${next.map(row).join('') || '<p class="muted">No hay ningún lanzamiento anunciado todavía.</p>'}</div>
    <a class="btn sec" href="webcal://${location.host}${location.pathname.replace(/index\.html$/, '')}lanzamientos.ics" style="display:flex;align-items:center;justify-content:center;gap:8px">${ico('calendar', 18)} Añadir a mi calendario del iPhone</a>
    <span class="muted">Te suscribe a un calendario con los lanzamientos en España (con aviso el día antes) que se actualiza solo cuando se anuncia uno nuevo. La campana te manda además un aviso al móvil la mañana en que sale.</span>
    <p class="muted">Los sets entran solos en la app cuando se añaden a la base de datos. Los anunciados que aún no están, los apunto a mano: pídemelo cuando anuncien uno nuevo.</p></div>`;
  $view.querySelectorAll('[data-cal]').forEach(b => b.onclick = () => { const id = b.dataset.cal; COL.cal = COL.cal || []; const i = COL.cal.indexOf(id);
    if (i >= 0) COL.cal.splice(i, 1); else COL.cal.push(id); saveCol(); toast(i >= 0 ? 'Aviso quitado' : 'Te avisaré el día que salga'); viewCalendar(); });
}
function calBanner() {
  const N = calEntries().find(e => !e.pasado && e.dias <= 21);
  return N ? `<a class="card row" href="#/calendario" style="gap:12px;align-items:center;color:var(--tx)"><span class="gico" style="background:#E2465B">${ico('calendar', 18)}</span><div class="col" style="flex:1"><b>${esc(N.nombre)}</b><span class="muted">${esc(cdText(N.dias))}</span></div>${ico('chev', 16, 'chev')}</a>` : '';
}

/* ---------- recibir un precio del Atajo: #/precio?cm=886509&p=115.00&l=ES&c=NM&r=0 ---------- */
function viewRecvPrice(qs) {
  const P = new URLSearchParams(qs || ''), cm = parseInt(P.get('cm'), 10), price = parseFloat(String(P.get('p') || '').replace(/\./g, '').replace(',', '.')) || parseFloat(P.get('p'));
  const rev = P.get('r') === '1', l = (P.get('l') || 'ES').toUpperCase(), c = (P.get('c') || cmCond()).toUpperCase();
  const back = '<a href="#/" class="btn" style="align-self:flex-start">Ir a 9Bolsillos</a>';
  if (!cm || !(price > 0)) { $view.innerHTML = `<div class="stack"><h1>No he podido leer el precio</h1><p class="muted">Abre la carta en Cardmarket (desde el botón ↗ de 9B), espera a que se vean las ofertas y vuelve a usar el Atajo.</p>${back}</div>`; return; }
  const today = todayISO(), entry = { p: Math.round(price * 100) / 100, d: today, l, c };
  const pu = String(P.get('u') || ''); if (/^https:\/\/www\.cardmarket\.com\/[a-z]{2}\/Pokemon\/Products\/Singles\/[^?#\s]+$/.test(pu)) entry.u = pu;
  // No se toca la colección guardada aquí todavía: Safari puede tener una copia antigua. Se apunta como pendiente y
  // se aplica sobre la versión de tu cuenta (applyPendingReal), así no se pisa nada de lo que hiciste en la app.
  const pend = JSON.parse(localStorage.getItem('9b.realPending') || '{}'); { const t = l === 'EN' ? q("SELECT card_id FROM card_variants WHERE cm_product_id = ? AND card_id LIKE '%~en-%' LIMIT 1", [cm])[0] : null; pend[realKey(t ? cm + '@' + t.card_id : cm, rev)] = entry; } localStorage.setItem('9b.realPending', JSON.stringify(pend));
  try { history.replaceState(null, '', '#/'); } catch (e) {}   // para que al volver a abrir la app no se guarde otra vez
  const card = q(`SELECT c.card_id, c.set_id, c.local_id, c.image_base, ${NAME} name, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name, s.region FROM card_variants v JOIN cards c USING(card_id) JOIN sets s USING(set_id)
    WHERE v.cm_product_id = ? ORDER BY (s.lang = ?) DESC, (s.lang = 'es') DESC LIMIT 1`, [cm, l === 'EN' ? 'en' : 'es'])[0];
  let ord = null; if (!card) for (const [key, o] of Object.entries(window.ORDEN || {})) { const e = (o.cartas || []).find(x => x.cm === cm); if (e) { ord = { key, e }; break; } }
  const link = card ? '#/card/' + encodeURIComponent(card.card_id) : ord ? ordenRoute(ord.key.replace(/\b\w/g, m => m.toUpperCase()), ord.e) : '#/';
  $view.innerHTML = `<div class="stack" style="align-items:center;text-align:center;padding-top:20px">
    <div style="font-size:44px">✓</div><h1>Precio guardado</h1>
    ${card ? `<div style="width:150px">${cardImg(card, 'low', 'hero', card.name)}</div><b>${esc(card.name)}</b><span class="muted">${esc(card.set_name)} · ${esc(card.local_id)}</span>` : ord ? `<b>${esc(ord.e.n)}</b><span class="muted">${esc(ord.e.s)} · Mi orden</span>` : `<span class="muted">Producto ${cm} de Cardmarket (no está en tu base de datos todavía)</span>`}
    <div class="big">${eur(price)}</div><span class="realtag">${esc(realLabel(entry))}${rev ? ' · reverse holo' : ''}</span>
    <a href="${link}" class="btn" style="display:flex;align-items:center;justify-content:center">Ver la carta</a>
    <span id="rsync" class="muted" style="font-size:13px">Guardando en tu cuenta…</span>
    <span class="muted" style="font-size:13px">Se usa en el valor de tu colección, en «Qué comprar» y en los avisos durante ${REAL_DAYS} días.</span></div>`;
  (async () => {
    const el = () => document.getElementById('rsync');
    for (let i = 0; i < 20 && SB && !SB_USER; i++) { try { const ss = await SB.auth.getSession(); if (ss.data.session) SB_USER = ss.data.session.user; } catch (e) {} if (!SB_USER) await new Promise(r => setTimeout(r, 300)); }
    let r = await applyPendingReal(); if (r === 'none') r = SB && SB_USER ? 'cloud' : 'local';   // ya lo aplicó el arranque
    if (!el()) return;
    el().innerHTML = r === 'cloud' ? '<span class="up">✓ Guardado en tu cuenta: ya lo verás en la app</span>'
      : r === 'local' ? '<b style="color:var(--down)">Aquí (Safari) no tienes la sesión iniciada</b>: se ha guardado solo en Safari. Si usas 9B desde el icono de la pantalla de inicio, entra una vez en <a href="#/settings">Ajustes</a> de Safari con tu cuenta y vuelve a usar el Atajo.'
      : '<span style="color:var(--down)">No se ha podido subir a tu cuenta. Se queda pendiente y se subirá la próxima vez que abras 9B con conexión.</span>';
  })();
}
// Aplica los precios del Atajo pendientes. Con sesión: sobre la versión más reciente de la nube (sin pisar nada); sin sesión: aquí.
async function applyPendingReal() {
  const pend = JSON.parse(localStorage.getItem('9b.realPending') || '{}'), keys = Object.keys(pend);
  if (!keys.length) return 'none';
  const put = base => { base.real = base.real || {}; base.cmurl = base.cmurl || {};
    keys.forEach(k => { const { u, ...e } = pend[k]; if (u) base.cmurl[k.split('|')[0].split('@')[0]] = u; if (!base.real[k] || (e.d || '') >= (base.real[k].d || '')) base.real[k] = e; }); };
  if (!SB || !SB_USER) { put(COL); saveCol(); localStorage.removeItem('9b.realPending'); return 'local'; }
  try {
    const { data, error } = await SB.from('collections').select('data').eq('user_id', SB_USER.id).maybeSingle();
    if (error) throw error;
    const remote = data && data.data && data.data.cards ? data.data : null;
    if (remote && (remote.updatedAt || 0) > (COL.updatedAt || 0)) COL = Object.assign({ sealed: {}, alerts: {}, illustrators: {}, purchases: [], sell: {}, master: {}, extra: {} }, remote);
    put(COL); COL.updatedAt = Date.now(); localStorage.setItem(STORE_KEY, JSON.stringify(COL));
    await pushNow(); localStorage.removeItem('9b.realPending'); return 'cloud';
  } catch (e) { console.warn('Precio real:', e); return 'error'; }
}
/* ---------- iconos de línea propios (en lugar de emojis) ---------- */
const IC = {
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5L3 8z"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  chart: '<path d="M4 19V5M4 19h16"/><path d="M7 15l4-4 3 3 5-6"/>',
  stats: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  present: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/><path d="M10 8.5l4 1.5-4 1.5z" fill="currentColor"/>',
  cart: '<path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 8H6.2"/><circle cx="10" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/><path d="M6 6l9-3 1.5 3"/>',
  box: '<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.4"/>',
  brush: '<path d="M14.5 4.5l5 5L10 19H5v-5z"/><path d="M12.5 6.5l5 5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  camera: '<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6H8l1.5-2h5L16 6h2.5A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.8"/>',
  pencil: '<path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z"/><path d="M14 7l3.5 3.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  binder: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M9 3v18M12.5 8h4M12.5 12h4"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  printer: '<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/>',
  dex: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><circle cx="9" cy="8" r="2"/><path d="M8 13h8M8 17h5M14 8h2"/>',
  chev: '<path d="M9 5l7 7-7 7"/>',
};
const ico = (n, s = 20, extra = '') => `<svg class="ico ${extra}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || ''}</svg>`;
// Fila de lista agrupada estilo Ajustes del iPhone
const grow = (href, icon, color, title, sub) => `<a class="grow" href="${href}"><span class="gico" style="background:${color}">${ico(icon, 18)}</span><span class="col" style="flex:1;min-width:0;gap:1px"><b>${title}</b>${sub ? `<span class="muted">${sub}</span>` : ''}</span>${ico('chev', 16, 'chev')}</a>`;
function tidyView(root) {
  root.querySelectorAll('.muted:not([data-tidy]), p.muted:not([data-tidy])').forEach(el => {
    el.dataset.tidy = 1;
    if (el.closest('.item, .shoprow, .verdict, details.info, .list, .kpis, .herocard, .tile, summary, label, .rsheet, .toast, .center, .rtop, .card.muted') || el.classList.contains('card') || el.classList.contains('ell')) return;
    const t = (el.textContent || '').trim();
    if (t.length < 120) return;
    const prev = el.previousElementSibling;
    if (prev && prev.matches('details.info')) { prev.appendChild(el); return; }
    const first = !root.querySelector('details.info');
    const d = document.createElement('details'); d.className = 'info';
    d.innerHTML = `<summary>${first ? 'Cómo funciona' : 'Más detalles'}</summary>`; el.replaceWith(d); d.appendChild(el);
  });
  root.querySelectorAll('.up:not([data-arw]), .down:not([data-arw])').forEach(el => {
    el.dataset.arw = 1; const t = (el.textContent || '').trim();
    if (/^[+−-]\s?\d/.test(t) && !/^[▲▼]/.test(t)) el.insertAdjacentText('afterbegin', t[0] === '+' ? '▲ ' : '▼ ');
  });
}
function viewMore() {
  const n = k => Object.keys(COL[k] || {}).length, pl = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  $view.innerHTML = `<div class="stack"><h1>Más</h1>
    <div class="gsec"><span class="ghead">Tu colección</span><div class="group">
      ${grow('#/stats', 'stats', '#7C5CFA', 'Números y valor', 'Estadísticas, rentabilidad e informe en PDF')}
      ${grow('#/sealed', 'box', '#C79A3A', 'Sellado', pl(n('sealed'), 'producto', 'productos'))}
      ${grow('#/pokedex', 'dex', '#D64545', 'Pokédex', `Tu carta favorita de cada Pokémon · ${n('dexPick')} de ${DEX_N}`)}
      ${grow('#/pokemon', 'star', '#E3B341', 'Por Pokémon', pl(n('pokes'), 'Pokémon que sigues', 'Pokémon que sigues'))}
      ${grow('#/illustrators', 'brush', '#E0752B', 'Ilustradores', pl(n('illustrators'), 'colección que sigues', 'colecciones que sigues'))}
      ${grow('#/raras', 'star', '#E3B341', 'Mis raras ★', 'Las raras que has elegido de todos tus sets')}
      ${grow('#/etiquetas', 'printer', '#4C8DF6', 'Etiquetas de álbumes', 'Lomo y portada para imprimir')}
      ${grow('#/simulador', 'sparkle', '#9B59D0', 'Simulador de sobres', 'Abre sobres de mentira y mira qué sacas')}
      ${grow('#/aperturas', 'present', '#E0752B', 'Aperturas', pl((COL.openings || []).length, 'apertura apuntada', 'aperturas apuntadas'))}
      ${grow('#/metas', 'sparkle', '#8C6BF2', 'Metas del año', pl((COL.goals || []).length, 'meta', 'metas'))}
      ${grow('#/show', 'binder', '#2F9BF0', 'Enseñar colección', 'Tus archivadores a pantalla completa')}
      ${grow('#/sinimagen', 'camera', '#E2465B', 'Cartas sin imagen', (k => k ? `${k} por arreglar` : 'Ninguna por arreglar')(Object.keys(noImgList()).filter(id => !CUSTOM_IMG[id]).length))}</div></div>
    <div class="gsec"><span class="ghead">Comprar</span><div class="group">
      ${grow('#/ofertas', 'tag', '#E3B341', 'Ofertas de sellado', 'Chollos y preventas en tiendas españolas')}
      ${grow('#/wish', 'heart', '#E0526B', 'Lista de deseos', 'Cartas que quieres y avisos de precio')}
      ${grow('#/calendario', 'calendar', '#E2465B', 'Lanzamientos', 'Próximos sets en España')}
      ${grow('#/feria', 'search', '#F25C5C', 'Modo feria', '¿La tengo? ¿Cuánto pagar?')}
      ${grow('#/expenses', 'wallet', '#3A7BD5', 'Gastos', pl(COL.purchases.length, 'compra apuntada', 'compras apuntadas'))}</div></div>
    <div class="gsec"><span class="ghead">Compartir y vender</span><div class="group">
      ${grow('#/intercambio', 'cart', '#2F9BF0', 'Lista de intercambio', 'Tus repetidas y lo que buscas')}
      ${grow('#/regalos', 'present', '#E3B341', 'Lista de regalos', 'Ideas por precio para la familia')}
      ${grow('#/vender', 'chart', '#2FB57A', 'Momento de vender', 'Repetidas y las que más han subido')}
      ${grow('#/sell', 'tag', '#D5527F', 'Lista de venta', pl(n('sell'), 'carta', 'cartas'))}
      ${grow('#/ventas', 'tag', '#30A46C', 'Ventas y beneficio', 'Lo que has ganado y el contador de Hacienda (DAC7)')}</div></div>
    <div class="gsec"><span class="ghead">App</span><div class="group">
      ${grow('#/avisos', 'bell', '#F59E0B', 'Avisos', 'Qué te llega al móvil')}
      ${grow('#/widget', 'stats', '#5B8DEF', 'Widget', 'Tu colección en la pantalla de inicio')}
      ${grow('#/settings', 'gear', '#6B7280', 'Ajustes', 'Cuenta, apariencia, base de datos y copias')}</div></div></div>`;
}
// Pestañas comunes de «Números y valor»
const numTabs = cur => `<div class="seg numtabs" role="tablist">${[['#/stats', 'Números'], ['#/rentabilidad', 'Rentabilidad'], ['#/informe', 'Informe']].map(([h, l]) => `<a role="tab" aria-selected="${h === cur}" class="${h === cur ? 'on' : ''}" href="${h}">${l}</a>`).join('')}</div>`;
function viewAvisos() {
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1 style="flex:1">Avisos</h1></div>
    <div class="card col" style="gap:10px" id="pushcard"></div></div>`;
  pushCard();
}

let searchQ = '';
/* ---------- Escanear carta: foto → lectura del número y el nombre (Tesseract, en el propio móvil) → carta ---------- */
let TESS = null;
function loadTess() {
  return TESS ||= new Promise((ok, ko) => {
    const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    sc.onload = () => Tesseract.createWorker('eng').then(ok, ko); sc.onerror = ko; document.head.append(sc);
  }).catch(e => { TESS = null; throw e; });
}
const fold = t => (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
async function photoCanvas(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  // Franja de abajo ampliada: el número (116/086) es muy pequeño en la foto
  const sh = Math.round(bmp.height * 0.16), z = Math.min(3, 2400 / bmp.width), st = document.createElement('canvas');
  st.width = Math.round(bmp.width * z); st.height = Math.round(sh * z);
  st.getContext('2d').drawImage(bmp, 0, bmp.height - sh, bmp.width, sh, 0, 0, st.width, st.height);
  return [cv, st];
}
function scanParse(text) {
  const T = text.replace(/[‘’`´]/g, "'"), nums = [], seen = new Set();
  for (const m of T.matchAll(/(?:\b(TG|GG|RC|SV|SH))?(\d{1,3})\s*[\/|]\s*([A-Z]{0,3})\s*(\d{2,3})\b/g)) {
    const k = (m[1] || '') + m[2] + '/' + m[4]; if (!seen.has(k)) { seen.add(k); nums.push({ pre: m[1] || '', n: parseInt(m[2], 10), tot: parseInt(m[4], 10) }); } }
  const codes = [...new Set((T.match(/\b(?:S[VMI]?\d{1,2}[a-zA-Z]?|M\d{1,2}[a-zA-Z]?|SM\d{1,2}[a-zA-Z]?)\b/g) || []).map(x => x.toLowerCase()))];
  const words = [...new Set(fold(T).match(/[a-zñ]{4,}/g) || [])].filter(w => !/^(pokemon|basico|basic|stage|fase|evoluciona|ilus|illus|weakness|debilidad|resistencia|retirada|retreat|damage|dano|energia|energy|trainer|entrenador)$/.test(w));
  return { nums, codes, words };
}
function scanMatch(r) {
  const sel = `SELECT c.card_id, c.set_id, c.local_id, ${NAME} name, c.name_en, c.name_es, c.image_base, s.lang, s.card_count, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name
    FROM cards c JOIN sets s USING(set_id) WHERE s.lang IN ('es','en','ja') AND `;
  let rows = [];
  r.nums.forEach(x => { rows.push(...q(sel + `(c.local_id = ? OR (CAST(c.local_id AS INTEGER) = ? AND c.local_id GLOB '[0-9]*')) AND (s.card_count = ? OR ? = 1)`, [x.pre + String(x.n).padStart(x.pre ? 2 : 3, '0'), x.pre ? -1 : x.n, x.tot, x.pre ? 1 : 0]).map(c => Object.assign(c, { why: 2 }))); });
  if (!rows.length && r.nums.length) r.nums.forEach(x => rows.push(...q(sel + `CAST(c.local_id AS INTEGER) = ? AND c.local_id GLOB '[0-9]*'`, [x.n])));
  if (!rows.length && r.words.length) r.words.slice(0, 6).forEach(w => rows.push(...q(sel + `(lower(c.name_es) LIKE ? OR lower(c.name_en) LIKE ?) LIMIT 40`, ['%' + w + '%', '%' + w + '%'])));
  const uniq = {}; rows.forEach(c => { if (uniq[c.card_id]) return; const nm = fold((c.name_es || '') + ' ' + (c.name_en || ''));
    c.score = (c.why || 0) + r.words.filter(w => nm.includes(w)).length * 3 + (r.codes.includes(c.set_id.toLowerCase()) ? 6 : 0) + (c.lang === SETS_LANG ? 1 : 0) + (COL.cards[c.card_id] ? 0.5 : 0);
    uniq[c.card_id] = c; });
  return Object.values(uniq).sort((a, b) => b.score - a.score).slice(0, 10);
}
function scanOwn(c) {
  if (COL.cards[c.card_id]) { COL.cards[c.card_id].qty = (COL.cards[c.card_id].qty || 1) + 1; saveCol(); toast(`Ya la tenías: ahora tienes ${COL.cards[c.card_id].qty}`); return; }
  const v = (variantsOf([c.card_id])[c.card_id] || []).slice().sort((a, b) => (vPrice(a) ?? 1e9) - (vPrice(b) ?? 1e9))[0];
  COL.cards[c.card_id] = { set: c.set_id, cm: v ? v.cm_product_id : null, variant: v ? v.variant : null, qty: 1 }; saveCol();
  const i = setBinderIds(c.set_id).indexOf(c.card_id); toast(i >= 0 ? '✓ Añadida · 📒 va en la ' + spotTxt(binderSpot('set:' + c.set_id, i)) : '✓ Añadida a tu colección');
}
let SCAN = null;   // último resultado, para volver a la lista desde la ficha
function viewScan() {
  const res = SCAN;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/search" class="pill" style="display:flex;align-items:center" aria-label="Volver">←</a><h1>Escanear carta</h1></div>
    <label class="btn" style="display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer">${ico('camera', 20)} ${res ? 'Escanear otra' : 'Hacer foto a la carta'}<input type="file" id="scanf" accept="image/*" capture="environment" hidden></label>
    <span class="muted">Foto de frente, con buena luz y sin reflejos. Que se vea bien el número de abajo (por ejemplo 116/086).</span>
    <div id="scanout">${res ? scanResultHTML(res) : ''}</div></div>`;
  const out = document.getElementById('scanout');
  const wire = () => out.querySelectorAll('[data-sown]').forEach(b => b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); scanOwn(SCAN.cands[+b.dataset.sown]); out.innerHTML = scanResultHTML(SCAN); wire(); });
  wire();
  document.getElementById('scanf').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    out.innerHTML = '<p class="muted">Leyendo la carta… (la primera vez tarda un poco más: descarga el lector)</p>';
    try {
      const [w, [cv, st]] = await Promise.all([loadTess(), photoCanvas(f)]);
      const a = await w.recognize(cv), b = await w.recognize(st), r = scanParse((a.data.text || '') + '\n' + (b.data.text || ''));
      SCAN = { r, cands: scanMatch(r), thumb: cv.toDataURL('image/jpeg', 0.5) };
      out.innerHTML = scanResultHTML(SCAN); wire();
    } catch (e) { out.innerHTML = `<p class="muted" style="color:var(--down)">No he podido leer la foto (${esc(e.message || e)}). Comprueba la conexión la primera vez y vuelve a probar.</p>`; }
    ev.target.value = '';
  };
}
function scanResultHTML({ r, cands, thumb }) {
  const read = [r.nums.map(x => `${x.pre}${x.n}/${x.tot}`).join(', '), r.codes.join(', ').toUpperCase(), r.words.slice(0, 4).join(' ')].filter(Boolean).join(' · ');
  return `<div class="card row" style="gap:12px;align-items:center"><img src="${thumb}" alt="Tu foto" style="width:56px;border-radius:6px"><span class="muted">He leído: <b style="color:var(--tx)">${esc(read || 'nada claro')}</b></span></div>
    ${cands.length ? `<h2 style="margin-top:6px">${(cands.length === 1 || (cands[0].score >= 6 && cands[0].score - cands[1].score >= 3)) ? 'Es esta' : '¿Cuál es?'}</h2>` : '<p class="muted">No encuentro ninguna carta con eso. Repite la foto más cerca del número, o búscala por nombre.</p>'}
    <div class="list">${cands.map((c, i) => `<a class="item" href="#/card/${encodeURIComponent(c.card_id)}">${img(c.image_base, 'thumb', '', c.card_id)}
      <div class="col" style="flex:1;min-width:0"><b>${esc(c.name)} ${COL.cards[c.card_id] ? `<span class="up">✓${COL.cards[c.card_id].qty > 1 ? '×' + COL.cards[c.card_id].qty : ''}</span>` : ''}</b><span class="muted">${esc(c.set_name)} · ${esc(c.local_id)}${c.card_count ? '/' + c.card_count : ''} · ${(LANG_TAG[c.lang] || [''])[0]}</span></div>
      <button class="pill" data-sown="${i}" style="font-size:13px">${COL.cards[c.card_id] ? '+1' : 'La tengo'}</button></a>`).join('')}</div>`;
}
/* ---------- Buscar: cuando está vacío, recientes y accesos útiles ---------- */
const getRecent = () => { try { return JSON.parse(localStorage.getItem('9b.recent') || '[]'); } catch (e) { return []; } };
function saveRecent(t) { let l = getRecent().filter(x => x.toLowerCase() !== t.toLowerCase()); l.unshift(t); try { localStorage.setItem('9b.recent', JSON.stringify(l.slice(0, 8))); } catch (e) {} }
function searchHome() {
  const r = getRecent(), ill = Object.keys(COL.illustrators || {}).slice(0, 6);
  return `<div class="stack" style="gap:16px">
    <a class="scanhero" href="#/scan"><span class="gico" style="background:#2FB57A;width:44px;height:44px;border-radius:14px">${ico('camera', 22)}</span><span class="col" style="flex:1;gap:2px"><b>Escanear una carta</b><span class="muted">Hazle una foto y la encuentro por su número</span></span>${ico('chev', 16, 'chev')}</a>
    ${r.length ? `<div class="gsec"><div class="between"><span class="ghead">Recientes</span><button class="linkbtn" id="rclear">Borrar</button></div><div class="chips">${r.map(x => `<button class="chip" data-rq="${esc(x)}">${ico('clock', 14)}${esc(x)}</button>`).join('')}</div></div>` : ''}
    ${ill.length ? `<div class="gsec"><span class="ghead">Tus ilustradores</span><div class="chips">${ill.map(x => `<a class="chip" href="#/illustrator/${encodeURIComponent(x)}">${ico('brush', 14)}${esc(x)}</a>`).join('')}</div></div>` : ''}</div>`;
}
function wireSearchHome() {
  const inp = document.getElementById('s');
  $view.querySelectorAll('[data-rq]').forEach(b => b.onclick = () => { inp.value = b.dataset.rq; inp.dispatchEvent(new Event('input')); });
  const c = document.getElementById('rclear'); if (c) c.onclick = () => { try { localStorage.removeItem('9b.recent'); } catch (e) {} document.getElementById('res').innerHTML = searchHome(); wireSearchHome(); };
}
function viewSearch() {
  $view.innerHTML = `<div class="stack"><h1>Buscar</h1><div class="searchbox">${ico('search', 18)}<input type="search" id="s" placeholder="Nombre o siglas del set (p. ej. CRI 57)" value="${esc(searchQ)}" autocomplete="off"></div><div id="res"></div></div>`;
  const inp = document.getElementById('s');
  let t = null;
  const run = () => {
    searchQ = inp.value.trim();
    if (searchQ.length < 2) { document.getElementById('res').innerHTML = searchHome(); wireSearchHome(); return; }
    saveRecent(searchQ);
    const SEL = `SELECT c.card_id, COALESCE(CASE WHEN en9(c.card_id) THEN c.name_en END,c.name_es,c.name_en,c.name_ja,c.name_local) name, c.local_id, c.rarity, c.image_base, s.region, s.lang, s.release_date, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) set_name
      FROM cards c JOIN sets s USING(set_id)`;
    // Siglas del set: "CRI", "CRI 57", "CRI057", "57 CRI", "pikachu CRI"
    let setHits = [], rows = null;
    if (ABBR() !== 'NULL') {
      const toks = searchQ.split(/\s+/).flatMap(t => { const m = t.match(/^([A-Za-z][A-Za-z0-9]{1,4}?)(\d{1,3})$/); return m && !/^\d/.test(t) && m[1].length >= 2 ? [t, m[1], m[2]] : [t]; });
      for (const t of toks) {
        if (!/^[A-Za-z0-9]{2,5}$/.test(t) || /^\d+$/.test(t)) continue;
        const hits = q(`SELECT s.set_id, s.lang, s.abbr, COALESCE(s.name_es,s.name_en,s.name_ja,s.name_local) name, s.release_date,
          (SELECT COUNT(*) FROM cards c WHERE c.set_id = s.set_id) n FROM sets s WHERE UPPER(s.abbr) = ? AND s.lang IN ('es','en','ja') ORDER BY s.lang = 'es' DESC, s.release_date DESC`, [t.toUpperCase()]);
        if (!hits.length) continue;
        setHits = hits;
        const rest = searchQ.split(/\s+/).filter(x => x.toUpperCase() !== t.toUpperCase()).map(x => x.toUpperCase().startsWith(t.toUpperCase()) ? x.slice(t.length) : x).filter(Boolean);
        const num = rest.find(x => /^\d{1,3}(\/\d+)?$/.test(x)), txt = rest.filter(x => x !== num).join(' ');
        const ids = hits.map(h => h.set_id), ph = ids.map(() => '?').join(',');
        if (num || txt) {
          const w = [`c.set_id IN (${ph})`], a = ids.slice();
          if (num) { w.push('CAST(c.local_id AS INTEGER) = ?'); a.push(parseInt(num, 10)); }
          if (txt) { w.push('(c.name_es LIKE ? OR c.name_en LIKE ? OR c.name_ja LIKE ?)'); a.push('%' + txt + '%', '%' + txt + '%', '%' + txt + '%'); }
          rows = q(`${SEL} WHERE ${w.join(' AND ')} ORDER BY CAST(c.local_id AS INTEGER), s.lang = 'es' DESC LIMIT 80`, a);
        } else rows = null;   // solo siglas: el set arriba y, debajo, cartas con ese nombre (p. ej. "mew" es también 151)
        break;
      }
    }
    const like = '%' + searchQ + '%';
    if (rows === null) rows = q(`${SEL} WHERE s.lang IN ('es','en','ja') AND (c.name_es LIKE ? OR c.name_en LIKE ? OR c.name_ja LIKE ?) ORDER BY s.release_date DESC, c.set_id LIMIT 160`, [like, like, like]);
    const setsHtml = setHits.length ? `<div class="list" style="margin-bottom:12px">${setHits.map(h => `<a class="item" href="#/set/${encodeURIComponent(h.set_id)}"><div class="col" style="flex:1;min-width:0"><b class="ell">${esc(h.name)}</b><span class="muted">${h.lang === 'es' ? 'Español' : h.lang === 'ja' ? 'Japonés' : 'Inglés'} · ${h.n} cartas${h.release_date ? ' · ' + esc(h.release_date.slice(0, 4)) : ''}</span></div>${abbrTag(h.abbr)}</a>`).join('')}</div>` : '';
    const vm = variantsOf(rows.map(r => r.card_id));
    const ds = dexSearch(searchQ).slice(0, 6), dexHtml = ds.length ? `<div class="chips" style="margin-bottom:12px">${ds.map(d => `<a class="chip" href="#/dex/${d}">${ico('dex', 14)}Todas las de ${esc(dexName(d, ''))}</a>`).join('')}</div>` : '';
    document.getElementById('res').innerHTML = dexHtml + setsHtml + (rows.length ? '<div class="list">' : '') + rows.flatMap(r => { const ks = ownedKeys(r.card_id, vm[r.card_id]); return versionsOf(r, vm[r.card_id]).map(v => `<a class="item" href="${esc(cardRoute(r.card_id, vkey(v)))}">${img(r.image_base, 'thumb', '', r.card_id)}<div class="col" style="flex:1"><b>${esc(r.name)} ${ks.has(vkey(v)) ? '<span class="up">✓</span>' : ''}</b><span class="muted">${esc(r.set_name)} · ${esc(r.local_id)}${r.rarity && r.rarity !== 'None' ? ' · ' + esc(r.rarity) : ''}${LANG_TAG[r.lang] ? ' · ' + LANG_TAG[r.lang][0] : ''}${v && v.variant ? ' · <b>' + esc(vLabel(v)) + '</b>' : ''}</span></div><b>${eur(v ? vPrice(v) : manualOf(r.card_id))}</b></a>`); }).join('') + (rows.length ? '</div>' : setHits.length ? '' : '<p class="muted">Sin resultados.</p>');
  };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(run, 200); };
  run();
}

function viewSettings() {
  const days = HAS_HISTORY ? q('SELECT COUNT(DISTINCT day) n FROM history')[0].n : 0;
  $view.innerHTML = `<div class="stack"><div class="row"><a href="#/more" class="pill" style="display:flex;align-items:center">←</a><h1>Ajustes</h1></div>
    ${syncCard()}
    <a class="card row" href="#/papelera" style="gap:12px;align-items:center;color:var(--tx)"><span class="gico" style="background:#6B7280">${ico('box', 18)}</span><div class="col" style="flex:1"><b>Papelera</b><span class="muted">Lo borrado en los últimos 30 días</span></div>${ico('chev', 16)}</a>
    <a class="card row" href="#/avisos" style="gap:12px;align-items:center;color:var(--tx)"><span class="gico" style="background:#F59E0B">${ico('bell', 18)}</span><div class="col" style="flex:1"><b>Avisos al móvil</b><span class="muted">Qué te llega y cuándo</span></div>${ico('chev', 16)}</a>
    <div class="card col" style="gap:4px"><b>Apariencia</b>
      <label class="f">Tema<select id="theme"><option value="dark">Oscuro</option><option value="light">Claro</option><option value="auto">Como el iPhone</option></select></label>
      <label class="tg"><span class="col"><b>Tamaño de letra del iPhone</b><span class="muted">Si tienes la letra grande en el iPhone, 9B también</span></span><input type="checkbox" class="sw" id="dyntype"></label></div>
    <div class="card col" style="gap:10px"><b>Base de datos</b><span class="muted">Precios del ${PRICE_DATE.split('-').reverse().join('/')} · ${days} día${days === 1 ? '' : 's'} de historial</span>
      <span class="muted">${ONLINE ? 'Se actualiza sola cada vez que abres la app y hay precios nuevos.' : 'Para actualizar: descarga <b>9bolsillos.db</b> de tu repositorio de GitHub (Releases → datos) y cárgala aquí.'}</span>
      <label class="btn sec" style="display:flex;align-items:center;justify-content:center;cursor:pointer">Cargar base de datos nueva<input type="file" id="dbf" accept=".db" hidden></label></div>
    <div class="card col" style="gap:10px"><b>Estado mínimo en Cardmarket</b>
      <div class="seg" role="group">${Object.keys(CM_COND).map(k => `<button class="${cmCond() === k ? 'on' : ''}" data-cond="${k}">${k}</button>`).join('')}</div>
      <span class="muted">El botón "Ver en Cardmarket" abre las ofertas en estado ${condTxt(cmCond())}, en el idioma de cada carta. El precio real que apuntes se guarda con este estado.</span></div>
    <div class="card col" style="gap:10px"><b>Precio que usa la app</b>
      <div class="pills"><button class="pill ${PRICE_MODE === 'trend' ? 'on' : ''}" data-pm="trend">Tendencia</button><button class="pill ${PRICE_MODE === 'low' ? 'on' : ''}" data-pm="low">Oferta más baja</button></div>
      <span class="muted">"Oferta más baja" es el anuncio más barato publicado en Cardmarket, de cualquier idioma y estado, tal como estaba de madrugada. "Tendencia" es el precio medio de venta reciente, más estable. Los gráficos de evolución siempre usan la tendencia.</span></div>
    <div class="card col" style="gap:10px"><b>Cartas y versiones ocultas</b>
      <div class="pills"><button class="pill ${SHOW_NON_ES ? '' : 'on'}" data-ne="0">Ocultarlas</button><button class="pill ${SHOW_NON_ES ? 'on' : ''}" data-ne="1">Mostrarlas</button></div>
      <span class="muted">Se ocultan las que tú marques con "No existe" u "Ocultar", para que los porcentajes y el coste de completar sean los reales.</span></div>
    <div class="card col" style="gap:10px"><b>Tu colección</b><span class="muted">${Object.keys(COL.cards).length} cartas, ${Object.keys(COL.sealed).length} sellados, ${Object.keys(COL.alerts).length} deseos, ${COL.purchases.length} compras y ${Object.keys(COL.sell).length} a la venta. Se guardan solo en este navegador: haz copias de vez en cuando.</span>
      <div class="row" style="flex-wrap:wrap"><button class="btn sec" id="exp">Exportar copia</button>
      <label class="btn sec" style="display:flex;align-items:center;cursor:pointer">Importar copia<input type="file" id="imp" accept=".json" hidden></label></div></div>
    <div class="card col" style="gap:10px"><b>Datos</b><span class="muted">Cartas y sets: TCGdex (licencia MIT). Precios: guía pública de Cardmarket. Imágenes: TCGdex. 9Bolsillos no está afiliado a Pokémon, Cardmarket ni TCGdex.</span></div>
  </div>`;
  document.getElementById('dbf').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; try { const b = await f.arrayBuffer(); openDb(b); await idbPut('db', b); await idbPut('db_date', PRICE_DATE); toast('Base de datos actualizada'); viewSettings(); } catch (e) { alert('No se pudo cargar: ' + e.message); } };
  wireSync(viewSettings);
  pushCard();
  const thS = document.getElementById('theme'); if (thS) { thS.value = lsGet('theme', 'dark'); thS.onchange = () => { lsSet('theme', thS.value); window.__theme && window.__theme(); }; }
  const dt = document.getElementById('dyntype'); if (dt) { dt.checked = lsGet('dyntype', '1') !== '0'; dt.onchange = () => { lsSet('dyntype', dt.checked ? '1' : '0'); window.__type && window.__type(); }; }
  $view.querySelectorAll('[data-ne]').forEach(b => b.onclick = () => { SHOW_NON_ES = b.dataset.ne === '1'; try { localStorage.setItem('9b.showNonEs', SHOW_NON_ES ? '1' : '0'); } catch (e) {} viewSettings(); });
  $view.querySelectorAll('[data-pm]').forEach(b => b.onclick = () => { PRICE_MODE = b.dataset.pm; try { localStorage.setItem('9b.priceMode', PRICE_MODE); } catch (e) {} toast(PRICE_MODE === 'low' ? 'Usando la oferta más baja' : 'Usando la tendencia'); viewSettings(); });
  document.getElementById('exp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(Object.assign({}, COL, { images: CUSTOM_IMG }), null, 1)], { type: 'application/json' })); a.download = `9bolsillos-coleccion-${new Date().toISOString().slice(0, 10)}.json`; a.click(); };
  document.getElementById('imp').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; try { const c = JSON.parse(await f.text()); if (!c.cards) throw new Error('formato'); if (!confirm('Esto sustituye tu colección actual por la de la copia. ¿Seguir?')) return; const imgs = c.images || {}; delete c.images; COL = Object.assign({ sealed: {}, alerts: {}, illustrators: {}, purchases: [], sell: {}, master: {}, extra: {} }, c); saveCol(); for (const [k, v] of Object.entries(imgs)) { CUSTOM_IMG[k] = v; await idbPut('img:' + k, v); } toast('Colección importada'); viewSettings(); } catch (e) { alert('Archivo no válido'); } };
  $view.querySelectorAll('[data-cond]').forEach(b => b.onclick = () => { try { localStorage.setItem('cm_cond_min', b.dataset.cond); } catch (e) {} viewSettings(); });
}

function viewWelcome(msg) {
  $tabs.hidden = true;
  $view.innerHTML = `<div class="center"><h1>9Bolsillos</h1>
    <p>Para empezar, carga la base de datos de cartas y precios: el archivo <b>9bolsillos.db</b>.</p>
    <p class="muted">Lo tienes en tu repositorio de GitHub → Releases → datos. Solo hace falta la primera vez: se guarda en este navegador.</p>
    ${msg ? `<p class="down">${esc(msg)}</p>` : ''}
    <label class="btn" style="display:flex;align-items:center;justify-content:center;cursor:pointer">Elegir 9bolsillos.db<input type="file" id="dbf" accept=".db" hidden></label></div>`;
  document.getElementById('dbf').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    $view.querySelector('label').textContent = 'Cargando…';
    try { const b = await f.arrayBuffer(); openDb(b); await idbPut('db', b); await idbPut('db_date', PRICE_DATE); start(); }
    catch (e) { viewWelcome('No se pudo cargar: ' + e.message); }
  };
}

/* ---------- sincronización entre dispositivos (Supabase) ---------- */
const SB_CFG = window.NB_CONFIG || {};
const SB = (SB_CFG.supabaseUrl && SB_CFG.supabaseKey && window.supabase) ? window.supabase.createClient(SB_CFG.supabaseUrl, SB_CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } }) : null;
let SB_USER = null, SB_LAST = null, SB_BUSY = false, pushTimer = null, imgsDirty = false;
async function sbInit() {
  if (!SB) return;
  const { data } = await SB.auth.getSession();
  SB_USER = data && data.session ? data.session.user : null;
  // Si estás en Ajustes, se vuelve a dibujar con la sesión ya comprobada
  const redrawSettings = () => { if (DB && location.hash.startsWith('#/settings')) route(); };
  SB.auth.onAuthStateChange((_e, session) => { const was = SB_USER && SB_USER.id; SB_USER = session ? session.user : null; if (was !== (SB_USER && SB_USER.id)) redrawSettings(); });
  redrawSettings();
  if (SB_USER) { await syncNow(true); redrawSettings(); }
  if (await applyPendingReal() === 'cloud' && DB && !location.hash.includes('precio')) route();
}
// Trae la versión de la nube; se queda con la más reciente (la de la nube o la de este dispositivo)
async function syncNow(quiet) {
  if (!SB || !SB_USER || SB_BUSY) return;
  SB_BUSY = true;
  try {
    const { data, error } = await SB.from('collections').select('data, images, updated_at').eq('user_id', SB_USER.id).maybeSingle();
    if (error) throw error;
    const remote = data && data.data && data.data.cards ? data.data : null;
    for (const [k, v] of Object.entries((data && data.images) || {})) if (!CUSTOM_IMG[k]) { CUSTOM_IMG[k] = v; await idbPut('img:' + k, v); }
    if (!remote) { await pushNow(true); if (!quiet) toast('Colección subida a la nube'); }
    else {
      const merged = mergeDocs(COL, remote), gotNew = !sameDoc(merged, COL), sendNew = !sameDoc(merged, remote);
      if (gotNew) { COL = Object.assign({ sealed: {}, alerts: {}, illustrators: {}, purchases: [], sell: {}, master: {}, extra: {} }, merged); SNAP = snapOf(COL); localStorage.setItem(STORE_KEY, JSON.stringify(COL)); if (!quiet) toast('Colección actualizada desde la nube'); if (DB) route(); }
      if (sendNew) { await pushNow(true, true); if (!quiet && !gotNew) toast('Colección subida a la nube'); }
    }
    SB_LAST = new Date(); localStorage.setItem('9b.synced', SB_USER.id);
  } catch (e) { console.warn('Sync:', e); toast('No se pudo sincronizar: ' + (e.message || e)); }
  SB_BUSY = false;
}
function mergeCols(a, b) {
  const out = Object.assign({ sealed: {}, alerts: {}, illustrators: {}, purchases: [], sell: {}, master: {}, hide: {}, setHide: {} }, a);
  for (const k of ['cards', 'sealed', 'alerts', 'illustrators', 'sell', 'hide', 'extra', 'binders', 'real', 'manual', 'manualInfo', 'cmurl', 'setMode', 'envio']) out[k] = Object.assign({}, a[k] || {}, b[k] || {});
  out.real = {}; for (const src of [a.real || {}, b.real || {}]) for (const [k, v] of Object.entries(src)) if (!out.real[k] || (v.d || '') >= (out.real[k].d || '')) out.real[k] = v;
  out.master = Object.assign({}, a.master || {}); for (const [id, m] of Object.entries(b.master || {})) out.master[id] = Object.assign({}, out.master[id] || {}, m);
  out.setHide = Object.assign({}, a.setHide || {}); for (const [id, l] of Object.entries(b.setHide || {})) out.setHide[id] = [...new Set([...(out.setHide[id] || []), ...l])];
  const ids = new Set((a.purchases || []).map(p => p.id)); out.purchases = (a.purchases || []).concat((b.purchases || []).filter(p => !ids.has(p.id)));
  return out;
}
async function pushNow(withImages, merged) {
  if (!SB || !SB_USER) return;
  if (!merged) {   // antes de subir, se junta con lo que haya en la nube (otro dispositivo puede haber cambiado algo)
    const { data } = await SB.from('collections').select('data').eq('user_id', SB_USER.id).maybeSingle();
    const remote = data && data.data && data.data.cards ? data.data : null;
    if (remote) { const m = mergeDocs(COL, remote); if (!sameDoc(m, COL)) { COL = Object.assign({ sealed: {}, alerts: {}, illustrators: {}, purchases: [], sell: {}, master: {}, extra: {} }, m); SNAP = snapOf(COL); localStorage.setItem(STORE_KEY, JSON.stringify(COL)); if (DB) route(); } }
  }
  const row = { user_id: SB_USER.id, data: COL, updated_at: new Date().toISOString() };
  if (withImages || imgsDirty) row.images = CUSTOM_IMG;
  const { error } = await SB.from('collections').upsert(row);
  if (error) throw error;
  imgsDirty = false; SB_LAST = new Date();
}
function schedulePush() {
  if (!SB || !SB_USER) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => pushNow().catch(e => console.warn('Sync:', e)), 1500);
}
// Al volver a la app (por ejemplo, cambiar del móvil al ordenador), trae los cambios
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(true); });

/* ---------- avisos al móvil (Web Push) ---------- */
const PUSH_OK = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
let SW_REG = null;
function registerSw() { if (!('serviceWorker' in navigator) || location.protocol === 'file:') return Promise.resolve(null); return navigator.serviceWorker.register('sw.js').then(r => SW_REG = r).catch(e => { console.warn('SW:', e); return null; }); }
function b64u(s) { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }
async function currentSub() { const r = SW_REG || await registerSw(); return r ? r.pushManager.getSubscription() : null; }
async function pushCard() {
  const el = document.getElementById('pushcard'); if (!el) return;
  const key = (window.NB_CONFIG || {}).vapidPublicKey;
  const head = '<b>Avisos al móvil</b><span class="muted">Te llega una notificación cuando una carta de tu lista de deseos baja de tu precio objetivo. Se comprueba cada mañana, al actualizarse los precios.</span>';
  let body = '';
  if (!PUSH_OK) body = IS_IOS && !STANDALONE ? '<span class="muted">En iPhone primero instala la app: en Safari, Compartir → "Añadir a pantalla de inicio", y ábrela desde el icono. Necesita iOS 16.4 o posterior.</span>' : '<span class="muted">Este navegador no admite avisos.</span>';
  else if (!key) body = '<span class="muted">Falta la clave de avisos (vapidPublicKey) en config.js. Mira el LEEME.</span>';
  else if (!SB_USER) body = '<span class="muted">Entra en "Sincronizar entre dispositivos" para activar los avisos.</span>';
  else {
    const sub = await currentSub().catch(() => null);
    const perm = Notification.permission;
    body = perm === 'denied' ? '<span class="muted">Has bloqueado las notificaciones de 9Bolsillos. Actívalas en los ajustes del navegador o del móvil y vuelve aquí.</span>'
      : sub ? `<span class="up" style="font-weight:600">Activados en este dispositivo</span><span class="muted">${Object.values(COL.alerts).filter(a => a.target).length} deseos con precio objetivo.</span>
        <div class="col" style="gap:8px"><label class="f"><b>Chollos de sellado</b><span class="muted">Producto en español a buen precio con envío</span><select id="pschol"><option value="all" ${(COL.chollos || 'all') === 'all' ? 'selected' : ''}>Avisarme de todos</option><option value="marked" ${COL.chollos === 'marked' ? 'selected' : ''}>Solo de los productos que marque</option><option value="off" ${COL.chollos === 'off' ? 'selected' : ''}>No avisar</option></select></label>
        <label class="tg"><span class="col"><b>Cazachollos de tus deseos</b><span class="muted">Cartas de tu lista de deseos rebajadas en Cardmarket o baratas en eBay</span></span><input type="checkbox" class="sw" id="pscaza" ${COL.cazaOff ? '' : 'checked'}></label>
        <label class="f">Es un chollo si está más barata al menos un<select id="pscpct">${[10, 15, 20, 30].map(x => `<option value="${x}" ${x === cazaPct() ? 'selected' : ''}>${x} %</option>`).join('')}</select></label>
        <label class="tg"><span class="col"><b>Resumen de la semana (domingos)</b><span class="muted">Los domingos: cuánto vale tu colección y qué se ha movido</span></span><input type="checkbox" class="sw" id="psweek" ${COL.weeklyOff ? '' : 'checked'}></label>
        <label class="tg"><span class="col"><b>Cartas nuevas de Komiya</b><span class="muted">Cuando sale una carta suya nueva en un set japonés</span></span><input type="checkbox" class="sw" id="pskom" ${COL.komiyaOff ? '' : 'checked'}></label>
        <label class="tg"><span class="col"><b>Cartas que te faltan, rebajadas</b><span class="muted">Cartas que te faltan, un 15 % por debajo de su media</span></span><input type="checkbox" class="sw" id="psrad" ${COL.radarOff ? '' : 'checked'}></label>
        <label class="tg"><span class="col"><b>Sellado para revender</b><span class="muted">Sellado en una tienda española que, vendido en Cardmarket, te deja al menos 10 € y un 15 % después de la comisión</span></span><input type="checkbox" class="sw" id="psrev" ${COL.reventaOff ? '' : 'checked'}></label>
        <label class="tg"><span class="col"><b>Qué vender</b><span class="muted">Algo tuyo que ya vale el doble de lo que pagaste o está en su máximo de 90 días</span></span><input type="checkbox" class="sw" id="psvd" ${COL.venderOff ? '' : 'checked'}></label>
        <label class="tg"><span class="col"><b>Preventas de sets nuevos en español</b><span class="muted">Cuando las tiendas abren reservas de un set nuevo</span></span><input type="checkbox" class="sw" id="psprev" ${COL.preventaOff ? '' : 'checked'}></label>
        <label class="tg"><span class="col"><b>Cómo van tus metas (día 1 de cada mes)</b><span class="muted">El día 1 de cada mes</span></span><input type="checkbox" class="sw" id="psgoal" ${COL.goalsOff ? '' : 'checked'}></label></div>
        <div class="row" style="flex-wrap:wrap"><button class="btn sec" id="pstest">Probar</button><button class="btn warn" id="psoff">Desactivar aquí</button></div>`
      : '<div class="row"><button class="btn" id="pson">Activar avisos en este dispositivo</button></div>';
  }
  el.innerHTML = head + body;
  const on = document.getElementById('pson'), off = document.getElementById('psoff'), test = document.getElementById('pstest');
  const pc = document.getElementById('pschol'); if (pc) pc.onchange = () => { if (pc.value === 'all') delete COL.chollos; else COL.chollos = pc.value; saveCol(); toast('Guardado'); };
  const pw = document.getElementById('psweek'); if (pw) pw.onchange = () => { if (pw.checked) delete COL.weeklyOff; else COL.weeklyOff = true; saveCol(); };
  const pk = document.getElementById('pskom'); if (pk) pk.onchange = () => { if (pk.checked) delete COL.komiyaOff; else COL.komiyaOff = true; saveCol(); };
  { const cp = document.getElementById('pscpct'); if (cp) cp.onchange = () => { COL.cazaPct = +cp.value; saveCol(); toast('Guardado'); }; }
  [['pscaza', 'cazaOff'], ['psrad', 'radarOff'], ['psrev', 'reventaOff'], ['psvd', 'venderOff'], ['psprev', 'preventaOff'], ['psgoal', 'goalsOff']].forEach(([id, k]) => { const el = document.getElementById(id); if (el) el.onchange = () => { if (el.checked) delete COL[k]; else COL[k] = true; saveCol(); }; });
  if (on) on.onclick = async () => {
    try {
      if (await Notification.requestPermission() !== 'granted') { toast('Sin permiso para notificaciones'); return pushCard(); }
      const r = SW_REG || await registerSw(); await navigator.serviceWorker.ready;
      const sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) });
      const { error } = await SB.from('push_subs').upsert({ endpoint: sub.endpoint, user_id: SB_USER.id, sub: sub.toJSON(), ua: navigator.userAgent.slice(0, 200) });
      if (error) { await sub.unsubscribe(); throw error; }
      toast('Avisos activados');
    } catch (e) { alert('No se pudieron activar los avisos: ' + (e.message || e) + (/push_subs/.test(e.message || '') ? '\n\n¿Has ejecutado el SQL de avisos en Supabase? Mira el LEEME.' : '')); }
    pushCard();
  };
  if (off) off.onclick = async () => { const sub = await currentSub(); if (sub) { await SB.from('push_subs').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); } toast('Avisos desactivados en este dispositivo'); pushCard(); };
  if (test) test.onclick = async () => { const r = SW_REG || await registerSw(); r.showNotification('9Bolsillos', { body: 'Así te llegarán los avisos de precio.', icon: 'icon-192.png', data: { url: './#/wish' } }); };
}

function syncCard() {
  if (!SB) return `<div class="card col" style="gap:8px"><b>Sincronizar entre dispositivos</b><span class="muted">Sin configurar. Sigue los pasos del archivo LEEME para conectar tu cuenta gratuita de Supabase; después podrás entrar con tu email aquí y en el móvil.</span></div>`;
  if (!SB_USER) return `<div class="card col" style="gap:10px"><b>Sincronizar entre dispositivos</b>
    <span class="muted">Entra con tu cuenta y tu colección será la misma en el ordenador y en el móvil.</span>
    <label class="f">Email<input type="text" id="sbe" autocomplete="email" inputmode="email"></label>
    <label class="f">Contraseña<input type="password" id="sbp" autocomplete="current-password" style="height:44px;border-radius:10px;border:1px solid #39404B;background:var(--bg);color:var(--tx);padding:0 12px"></label>
    <div class="row" style="flex-wrap:wrap"><button class="btn" id="sbin">Entrar</button><button class="btn sec" id="sbup">Crear cuenta</button></div></div>`;
  return `<div class="card col" style="gap:10px"><b>Sincronizar entre dispositivos</b>
    <span class="muted">Conectado como <b style="color:var(--tx)">${esc(SB_USER.email)}</b>${SB_LAST ? ` · última sincronización ${SB_LAST.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}` : ''}. Los cambios se guardan solos.</span>
    <span class="muted" id="sbdiag">Comprobando la nube…</span>
    <div class="row" style="flex-wrap:wrap"><button class="btn sec" id="sbnow">Sincronizar ahora</button><button class="btn warn" id="sbout">Cerrar sesión</button></div>
    <details><summary class="muted" style="cursor:pointer">Opciones avanzadas</summary><div class="row" style="flex-wrap:wrap;margin-top:8px">
      <button class="btn sec" id="sbup2">Subir este dispositivo a la nube</button><button class="btn sec" id="sbdown">Bajar la colección de la nube</button></div>
      <span class="muted" style="font-size:12px">"Subir" sustituye lo que hay en la nube por lo de este dispositivo. "Bajar" hace lo contrario. Úsalos si los dos dispositivos no coinciden.</span></details></div>`;
}
function wireSync(rerender) {
  const g = id => document.getElementById(id);
  if (g('sbin')) g('sbin').onclick = async () => { const { error } = await SB.auth.signInWithPassword({ email: g('sbe').value.trim(), password: g('sbp').value }); if (error) { alert('No se pudo entrar: ' + error.message); return; } const s = await SB.auth.getSession(); SB_USER = s.data.session.user; await syncNow(); rerender(); };
  if (g('sbup')) g('sbup').onclick = async () => { const email = g('sbe').value.trim(), password = g('sbp').value; if (password.length < 8) { alert('La contraseña debe tener al menos 8 caracteres'); return; } const { data, error } = await SB.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }); if (error) { alert('No se pudo crear la cuenta: ' + error.message); return; } if (data.session) { SB_USER = data.session.user; await syncNow(); rerender(); } else alert('Cuenta creada. Revisa tu email para confirmarla y luego pulsa "Entrar".'); };
  if (g('sbnow')) g('sbnow').onclick = async () => { g('sbnow').textContent = 'Sincronizando…'; await syncNow(); rerender(); };
  if (g('sbout')) g('sbout').onclick = async () => { await SB.auth.signOut(); SB_USER = null; rerender(); };
  if (g('sbdiag')) (async () => {
    const { data, error } = await SB.from('collections').select('data, updated_at').eq('user_id', SB_USER.id).maybeSingle();
    const local = Object.keys(COL.cards).length;
    g('sbdiag').innerHTML = error ? `<span class="down">Error con la nube: ${esc(error.message)}</span>`
      : `En la nube: <b style="color:var(--tx)">${data && data.data && data.data.cards ? Object.keys(data.data.cards).length : 0} cartas</b>${data ? ' (guardado ' + new Date(data.updated_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ')' : ' (vacía)'} · en este dispositivo: <b style="color:var(--tx)">${local} cartas</b>`;
  })();
  if (g('sbup2')) g('sbup2').onclick = async () => { if (!confirm('¿Sustituir lo que hay en la nube por la colección de este dispositivo?')) return; try { COL.updatedAt = Date.now(); localStorage.setItem(STORE_KEY, JSON.stringify(COL)); await pushNow(true); localStorage.setItem('9b.synced', SB_USER.id); toast('Subida a la nube'); } catch (e) { alert('Error: ' + e.message); } rerender(); };
  if (g('sbdown')) g('sbdown').onclick = async () => { if (!confirm('¿Sustituir la colección de este dispositivo por la de la nube?')) return;
    const { data, error } = await SB.from('collections').select('data, images').eq('user_id', SB_USER.id).maybeSingle();
    if (error || !data || !data.data || !data.data.cards) { alert(error ? 'Error: ' + error.message : 'La nube está vacía'); return; }
    COL = Object.assign({ sealed: {}, alerts: {}, illustrators: {}, purchases: [], sell: {}, master: {}, extra: {} }, data.data); localStorage.setItem(STORE_KEY, JSON.stringify(COL)); localStorage.setItem('9b.synced', SB_USER.id);
    for (const [k, v] of Object.entries(data.images || {})) { CUSTOM_IMG[k] = v; await idbPut('img:' + k, v); }
    toast('Colección bajada de la nube'); rerender(); };
}

/* ---------- router ---------- */
function route() {
  if (!DB) return;
  ordenAuto();
  const h = decodeURIComponent(location.hash.slice(1) || '/');
  const [, a, b] = h.split('/');
  const tab = { '': 'home', sets: 'sets', set: 'sets', card: 'sets', ocard: 'sets', illustrators: 'more', illustrator: 'sets', search: 'search', alerts: 'more', wish: 'more', settings: 'more', more: 'more', buy: 'buy', scan: 'search', dex: 'sets', stats: 'more', calendario: 'more', show: 'more', expenses: 'more', sealed: 'more', sealeditem: 'sets', sell: 'more', ofertas: 'more', envios: 'more', abrir: 'more', aperturas: 'more', intercambio: 'more', i: 'more', feria: 'more', regalos: 'more', g: 'more', informe: 'more', rentabilidad: 'more', metas: 'more', avisos: 'more', papelera: 'more', vender: 'more', ventas: 'more', importarcm: 'more', centrado: 'sets', widget: 'more', faltas: 'sets', simulador: 'more', raras: 'more', pokedex: 'sets', pokemon: 'sets', sinimagen: 'more', etiquetas: 'more' }[a || ''] || 'home';
  $tabs.querySelectorAll('a').forEach(x => x.classList.toggle('on', x.dataset.t === tab));
  window.scrollTo(0, 0);
  $view.classList.remove('vin'); void $view.offsetWidth; $view.classList.add('vin');   // entrada suave de cada pantalla
  if (a !== 'show' || !b) document.body.classList.remove('showmode');
  if (a === 'card' || a === 'ocard') { if (LIST_CTX && LIST_CTX.includes(location.hash)) NAV_CTX = LIST_CTX; else if (!(NAV_CTX && NAV_CTX.includes(location.hash))) NAV_CTX = null; } else LIST_CTX = null;
  try {
    if (!a) viewHome();
    else if (a.startsWith('precio')) viewRecvPrice(location.hash.split('?')[1] || '');   // sin decodificar: la dirección de Cardmarket lleva barras
    else if (a === 'sets') viewSets();
    else if (a === 'set') viewSet(b);
    else if (a === 'illustrators') viewIllustrators();
    else if (a === 'illustrator') viewIllustrator(b);
    else if (a === 'card') viewCard(b, h.split('/')[3]);
    else if (a === 'ocard') viewOrdenCard(b, h.split('/')[3]);
    else if (a === 'search') viewSearch();
    else if (a === 'alerts' || a === 'wish') viewWishlist();
    else if (a === 'expenses') viewExpenses();
    else if (a === 'sealed') viewSealed();
    else if (a === 'ofertas') viewOffers();
    else if (a === 'abrir') viewOpen(b);
    else if (a === 'aperturas') viewOpenings();
    else if (a === 'intercambio') viewTrade();
    else if (a === 'i') viewTradeShared(b);
    else if (a === 'feria') viewFeria();
    else if (a === 'regalos') viewGifts();
    else if (a === 'g') viewGiftsShared(b);
    else if (a === 'informe') viewReport();
    else if (a === 'rentabilidad') viewProfit();
    else if (a === 'metas') viewGoals();
    else if (a === 'avisos') viewAvisos();
    else if (a === 'papelera') viewTrash();
    else if (a === 'vender') viewSellNow();
    else if (a === 'ventas') viewSales(b);
    else if (a === 'importarcm') viewImportCm();
    else if (a === 'centrado') viewCentering(b);
    else if (a === 'widget') viewWidget();
    else if (a === 'faltas') viewMissing(b);
    else if (a === 'simulador') viewSimulador(b ? decodeURIComponent(b) : null);
    else if (a === 'raras') viewPicks();
    else if (a === 'sinimagen') viewNoImg();
    else if (a === 'etiquetas') viewLabels();
    else if (a === 'envios') viewEnvios();
    else if (a === 'sealeditem') viewSealedItem(b);
    else if (a === 'sell') viewSell();
    else if (a === 'buy') viewBuy();
    else if (a === 'scan') viewScan();
    else if (a === 'dex') viewDex(+b);
    else if (a === 'pokedex') viewPokedex();
    else if (a === 'pokemon') viewPokemon();
    else if (a === 'stats') viewStats();
    else if (a === 'calendario') viewCalendar();
    else if (a === 'show') viewShow(b ? decodeURIComponent(b) : '');
    else if (a === 'more') viewMore();
    else if (a === 'settings') viewSettings();
    else viewHome();
  } catch (e) { console.error(e); $view.innerHTML = `<p class="down">Error: ${esc(e.message)}</p>`; }
}
// Cuando la base corrige a qué producto de Cardmarket corresponde una carta, lo guardado (cartas, deseos, ventas, compras) pasa al producto bueno
function relinkCol() {
  if (!DB) return false;
  const A = COL.alerts || {}, M = COL.master || {}, S = COL.sell || {}, B = COL.purchases || [];
  const ids = [...new Set([...Object.keys(COL.cards || {}), ...Object.keys(M), ...Object.keys(S), ...Object.values(A).map(a => a && a.card), ...B.map(p => p && p.card)].filter(Boolean))];
  if (!ids.length) return false;
  const vm = variantsOf(ids); let n = 0;
  const to = (id, cm, variant) => { const vs = vm[id]; if (!cm || !vs || !vs.length) return null;
    const same = vs.filter(v => v.cm_product_id === cm);   // el producto está bien, pero la versión estaba sin tipo: pasa a la básica
    if (same.length) return same.some(v => (v.variant || '') === (variant || '')) ? null : same[0]; return vs.find(v => (v.variant || '') === (variant || '')) || vs[0]; };
  const fix = (id, e) => { const v = e && to(id, e.cm, e.variant); if (v) { e.cm = v.cm_product_id; e.variant = v.variant; n++; } return v; };
  for (const [id, e] of Object.entries(COL.cards || {})) fix(id, e);
  for (const [id, e] of Object.entries(S)) fix(id, e);
  B.forEach(p => { if (p && p.card) fix(p.card, p); });
  for (const [k, a] of Object.entries(A)) if (a && a.card && fix(a.card, a)) { const nk = wishKey({ cm_product_id: a.cm, variant: a.variant }, a.card); delete A[k]; if (!A[nk]) A[nk] = a; }
  for (const [id, m] of Object.entries(M)) for (const k of Object.keys(m || {})) { const [cm, variant] = k.split('|'), v = (vm[id] || []).some(x => vkey(x) === k) ? null : to(id, +cm, variant) || (vm[id] || []).find(x => x.cm_product_id === +cm && (x.variant || '') === (variant || '')); if (v) { delete m[k]; m[vkey(v)] = 1; n++; } }
  if (n) saveCol();
  return n > 0;
}
/* ---------- español e inglés separados: mover lo guardado de una carta a la otra ---------- */
const MOVED_IMG = [];
function moveCard(a, b) {
  const S = setOf(a), T = setOf(b), from = isEn(b) ? 'ES' : 'EN', to = isEn(b) ? 'EN' : 'ES';
  const relang = l => l.map(x => Object.assign({}, x, { lang: !x.lang || x.lang === from ? to : x.lang }));
  const e = COL.cards[a];
  if (e) {
    const old = relang(copiesOf(a)), cur = COL.cards[b];
    if (cur) { const all = relang(copiesOf(b)).concat(old); cur.copies = all; cur.qty = all.length; }
    else COL.cards[b] = Object.assign({}, e, { set: T, copies: old, qty: old.length });
    delete COL.cards[a];
  }
  for (const k of ['master', 'hide', 'picks', 'sell', 'manual', 'manualInfo']) { const m = COL[k]; if (m && m[a] != null) { if (m[b] == null) m[b] = m[a]; else if (k === 'master') Object.assign(m[b], m[a]); delete m[a]; } }
  if (COL.sell && COL.sell[b] && COL.sell[b].lang === from) COL.sell[b].lang = to;
  for (const d of Object.keys(COL.dexPick || {})) if (COL.dexPick[d] === a) COL.dexPick[d] = b;
  for (const [k, al] of Object.entries(COL.alerts || {})) if (al && al.card === a) { delete COL.alerts[k]; COL.alerts[wishKey({ cm_product_id: al.cm, variant: al.variant }, b)] = Object.assign({}, al, { card: b }); }
  const L = (COL.rareOrder || {})[S]; if (L && L.includes(a)) { L.splice(L.indexOf(a), 1); const M = (COL.rareOrder[T] ||= []); if (!M.includes(b)) M.push(b); }
  (COL.purchases || []).forEach(p => { if (p && p.card === a) p.card = b; });
  if (CUSTOM_IMG[a] && !CUSTOM_IMG[b]) { CUSTOM_IMG[b] = CUSTOM_IMG[a]; MOVED_IMG.push(b); }
}
// Guarda una mudanza sin que cuente como borrado (ni papelera ni «Deshacer»)
function saveMoved() {
  trackChanges(); COL.updatedAt = Date.now(); localStorage.setItem(STORE_KEY, JSON.stringify(COL));
  MOVED_IMG.splice(0).forEach(id => { idbPut('img:' + id, CUSTOM_IMG[id]); imgsDirty = true; });
  schedulePush();
}
// Lo que tenías marcado en inglés cuando las dos cartas eran una pasa a la carta inglesa. Se puede repetir sin efecto.
function splitLangs() {
  if (!DB || !EN_SETS.size) return false;
  let n = 0; const sets = new Set(), CL = COL.cardLang || {};
  const ids = new Set([...Object.keys(COL.cards || {}), ...Object.keys(CL), ...Object.keys(COL.picks || {}), ...Object.keys(COL.sell || {}), ...Object.values(COL.dexPick || {}), ...Object.values(COL.alerts || {}).map(a => a && a.card)].filter(Boolean));
  for (const id of ids) {
    if (id.includes('~en-')) continue;
    const gone = !hasCard(id), t = otherLang(id);
    if (t && (gone || CL[id] === 'EN')) {
      const e = COL.cards[id], cs = e && copiesOf(id), stay = !gone && cs ? cs.filter(c => c.lang === 'ES') : [];
      const keep = stay.length && stay.length < cs.length ? Object.assign({}, e, { copies: stay, qty: stay.length }) : null;
      if (keep) COL.cards[id] = Object.assign({}, e, { copies: cs.filter(c => c.lang !== 'ES') });
      moveCard(id, t); if (keep) COL.cards[id] = keep;
      sets.add(setOf(id)); n++;
    } else if (t && COL.cards[id]) {   // apuntada en español, con alguna copia marcada en inglés
      const e = COL.cards[id], cs = copiesOf(id), en = cs.filter(c => c.lang === 'EN');
      if (en.length === cs.length) { moveCard(id, t); sets.add(setOf(id)); n++; }
      else if (en.length) { const rest = cs.filter(c => c.lang !== 'EN'), cur = COL.cards[t], all = (cur ? copiesOf(t) : []).concat(en);
        COL.cards[t] = Object.assign({}, cur || e, { set: setOf(t), copies: all, qty: all.length }); COL.cards[id] = Object.assign({}, e, { copies: rest, qty: rest.length }); n++; }
    }
    if (CL[id]) { delete CL[id]; n++; }
  }
  // Un set que tenías entero en inglés se lleva también su modo, su archivador y sus metas
  sets.forEach(S => { const T = S + '~en'; if (Object.values(COL.cards).some(e => e.set === S) || !EN_SETS.has(T)) return;
    for (const k of ['setMode', 'setHide']) if (COL[k] && COL[k][S] != null) { COL[k][T] ??= COL[k][S]; delete COL[k][S]; }
    for (const x of ['', ':raras']) { const B = COL.binders || {}, k = 'set:' + S + x; if (B[k]) { B['set:' + T + x] ??= { off: B[k].off || 0 }; delete B[k]; } }
    (COL.goals || []).forEach(g => { if (g.set === S) g.set = T; });
    (COL.albums || []).forEach(a => { a.sets = [...new Set(a.sets.map(x => x === S ? T : x))]; }); });
  // Precios reales vistos en ofertas en inglés: a la carta inglesa
  for (const [k, x] of Object.entries(COL.real || {})) if (x && x.l === 'EN' && !k.includes('@')) {
    const [cm, rv] = k.split('|'), t = q("SELECT card_id FROM card_variants WHERE cm_product_id = ? AND card_id LIKE '%~en-%' LIMIT 1", [+cm])[0];
    if (t) { COL.real[cm + '@' + t.card_id + (rv ? '|' + rv : '')] = x; delete COL.real[k]; n++; } }
  // Pokémon que sigues: «Español» juntaba los dos idiomas; ahora empieza en inglés
  if (!COL.langSplit) { for (const p of Object.values(COL.pokes || {})) if (p) p.lang = p.lang === 'ja' ? 'ja' : p.lang === 'all' || p.lang === 'otros' ? 'all' : 'en'; COL.langSplit = 1; n++; }
  if (n) saveMoved();
  return n > 0;
}
function start() { $tabs.hidden = false; registerSw(); try { relinkCol(); } catch (e) { console.warn('Reenlazar:', e); } route(); sbInit().then(() => { const a = (!SB || !SB_USER || SB_LAST) && splitLangs(), b = relinkCol(); if (a || b) route(); }).catch(e => console.warn('Sync:', e)); }
window.addEventListener('hashchange', route);

// Descarga automática cuando la app está publicada en internet (GitHub Pages)
const ONLINE = location.protocol.startsWith('http');
// Descarga solo lo que cambia: la base completa (comprimida) si cambia el catálogo; si no, los precios del día
// y los días de historial que falten (~1 MB al día en vez de ~26 MB)
async function fetchBytes(url, label) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error('No se pudo descargar ' + url + ' (' + r.status + ')');
  const total = +r.headers.get('content-length') || 0, reader = r.body.getReader(), parts = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    parts.push(value); got += value.length;
    const pg = document.getElementById('prog'); if (pg && label) pg.textContent = label + ' · ' + (total ? Math.round(got / total * 100) + ' %' : (got / 1048576).toFixed(1) + ' MB');
  }
  const bytes = new Uint8Array(got); let off = 0; parts.forEach(p => { bytes.set(p, off); off += p.length; });
  return bytes;
}
async function gunzip(bytes) {
  const ds = new DecompressionStream('gzip');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}
const gzJson = async url => JSON.parse(new TextDecoder().decode(await gunzip(await fetchBytes(url))));
function showProgress(msg) { $view.innerHTML = `<div class="center"><h1>9Bolsillos</h1><p>${esc(msg)}</p><p class="muted" id="prog"></p></div>`; }
async function saveDb(meta) { const buf = DB.export().buffer; await idbPut('db', buf); await idbPut('db_meta', meta); }
async function autoUpdate() {
  const v = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null);
  if (!v || !v.prices_date) return false;
  // Si el móvil tiene guardada una versión vieja de la app, recarga una vez saltándose la caché
  const mine = ((document.querySelector('script[src*="app.js"]') || {}).src || '').split('v=')[1] || '';
  if (v.app_ver && mine && v.app_ver !== mine) {
    let tried = ''; try { tried = sessionStorage.getItem('reload_for') || ''; sessionStorage.setItem('reload_for', v.app_ver); } catch (e) {}
    if (tried !== v.app_ver) { location.replace(location.pathname + '?r=' + v.app_ver + location.hash); return false; }
  }
  if (!v.catalog_ver) {   // publicación antigua: descarga completa sin comprimir
    const want = v.prices_date + '|' + (v.built_at || '');
    if ((await idbGet('db_ver')) === want && await idbGet('db')) return false;
    showProgress('Descargando precios del ' + v.prices_date.split('-').reverse().join('/') + '…');
    const bytes = await fetchBytes('9bolsillos.db?v=' + encodeURIComponent(want), 'Base de datos');
    openDb(bytes.buffer); await idbPut('db', bytes.buffer); await idbPut('db_ver', want); return true;
  }
  const meta = (await idbGet('db_meta')) || {};
  const saved = await idbGet('db');
  const firstDay = (v.history_days || [])[0] || 0, haveDay = +(meta.prices_date || '').replace(/-/g, '');
  const needFull = !saved || meta.catalog_ver !== v.catalog_ver || meta.schema !== v.schema || (haveDay && haveDay < firstDay - 1);
  if (needFull) {
    showProgress(saved ? 'Hay cartas o sets nuevos: actualizando el catálogo…' : 'Descargando el catálogo de cartas (solo la primera vez)…');
    const raw = await gunzip(await fetchBytes('9bolsillos.db.gz?v=' + v.catalog_ver + v.prices_date, 'Catálogo'));
    openDb(raw.buffer);
    await saveDb({ catalog_ver: v.catalog_ver, prices_date: v.prices_date, schema: v.schema });
    return true;
  }
  if (meta.prices_date === v.prices_date) return false;
  // Solo precios del día + historial que falte
  openDb(saved);
  showProgress('Actualizando precios del ' + v.prices_date.split('-').reverse().join('/') + '…');
  const pr = await gzJson('prices-latest.json.gz?v=' + v.prices_date);
  DB.run('BEGIN');
  DB.run('DELETE FROM prices');
  const st = DB.prepare(`INSERT OR REPLACE INTO prices (cm_product_id, date, ${pr.cols.join(', ')}) VALUES (?, ?, ${pr.cols.map(() => '?').join(', ')})`);
  pr.rows.forEach(r => { st.run([r[0], pr.date].concat(r.slice(1))); }); st.free();
  DB.run("INSERT OR REPLACE INTO meta VALUES ('prices_date', ?)", [pr.date]);
  DB.run('COMMIT');
  if (HAS_HISTORY) {
    const haveDays = new Set(q('SELECT DISTINCT day FROM history').map(r => r.day));
    for (const d of (v.history_days || []).filter(d => !haveDays.has(d))) {
      const rows = await gzJson('history-' + d + '.json.gz');
      DB.run('BEGIN'); const hs = DB.prepare('INSERT OR REPLACE INTO history VALUES (?, ?, ?, ?)');
      rows.forEach(r => hs.run([r[0], d, r[1], r[2]])); hs.free(); DB.run('COMMIT');
    }
    // Misma regla que el servidor: diario 90 días, semanal antes
    const last = (v.history_days || []).slice(-1)[0];
    if (last) {
      const dt = new Date(String(last).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')); dt.setDate(dt.getDate() - 90);
      const cut = +dt.toISOString().slice(0, 10).replace(/-/g, '');
      q('SELECT DISTINCT day FROM history WHERE day < ?', [cut]).forEach(r => { const x = new Date(String(r.day).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')); if (x.getDay() !== 1) DB.run('DELETE FROM history WHERE day = ?', [r.day]); });
    }
  }
  PRICE_DATE = pr.date;
  await saveDb({ catalog_ver: v.catalog_ver, prices_date: v.prices_date, schema: v.schema });
  return true;
}

(async function init() {
  try {
    SQL = await initSqlJs();
    try { await loadCustomImgs(); } catch (e) {}
    if (ONLINE) {
      try { if (await autoUpdate()) return start(); }
      catch (e) { console.warn('Sin actualización automática:', e); }
    }
    const saved = await idbGet('db');
    if (saved) { try { openDb(saved); return start(); } catch (e) { await idbDel('db'); } }
    viewWelcome();
  } catch (e) {
    $view.innerHTML = `<div class="center"><h1>9Bolsillos</h1><p class="down">No se pudo arrancar: ${esc(e.message)}</p><p class="muted">Usa Chrome o Edge actualizados.</p></div>`;
  }
})();
