import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RECOMMEND_LABEL, RECOMMEND_ERROR_LABEL, RECOMMEND_ERROR_MESSAGE,
  RECOMMEND_ERROR_ANNOUNCEMENT, RECOMMEND_MAX_AGE, readHours, hoursLabel,
  formatRecommendationDetails, parseRecommendation, requestRecommendation,
  fetchRecommendation, recommendationView, shouldRefetchRecommendation,
  decideRecommendationApply, recommendationAnnouncement, formatRecommendationAnnouncement,
} from '../js/recommend.js';

const payload = {
  ok: true, region: '검암', categories: ['국밥'],
  weather: { badge: '☔ 12~14시 비', conditions: ['rain'], hours: [12, 13, 14] },
  message: '비 오는 날엔 국물 어때요?', updatedAt: '2026-12-15T02:10:00.000Z',
  baseAt: '2026-12-15T11:00:00+09:00', source: 'ai',
};
const result = parseRecommendation(payload);
const unavailable = { outcome: 'unavailable', recommendation: null };
const unknown = { outcome: 'unknown', recommendation: null };

test('시간대는 0~23 정수만 남기고 순서·중복을 유지한 새 배열이다', () => {
  const hours = [12, '13', 13.5, -1, 24, 14, null];
  assert.deepEqual(readHours(hours), [12, 14]);
  const valid = [23, 0, 1, 0];
  assert.deepEqual(readHours(valid), valid);
  assert.notEqual(readHours(valid), valid);
  assert.deepEqual(hours, [12, '13', 13.5, -1, 24, 14, null]);
  for (const value of ['x', null, undefined, {}, 12]) assert.deepEqual(readHours(value), []);
});

for (const [hours, expected] of [
  [[12, 13, 14], '12~14시'], [[23, 0, 1], '23~1시'], [[9, 10, 11], '9~11시'],
  [[0, 1, 2], '0~2시'], [[12], '12시'], [[], ''], [null, ''], [undefined, ''],
  ['x', ''], [[12, '13', 14], '12~14시'],
]) {
  test(`시간대 표기: ${JSON.stringify(hours)}`, () => assert.equal(hoursLabel(hours), expected));
}

for (const [hours, expected] of [
  [[12, 13, 14], '🤖 AI 추천 · 검암 12~14시 날씨 기준'],
  [[23, 0, 1], '🤖 AI 추천 · 검암 23~1시 날씨 기준'],
  [[], '🤖 AI 추천 · 검암 날씨 기준'],
]) {
  test(`추천 기준: ${JSON.stringify(hours)}`, () => {
    assert.equal(formatRecommendationDetails('검암', hours), expected);
  });
}

test('새 응답의 발표 시각과 시간대를 읽고 배열을 공유하지 않는다', () => {
  assert.equal(result.baseAt, payload.baseAt);
  assert.deepEqual(result.weather.hours, [12, 13, 14]);
  assert.notEqual(result.weather.hours, payload.weather.hours);
});

test('옛 응답과 잘못된 선택 필드도 추천으로 받는다', () => {
  const { baseAt, ...old } = payload;
  const { hours, ...oldWeather } = old.weather;
  const parsed = parseRecommendation({ ...old, weather: oldWeather });
  assert.ok(parsed);
  assert.equal(parsed.baseAt, null);
  assert.deepEqual(parsed.weather.hours, []);
  for (const invalid of [1, '', null, undefined]) {
    assert.equal(parseRecommendation({ ...payload, baseAt: invalid }).baseAt, null);
  }
  for (const invalid of ['x', null, {}, undefined]) {
    assert.deepEqual(parseRecommendation({ ...payload, weather: { ...payload.weather, hours: invalid } })
      .weather.hours, []);
  }
  assert.deepEqual(parseRecommendation({
    ...payload, weather: { ...payload.weather, hours: [12, '13', 13.5, -1, 24, 14, null] },
  }).weather.hours, [12, 14]);
});

test('요청 성공은 해석한 추천과 ok 상태를 반환한다', async () => {
  assert.deepEqual(await requestRecommendation('/recommend', async () => Response.json(payload)),
    { outcome: 'ok', recommendation: result });
});

for (const reason of ['unknown-region', 'not-found']) {
  test(`404 ${reason}은 대상 아님이다`, async () => {
    assert.deepEqual(await requestRecommendation('/recommend', async () =>
      Response.json({ ok: false, reason }, { status: 404 })), unknown);
  });
}

for (const body of ['', '{', JSON.stringify({ ok: false, reason: 'other' })]) {
  test(`404 본문 ${JSON.stringify(body)}은 쓸 수 없음이다`, async () => {
    assert.deepEqual(await requestRecommendation('/recommend', async () => new Response(body, { status: 404 })),
      unavailable);
  });
}

for (const status of [400, 500, 503]) {
  test(`${status} 오류는 본문을 읽지 않고 쓸 수 없음으로 반환한다`, async () => {
    assert.deepEqual(await requestRecommendation('/recommend', async () => ({
      ok: false, status, json: () => assert.fail('오류 본문을 읽으면 안 된다'),
    })), unavailable);
  });
}

test('503 recommend-unavailable은 쓸 수 없음이다', async () => {
  assert.deepEqual(await requestRecommendation('/recommend', async () =>
    Response.json({ ok: false, reason: 'recommend-unavailable' }, { status: 503 })), unavailable);
});

for (const body of ['{', JSON.stringify({ ok: false })]) {
  test(`200 본문 ${JSON.stringify(body)}은 쓸 수 없음이다`, async () => {
    assert.deepEqual(await requestRecommendation('/recommend', async () => new Response(body)), unavailable);
  });
}

test('동기 예외와 비동기 거부는 reject 없이 매번 새 결과를 반환한다', async () => {
  const first = await requestRecommendation('/recommend', () => { throw new Error('offline'); });
  const second = await requestRecommendation('/recommend', () => Promise.reject(new Error('offline')));
  assert.deepEqual(first, unavailable);
  assert.deepEqual(second, unavailable);
  assert.notEqual(first, second);
});

for (const phase of ['headers', 'success-body', '404-body']) {
  test(`${phase} 대기 중 마감하면 요청을 중단하고 쓸 수 없음이다`, async () => {
    let signal;
    const response = await requestRecommendation('/recommend', (_, options) => {
      signal = options.signal;
      if (phase === 'headers') return new Promise(() => {});
      return Promise.resolve({
        ok: phase === 'success-body', status: phase === '404-body' ? 404 : 200,
        json: () => new Promise(() => {}),
      });
    }, { timeout: 10 });
    assert.deepEqual(response, unavailable);
    assert.equal(signal.aborted, true);
  });
}

test('마감 뒤 중단된 요청의 거부도 처리한다', async () => {
  const response = await requestRecommendation('/recommend', (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }), { timeout: 10 });
  assert.deepEqual(response, unavailable);
});

test('호환 조회 함수는 대상 아님도 null로 돌려준다', async () => {
  assert.equal(await fetchRecommendation('/recommend', async () =>
    Response.json({ ok: false, reason: 'unknown-region' }, { status: 404 })), null);
});

function hiddenView(enabled, hideGuide = true) {
  return {
    rowHidden: true, togglePressed: enabled, toggleLabel: RECOMMEND_LABEL, toggleWarning: false,
    badge: '', messageHidden: true, summary: '', details: '', hideGuide,
  };
}

for (const outcome of ['none', 'unknown']) {
  for (const enabled of [false, true]) {
    for (const pending of [false, true]) {
      test(`추천 숨김: ${outcome}, enabled=${enabled}, pending=${pending}`, () => {
        assert.deepEqual(recommendationView({ outcome, enabled, pending }), hiddenView(enabled, !(enabled && pending)));
      });
    }
  }
}

for (const pending of [false, true]) {
  for (const hours of [[12, 13, 14], []]) {
    test(`추천 켜짐: pending=${pending}, hours=${JSON.stringify(hours)}`, () => {
      assert.deepEqual(recommendationView({
        outcome: 'ok', enabled: true, pending, result: { ...result, weather: { ...result.weather, hours } },
      }), {
        rowHidden: false, togglePressed: true, toggleLabel: RECOMMEND_LABEL, toggleWarning: false,
        badge: '', messageHidden: false, summary: payload.message,
        details: hours.length ? '🤖 AI 추천 · 검암 12~14시 날씨 기준' : '🤖 AI 추천 · 검암 날씨 기준', hideGuide: false,
      });
    });
  }
  test(`추천 끔: pending=${pending}`, () => {
    assert.deepEqual(recommendationView({ outcome: 'ok', enabled: false, pending, result }), {
      rowHidden: false, togglePressed: false, toggleLabel: RECOMMEND_LABEL, toggleWarning: false,
      badge: payload.weather.badge, messageHidden: true, summary: '', details: '', hideGuide: true,
    });
  });
  test(`켜 둔 추천을 쓸 수 없음: pending=${pending}`, () => {
    assert.deepEqual(recommendationView({ outcome: 'unavailable', enabled: true, pending, result }), {
      rowHidden: false, togglePressed: true, toggleLabel: RECOMMEND_ERROR_LABEL, toggleWarning: true,
      badge: '', messageHidden: false, summary: RECOMMEND_ERROR_MESSAGE, details: '', hideGuide: true,
    });
  });
  test(`꺼 둔 추천을 쓸 수 없음: pending=${pending}`, () => {
    assert.deepEqual(recommendationView({ outcome: 'unavailable', enabled: false, pending, result }), {
      rowHidden: false, togglePressed: false, toggleLabel: RECOMMEND_LABEL, toggleWarning: false,
      badge: '', messageHidden: true, summary: '', details: '', hideGuide: true,
    });
  });
  for (const enabled of [false, true]) {
    test(`ok여도 결과가 없으면 none: enabled=${enabled}, pending=${pending}`, () => {
      assert.deepEqual(recommendationView({ outcome: 'ok', enabled, pending, result: null }),
        hiddenView(enabled, !(enabled && pending)));
    });
  }
}

test('추천 결과와 대기 여부에 관계없이 토글은 저장된 설정을 보여 준다', () => {
  for (const outcome of ['none', 'unknown', 'ok', 'unavailable']) {
    for (const enabled of [false, true]) {
      for (const pending of [false, true]) {
        const view = recommendationView({ outcome, enabled, pending, result });
        assert.equal(view.togglePressed, enabled, JSON.stringify({ outcome, enabled, pending }));
      }
    }
  }
});

test('화면 판단은 정해진 아홉 키만 반환한다', () => {
  assert.deepEqual(Object.keys(recommendationView({ outcome: 'ok', enabled: true, result })), [
    'rowHidden', 'togglePressed', 'toggleLabel', 'toggleWarning', 'badge', 'messageHidden', 'summary', 'details', 'hideGuide',
  ]);
});

test('다시 받기는 10분 초과·미조회·시계 역행에서만 필요하다', () => {
  assert.equal(RECOMMEND_MAX_AGE, 600_000);
  for (const fetchedAt of [null, undefined, NaN]) assert.equal(shouldRefetchRecommendation(fetchedAt, 1000), true);
  assert.equal(shouldRefetchRecommendation(1_000_000, 1_000_000), false);
  assert.equal(shouldRefetchRecommendation(1_000_000, 1_600_000), false);
  assert.equal(shouldRefetchRecommendation(1_000_000, 1_600_001), true);
  assert.equal(shouldRefetchRecommendation(1_000_000, 999_999), true);
  assert.equal(shouldRefetchRecommendation(0, 50, 100), false);
  assert.equal(shouldRefetchRecommendation(0, 100, 100), false);
  assert.equal(shouldRefetchRecommendation(0, 101, 100), true);
});

test('추천 적용은 32가지 조합 중 받은 추천이 켜졌고 수동 선택·진행 중이 아닐 때만 한다', () => {
  let combinations = 0;
  let applied = 0;
  for (const outcome of ['ok', 'unknown', 'unavailable', 'none']) {
    for (const enabled of [false, true]) {
      for (const manualSelection of [false, true]) {
        for (const busy of [false, true]) {
          const expected = outcome === 'ok' && enabled && !manualSelection && !busy ? 'apply' : 'keep';
          assert.equal(decideRecommendationApply({ outcome, enabled, manualSelection, busy }), expected);
          combinations++;
          if (expected === 'apply') applied++;
        }
      }
    }
  }
  assert.equal(combinations, 32);
  assert.equal(applied, 1);
});

for (const source of ['select', 'retry', 'return']) {
  for (const outcome of ['ok', 'unknown', 'unavailable', 'none']) {
    test(`꺼 둔 추천은 알리지 않는다: ${source}, ${outcome}`, () => {
      assert.equal(recommendationAnnouncement({ source, enabled: false, outcome, result }), '');
    });
  }
}

for (const source of ['select', 'retry']) {
  for (const appliedCount of [2, 0, null]) {
    test(`받은 추천 알림: ${source}, 적용 수=${appliedCount}`, () => {
      assert.equal(recommendationAnnouncement({ source, enabled: true, outcome: 'ok', result, appliedCount }),
        formatRecommendationAnnouncement(result.message, appliedCount));
    });
  }
}

test('돌아왔을 때 받은 상태나 문구가 바뀌어야 알린다', () => {
  const options = { source: 'return', enabled: true, outcome: 'ok', result, appliedCount: null };
  assert.equal(recommendationAnnouncement({ ...options, previousOutcome: 'unavailable', previousMessage: result.message }),
    formatRecommendationAnnouncement(result.message, null));
  assert.equal(recommendationAnnouncement({ ...options, previousOutcome: 'ok', previousMessage: result.message }), '');
  assert.equal(recommendationAnnouncement({ ...options, previousOutcome: 'ok', previousMessage: '이전 문구' }),
    formatRecommendationAnnouncement(result.message, null));
});

for (const source of ['select', 'return', 'retry']) {
  for (const previousOutcome of ['ok', 'none', 'unavailable']) {
    test(`오류 알림: ${source}, 이전=${previousOutcome}`, () => {
      assert.equal(recommendationAnnouncement({ source, enabled: true, outcome: 'unavailable', previousOutcome }),
        source === 'retry' || previousOutcome !== 'unavailable' ? RECOMMEND_ERROR_ANNOUNCEMENT : '');
    });
  }
  for (const outcome of ['unknown', 'none']) {
    test(`대상 아님·미조회는 알리지 않는다: ${source}, ${outcome}`, () => {
      assert.equal(recommendationAnnouncement({ source, enabled: true, outcome }), '');
    });
  }
}

test('ok 상태에 결과가 없으면 알리지 않는다', () => {
  assert.equal(recommendationAnnouncement({ source: 'select', enabled: true, outcome: 'ok', result: null }), '');
});
