import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { seoulDate } from './recommender.js';

export function clip(text, limit) {
  if (typeof text !== 'string') return null;
  if (text.length <= limit) return text;
  const chars = [...text];
  return chars.length <= limit ? text : chars.slice(0, limit - 1).join('') + '…';
}

export function startCall(time, kind, prompt, details = {}) {
  return {
    at: new Date(time).toISOString(), date: seoulDate(time), kind,
    region: null, key: null, attempt: null, weather: null, ...details,
    ok: false, stage: 'cli', error: null, durationMs: 0, prompt, output: null, result: null, cli: null,
  };
}

export async function invoke(call, classify, now) {
  try {
    const response = await classify(call.prompt);
    call.output = typeof response === 'string' ? response : response.text;
    call.cli = response?.meta ?? null;
    return call.output;
  } catch (error) {
    call.cli = error?.meta ?? null;
    throw error;
  } finally {
    call.durationMs = now() - Date.parse(call.at);
  }
}

export function finishCall(call, aiLog, logger) {
  try {
    call.ok = call.result !== null;
    if (call.ok) call.stage = null;
    call.prompt = clip(call.prompt, 4000);
    call.output = clip(call.output, 2000);
    call.error = clip(call.error, 300);
    aiLog?.append(call)?.catch?.(() => {});
  } catch { /* 추천 결과와 기록 저장은 독립적이다. */ }
  try {
    const name = call.kind === 'pick' ? `pick ${call.region} ${call.key} #${call.attempt}` : 'classify';
    const status = call.ok ? 'ok' : `FAIL(${call.stage})`;
    let detail = clip(call.error, 120);
    if (call.ok) {
      detail = call.kind === 'pick'
        ? '→ ' + call.result.categories.join(', ') + (call.result.message ? ' | ' + call.result.message : '')
        : `→ 업종 ${Object.keys(call.result.tags).length}개`;
    }
    logger.log?.(`[ai] ${name} ${status} ${(call.durationMs / 1000).toFixed(1)}s ${detail}`.replace(/\p{Cc}/gu, ' '));
  } catch { /* 표준 출력 실패도 작업에 영향을 주지 않는다. */ }
}

export function createMemoryLog() {
  const entries = [];
  return {
    append(entry) {
      entries.push(entry);
      if (entries.length > 500) entries.shift();
    },
    query({ kind, region, ok, limit = 50 } = {}) {
      const matches = entries.filter((entry) => (!kind || entry.kind === kind)
        && (!region || entry.region === region) && (ok === undefined || entry.ok === ok));
      return { total: matches.length, entries: matches.reverse().slice(0, limit) };
    },
    history(region, today) {
      const earliest = seoulDate(Date.parse(today + 'T12:00:00+09:00') - 7 * 86400000);
      const days = new Map();
      for (const entry of entries) {
        if (entry.kind === 'pick' && entry.ok && entry.region === region
          && entry.date >= earliest && entry.date < today) {
          days.set(entry.date, { date: entry.date, ...entry.result });
        }
      }
      return [...days.keys()].sort().reverse().slice(0, 5).map((date) => days.get(date));
    },
    summary(date) {
      const calls = entries.filter((entry) => entry.date === date);
      const ok = calls.filter((entry) => entry.ok).length;
      return {
        today: { calls: calls.length, ok, failed: calls.length - ok },
        lastCallAt: entries.at(-1)?.at ?? null,
        lastOkAt: entries.findLast((entry) => entry.ok)?.at ?? null,
        credentialExpiresAt: entries.findLast((entry) => entry.cli?.credentialExpiresAt)?.cli.credentialExpiresAt ?? null,
        logError: null,
      };
    },
  };
}

export async function createFileLog(dir, { now = Date.now, logger = console } = {}) {
  const memory = createMemoryLog();
  const pathFor = (month) => join(dir, `ai-${month}.jsonl`);
  const missingNewline = new Set();
  let writes = Promise.resolve();
  let logError = null;

  function report(reason, error) {
    const message = error.code ? `${reason} (${error.code})` : reason;
    if (message === logError) return;
    logError = message;
    try { logger.error?.(message, error); } catch { /* 기록 경로 오류는 상태로도 확인할 수 있다. */ }
  }

  try {
    await mkdir(dir, { recursive: true });
    const month = seoulDate(now()).slice(0, 7);
    const previous = seoulDate(Date.parse(month + '-01T00:00:00+09:00') - 1).slice(0, 7);
    for (const name of [previous, month]) {
      try {
        const contents = await readFile(pathFor(name), 'utf8');
        if (contents && !contents.endsWith('\n')) missingNewline.add(name);
        for (const line of contents.split('\n')) {
          if (!line) continue;
          try {
            const entry = JSON.parse(line);
            if (['pick', 'classify'].includes(entry?.kind) && typeof entry.ok === 'boolean'
              && /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && Number.isFinite(Date.parse(entry.at))
              && entry.date === seoulDate(Date.parse(entry.at))
              && !(entry.kind === 'pick' && entry.ok && !Array.isArray(entry.result?.categories))) {
              memory.append(entry);
            }
          } catch { /* 손상된 줄은 건너뛴다. */ }
        }
      } catch (error) {
        if (error.code !== 'ENOENT') report('기록 파일 읽기 실패', error);
      }
    }
  } catch (error) {
    report('기록 폴더 준비 실패', error);
  }
  return {
    ...memory,
    append(entry) {
      memory.append(entry);
      writes = writes.then(async () => {
        try {
          const month = entry.date.slice(0, 7);
          const prefix = missingNewline.has(month) ? '\n' : '';
          await appendFile(pathFor(month), prefix + JSON.stringify(entry) + '\n');
          missingNewline.delete(month);
          logError = null;
        } catch (error) {
          report('기록 파일 쓰기 실패', error);
        }
      });
      return writes;
    },
    summary(date) { return { ...memory.summary(date), logError }; },
  };
}
