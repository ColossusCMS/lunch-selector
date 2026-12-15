"""공공데이터포털 지방행정 인허가 API(일반음식점·휴게음식점)에서 도로명주소에 특정 문자열이 든 업소를 전부 받는다.
키는 server/config.json(gitignore 대상)의 dataGoKrKey. 사용: python3 permit_fetch.py 검암동"""
import json, sys, time, urllib.parse, urllib.request, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[4]
KEY = urllib.parse.unquote(json.load(open(ROOT / 'server/config.json'))['dataGoKrKey'])
out = []
for ep in ('general_restaurants', 'rest_cafes'):
    page = 1
    while True:
        q = {'serviceKey': KEY, 'pageNo': page, 'numOfRows': 100, 'returnType': 'json', 'cond[ROAD_NM_ADDR::LIKE]': sys.argv[1]}
        for attempt in range(6):  # 게이트웨이 504가 잦아 재시도한다
            try:
                b = json.load(urllib.request.urlopen(f'https://apis.data.go.kr/1741000/{ep}/info?' + urllib.parse.urlencode(q), timeout=90))['response']['body']
                break
            except Exception as e:
                print('retry', ep, page, e); time.sleep(3 + attempt * 3)
        else:
            raise SystemExit('수집 실패')
        items = (b.get('items') or {}).get('item') or []
        for i in items: i['_src'] = ep
        out += items
        print(ep, page, len(items), b.get('totalCount'))
        if page * 100 >= int(b.get('totalCount') or 0): break
        page += 1
json.dump(out, open('permit-raw.json', 'w'), ensure_ascii=False, indent=1)
