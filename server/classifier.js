import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clip } from './ai-log.js';

export const CLASSIFIER_OPTIONS = [
  '-p', '--output-format', 'json', '--tools', '', '--model', 'haiku',
  '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
];

function cliError(error, response, meta) {
  const api = [meta.apiErrorStatus, meta.apiErrorType].filter((value) => value != null).join(' ');
  if (error?.killed) return 'Claude CLI 시간 초과';
  if (error) {
    const code = error.code ?? 'unknown';
    return `Claude CLI 실행 실패 (${code}${api && typeof code === 'number' ? ', api ' + api : ''})`;
  }
  if (response === undefined) return 'Claude CLI JSON 출력 오류';
  if (response?.is_error && api) return `Claude CLI 오류 응답 (api ${api})`;
  if (response?.is_error || typeof response?.result !== 'string') return 'Claude CLI 결과 없음';
  return null;
}

export async function runClaudeDetailed(prompt, execute = execFile) {
  let cwd;
  let processResult;
  try {
    cwd = await mkdtemp(join(tmpdir(), 'lunch-classifier-'));
    processResult = await new Promise((resolve) => {
      const child = execute('claude', [...CLASSIFIER_OPTIONS, '--', prompt], {
        cwd, timeout: 120_000, killSignal: 'SIGKILL',
      }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
      child.stdin?.end();
    });
  } catch (error) {
    processResult = { error };
  } finally {
    if (cwd) {
      try {
        await rm(cwd, { recursive: true, force: true });
      } catch (error) {
        processResult.error ??= error;
      }
    }
  }
  const { error, stdout, stderr } = processResult;
  let response;
  try { response = JSON.parse(stdout); } catch { /* 종료 코드와 함께 처리한다. */ }
  const meta = {
    exitCode: error ? error.code ?? null : 0, signal: error?.signal ?? null,
    model: Object.keys(response?.modelUsage ?? {})[0] ?? null,
    costUsd: response?.total_cost_usd ?? null, apiMs: response?.duration_api_ms ?? null,
    apiErrorStatus: Number.isFinite(response?.api_error_status) ? response.api_error_status : null,
    apiErrorType: typeof response?.api_error_type === 'string'
      ? response.api_error_type.replace(/[^a-z0-9_]/g, '').slice(0, 40) || null : null,
    errorText: null, stderr: clip(stderr?.trim() ? stderr : null, 500),
    credentialExpiresAt: response?.credential_expires_at ?? null,
  };
  const message = cliError(error, response, meta);
  if (message) {
    meta.errorText = typeof response?.result === 'string' ? clip(response.result, 500) : null;
    throw Object.assign(new Error(message), { meta });
  }
  return { text: response.result, meta };
}

export async function runClaude(prompt, execute) {
  return (await runClaudeDetailed(prompt, execute)).text;
}
