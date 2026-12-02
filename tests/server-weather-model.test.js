import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createApp } from '../server/app.js';
import { buildWeatherUrl, createWeatherCache } from '../server/weather.js';

const coords = { lat: 37.569, lon: 126.674 };
const now = () => Date.parse('2026-12-02T02:00:00Z');
const sheetCsvUrl = 'https://example.test/sheet.csv';

test('날씨 요청은 좌표·점심 예보 지표와 함께 모델 하나를 보낸다', () => {
  for (const model of [undefined, 'best_match']) {
    const params = buildWeatherUrl(coords, model).searchParams;
    assert.deepEqual([...params.getAll('models')], [model ?? 'ecmwf_ifs025']);
    assert.deepEqual(Object.fromEntries(params), {
      latitude: '37.569', longitude: '126.674',
      hourly: 'apparent_temperature,precipitation_probability,precipitation,weather_code',
      timezone: 'Asia/Seoul', forecast_days: '1', models: model ?? 'ecmwf_ifs025',
    });
  }
});

function forecast(temperatures) {
  return Response.json({ hourly: {
    time: ['2026-12-02T10:00', '2026-12-02T11:00', '2026-12-02T12:00'],
    apparent_temperature: [15, ...temperatures], precipitation_probability: [0, 60, 0],
    precipitation: [0, 0, 0], weather_code: [0, 0, 0],
  } });
}

test('점심 체감온도가 모두 비면 요청한 모델 이름으로 오류를 보고한다', async () => {
  const getWeather = createWeatherCache({ regions: { 검암: coords }, lunchHours: [11, 12],
    weatherModel: 'kma_seamless', now, fetchFn: () => forecast([null, null]) });
  await assert.rejects(getWeather('검암'), { message: '날씨 데이터 없음 (kma_seamless)' });
});

for (const [name, modelConfig, model, temperatures, expectedStatus] of [
  ['기본 모델에서 점심 체감온도가 모두 비면 AI 추천을 시작하지 않는다', {}, 'ecmwf_ifs025', [null, null], 503],
  ['지정 모델에서 한 시각의 체감온도만 있어도 추천한다', { weatherModel: 'best_match' }, 'best_match', [null, 0], 200],
]) {
  test(name, async () => {
    const models = [];
    let calls = 0;
    const { handler } = createApp({
      config: { ...modelConfig, regions: { 검암: coords }, allowedOrigins: [], lunchHours: [11, 12],
        sheetCsvUrl, classifier: 'claude', recommender: 'claude' },
      now, logger: {}, tagStore: { read: async () => ({ 국밥: ['warm_soup'] }) },
      fetchFn: (url) => {
        if (url === sheetCsvUrl) return new Response('가게명,업종,지역\n식당,국밥,검암');
        models.push(url.searchParams.get('models'));
        return forecast(temperatures);
      },
      classify: () => { calls++; return '{"categories":["국밥"]}'; },
    });
    let status, body;
    await handler({ method: 'GET', url: '/recommend?region=검암', headers: {} }, {
      setHeader() {}, writeHead(code) { status = code; }, end(data) { body = JSON.parse(data); },
    });
    await setImmediate();
    assert.deepEqual(models, [model]);
    assert.equal(status, expectedStatus);
    if (expectedStatus === 503) {
      assert.deepEqual(body, { ok: false, reason: 'weather-unavailable' });
      assert.equal(calls, 0);
    } else {
      assert.equal(body.ok, true);
      assert.equal(body.weather.apparentMin, 0);
      assert.equal(calls, 1);
    }
  });
}
