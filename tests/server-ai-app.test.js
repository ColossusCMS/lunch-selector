import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createFileLog, createMemoryLog } from '../server/ai-log.js';
import { createApp } from '../server/app.js';
import { createPickJobs } from '../server/pick-jobs.js';
import { seoulDate } from '../server/recommender.js';

const token = 'token-test-0123456789';
const url = '/recommend?region=검암';
const weather = { conditions: ['cold'], badge: '추움', apparentMin: 0,
  apparentMax: 4, precipitationProbabilityMax: null };
const picked = { categories: ['국밥'], message: '국밥 어때요?' };
const pickText = JSON.stringify(picked);
const cli = { credentialExpiresAt: '2026-12-26T09:58:15.325Z' };

function pickFixture({ classify = () => pickText, aiLog = createMemoryLog(), logger = {} } = {}) {
  const queue = [];
  let time = Date.parse('2026-12-02T14:59:00Z');
  const jobs = createPickJobs({ recommender: 'claude', now: () => time, enqueue: (fn) => queue.push(fn),
    classify, tagStore: { read: async () => ({ 냉면: ['cold'] }) }, aiLog, logger });
  return { aiLog, queue, tick: (ms) => { time += ms; }, jobs,
    choose: (w = weather) => jobs.choose('검암', w, new Set(['국밥', '냉면'])) };
}

test('추천 성공 한 건에 이력·날씨·CLI 시간·안전장치 결과와 표준 출력 한 줄을 남긴다', async () => {
  let prompt;
  const lines = [];
  const fixture = pickFixture({ classify(input) {
    prompt = input;
    fixture.tick(1500);
    return { text: JSON.stringify({ ...picked, categories: ['냉면', '국밥'] }), meta: cli };
  }, logger: { log: (line) => lines.push(line) } });
  fixture.aiLog.append({ at: '2026-12-01T00:00:00Z', date: '2026-12-01', kind: 'pick',
    region: '검암', ok: true, result: { categories: ['면'], message: null } });
  assert.equal(fixture.choose(), null);
  fixture.tick(1000);
  await fixture.queue.shift()();
  assert.match(prompt, /"weekday":"화요일","categories":\["면"\],"message":null/);
  assert.deepEqual(fixture.aiLog.query().entries[0], {
    at: '2026-12-02T14:59:01.000Z', date: '2026-12-02', kind: 'pick', region: '검암',
    key: '2026-12-02|cold', attempt: 1, weather: { conditions: ['cold'], apparentMin: 0,
      apparentMax: 4, precipitationProbabilityMax: null },
    ok: true, stage: null, error: null, durationMs: 1500, prompt,
    output: JSON.stringify({ ...picked, categories: ['냉면', '국밥'] }), result: picked, cli,
  });
  assert.deepEqual(lines, ['[ai] pick 검암 2026-12-02|cold #1 ok 1.5s → 국밥 | 국밥 어때요?']);
  assert.deepEqual(fixture.choose(), picked);
  assert.equal(fixture.queue.length, 0);
});

for (const [stage, classify, error, output] of [
  ['cli', () => { throw Object.assign(new Error('Claude CLI 실행 실패 (1)'), { meta: cli }); },
    'Claude CLI 실행 실패 (1)', null],
  ['parse', () => '{}', '추천 업종 배열 누락', '{}'],
  ['guard', () => '{"categories":["냉면"]}', '날씨에 맞는 추천 업종 없음', '{"categories":["냉면"]}'],
]) {
  test('추천 실패 단계 ' + stage, async () => {
    const lines = [];
    const fixture = pickFixture({ classify, logger: { log: (line) => lines.push(line) } });
    fixture.choose();
    await fixture.queue.shift()();
    const { entries, total } = fixture.aiLog.query();
    assert.equal(total, 1);
    assert.deepEqual(entries[0], { ...entries[0], ok: false, stage, output, result: null,
      error, cli: stage === 'cli' ? cli : null });
    assert.equal(fixture.jobs.health().lastRecommendError, error);
    assert.deepEqual(lines, [`[ai] pick 검암 2026-12-02|cold #1 FAIL(${stage}) 0.0s ${error}`]);
  });
}

test('숫자와 객체 응답은 추천 작업의 파싱 실패로 남고 작업 프라미스는 정상 종료한다', async () => {
  for (const text of [5, { response: '국밥' }]) {
    const fixture = pickFixture({ classify: () => ({ text }) });
    fixture.choose();
    await assert.doesNotReject(fixture.queue.shift()());
    const [entry] = fixture.aiLog.query().entries;
    assert.equal(entry.stage, 'parse');
    assert.equal(entry.ok, false);
    assert.equal(entry.output, null);
    assert.equal(entry.result, null);
    assert.ok(entry.error);
    const health = fixture.jobs.health();
    assert.equal(health.lastRecommendError, entry.error);
    assert.equal(health.recommendations.검암.error, entry.error);
    assert.equal(health.recommendations.검암.source, 'rule');
    assert.equal(fixture.choose(), null);
  }
});

test('큐에서 건너뛴 작업은 기록하지 않고 실제 호출 뒤 자정을 넘긴 결과는 시작 날짜에 남긴다', async () => {
  const fixture = pickFixture({ classify() { fixture.tick(60000); return pickText; } });
  fixture.choose();
  fixture.choose({ conditions: [], badge: '' });
  await fixture.queue.shift()();
  assert.equal(fixture.aiLog.query().total, 0);
  await fixture.queue.shift()();
  assert.equal(fixture.aiLog.query().total, 1);
  const [entry] = fixture.aiLog.query().entries;
  assert.equal(entry.date, '2026-12-02');
  assert.deepEqual(entry.result, picked);
  assert.equal(entry.ok, true);
  assert.deepEqual(fixture.jobs.health().recommendations, {});
});

function appFixture({ aiLog = createMemoryLog(), classify = () => pickText,
  classifier = 'off', recommender = 'claude', start = '2026-12-02T09:00:00+09:00',
  logToken = token, logger = {}, tagStore, fails = new Set() } = {}) {
  let time = Date.parse(start);
  let tags = {};
  let requests = 0;
  const config = { allowedOrigins: ['https://allowed.test'], logToken, classifier, recommender,
    sheetCsvUrl: 'https://sheet.test', regions: { 검암: { lat: 0, lon: 1 }, 야탑: { lat: 1, lon: 2 } },
    lunchHours: [11] };
  const app = createApp({ aiLog, classify, config, logger, now: () => time,
    tagStore: tagStore ?? {
      read: async () => tags, merge: async (more) => { tags = { ...tags, ...more }; },
    },
    fetchFn: async (url) => {
      requests++;
      const isSheet = url === config.sheetCsvUrl;
      if (fails.has(isSheet ? 'sheet' : 'weather')) return new Response('', { status: 503 });
      if (isSheet) return new Response('가게명,업종,지역\n첫째,국밥,검암\n둘째,국밥,야탑');
      return Response.json({ hourly: { time: [seoulDate(time) + 'T11:00'], apparent_temperature: [5],
        precipitation_probability: [0], precipitation: [0], weather_code: [0] } });
    },
  });
  return { ...app, aiLog, tick: (ms) => { time += ms; }, fetched: () => requests,
    async get(url, headers = {}) {
      const res = { headers: {} };
      await app.handler({ method: 'GET', url, headers }, {
        setHeader(k, v) { res.headers[k] = v; }, writeHead(status) { res.status = status; },
        end(data) { res.body = JSON.parse(data); },
      });
      return res;
    },
  };
}

for (const [label, output, store, stage, reason] of [
  ['성공', { text: '{"국밥":["warm_soup"]}', meta: cli }, null, null, null],
  ['CLI 오류', new Error('CLI 실패'), null, 'cli', 'CLI 실패'],
  ['깨진 JSON', '비공개 원문', null, 'parse', '분류 결과 JSON 형식 오류'],
  ['태그 없음', '{}', null, 'parse', '유효한 업종 분류 결과 없음'],
  ['저장 예외', '{"국밥":[]}', { read: async () => ({}), merge() { throw new Error('저장 실패'); } }, 'save', '저장 실패'],
  ['저장 중 파일 오류', '{"국밥":[]}', { read: async () => ({}), merge() { this.fileError = '태그 파일 JSON 형식 오류'; } },
    'save', '태그 파일 JSON 형식 오류'],
]) {
  test('분류 호출 기록 — ' + label, async () => {
    const logs = [];
    const fixture = appFixture({ classifier: 'claude', recommender: 'off', tagStore: store,
      logger: { log: (s) => logs.push(s) }, classify() {
        fixture.tick(2100);
        if (output instanceof Error) throw output;
        return output;
      } });
    await fixture.get(url);
    await setImmediate();
    const { entries, total } = fixture.aiLog.query();
    assert.equal(total, 1);
    const [entry] = entries;
    assert.match(entry.prompt, /업종: \["국밥"\]$/);
    assert.deepEqual(entry, {
      at: '2026-12-02T00:00:00.000Z', date: '2026-12-02', kind: 'classify',
      region: null, key: null, attempt: null, weather: null, durationMs: 2100, prompt: entry.prompt,
      ok: !stage, stage, error: reason, output: output instanceof Error ? null : output.text ?? output,
      result: stage ? null : { tags: { 국밥: ['warm_soup'] } }, cli: output.meta ?? null,
    });
    const health = (await fixture.get('/health')).body;
    assert.equal(health.lastClassifyError, store?.fileError ? null : reason);
    assert.deepEqual(logs, [stage ? `[ai] classify FAIL(${stage}) 2.1s ${reason}` : '[ai] classify ok 2.1s → 업종 1개']);
  });
}

test('저장·출력 예외가 있어도 추천과 분류 결과 및 공개 오류 상태를 보존한다', async () => {
  for (const logger of [{}, { log() { throw new Error('표준 출력 실패'); } }]) {
    const aiLog = createMemoryLog();
    aiLog.append = () => { throw new Error('기록 실패'); };
    const fixture = appFixture({ logger, classifier: 'claude', aiLog,
      classify: (prompt) => prompt.includes('업종 분류기') ? '{"국밥":[]}' : pickText });
    await fixture.get(url);
    await setImmediate();
    assert.equal((await fixture.get(url)).body.source, 'ai');
    const health = (await fixture.get('/health')).body;
    assert.equal(health.untagged, 0);
    assert.equal(health.lastClassifyError, null);
    assert.equal(health.lastRecommendError, null);
  }
});

test('/recommend는 마치지 않은 로그 쓰기를 기다리지 않고 HTTP 성공 응답만 집계한다', async () => {
  const diskWrite = Promise.withResolvers();
  const pendingCli = Promise.withResolvers();
  const aiLog = createMemoryLog();
  const append = aiLog.append;
  aiLog.append = (entry) => { append(entry); return diskWrite.promise; };
  const fixture = appFixture({ aiLog, classify: () => pendingCli.promise, logger: { warn() {} } });
  try {
    fixture.warmUp();
    fixture.preWarm();
    await setImmediate();
    assert.deepEqual((await fixture.get('/health')).body.ai.served, {});
    assert.equal((await fixture.get('/recommend?region=없는곳')).status, 404);
    assert.equal((await fixture.get('/recommend')).status, 400);
    assert.equal((await fixture.get(url)).body.source, 'rule');
    pendingCli.resolve(pickText);
    await setImmediate();
    assert.equal((await fixture.get(url)).body.source, 'ai');
    const ai = (await fixture.get('/health')).body.ai;
    assert.deepEqual(ai.today, { calls: 2, ok: 2, failed: 0 });
    assert.deepEqual(ai.served, { 검암: { ai: 1, rule: 1 } });
    fixture.tick(86400000);
    assert.deepEqual((await fixture.get('/health')).body.ai.served, {});
  } finally {
    diskWrite.resolve();
  }

  for (const source of ['sheet', 'weather']) {
    const broken = appFixture({ fails: new Set([source]) });
    assert.equal((await broken.get(url)).status, 503);
    assert.deepEqual((await broken.get('/health')).body.ai.served, {});
  }
});

for (const [start, expected] of [
  ['2026-12-02T06:59', false], ['2026-12-02T07:00', true], ['2026-12-02T13:59', true],
  ['2026-12-02T14:00', false], ['2026-12-05T11:00', false],
]) {
  test('서울 사전 준비 시간대와 지역별 중복 방지 — ' + start, async () => {
    const fixture = appFixture({ start: start + ':00+09:00' });
    fixture.preWarm();
    fixture.preWarm();
    await setImmediate();
    fixture.preWarm();
    await setImmediate();
    const ai = (await fixture.get('/health')).body.ai;
    assert.deepEqual(ai.served, {});
    assert.equal(fixture.fetched(), expected ? 3 : 0);
    assert.deepEqual(fixture.aiLog.query().entries.map((e) => e.region).sort(), expected ? ['검암', '야탑'] : []);
  });
}

test('/logs는 비활성 시 일반 404이고 활성 시 헤더를 쿼리보다 우선해 인증한다', async () => {
  const disabled = appFixture({ logToken: '' });
  assert.deepEqual(await disabled.get('/logs'), await disabled.get('/없음'));
  const fixture = appFixture();
  for (const [path, authorization] of [
    ['/logs', undefined], ['/logs?token=오답', undefined], ['/logs?token=' + token, 'Bearer wrong'],
    ['/logs?token=' + token, 'Basic ' + token], ['/logs?token=' + token, ''],
  ]) {
    const res = await fixture.get(path, { authorization });
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, { ok: false, reason: 'unauthorized' });
  }
  assert.equal((await fixture.get('/logs?token=' + token)).status, 200);
  const res = await fixture.get('/logs?token=오답', {
    authorization: '  bEaReR   ' + token + ' ', origin: 'https://allowed.test',
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers['Access-Control-Allow-Origin'], 'https://allowed.test');
  assert.deepEqual(res.body, { ok: true, total: 0, entries: [] });
});

test('/logs의 조건·범위·최신순을 적용하고 limit 적용 전 건수를 돌려준다', async () => {
  const fixture = appFixture();
  const entries = Array.from({ length: 210 }, (_, n) => ({ at: new Date(n).toISOString(),
    date: '1970-01-01', kind: n % 2 ? 'pick' : 'classify', region: n % 2 ? '검암' : null, ok: n % 3 > 0 }));
  entries.forEach((entry) => fixture.aiLog.append(entry));
  const get = async (query) => (await fixture.get('/logs?' + query, { authorization: 'Bearer ' + token })).body;
  for (const query of ['', 'limit=10.5', 'limit=0', 'limit=201', 'kind=&region=&ok=maybe']) {
    const body = await get(query);
    assert.equal(body.total, 210);
    assert.deepEqual(body.entries, entries.slice(-50).reverse());
  }
  assert.equal((await get('limit=200')).entries.length, 200);
  const filtered = entries.filter((e) => e.kind === 'pick' && !e.ok).reverse();
  const body = await get('kind=pick&region=검암&ok=false&limit=1');
  assert.equal(body.total, filtered.length);
  assert.deepEqual(body.entries, filtered.slice(0, 1));
  assert.equal((await get('ok=true')).total, 140);
  assert.equal((await get('kind=없음')).total, 0);
  assert.equal((await get('region=다른곳')).total, 0);
});

test('공개 상태에서 파일 경로·CLI 오류 본문·stderr·깨진 AI 응답을 노출하지 않는다', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'lunch-ai-health-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const invalid = join(dir, '일반파일');
  await writeFile(invalid, '');
  const aiLog = await createFileLog(invalid, { logger: {} });
  const meta = { errorText: '비공개 상세', stderr: '비공개 stderr' };
  const fixture = appFixture({ aiLog, classify() {
    throw Object.assign(new Error('Claude CLI 실행 실패 (1, api 401 authentication_error)'), { meta });
  } });
  assert.equal((await fixture.get('/health')).body.ai.logError, '기록 폴더 준비 실패 (EEXIST)');
  await fixture.get(url);
  await setImmediate();
  const health = (await fixture.get('/health')).body;
  assert.equal(health.lastRecommendError, 'Claude CLI 실행 실패 (1, api 401 authentication_error)');
  assert.equal(JSON.stringify(health).includes(dir), false);
  assert.doesNotMatch(JSON.stringify(health), /비공개/);
  assert.deepEqual(aiLog.query().entries[0].cli, meta);
  const malformed = appFixture({ classify: () => '비공개' });
  await malformed.get(url);
  await setImmediate();
  assert.doesNotMatch(JSON.stringify((await malformed.get('/health')).body), /비공개/);
});
