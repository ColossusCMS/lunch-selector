import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createCache } from '../server/cache.js';

const RETRY_DELAY = 5 * 60_000;

function fixture(options = {}) {
  let time = 0;
  let calls = 0;
  let next = Promise.resolve('old');
  const get = createCache(() => { calls += 1; return next; }, {
    ttl: 100, now: () => time, staleLimit: 100, ...options,
  });
  return {
    get, calls: () => calls,
    at: (value) => { time = value; },
    next: (value) => { next = value; },
  };
}

async function assertPending(request) {
  let settled = false;
  void request.then(() => { settled = true; }, () => { settled = true; });
  await setImmediate();
  assert.equal(settled, false);
}

test('staleLimit과 TTL이 같으면 정확한 TTL부터 새 값을 기다린다', async () => {
  const f = fixture();
  const first = await f.get('a');
  f.at(99);
  assert.equal(await f.get('a'), first);
  assert.equal(f.calls(), 1);
  const pending = Promise.withResolvers();
  f.next(pending.promise);
  f.at(100);
  const request = f.get('a');
  await assertPending(request);
  assert.equal(f.calls(), 2);
  pending.resolve('fresh');
  assert.deepEqual(await request, { value: 'fresh', receivedAt: 100 });
});

test('TTL 뒤 실패는 오류를 그대로 던지고 5분 뒤에 다시 읽는다', async () => {
  const f = fixture();
  await f.get('a');
  const error = new Error('장애');
  const pending = Promise.withResolvers();
  f.next(pending.promise);
  f.at(100);
  const request = f.get('a');
  const rejected = assert.rejects(request, (actual) => actual === error);
  pending.reject(error);
  await rejected;
  f.at(100 + RETRY_DELAY - 1);
  await assert.rejects(f.get('a'), (actual) => actual === error);
  assert.equal(f.calls(), 2);
  f.next(Promise.resolve('recovered'));
  f.at(100 + RETRY_DELAY);
  assert.deepEqual(await f.get('a'), { value: 'recovered', receivedAt: 100 + RETRY_DELAY });
  assert.equal(f.calls(), 3);
});

test('TTL 뒤 같은 틱의 두 요청이 새 읽기 한 번을 함께 기다린다', async () => {
  const f = fixture();
  await f.get('a');
  f.at(100);
  const pending = Promise.withResolvers();
  f.next(pending.promise);
  const first = f.get('a');
  const second = f.get('a');
  await assertPending(first);
  await assertPending(second);
  assert.equal(f.calls(), 2);
  pending.resolve('fresh');
  const results = await Promise.all([first, second]);
  assert.equal(results[0], results[1]);
  assert.deepEqual(results[0], { value: 'fresh', receivedAt: 100 });
});

test('isCurrent가 거짓이면 TTL 미만이어도 새 읽기를 기다린다', async () => {
  let current = true;
  const f = fixture({ isCurrent: () => current });
  await f.get('a');
  current = false;
  f.at(50);
  const pending = Promise.withResolvers();
  f.next(pending.promise);
  const request = f.get('a');
  await assertPending(request);
  pending.resolve('today');
  assert.deepEqual(await request, { value: 'today', receivedAt: 50 });
  assert.equal(f.calls(), 2);
});

test('staleLimit이 0이어도 TTL 안에서는 재사용하고 정각부터 기다린다', async () => {
  const f = fixture({ staleLimit: 0 });
  const first = await f.get('a');
  f.at(99);
  assert.equal(await f.get('a'), first);
  assert.equal(f.calls(), 1);
  f.at(100);
  const pending = Promise.withResolvers();
  f.next(pending.promise);
  const request = f.get('a');
  await assertPending(request);
  pending.resolve('fresh');
  assert.deepEqual(await request, { value: 'fresh', receivedAt: 100 });
});

test('TTL보다 큰 staleLimit은 정각까지 옛 값을 주고 그 뒤에는 진행 중 읽기를 기다린다', async () => {
  const f = fixture({ staleLimit: 1000 });
  const first = await f.get('a');
  const pending = Promise.withResolvers();
  f.next(pending.promise);
  f.at(500);
  assert.equal(await f.get('a'), first);
  assert.equal(f.calls(), 2);
  f.at(1000);
  assert.equal(await f.get('a'), first);
  f.at(1001);
  const request = f.get('a');
  await assertPending(request);
  assert.equal(f.calls(), 2);
  // 갱신은 끝내지 않아 경계 판정 중 receivedAt이 바뀌지 않게 한다.
});

test('staleLimit 기본값은 정확히 6시간에도 옛 값을 내보낸다', async () => {
  const f = fixture({ ttl: 1, staleLimit: undefined });
  const first = await f.get('a');
  f.next(new Promise(() => {}));
  f.at(6 * 60 * 60_000);
  assert.equal(await f.get('a'), first);
  assert.equal(f.calls(), 2);
});
