"""Layout Price Gap — per-development data shards for the unit-level dashboard.

Assembles, for each development, everything the dashboard needs to price ONE unit:
  * recent resale/sub-sale caveats (floor, stack, sqft, price, date) -> intra-dev exact-size comps
  * the floor step (two-zone ladder, own or island fallback)
  * the facing premium by facingType (resale market, from the stack facing study) where studied
  * the DSI macro/area read (data.json) for the right panel
  * nearby comparable developments (price-gap-all.json) for the inter-dev path
  * the product classes measured for this dev (layout study) for the feature adjustment

Output -> kya-maps-calculator/layout-gap/index.json  (dev list + island constants)
          kya-maps-calculator/layout-gap/dev/<id>.json  (one shard per dev with recent tx)

Shawn, 2026-09-21: intra-dev = #1 exact-same-size, adjust floor + facing; growth 3%/yr pro-rated
only when >6 months apart; exclude anything >1.5 years apart. Works for ANY development; where a
study is missing, fall back to island constants and FLAG it estimated.
"""
import json, os, sqlite3, glob, math, statistics, collections, datetime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
DB   = os.path.join(ROOT, 'layout-study', 'data', 'layout-study.db')
EC_DB = os.path.join(ROOT, 'layout-study', 'data', 'layout-study-ec.db')   # executive condominiums, kept apart

def connect():
    """The condo database with the EC one attached, read through two temp views so every query below
    sees both. ECs live in their own file so no layout-study script ever reads them (2026-10-10)."""
    db=sqlite3.connect(DB)
    if os.path.exists(EC_DB):
        db.execute("attach database ? as ec",(EC_DB,))
        db.execute("create temp view all_dev as select * from main.developments union all select * from ec.developments")
        db.execute("create temp view all_tx as select * from main.transactions union all select * from ec.transactions")
    else:
        db.execute("create temp view all_dev as select * from main.developments")
        db.execute("create temp view all_tx as select * from main.transactions")
    return db
OUT  = os.path.join(ROOT, 'kya-maps-calculator', 'layout-gap')
DEVDIR = os.path.join(OUT, 'dev')
FAC_DIR = os.path.join(ROOT, 'launch-picker', 'stack-study', 'facings')
FRES_DIR = os.path.join(ROOT, 'launch-picker', 'stack-study', 'results')

# as-at date = the day of the build (weekly REALIS refresh, 2026-10-10); pin a past cut with LAYOUT_GAP_ASAT=YYYY-MM-DD
TODAY = (datetime.date.fromisoformat(os.environ['LAYOUT_GAP_ASAT']) if os.environ.get('LAYOUT_GAP_ASAT')
         else datetime.date.today())
CUTOFF_DAYS = 550          # 1.5 years — the window the page reads first (Shawn 2026-09-21)

def ymd_int(s): return int(s[:4]) * 10000 + int(s[5:7]) * 100 + int(s[8:10])
def days_ago(s):
    y,m,d = int(s[:4]),int(s[5:7]),int(s[8:10])
    return (TODAY - datetime.date(y,m,d)).days

# ---------------------------------------------------------------- older sales
# WITHDRAWN 2026-11-08 — Shawn: "even if its > 18 months window we should just use 3% a year. Dont mix in price
# index at all situations." Older sales are timed at 3% a year on the page; the index below is NOT used
# (older_tx no longer calls time_factor). Kept only as the record of what was tried.
# Shawn, 2026-10-29: "if there are lack of transactions can you allow me to use previous years transactions
# and adjust for time as well". Sales older than the window ride in each shard as `old`, each with its own
# time factor to the as-at date; the page reaches for them only when the window holds fewer than three.
# A flat 3% a year is right inside 18 months but under-adjusts an older sale by about 6%, so an older sale
# is carried by a price index instead, the first tier with at least 3 sales at both ends:
#   c<n>  this development's own sales of the same size class (n = 1..4, the cuts in bedclass)
#   p     this development's sales of any size
#   s<n>  the market segment's (OCR / RCR / CCR) sales of the same size class
# The level at the sale is the median psf within 135 days either side of it; the level now is the median
# psf of the last 270 days, carried from that window's median date to the as-at date at 3% a year.
# Tested on repeat sales of the same unit 18 months or more apart, as-at = the second sale: median error
# 4.4% at 3-5 years and 5.2% past 5, against 8.2% and 10.9% for flat 3%; bias -1.5% against -6%.
TI_START_W, TI_END_W, TI_MIN = 135, 270, 3
def bedclass(sqft): return 1 if sqft<560 else 2 if sqft<780 else 3 if sqft<1250 else 4
def time_pools(db, segs):
    """psf by date for every index key; ECs pooled apart from condos so neither moves the other's index."""
    import bisect
    pool=collections.defaultdict(list)
    srcs=[('m','main.transactions')]+([('e','ec.transactions')] if os.path.exists(EC_DB) else [])
    for tag,tbl in srcs:
        for dv,sq,pr,cd in db.execute(f"select development_id,sqft,price,caveat_date from {tbl} "
                                      "where sale_type in ('resale','sub_sale') and exclusion_flags='[]' and sqft>0"):
            d=datetime.date.fromisoformat(cd[:10]).toordinal(); psf=pr/sq; b=bedclass(sq)
            for k in (('c',dv,b),('p',dv),('s',tag,segs.get(dv),b)): pool[k].append((d,psf))
    for v in pool.values(): v.sort()
    return {k:([x[0] for x in v],[x[1] for x in v]) for k,v in pool.items()}, bisect
_END_CACHE={}
def time_factor(P, devid, ec, seg, sqft, cd):
    """(factor to the as-at date, tier code) for one older sale, or (None, None) where no tier has the sales."""
    pools,bisect=P; d0=datetime.date.fromisoformat(cd[:10]).toordinal(); asat=TODAY.toordinal(); b=bedclass(sqft)
    for k,code in ((('c',devid,b),f'c{b}'),(('p',devid),'p'),(('s','e' if ec else 'm',seg,b),f's{b}')):
        if k not in pools: continue
        ds,ps=pools[k]
        a=ps[bisect.bisect_left(ds,d0-TI_START_W):bisect.bisect_right(ds,d0+TI_START_W)]
        if len(a)<TI_MIN: continue
        if k not in _END_CACHE:
            i,j=bisect.bisect_left(ds,asat-TI_END_W),bisect.bisect_right(ds,asat)
            _END_CACHE[k]=(statistics.median(ps[i:j]),statistics.median(ds[i:j])) if j-i>=TI_MIN else None
        e=_END_CACHE[k]
        if not e: continue
        return round(e[0]/statistics.median(a)*1.03**((asat-e[1])/365.25),4), code
    return None, None

def norm(s): return "".join(c for c in (s or "").lower() if c.isalnum())

# ---------------------------------------------------------------- constants
FZONE = json.load(open(os.path.join(ROOT,'layout-study','out','floor-zones.json')))
# The floor step HAS a published range and the page was saying it did not (Shawn, 2026-09-23: "why
# dont we have confidence range? we do have it"). It is the resale floor benchmark's own curve --
# read at the unit's square footage, fair_low..fair_high is the middle half (p25-p75) of what
# comparable projects sustained per floor. The same curve prints the "L5+ fair 0.192-0.489% per
# floor" line on the floor benchmark panel.
_RFB = json.load(open(os.path.join(ROOT,'launch-picker','config','resale-floor-benchmark.json')))
FLOOR_CURVE = [dict(sqft=r['sqft'], rate=r['rate'], fairLo=r['fair_low'], fairHi=r['fair_high'],
                    lo=r['undervalued_below'], hi=r['overvalued_above'], supported=r['supported'])
               for r in _RFB['curve']]
_UPPERS = [v['upper'] for v in FZONE.values() if v.get('upper')]
ISLAND_UPPER = round(statistics.median(_UPPERS), 3)
ISLAND_UPPER_DEVS = len(_UPPERS)
# THE LOW-FLOOR ZONE IS READ FROM THE FLOOR STUDY, never typed (2026-09-28: it was 1.87 here
# while the study, cleaned of developer sell-downs, said 1.91). LOW_TOP is the last floor a
# low-zone step starts FROM: L1-4, so the step into L5 is the last one multiplied.
LOW_MULT = _RFB['_lowFloor']['multiplier']; LOW_TOP = _RFB['_lowFloor']['lowZoneTop']
FEAT = json.load(open(os.path.join(ROOT,'layout-study','out','feature-summary.json')))
FEATURES = {}
def _mid(v):
    if isinstance(v,dict): return v.get('point')
    if isinstance(v,list): return v[len(v)//2]  # [lo, point, hi]
    return v
def _q(v,p):
    v=sorted(x for x in v if isinstance(x,(int,float)))
    if not v: return None
    k=(len(v)-1)*p; f=int(k); c=min(f+1,len(v)-1); return v[f]+(v[c]-v[f])*(k-f)
for o in FEAT:
    b=o['feature_alone']; rows=b.get('rows') or []
    # Shawn, 2026-10-22: the agent edits a room step inside its 25-75% range — the middle half of the
    # developments the feature was measured in (one figure per development row, quantum and percent)
    Q=[r.get('quantum') for r in rows]; P=[r.get('pct') for r in rows]
    FEATURES[o['feature']]=dict(pct=round(_mid(b['pct']),2), quantum=round(_mid(b['quantum'])),
                                devs=b.get('developments_n'), pairs=b.get('sale_pairs_exact'),
                                q25=_q(Q,.25) and round(_q(Q,.25)), q75=_q(Q,.75) and round(_q(Q,.75)),
                                p25=_q(P,.25) and round(_q(P,.25),2), p75=_q(P,.75) and round(_q(P,.75),2))

# ---------------------------------------------------------------- inter-development constants
# The Price Gap calibration study's measured constants, read from the same JSONs the engine
# reads (price-gap/scripts/engine.ts loadMeasured). The page ports engine.adjust() to JS.
CAL = os.path.join(ROOT, 'price-gap', 'calibration')
def _cal(f): return json.load(open(os.path.join(CAL, f)))
def _calibration():
    lease=_cal('lease-pairs.json')['pw']; age=_cal('age-pairs.json')['24']['pw']
    ten=_cal('tenure-pairs.json'); mrt=_cal('mrt-pairs.json'); integ=_cal('integrated-pairs.json')
    # Shawn, 2026-10-22: "we shouldnt cliff, we should do a gradual adjustment through intra-polation". Each
    # band's premium is pinned at the average lease left of the pairs it was measured on (tenure-pairs.py's
    # MIXED rows, re-read 2026-10-22: 90+ at 91.0, 75-89 at 84.3, 60-74 at 68.5) and the page draws a straight
    # line between them, holding the end figures flat beyond. tenure-pairs.json does not carry these yet.
    # Shawn, 2026-11-07: read at the lease the leasehold would have AT THE FREEHOLD'S TOP — gradient_aged,
    # which carries its own `at`. The as-it-stands gradient (and these hand-set points) is the fallback.
    AT={90: 91.0, 75: 84.3, 60: 68.5}
    aged='gradient_aged' in ten['slices']
    grad=sorted([dict(minLeft=g['min_left'], pct=g['pct'], label=g['label'], at=g.get('at') if aged else AT.get(g['min_left']))
                 for g in ten['slices']['gradient_aged' if aged else 'gradient']
                 if not g.get('thin') and isinstance(g.get('pct'),(int,float)) and isinstance(g.get('min_left'),(int,float))],
                key=lambda g:-g['minLeft'])
    cut=next((c for c in integ['cuts'] if c.get('headline')), integ['cuts'][-1])
    # Extra penthouse area (void / roof terrace / private roof): RESALE, placebo-corrected — what a resale
    # buyer pays per sqft of area the floor plate never gained, as a multiple of the home's own psf.
    # calibration README §13; the page's "Penthouse extra area" size chip (Shawn, 2026-12-01).
    vd=_cal('void-pairs.json'); vc=vd['resale']['corrected']; vm=vd['meta']
    void=dict(ratio=vc['ratio'], lo=vc['lo'], hi=vc['hi'], pairs=vc['pairs'], devs=vc['devs'],
              band=vm['extra_band'], generated=vm.get('generated'))
    return dict(
        lease=dict(bound=lease['bound'], pre=lease['pre'], post=lease['post']),
        ageFH=dict(bound=age['bound'], pre=age['pre'], post=age['post']),
        tenure=dict(headline=ten['headline']['percent']['p'], grad=grad, aged=aged, buildYears=ten.get('construction_years', 4)),
        mrt=dict(nearM=mrt['near_m'], farM=mrt['far_m'], bands={b['key']: round(b['adj']) for b in mrt['bands']}),
        integrated=round(cut['pct']/100, 4),
        void=void,
        harmonisation=0.07, harmonisationFrom=2023,   # engine.ts: not measured, same in both sets
        # Plans filed before Jun-2023 although the lease starts later (Chuan Park et al.) — the same
        # list engine.ts reads, so both pages call a development pre/post-harmonised the same way.
        preHarmonised=[e['name'] for e in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'harmonisation-overrides.json')))['pre']],
        screens=_PGA_RAW['screens'])

# ---------------------------------------------------------------- product classes (layout study)
import glob as _glob
def _load_classes():
    """dev slug -> [{'class':..,'sqft':..,'code':..}]  and  classKey -> [{'dev','name','sqft'}]"""
    perdev={}; index=collections.defaultdict(list)
    for f in _glob.glob(os.path.join(ROOT,'layout-study','data','annotations','*.json')):
        b=os.path.basename(f)
        if any(x in b for x in ('tx-layout','-rooms','feature','screen','layouts')): continue
        try: d=json.load(open(f))
        except Exception: continue
        devid=d.get('development_id') or b[:-5]; L=d.get('layouts')
        if not L: continue
        seen={}
        for code,v in L.items():
            cls=v.get('class'); sq=v.get('sqft')
            if not cls: continue
            key=(cls, round(sq) if sq else None)
            if key in seen: continue
            seen[key]=1
            perdev.setdefault(devid,[]).append(dict(cls=cls, sqft=round(sq) if sq else None, code=code))
        for r in perdev.get(devid,[]):
            index[r['cls']].append(dict(dev=devid, sqft=r['sqft']))
    return perdev, index
PERCLASS, CLASSINDEX = _load_classes()

# ---------------------------------------------------------------- facing premiums per dev
def facing_premiums(devid):
    """facingType -> resale-market % vs the project baseline, with the evidence behind it.

    Shawn, 2026-09-23: "aren't you supposed to give a range for the floor and adjustment? you can
    then put at the description 'based on xxx number of transactions'." The study already measures
    a low and a high and counts the pairs; the shard was throwing both away and shipping the point
    alone, so the page had no way to say how firm a figure was. Now it carries pct / pairs / lo / hi.
    """
    p=os.path.join(FRES_DIR, devid+'.json')
    if not os.path.exists(p): return None, None, None
    fr=json.load(open(p)); base=fr.get('baseline')
    # Band `all`, market DIRECT only — the rule in CLAUDE.md ("band `all`, market direct only").
    # The earlier build averaged every band and fell back to the chained market figure.
    prem={}; stats={}
    for r in ((fr.get('bands') or {}).get('all') or []):
        v = r.get('marketDirect')
        if v is None: continue
        prem[r['facing']] = round(v, 2)
        lo, hi = r.get('marketLo'), r.get('marketHi')
        stats[r['facing']] = dict(pct=round(v,2), pairs=r.get('marketDirectPairs'),
                                  lo=None if lo is None else round(lo,2),
                                  hi=None if hi is None else round(hi,2))
    if base is not None:
        prem[base]=0.0
        stats[base]=dict(pct=0.0, pairs=None, lo=None, hi=None, baseline=True)
    return base, prem, stats

# stack -> facingType, from the facings file (for linking a caveat's stack to a facing)
def stack_facing(devid):
    p=os.path.join(FAC_DIR, devid+'.json')
    if not os.path.exists(p): return {}
    st=(json.load(open(p)).get('stacks') or {})
    out={}
    for k,v in st.items():
        if not (isinstance(v,dict) and 'facingType' in v): continue
        try: kk=str(int(k))
        except (ValueError, TypeError): kk=str(k)
        out[kk]=v['facingType']
    return out

def facing_names(devid):
    """facingType -> the name as it DISPLAYS on the stack analysis page."""
    p=os.path.join(FAC_DIR, devid+'.json')
    if not os.path.exists(p): return {}
    st=(json.load(open(p)).get('stacks') or {})
    return {v['facingType']: v.get('facingDisplay') or v['facingType']
            for v in st.values() if isinstance(v,dict) and 'facingType' in v}

# ---------------------------------------------------------------- island facing table
# For a development the facing study has not read, the agent is ASKED for the facing (Shawn,
# 2026-09-22: "if you dont have facing you SHOULD ask for it from the agent"). The answer is priced
# with the facing study's OWN published market table, stack-study/data/facing-market.json — the same
# file and the same figures the Stack Analysis page prints.
#
# It used to be re-derived here as a plain median of each development's band-`all` figure, and it had
# DRIFTED: this table said road + blocked by another development was -2.52% where the study publishes
# -1.56%, and expressway (buffered) -5.20% against the study's -2.60%. Shawn caught the gap from the
# other side on 2026-09-23, asking why a -1.23% premium was printing as -1.2%. A page that re-computes
# a study's headline figure is a page that can disagree with it, so it reads it instead.
#
# NO SCREEN OF OUR OWN (Shawn, 2026-09-23: "all single development except bin should be included").
# The study has already binned what should be binned -- quiet|blocked-neighbour publishes 8 of its 9
# sources, quiet|open-greenery 2 of 3 -- so a second screen here only threw away figures the study
# stands behind. Everything it publishes is priced, single-development entries included; the page
# shows the development count and the pair count so the agent can see how thin one is.
# lo/hi are the study's own range (the union of the developments' bootstrap intervals).
ISLAND_BASE = 'quiet|blocked-own'
MARKET_FACING = os.path.join(ROOT,'launch-picker','stack-study','data','facing-market.json')
def island_facing():
    names={}
    for f in glob.glob(os.path.join(FAC_DIR,'*.json')):
        try: st=json.load(open(f)).get('stacks') or {}
        except Exception: continue
        for v in st.values():
            if isinstance(v,dict) and v.get('facingType') and v.get('facingDisplay'):
                names.setdefault(v['facingType'], v['facingDisplay'])
    out={ISLAND_BASE: dict(pct=0.0, devs=None, pairs=None, lo=None, hi=None,
                           name=names.get(ISLAND_BASE,'Blocked by your own development'), baseline=True)}
    mkt=(json.load(open(MARKET_FACING)).get('facings') or {})
    for k,v in mkt.items():
        if k==ISLAND_BASE: continue
        priced = v.get('market') is not None
        out[k]=dict(pct=round(v['market'],2) if priced else None, devs=v.get('developments'),
                    pairs=v.get('pairs'),
                    lo=round(v['low'],2) if v.get('low') is not None else None,
                    hi=round(v['high'],2) if v.get('high') is not None else None,
                    name=v.get('label') or names.get(k,k))
        # by floor band where the study publishes one (MRT facing, Shawn 2026-11-07)
        if v.get('bands'):
            out[k]['bands']={b:round(x['market'],2) for b,x in v['bands'].items()}
    return out

# ---------------------------------------------------------------- DSI (data.json), by name
DATA = json.load(open(os.path.join(ROOT,'kya-maps-calculator','data.json')))['developments']
DSI_BY_NAME={}
for k,v in DATA.items():
    nm = v.get('name') or k
    DSI_BY_NAME[norm(nm)] = v

# ---------------------------------------------------------------- nearby (price-gap-all), by name + latlng
_PGA_RAW = json.load(open(os.path.join(ROOT,'price-gap','out','price-gap-all.json')))
PGA = _PGA_RAW['developments']
PGA_LIST=[]
for k,v in (PGA.items() if isinstance(PGA,dict) else enumerate(PGA)):
    if v.get('lat') and v.get('lng'):
        PGA_LIST.append(v)

PGA_BY_NAME = {norm(v['n']): v for v in PGA_LIST if v.get('n')}

# ---------------------------------------------------------------- planning area (URA MP2025 subzone rings)
# Shawn, 2026-10-10: "my assessment is for example treasure at tampines, we could look at distance from
# Tampines West MRT (Tapestry, Santorini stretch), or actually distance from Tampines MRT (CityLife,
# Trilliant) ... Why are you using all the way to tanah merah". A 2 km circle from Tampines Lane reached
# south into Bedok and stopped short of Tampines West. So the neighbours are drawn from the SAME PLANNING
# AREA at any distance, and other areas only within 2 km and only to fill ("planning area is fine").
_PA = json.load(open(os.path.join(ROOT,'property-analyzer','data','planning-areas.json')))['parts']
def _pip(x,y,ring):
    c=False; j=len(ring)-1
    for i in range(len(ring)):
        xi,yi=ring[i][0],ring[i][1]; xj,yj=ring[j][0],ring[j][1]
        if (yi>y)!=(yj>y) and x<(xj-xi)*(y-yi)/(yj-yi)+xi: c=not c
        j=i
    return c
def planning_area(lat,lng):
    if lat is None or lng is None: return None
    for part in _PA:
        b=part['bbox']
        if not (b[0]<=lng<=b[2] and b[1]<=lat<=b[3]): continue
        r=part['rings']
        if r and _pip(lng,lat,r[0]) and not any(_pip(lng,lat,h) for h in r[1:]): return part['area']
    return None
for _v in PGA_LIST: _v['_pa']=planning_area(_v['lat'],_v['lng'])
NEAR_OTHER_M = 2000      # another planning area counts only inside this, and only to fill
NEAR_KEEP = 40

def nearby_for(name, lat, lng, name2id):
    """Candidate neighbours, same planning area first (any distance), then other areas within 2 km.
    Each carries `area` and `sameArea` so the page can fill from the other areas only when it must."""
    if not (lat and lng): return [], None
    pa = planning_area(lat,lng)
    same, other = [], []
    for v in PGA_LIST:
        if v.get('n') and norm(v['n'])==norm(name): continue
        d=haversine(lat,lng,v['lat'],v['lng'])
        sa = pa is not None and v['_pa']==pa
        if not sa and d>NEAR_OTHER_M: continue
        allpsf=(v.get('beds') or {}).get('All') or {}
        (same if sa else other).append(dict(name=v['n'], id=name2id.get(norm(v['n'])), dist=round(d),
                           region=v.get('r'), tenure=v.get('t'), leaseFrom=v.get('ls'),
                           top=v.get('top'), units=v.get('u'), psf=allpsf.get('psf'),
                           mrtMin=(v.get('mrt') or {}).get('min'), mrtS=(v.get('mrt') or {}).get('s'),
                           area=v['_pa'], sameArea=sa, lat=round(v['lat'],5), lng=round(v['lng'],5)))
    same.sort(key=lambda x:x['dist']); other.sort(key=lambda x:x['dist'])
    return (same+other)[:NEAR_KEEP], pa
def dev_attrs(name):
    """The inter-development attributes, as the Price Gap engine sees them."""
    v = PGA_BY_NAME.get(norm(name)) if name else None
    if not v: return None
    m = v.get('mrt') or {}
    return dict(t=v.get('t'), ls=v.get('ls'), yrs=v.get('yrs'), top=v.get('top'),
                topEst=bool(v.get('topEst')), u=v.get('u'), int=bool(v.get('int')),
                mrtS=m.get('s'), mrtM=m.get('m'), mrtMin=m.get('min'), r=v.get('r'))

def haversine(a,b,c,d):
    R=6371000; p=math.radians
    return 2*R*math.asin(math.sqrt(math.sin(p(c-a)/2)**2+math.cos(p(a))*math.cos(p(c))*math.sin(p(d-b)/2)**2))

# ---------------------------------------------------------------- build
def main(only=None):
    """only = a set of development ids: write just those shards and merge their rows into the index
    already on disk, leaving its constants and every other shard as published."""
    os.makedirs(DEVDIR, exist_ok=True)
    db=connect()
    devs={r[0]:r for r in db.execute(
        "select development_id,canonical_name,lat,lng,district,region,segment,tenure_type,"
        "tenure_years,lease_commencement,top_year,unit_count,mrt_station,mrt_distance_m from all_dev")}
    ec_ids={r[0] for r in db.execute("select development_id from ec.developments")} if os.path.exists(EC_DB) else set()
    TP=time_pools(db,{k:v[6] for k,v in devs.items()})
    NAME2ID={}
    for _id,_r in devs.items():
        if _r[1]: NAME2ID[norm(_r[1])]=_id
    cutoff = None  # computed per-row via days_ago
    index=[]
    n_shard=0
    for devid,(_,name,lat,lng,dist,region,seg,ttype,tyrs,lcom,top,units,mrt,mrtd) in devs.items():
        if only is not None and devid not in only: continue
        rows=list(db.execute(
            "select floor,stack,sqft,price,caveat_date,sale_type,block from all_tx "
            "where development_id=? and sale_type in ('resale','sub_sale') and exclusion_flags='[]'",(devid,)))
        recent=[r for r in rows if days_ago(r[4])<=CUTOFF_DAYS]
        older=[r for r in rows if days_ago(r[4])>CUTOFF_DAYS]
        fresh_nl=new_sales(db, devid)
        base_f, fprem, fstats = facing_premiums(devid)
        sf = stack_facing(devid)
        # floor rate
        up = FZONE.get(name.upper()) if name else None
        if up and up.get('upper'):
            # pooled = the same development refitted over ALL floors; the published rate is the
            # L5+ fit with the low-floor multiplier on top. Both are measured here, so the page can
            # show the spread between them rather than quoting one figure with no evidence.
            frate=dict(upper=up['upper'], lowMult=LOW_MULT, lowTop=LOW_TOP, source='own',
                       pairs=up.get('upper_pairs'), pooled=up.get('pooled'),
                       pooledPairs=up.get('pooled_pairs'), ownMult=up.get('own_mult'),
                       lowPairs=up.get('low_pairs'), multSource=up.get('mult_source'))
        else:
            frate=dict(upper=ISLAND_UPPER, lowMult=LOW_MULT, lowTop=LOW_TOP, source='island',
                       pairs=None, devs=ISLAND_UPPER_DEVS, pooled=None, pooledPairs=None,
                       ownMult=None, lowPairs=None, multSource='island')
        dsi = DSI_BY_NAME.get(norm(name)) if name else None
        # index row (always)
        index.append(dict(id=devid, name=name, region=region, district=dist, segment=seg,
                          tenure=ttype, tenureYears=tyrs, leaseFrom=lcom, top=top, units=units,
                          mrt=mrt, mrtM=mrtd, lat=lat, lng=lng,
                          nRecent=len(recent), nOld=len(older), nNew=len(fresh_nl), ec=devid in ec_ids, hasFacing=bool(fprem), floorSource=frate['source'],
                          hasDsi=bool(dsi), pg=dev_attrs(name)))
        if not recent and not older and not fresh_nl: continue
        # nearby comparable devs: same planning area first at any distance, then other areas <=2 km
        if not (lat and lng):
            pv=PGA_BY_NAME.get(norm(name)) if name else None
            if pv: lat,lng=pv['lat'],pv['lng']
        nearby, parea = nearby_for(name, lat, lng, NAME2ID)
        # transactions, compact: [floor, stack, sqft, price, ymd, saleType(0=resale,1=subsale), facingType|null, block]
        def stkey(st):
            try: return str(int(st))
            except (ValueError, TypeError): return str(st)
        # the block is the house number of the REALIS address ("55 TAMPINES LANE" -> "55"). A unit
        # number (#11-15) carries floor and stack only; the page derives the block from the stack,
        # and asks for it only where this development reuses a stack number across blocks
        # (Shawn, 2026-10-10: "with the unit number you would be able to get the block number right?")
        def blk(a):
            a=(a or '').strip()
            return a.split()[0] if a else None
        tx=[]
        for fl,st,sq,pr,cd,sty,bl in recent:
            k=stkey(st)
            tx.append([fl, k, round(sq), int(pr), ymd_int(cd), 0 if sty=='resale' else 1, sf.get(k), blk(bl)])
        old=older_tx(TP, devid, devid in ec_ids, seg, older, sf, stkey, blk)
        nl=[[fl, stkey(st), round(sq), int(pr), ymd_int(cd), 2, sf.get(stkey(st)), blk(bl)] for fl,st,sq,pr,cd,sty,bl in fresh_nl]
        # every block each stack has ever sold in, any sale type, so a stack with no recent resale
        # still resolves to its block
        sb=collections.defaultdict(set)
        for st,bl in db.execute("select stack,block from all_tx where development_id=? and stack is not null and block is not null",(devid,)):
            b=blk(bl)
            if b: sb[stkey(st)].add(b)
        stack_blocks={k:sorted(v, key=lambda x:(len(x),x)) for k,v in sb.items()}
        shard=dict(id=devid, name=name, region=region, district=dist, tenure=ttype, tenureYears=tyrs,
                   leaseFrom=lcom, top=top, units=units, mrt=mrt, mrtM=mrtd,
                   floorRate=frate, baselineFacing=base_f, facingPremiums=fprem, facingStats=fstats,
                   facingNames=facing_names(devid) or None, stackFacing=sf or None,
                   pg=dev_attrs(name),
                   # Only what layout-price-gap.html reads. The full MAPS macro/area records rode along
                   # here — 18 MB of the 27 MB of shards — were never read by the page, and went stale
                   # against data.json between builds (2026-09-29).
                   dsi=(dict(bedrooms=dsi.get('bedrooms'), defaultBedroom=dsi.get('defaultBedroom'),
                             unitSizes=dsi.get('unitSizes')) if dsi else None),
                   layoutClasses=PERCLASS.get(devid), nearby=nearby, planningArea=parea, lat=lat, lng=lng, stackBlocks=stack_blocks or None, tx=tx, old=old, nl=nl,
                   nlType=singmap_types(devid) if nl else None)
        json.dump(shard, open(os.path.join(DEVDIR, devid+'.json'),'w'), separators=(',',':'))
        n_shard+=1
    if only is not None:
        p=os.path.join(OUT,'index.json'); idx=json.load(open(p))
        ids={r['id'] for r in index}
        idx['developments']=sorted([d for d in idx['developments'] if d['id'] not in ids]+index, key=lambda x:(x['name'] or ''))
        json.dump(idx, open(p,'w'), separators=(',',':'))
        print(f"wrote {n_shard} dev shards; merged {len(index)} rows into the existing index (constants untouched)")
        return
    idx=dict(generatedAt=TODAY.isoformat(),
             constants=dict(floorIslandUpper=ISLAND_UPPER, lowMult=LOW_MULT, lowTop=LOW_TOP,
                            # growthTaperFrom: no time adjustment at a month or less; past it the FULL rate on the age
                            # rounded to the nearest month (Shawn, 2026-10-22 — was 3 months from 2026-10-20). The page
                            # carries this rule itself (GROWTH_MIN_MO); growthMinMonths and this value are not read by it.
                            growthAnnualPct=3.0, growthTaperFrom=1, growthMinMonths=6, maxCompMonths=18,
                            features=FEATURES, inter=_calibration(), facingIsland=island_facing(),
                            floorCurve=FLOOR_CURVE),
             developments=sorted(index, key=lambda x:(x['name'] or '')))
    json.dump(idx, open(os.path.join(OUT,'index.json'),'w'), separators=(',',':'))
    json.dump({k:v for k,v in CLASSINDEX.items()}, open(os.path.join(OUT,'class-index.json'),'w'), separators=(',',':'))
    print(f"wrote {n_shard} dev shards + index ({len(index)} developments)")
    print(f"island floor upper {ISLAND_UPPER}%/floor; features: {list(FEATURES)}")

# Shawn, 2026-10-20: "DO NOT, i repeat DO NOT use Dual Key to compare UNLESS the unit to be valued is a dual
# key." Which sizes are dual key comes from RealSmart's unit mix, the one source that names the type: per
# development, the size range of every type whose label says dual key ("3BR Dual Key", "2BR DK", "3BR (Dual
# Key)"…) and of every other type, so the page can tell a size that IS a dual-key unit from one that only
# might be. Written to its own file, so it can be refreshed without rebuilding a single figure.
# "TRIO" and "Multi-Generation" are dual keys too (2026-10-25, Shawn on Twin Fountains: TRIO units draw a
# studio with its own foyer, bath and kitchen). RealSmart labels some "TRIO (Dual Key)", some plain "TRIO".
import re as _re
DK_RE = _re.compile(r'dual[\s-]?key|\bDK\b|\bTRIO\b|multi[\s-]?gen', _re.I)
# RealSmart dual-key bands the floor plans overrule (Shawn, 2026-11-09: "if there is only 1 main door without
# any split it doesnt warrant a dual key"). Rivertrees C2/C2p draw one front door and no studio: normal 3BR.
NOT_DUAL_KEY = {'rivertrees-residences': [(1119, 1302, 3)]}
def dual_key_sizes():
    rs = json.load(open(os.path.join(ROOT, 'property-analyzer', 'data', 'project-unitmix-realsmart.json')))['projects']
    idx = json.load(open(os.path.join(OUT, 'index.json')))
    name2id = {norm(d['name']): d['id'] for d in idx['developments'] if d.get('name')}
    out = {}
    for name, v in rs.items():
        dev = name2id.get(norm(v.get('displayName') or name))
        types = [t for t in v.get('types', []) if t.get('minSqft') and t.get('maxSqft')]
        if not dev or not any(DK_RE.search(t['label']) for t in types): continue
        rng = lambda t: [int(t['minSqft']), int(t['maxSqft']), int(t.get('br') or 0)]
        out[dev] = {'dk': [rng(t) for t in types if DK_RE.search(t['label'])],
                    'other': [rng(t) for t in types if not DK_RE.search(t['label'])]}
        cleared = [r for r in out[dev]['dk'] if tuple(r) in NOT_DUAL_KEY.get(dev, [])]
        if cleared:
            out[dev]['dk'] = [r for r in out[dev]['dk'] if r not in cleared]
            out[dev]['other'] += cleared
            if not out[dev]['dk']: del out[dev]
    json.dump({'source': 'RealSmart unit mix', 'devs': out}, open(os.path.join(OUT, 'dualkey.json'), 'w'), separators=(',', ':'))
    print(f"dual-key sizes for {len(out)} developments")

def older_tx(TP, devid, ec, seg, older, sf, stkey, blk):
    """Older sales in the shard's tx shape plus [time factor, 'flat'].
    Shawn, 2026-11-08: "even if its > 18 months window we should just use 3% a year. Dont mix in price index
    at all situations." The page times every sale, older ones included, at 3% a year; the factor here is that
    same flat 3% for reference only, and no older sale is dropped for want of an index tier. time_factor is
    kept above for the record but no longer used."""
    out=[]
    for fl,st,sq,pr,cd,sty,bl in older:
        f,code=round(1+0.03*days_ago(cd)/365.25,4),'flat'
        k=stkey(st)
        out.append([fl, k, round(sq), int(pr), ymd_int(cd), 0 if sty=='resale' else 1, sf.get(k), (bl or '').split()[0] if bl else None, f, code])
    return out

# Shawn, 2026-10-29, on Vela Bay (a 2025-lease launch beside Costa Del Sol, developer sales only): "include it as
# part of inter price gap analysis. specifically call it out as new launch instead of resale transaction." The
# developer's sales of the last 18 months ride in each shard as `nl` (saleType 2); the page counts them for a
# nearby development with no resale of a similar size, labelled new launch.
def new_sales(db, devid):
    return [r for r in db.execute("select floor,stack,sqft,price,caveat_date,sale_type,block from all_tx "
            "where development_id=? and sale_type='new_sale' and exclusion_flags='[]'",(devid,)) if days_ago(r[4])<=CUTOFF_DAYS]

# Shawn, 2026-10-29: "make sure we're using the right plan to compare". The developer's type per stack comes
# from the Pi's Singmap reads (launch-picker/out/singmap-feed/<slug>/): the unsold list names type and plan code
# per unit, the sales log names the type of every unit sold. {stack: [[type, plan code or null, sqft or null]]} --
# a stack can hold two (a penthouse on top), and only the unsold list carries the plan code and size.
SINGMAP = os.path.join(ROOT, 'launch-picker', 'out', 'singmap-feed')
def singmap_types(devid):
    d=os.path.join(SINGMAP, devid)
    if not os.path.isdir(d): return None
    out={}
    def k(u):
        try: return str(int(u.split('-')[1]))
        except (IndexError, ValueError): return None
    for f in [os.path.join(d,'latest.json')]+sorted(glob.glob(os.path.join(d,'history','*.json'))):
        try: r=json.load(open(f))
        except Exception: continue
        for u in r.get('units') or []:
            st=k(u.get('unit') or '')
            if st and u.get('type'): out.setdefault(st,{})[(u['type'].strip(),u.get('plan'),u.get('sqft'))]=1
        for t in r.get('transactions') or []:
            st=k((t or {}).get('unit') or '') if isinstance(t,dict) else None
            if st and t.get('type'): out.setdefault(st,{}).setdefault((t['type'].strip(),None,None),1)
    res={}
    for st,ts in out.items():
        named={x[0] for x in ts if x[1]}
        res[st]=sorted({x for x in ts if x[1] or x[0] not in named}, key=lambda x:(x[0],x[1] or '',x[2] or 0))
    return res or None

def older_only():
    """Add `old` to the shards on disk and nOld to the index, leaving every published figure as it is; then
    write full shards for the developments that have older sales only (none had a shard, so nothing moves)."""
    db=connect()
    devs={r[0]:r for r in db.execute("select development_id,segment from all_dev")}
    ec_ids={r[0] for r in db.execute("select development_id from ec.developments")} if os.path.exists(EC_DB) else set()
    TP=time_pools(db,{k:v[1] for k,v in devs.items()})
    p=os.path.join(OUT,'index.json'); idx=json.load(open(p))
    TODAY_=datetime.date.fromisoformat(idx['generatedAt'])
    def ago(s): return (TODAY_-datetime.date.fromisoformat(s[:10])).days
    def stkey(st):
        try: return str(int(st))
        except (ValueError, TypeError): return str(st)
    n=0; fresh=set()
    for d in idx['developments']:
        rows=[r for r in db.execute("select floor,stack,sqft,price,caveat_date,sale_type,block from all_tx "
            "where development_id=? and sale_type in ('resale','sub_sale') and exclusion_flags='[]'",(d['id'],))]
        older=[r for r in rows if ago(r[4])>CUTOFF_DAYS]
        d['nOld']=len(older)
        nls=[r for r in db.execute("select floor,stack,sqft,price,caveat_date,sale_type,block from all_tx "
            "where development_id=? and sale_type='new_sale' and exclusion_flags='[]'",(d['id'],)) if ago(r[4])<=CUTOFF_DAYS]
        d['nNew']=len(nls)
        d['ec']=d['id'] in ec_ids
        f=os.path.join(DEVDIR,d['id']+'.json')
        if not os.path.exists(f):
            if older or nls: fresh.add(d['id'])
            continue
        sh=json.load(open(f)); sf=sh.get('stackFacing') or {}
        sh['nl']=[[fl, stkey(st), round(sq), int(pr), ymd_int(cd), 2, sf.get(stkey(st)), (bl or '').split()[0] if bl else None] for fl,st,sq,pr,cd,sty,bl in nls]
        sh['nlType']=singmap_types(d['id']) if nls else None
        sh['old']=older_tx(TP, d['id'], d['id'] in ec_ids, (devs.get(d['id']) or (None,None))[1], older, sf, stkey, None)
        json.dump(sh, open(f,'w'), separators=(',',':')); n+=1
    json.dump(idx, open(p,'w'), separators=(',',':'))
    print(f"older and new-launch sales added to {n} shards; {len(fresh)} developments with only those get a new shard")
    if fresh: main(only=fresh)

def ec_flag_only():
    """Mark each index row `ec` (an executive condominium), leaving every figure as published. The page
    applies the EC-to-private launch step where one side is an EC developer sale (2026-10-30)."""
    ids={r[0] for r in sqlite3.connect(EC_DB).execute("select development_id from developments")} if os.path.exists(EC_DB) else set()
    p=os.path.join(OUT,'index.json'); idx=json.load(open(p))
    for d in idx['developments']: d['ec']=d['id'] in ids
    json.dump(idx, open(p,'w'), separators=(',',':'))
    print(f"{sum(d['ec'] for d in idx['developments'])} developments marked EC")

def nearby_only():
    """Rewrite only `nearby` / `planningArea` / `lat` / `lng` in the shards already on disk, leaving every
    figure as published. For a selection change that must not ride along with a full rebuild."""
    db=connect()
    name2id={norm(r[1]):r[0] for r in db.execute("select development_id,canonical_name from all_dev") if r[1]}
    geo={r[0]:(r[1],r[2]) for r in db.execute("select development_id,lat,lng from all_dev")}
    n=0
    for f in sorted(glob.glob(os.path.join(DEVDIR,'*.json'))):
        sh=json.load(open(f)); lat,lng=geo.get(sh['id'],(None,None))
        if not (lat and lng):
            pv=PGA_BY_NAME.get(norm(sh.get('name')))
            if pv: lat,lng=pv['lat'],pv['lng']
        sh['nearby'], sh['planningArea'] = nearby_for(sh.get('name'), lat, lng, name2id)
        sh['lat'], sh['lng'] = lat, lng
        json.dump(sh, open(f,'w'), separators=(',',':')); n+=1
    print(f"nearby rewritten in {n} shards")

if __name__=='__main__':
    import sys
    if '--nearby-only' in sys.argv: nearby_only()
    elif '--dual-key-only' in sys.argv: dual_key_sizes()
    elif '--older-only' in sys.argv: older_only()
    elif '--ec-flag-only' in sys.argv: ec_flag_only()
    elif '--ec-only' in sys.argv:
        # the EC developments alone, then every shard's neighbour list so they can be found
        ids={r[0] for r in sqlite3.connect(EC_DB).execute("select development_id from developments")}
        main(only=ids); nearby_only()
    else: main(); dual_key_sizes()
