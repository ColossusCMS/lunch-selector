import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createCache } from '../server/cache.js';

function fixture(options = {}) {
  let time = 0;
  const reads = [];
  const get = createCache(() => {
    const read = Promise.withResolvers();
    reads.push(read);
    return read.promise;
  }, { ttl: 100, now: () => time, ...options });
  return { get, reads, tick: (ms) => { time += ms; } };
}

test('빈 캐시는 반복해서 비워도 안전하고 성공 캐시를 비우면 새 읽기를 기다린다', async () => {
  const { get, reads } = fixture();
  assert.equal(typeof get.clear, 'function');
  get.clear();
  get.clear();
  const first = get('k');
  await setImmediate();
  reads[0].resolve('old');
  assert.equal((await first).value, 'old');
  get.clear();
  let completed = false;
  const second = get('k').then((value) => { completed = true; return value; });
  await setImmediate();
  assert.equal(completed, false);
  assert.equal(reads.length, 2);
  reads[1].resolve('new');
  assert.equal((await second).value, 'new');
  assert.equal((await get('k')).value, 'new');
});

test('진행 중 읽기를 비우면 요청을 분리하고 늦게 끝난 옛 값과 콜백은 버린다', async () => {
  const refreshed = [];
  const { get, reads } = fixture({ isCurrent: () => true, onRefresh: (value) => refreshed.push(value) });
  const first = get('k');
  await setImmediate();
  get.clear();
  const second = get('k');
  await setImmediate();
  assert.equal(reads.length, 2);
  reads[1].resolve('new');
  assert.equal((await second).value, 'new');
  reads[0].resolve('old');
  assert.equal((await first).value, 'old');
  assert.equal((await get('k')).value, 'new');
  assert.equal(reads.length, 2);
  assert.deepEqual(refreshed, ['new']);
});

test('TTL 뒤 갱신 중 비우면 새 요청은 기다리고 늦은 갱신은 새 값을 덮지 않는다', async () => {
  const { get, reads, tick } = fixture();
  const initial = get('k');
  await setImmediate();
  reads[0].resolve('initial');
  await initial;
  tick(100);
  assert.equal((await get('k')).value, 'initial');
  assert.equal(reads.length, 2);
  get.clear();
  let completed = false;
  const fresh = get('k').then((value) => { completed = true; return value; });
  await setImmediate();
  assert.equal(completed, false);
  assert.equal(reads.length, 3);
  reads[2].resolve('new');
  assert.equal((await fresh).value, 'new');
  reads[1].resolve('outdated-refresh');
  await setImmediate();
  assert.equal((await get('k')).value, 'new');
  assert.equal(reads.length, 3);
});

test('실패 재시도 대기 중 비우면 즉시 다시 읽는다', async () => {
  const { get, reads } = fixture();
  const first = get('k');
  const rejected = assert.rejects(first, /실패/);
  await setImmediate();
  reads[0].reject(new Error('실패'));
  await rejected;
  await assert.rejects(get('k'), /실패/);
  assert.equal(reads.length, 1);
  get.clear();
  const second = get('k');
  await setImmediate();
  assert.equal(reads.length, 2);
  reads[1].resolve('recovered');
  assert.equal((await second).value, 'recovered');
});

test('비우기 전 읽기의 늦은 실패는 새 pending과 실패 재시도에 영향을 주지 않는다', async () => {
  const { get, reads, tick } = fixture();
  const first = get('k');
  const rejected = assert.rejects(first, /옛 실패/);
  await setImmediate();
  get.clear();
  const second = get('k');
  await setImmediate();
  reads[0].reject(new Error('옛 실패'));
  await rejected;
  const joined = get('k');
  await setImmediate();
  assert.equal(reads.length, 2);
  reads[1].resolve('new');
  assert.equal((await second).value, 'new');
  assert.equal((await joined).value, 'new');
  tick(101);
  await get('k');
  await setImmediate();
  assert.equal(reads.length, 3);
  reads[2].resolve('refreshed');
  await setImmediate();
});

for (const oldFirst of [true, false]) {
  test(`같은 틱 get → clear → get: 옛 읽기가 ${oldFirst ? '먼저' : '나중에'} 끝나도 새 값만 캐시한다`, async () => {
    const refreshed = [];
    const { get, reads } = fixture({ isCurrent: () => true, onRefresh: (value) => refreshed.push(value) });
    const a = get('k');
    get.clear();
    const b = get('k');
    await setImmediate();
    assert.equal(reads.length, 2);
    if (oldFirst) {
      reads[0].resolve('old');
      assert.equal((await a).value, 'old');
      const joined = get('k');
      await setImmediate();
      assert.equal(reads.length, 2);
      reads[1].resolve('new');
      assert.equal((await joined).value, 'new');
    } else {
      reads[1].resolve('new');
      assert.equal((await b).value, 'new');
      reads[0].resolve('old');
    }
    assert.equal((await a).value, 'old');
    assert.equal((await b).value, 'new');
    assert.equal((await get('k')).value, 'new');
    assert.equal(reads.length, 2);
    assert.deepEqual(refreshed, ['new']);
  });
}
