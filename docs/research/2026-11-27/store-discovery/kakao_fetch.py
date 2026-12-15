"""카카오 로컬 API로 중심 좌표 주변 음식점(FD6)을 전수 수집한다.
키는 server/config.json(gitignore 대상)의 kakaoRestKey에서 읽는다.
한 질의가 45건까지만 돌려주므로 사각형을 넷으로 쪼개며 재귀 수집한다."""
import json, math, sys, urllib.parse, urllib.request, csv, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[4]
KEY = json.load(open(ROOT / 'server/config.json'))['kakaoRestKey']
LAT, LON = 37.569, 126.674

def call(path, **q):
    req = urllib.request.Request(f'https://dapi.kakao.com/v2/local/{path}?' + urllib.parse.urlencode(q),
                                 headers={'Authorization': 'KakaoAK ' + KEY})
    return json.load(urllib.request.urlopen(req))

def dist(lat, lon):
    dy = (lat - LAT) * 111320; dx = (lon - LON) * 111320 * math.cos(math.radians(LAT))
    return math.hypot(dx, dy)

def rect(x1, y1, x2, y2, out, depth=0):
    r = call('search/category.json', category_group_code='FD6', rect=f'{x1},{y1},{x2},{y2}', size=15, page=1)
    if r['meta']['total_count'] > 45 and depth < 6:
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        for a in ((x1, y1, mx, my), (mx, y1, x2, my), (x1, my, mx, y2), (mx, my, x2, y2)):
            rect(*a, out, depth + 1)
        return
    page = 1
    while True:
        for d in r['documents']: out[d['id']] = d
        if r['meta']['is_end'] or page >= 3: break
        page += 1
        r = call('search/category.json', category_group_code='FD6', rect=f'{x1},{y1},{x2},{y2}', size=15, page=page)

if sys.argv[1] == 'geocode':
    rows = [r for r in csv.DictReader(open('sheet-lunch.csv', encoding='utf-8-sig')) if r['지역'] == '검암']
    res = []
    for r in rows:
        k = call('search/keyword.json', query='검암 ' + r['가게명'], x=LON, y=LAT, radius=3000, size=1)['documents']
        a = call('search/address.json', query=r['주소'].strip().replace('-0', ''))['documents']
        e = {'name': r['가게명'], 'kakaoId': k[0]['id'] if k else None, 'kakaoName': k[0]['place_name'] if k else None,
             'kwDist': round(dist(float(k[0]['y']), float(k[0]['x']))) if k else None,
             'addrDist': round(dist(float(a[0]['y']), float(a[0]['x']))) if a else None}
        res.append(e); print(e)
    json.dump(res, open('sheet-geocoded.json', 'w'), ensure_ascii=False, indent=1)
else:
    R = float(sys.argv[2]); out = {}
    dlat = R / 111320; dlon = R / (111320 * math.cos(math.radians(LAT)))
    rect(LON - dlon, LAT - dlat, LON + dlon, LAT + dlat, out)
    docs = [d for d in out.values() if dist(float(d['y']), float(d['x'])) <= R]
    for d in docs: d['distance'] = round(dist(float(d['y']), float(d['x'])))
    docs.sort(key=lambda d: d['distance'])
    json.dump(docs, open('kakao-raw.json', 'w'), ensure_ascii=False, indent=1)
    print(len(out), '->', len(docs))
