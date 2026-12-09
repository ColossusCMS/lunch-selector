import assert from 'node:assert/strict';
import test from 'node:test';
import { CELEBRATE, celebrationPlan } from '../js/celebrate-plan.js';

test('상위 보석 등급만 축포를 쏜다', () => {
  for (const tier of ['none', 'unknown', 'stone', 'other', undefined, null, 'constructor', 'toString', 1]) {
    assert.equal(celebrationPlan(tier, 1280), null);
  }
});

const cases = [
  { tier: 'emerald', at: [0], wide: [50], narrow: [30] },
  { tier: 'ruby', at: [0, 420], wide: [85, 43], narrow: [51, 26] },
  { tier: 'diamond', at: [0, 420, 900], wide: [120, 60, 84], narrow: [72, 36, 50] },
];
for (const width of [1280, 390]) {
  test(`화면 폭 ${width}px에서 등급별 발사 시점·세기와 전체 조각 수 상한을 지킨다`, () => {
    const narrow = width === 390;
    let previous = 0;
    for (const entry of cases) {
      const plan = celebrationPlan(entry.tier, width);
      const counts = narrow ? entry.narrow : entry.wide;
      assert.deepEqual(plan, { narrow, volleys: entry.at.map((at, i) => ({ at, perSide: counts[i] })) });
      const total = plan.volleys.reduce((sum, shot) => sum + shot.perSide * 2, 0);
      assert.ok(total > previous && total <= CELEBRATE.maxPieces);
      previous = total;
    }
  });
}

test('600px부터 넓은 화면으로 처리하고 유한한 숫자 폭에만 축소를 적용한다', () => {
  assert.equal(celebrationPlan('emerald', 599).narrow, true);
  for (const width of [600, NaN, undefined, '390', Infinity]) {
    assert.equal(celebrationPlan('emerald', width).narrow, false);
  }
});

test('반환된 계획을 바꿔도 다음 발사의 시점과 수량을 유지한다', () => {
  const plan = celebrationPlan('ruby', 1280);
  plan.narrow = true;
  plan.volleys[0].perSide = 0;
  plan.volleys.pop();
  assert.deepEqual(celebrationPlan('ruby', 1280), {
    narrow: false, volleys: [{ at: 0, perSide: 85 }, { at: 420, perSide: 43 }],
  });
});
