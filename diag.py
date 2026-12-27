import json,re,urllib.request,time,io
from PIL import Image,ImageDraw
UA={"User-Agent":"9Bolsillos/1.0 (uso personal; https://github.com/pablolaraj8-stack/9bolsillos-precios-a)"}
def raw(u):
    for i in range(2):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=30).read()
        except Exception as e:
            if getattr(e,"code",0)==429: time.sleep(45)
            else: return b""
    return b""
def im(u):
    try: return Image.open(io.BytesIO(raw(u))).convert("RGB")
    except Exception: return None
PK="https://assets.pokemon.com/static-assets/content-assets/cms2-es-es/img/cards/web/"
R={"binder":{},"pk":{},"size":{}}
rows=[]
for sid in "base1 base2 base3 neo1 ex1 ex10 pop3 dp1 pl1 hgss1 mcd11 mcd12 mcd16 mcd17 mcd21 mcd22 mcd23 mcd24 mcd26 cel30cc mep svp sm75 sma smp swshp swsh9tg swsh10tg swsh45sv swsh12pt5gg cel25c cel25 g1 sm1 me6".split():
    try: cs=json.loads(raw(f"https://www.collectholo.com/api/sets/{sid}/binder")).get("cards",[])
    except Exception as e: R["binder"][sid]=str(e); continue
    R["binder"][sid]=[[c.get("number"),c.get("name"),c.get("name_en"),c.get("isDefaultVariant"),c.get("smallImageUrl"),c.get("largeImageUrl")] for c in cs]
    if sid=="base1": R["full"]=cs[0]
    us=[c["smallImageUrl"] for c in cs if c.get("smallImageUrl")]
    pics=[im(us[i]) for i in dict.fromkeys([0,len(us)//2,len(us)-1])] if us else []
    R["size"][sid]=[p.size if p else None for p in pics]; rows.append((sid,pics)); time.sleep(4)
for c,nums in {"SWSH9":["TG01","TG1"],"SWSH10":["TG01"],"SWSH09TG":["TG01"],"SWSH9TG":["TG1"],"SWSH10TG":["TG1"],"SWSH45SV":["SV001","SV1"],"SWSH45":["SV001","SV1"],"SHF":["SV001"],"CEL25C":["1","2_A","15_A1","4_A"],"CEL25":["2_A","4_A"],"MCD21":["1"],"MCD22":["1"],"MCD23":["1"],"MCD19":["1"],"MCD16":["1"],"MCD11":["1"],"MCD24":["1"],"M24":["1"],"30TH-C":["1"],"MEP":["1","117"],"SM75":["1"],"SMA":["SV1"],"DP1":["1"],"SVP":["224"],"SMP":["SM99"],"SWSHP":["SWSH307"],"SM1":["164"],"G1":["RC1","RC01"]}.items():
    for n in nums:
        p=im(f"{PK}{c}/{c}_ES_{n}.png"); R["pk"][c+"/"+n]=p.size if p else None
        if p: rows.append(("PK "+c+"/"+n,[p]))
W,H=245,342; cells=[(l,p) for l,ps in rows for p in ps if p]
import os; os.makedirs("muestra",exist_ok=True)
for k in range(0,len(cells),24):
    sh=Image.new("RGB",(8*W,3*(H+16)),"white"); d=ImageDraw.Draw(sh)
    for i,(l,p) in enumerate(cells[k:k+24]):
        x,y=i%8*W,i//8*(H+16); sh.paste(p.resize((W,H)),(x,y+16)); d.text((x+4,y+2),l,fill="black")
    sh.save(f"muestra/{k//24}.jpg",quality=80)
json.dump(R,open("diag2.json","w"),ensure_ascii=False)
