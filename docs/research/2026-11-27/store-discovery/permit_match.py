"""인허가(permit-raw.json)를 시트·카카오·AI단독 결과와 주소+이름으로 짝짓는다."""
import json, csv, re, math, urllib.parse, urllib.request, pathlib, os, collections
ROOT = pathlib.Path(__file__).resolve().parents[4]
KEY = json.load(open(ROOT / 'server/config.json'))['kakaoRestKey']
LAT, LON = 37.569, 126.674
def dist(lat, lon): return math.hypot((lon-LON)*111320*math.cos(math.radians(LAT)), (lat-LAT)*111320)
def akey(s):
    m = re.search(r'(\S+(?:로|길))\s*(\d+)(?:-(\d+))?', (s or '').replace('-0', ''))
    return m and (m.group(1), m.group(2), m.group(3) or '')
def norm(s): return re.sub(r'[\s&()·,.\-]|앤|인천|검암역점|검암점|검암2지구점|검암1지구점|서해구점|본점|cafe', '', (s or '').lower())
def sim(a, b):
    a, b = norm(a), norm(b)
    if not a or not b: return 0
    if a in b or b in a: return 1
    A = {a[i:i+2] for i in range(len(a)-1)}; B = {b[i:i+2] for i in range(len(b)-1)}
    return len(A & B) / max(1, min(len(A), len(B)))
P = json.load(open('permit-raw.json'))
# 영업 중 업소 좌표(카카오 주소 검색) 캐시
gc = json.load(open('permit-geocode.json')) if os.path.exists('permit-geocode.json') else {}
for p in P:
    a = p['ROAD_NM_ADDR'].split(',')[0].split('(')[0].strip()
    if p['SALS_STTS_CD'] == '01' and a not in gc:
        r = json.load(urllib.request.urlopen(urllib.request.Request('https://dapi.kakao.com/v2/local/search/address.json?' + urllib.parse.urlencode({'query': a}), headers={'Authorization': 'KakaoAK ' + KEY})))['documents']
        gc[a] = round(dist(float(r[0]['y']), float(r[0]['x']))) if r else None
    p['_dist'] = gc.get(a); p['_k'] = akey(p['ROAD_NM_ADDR'])
json.dump(gc, open('permit-geocode.json', 'w'), ensure_ascii=False)
OPEN = [p for p in P if p['SALS_STTS_CD'] == '01']; CLOSED = [p for p in P if p['SALS_STTS_CD'] != '01']
def best(name, ad, pool):
    k = akey(ad); c = [(sim(name, p['BPLC_NM']) + (0.5 if p['_k'] == k else 0), p) for p in pool if p['_k'] == k or sim(name, p['BPLC_NM']) >= 0.99]
    c.sort(key=lambda t: -t[0]); return c[0] if c else (0, None)
def show(name, ad):
    s, p = best(name, ad, OPEN)
    if p and s >= 0.9: return f"영업 | {p['BPLC_NM']} | 인허가 {p['LCPMT_YMD']}", p
    s2, c = best(name, ad, CLOSED)
    if c and s2 >= 0.9: return f"폐업 {c['CLSBIZ_YMD']} | {c['BPLC_NM']}", c
    same = [q['BPLC_NM'] for q in OPEN if q['_k'] == akey(ad)]
    return f"이름 불일치 | 같은 주소 영업 업소: {same[:8]}", None
print('## 시트 23곳')
for r in csv.DictReader(open('sheet-lunch.csv', encoding='utf-8-sig')):
    if r['지역'] == '검암': print('-', r['가게명'], '=>', show(r['가게명'], r['주소'])[0])
K = json.load(open('kakao-raw.json')); A = json.load(open('ai-only.json'))['stores']
print('## AI 단독만 찾은 곳 + 계양동태탕')
for n, a in [('라메르샵','정서진로 651'),('스시웨이 인천검암점','승학로 503'),('혜화동돈까스극장 인천검암점','승학로 515'),('존슨부대찌개 검암점','승학로 509'),('청천국수 검암점','승학로 464'),('반석생갈비 검암점','검암로20번길 3'),('국밥대장 검암2지구점','승학로 562'),('별난만두','승학로 446'),('일본식 돈부리&카레','승학로 470'),('청기와식당','승학로 458'),('차이차이','승학로472번길 9'),('진심을담는진죽','승학로 587')]:
    print('-', n, '=>', show(n, a)[0])
used = set(); kstat = collections.Counter(); kclosed = []
for k in K:
    s, p = best(k['place_name'], k['road_address_name'], OPEN)
    if p and s >= 0.9: used.add(p['MNG_NO']); kstat['영업 확인'] += 1
    else:
        s2, c = best(k['place_name'], k['road_address_name'], CLOSED)
        if c and s2 >= 0.9: kstat['폐업 신고됨'] += 1; kclosed.append((k['place_name'], c['BPLC_NM'], c['CLSBIZ_YMD']))
        else: kstat['짝 없음'] += 1
for a in A:
    s, p = best(a['name'], a['address'], OPEN)
    if p and s >= 0.9: used.add(p['MNG_NO'])
print('## 카카오 180곳의 인허가 상태', dict(kstat)); print('폐업 신고된 카카오 등록 가게:', kclosed)
near = [p for p in OPEN if p['_dist'] is not None and p['_dist'] <= 900]
only = [p for p in near if p['MNG_NO'] not in used]
print('## 인허가 영업 중 & 900m 이내:', len(near), '/ 영업 전체', len(OPEN), '| 그중 카카오·AI 어디와도 짝 없음:', len(only))
only.sort(key=lambda p: p['LCPMT_YMD'], reverse=True)
for p in only[:45]: print('-', p['LCPMT_YMD'], p['BPLC_NM'], '|', p['BZSTAT_SE_NM'], '|', p['ROAD_NM_ADDR'].split('(')[0], '|', p['_src'][:4])
print('최근 1년 신규 인허가(900m):', [(p['LCPMT_YMD'], p['BPLC_NM'], p['MNG_NO'] in used) for p in sorted(near, key=lambda p: p['LCPMT_YMD'], reverse=True) if p['LCPMT_YMD'] >= '2025-11-27'])
print('최근 1년 폐업(검암동 전체):', [(p['CLSBIZ_YMD'], p['BPLC_NM']) for p in sorted(CLOSED, key=lambda p: p['CLSBIZ_YMD'], reverse=True) if p['CLSBIZ_YMD'] >= '2025-11-27'])
