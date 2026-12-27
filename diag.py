import json,re,sqlite3,urllib.request,urllib.parse,time,io,os,subprocess,unicodedata,concurrent.futures as cf
from PIL import Image,ImageDraw
import pytesseract
from fotos_idioma import UA
def raw(u):
    for i in range(3):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=40).read()
        except Exception as e:
            if getattr(e,"code",0)==404: return b""
            time.sleep(4)
    return b""
def pic(u):
    try: return Image.open(io.BytesIO(raw(u))).convert("RGB")
    except Exception: return None
F=json.load(open("fi.json"))
con=sqlite3.connect("9b.db")
import random,sys; random.seed(4)
def sheet(items,name,cols=10):
    W,H=196,274; sh=Image.new("RGB",(cols*W,((len(items)+cols-1)//cols)*(H+14)),"white"); d=ImageDraw.Draw(sh)
    for i,(l,p) in enumerate(items):
        if p: x,y=i%cols*W,i//cols*(H+14); sh.paste(p.resize((W,H)),(x,y+14)); d.text((x+3,y+1),l,fill="black")
    sh.save(f"muestra/{name}.jpg",quality=78)
os.makedirs("muestra",exist_ok=True)
if sys.argv[1]=='of':
    by={}
    for c in F["es"]: by.setdefault(c.rsplit("-",1)[0],[]).append(c)
    sheet([(c,pic(F["es"][c])) for s,l in by.items() for c in ([l[0],l[len(l)//2],l[-1]] if len(l)>2 else l)][:100],"oficial")
    sheet([(c,pic(F["es"][c])) for c in by.get("30th-c",[])[:30]],"c30")
    sys.exit()
def wapi(**p):
    p.update(format="json",formatversion=2); d=raw("https://www.wikidex.net/api.php?"+urllib.parse.urlencode(p)); time.sleep(.4)
    return json.loads(d or b"{}")
Q={"base1":["Edición Básica TCG","Base Set TCG"],"base2":["Jungla TCG"],"base3":["Fósil TCG"],"neo1":["Neo Genesis TCG","Neo Génesis TCG"],"ex1":["Rubí & Zafiro TCG"],"ex10":["Fuerzas Ocultas TCG"],"exu":["Unown TCG"],"pop3":["POP 3 TCG","POP Series 3 TCG"],"2011bw":["McDonald's 2011 TCG"],"2012bw":["McDonald's 2012 TCG"],"2016xy":["McDonald's 2016 TCG"],"2017sm":["McDonald's 2017 TCG"],"2021swsh":["McDonald's 2021 TCG"],"2022swsh":["McDonald's 2022 TCG"],"2023sv":["McDonald's 2023 TCG"],"2024sv":["McDonald's 2024 TCG"],"mcd26":["McDonald's 2026 TCG"],"sm1":["Sol y Luna TCG"],"tk-sm-r":["Kit de Entrenador TCG"]}
T={}
for s,qs in Q.items():
    t=[]
    for q in qs:
        off=0
        while off<600:
            d=wapi(action="query",list="search",srnamespace=6,srlimit=50,sroffset=off,srprop="",srsearch=f'intitle:"{q}"')
            t+=[x["title"] for x in d.get("query",{}).get("search",[])]
            if "continue" not in d: break
            off=d["continue"]["sroffset"]
    T[s]=list(dict.fromkeys(t))
nz=lambda x: re.sub(r"[^a-z0-9♀♂]","",unicodedata.normalize("NFKD",(x or "").lower()).encode("ascii","ignore").decode()+("♀" if "♀" in (x or "") else "")+("♂" if "♂" in (x or "") else ""))
cand={}
for s,ts in T.items():
    cs=[r for r in con.execute("select card_id,local_id,name_es,name_en from cards where set_id=?",(s,)) if r[0] in F["no"]]
    al=con.execute("select name_es,name_en from cards where set_id=?",(s,)).fetchall()
    idx={}
    for t in ts:
        m=re.match(r"Archivo:(.+?) \((.+?)(?: (\d+\w?))? TCG\)\.\w+$",t)
        if m: idx.setdefault((nz(m[1]),(m[3] or "").lstrip("0")),t)
    for cid,l,es,en in cs:
        n=l.lstrip("0")
        for nm in (es,en):
            t=idx.get((nz(nm),n))
            if not t and sum(1 for a in al if (a[0] or a[1])==(es or en))==1: t=idx.get((nz(nm),""))
            if t: cand[cid]=t; break
url={}
ts=list(dict.fromkeys(cand.values()))
for i in range(0,len(ts),40):
    d=wapi(action="query",titles="|".join(ts[i:i+40]),prop="imageinfo",iiprop="url|size")
    nn={x["to"]:x["from"] for x in d.get("query",{}).get("normalized",[])}
    for p in d.get("query",{}).get("pages",[]):
        if p.get("imageinfo"): url[p["title"]]=p["imageinfo"][0]["url"]; url[nn.get(p["title"],p["title"])]=p["imageinfo"][0]["url"]
ES="de la el los las del una este tu rival dano cada energia moneda sale cara cruz pokemon ataque hace lanza debilidad resistencia retirada evoluciona peso altura baraja puedes durante carta cartas ilus basico etapa fase entrenador".split()
EN="the of your this damage each energy coin heads tails attack does flip weakness resistance retreat evolves weight length deck may during card cards put stage basic illus trainer opponent and with if".split()
def cls(cid):
    u=url.get(cand[cid]); 
    if not u: return cid,None
    im=pic(u)
    if not im: return cid,None
    k=1000/im.height; g=im.resize((int(im.width*k),1000)).convert("L")
    w=re.findall(r"[a-z]+",unicodedata.normalize("NFKD",pytesseract.image_to_string(g,timeout=25,config="--psm 11").lower()).encode("ascii","ignore").decode())
    im.thumbnail((245,342))
    return cid,[u,sum(x in ES for x in w),sum(x in EN for x in w),im]
print('titulos',{k:len(v) for k,v in T.items()},'cand',len(cand),'url',len(url),flush=True)
R={}; pics={}
with cf.ThreadPoolExecutor(4) as ex:
    for k,(cid,r) in enumerate(ex.map(cls,cand)):
        if k%50==0: print(k,len(cand),time.strftime('%X'),flush=True)
        if r: R[cid]=r[:3]; pics[cid]=r[3]
def lab(c): return f"{c} es{R[c][1]} en{R[c][2]}"
esp=[c for c in R if R[c][1]>=3 and R[c][1]>2*R[c][2]]; dud=[c for c in R if c not in esp and not R[c][2]>2*R[c][1]]; ing=[c for c in R if c not in esp and c not in dud]
for i in range(0,len(esp),50): sheet([(lab(c),pics[c]) for c in esp[i:i+50]],f"es{i//50}")
for i in range(0,len(dud),50): sheet([(lab(c),pics[c]) for c in dud[i:i+50]],f"dud{i//50}")
sheet([(lab(c),pics[c]) for c in random.sample(ing,min(20,len(ing)))],"ing")
json.dump({"T":T,"R":R,"esp":esp,"dud":dud,"ing":ing,"sincand":[c for c in F["no"] if c not in cand]},open("diag3.json","w"),ensure_ascii=False)
