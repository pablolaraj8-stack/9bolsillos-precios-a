import json,re,sqlite3,urllib.request,urllib.parse,time,concurrent.futures as cf
UA={"User-Agent":"9Bolsillos/1.0 (uso personal; https://github.com/pablolaraj8-stack/9bolsillos-precios-a)"}
def raw(u):
    try:
        r=urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=30); d=r.read(); return r.status,r.headers.get("content-type"),dict(r.headers),d
    except Exception as e: return getattr(e,"code",0),str(e)[:80],{},b""
def js(u):
    for i in range(3):
        s,_,_,d=raw(u)
        if s==200: return json.loads(d)
        time.sleep(2)
con=sqlite3.connect("9b.db"); R={}
sets=con.execute("select set_id,lang,region,abbr,release_date from sets where region='int' or lang='ja'").fetchall()
def one(s):
    sid,lang,reg,ab,rd=s; b=sid.replace("~en","")
    d=js(f"https://api.tcgdex.net/v2/{lang}/sets/{urllib.parse.quote(b)}")
    ids=[r[0] for r in con2().execute("select local_id from cards where set_id=?",(sid,))]
    if d is None: return sid,{"lang":lang,"n":len(ids),"err":1,"falta":ids}
    im={c["localId"]:c.get("image") for c in d.get("cards",[])}
    return sid,{"lang":lang,"n":len(ids),"falta":[i for i in ids if not im.get(i)],"raros":[v for v in im.values() if v and f"/{lang}/" not in v][:3]}
def con2(): return sqlite3.connect("9b.db")
with cf.ThreadPoolExecutor(6) as ex: R["sets"]=dict(ex.map(one,sets))
# códigos de pokemon.com
def codes(sid,ab):
    m=re.match(r"([a-z]+)(\d+)(?:\.(\d))?([a-z]*)$",sid); out=[]
    if m:
        p,n,h,suf=m.groups(); P=p.upper(); S=suf.upper(); n0=str(int(n))
        for N in dict.fromkeys([n,n0,n0.zfill(2)]):
            out+=[f"{P}{N}PT{h}{S}",f"{P}{N}{h}{S}"] if h else [P+N+S]
    out+=[sid.upper(),*( [ab.replace(':','')] if ab else [])]
    out+={"sv10.5b":["ZSV10PT5"],"sv10.5w":["RSV10PT5"],"cel25cc":["CEL25C"],"swsh10.5":["PGO"],"smp":["SMP"]}.get(sid,[])
    return list(dict.fromkeys(out))
R["pk"]={}
for sid,lang,reg,ab,rd in sets:
    if lang!="es": continue
    f=R["sets"][sid]["falta"]
    if not f: continue
    P={}
    for c in codes(sid,ab):
        for l in dict.fromkeys([f[0],f[len(f)//2],f[-1]]):
            n=l.lstrip("0") or l
            s,ct,h,d=raw(f"https://assets.pokemon.com/static-assets/content-assets/cms2-es-es/img/cards/web/{c}/{c}_ES_{n}.png")
            P[f"{c}/{n}"]=[s,ct,len(d)]
        if any(v[0]==200 and k.startswith(c+"/") for k,v in P.items()): break
    R["pk"][sid]=P
s,ct,h,d=raw("https://assets.pokemon.com/static-assets/content-assets/cms2-es-es/img/cards/web/BW1/BW1_ES_1.png"); R["pkh"]=[s,ct,h]
R["ch_sets"]=[{k:x.get(k) for k in("id","name","name_en","release_date","total")} for x in (js("https://www.collectholo.com/api/sets?lang=es") or {}).get("sets",[])]
P="https://pablolaraj8-stack.github.io/9bolsillos-precios-a/"
R["fotos"]=js(P+"fotos.json"); R["logos"]=raw(P+"logos.js")[3].decode()
json.dump(R,open("diag.json","w"),ensure_ascii=False)
