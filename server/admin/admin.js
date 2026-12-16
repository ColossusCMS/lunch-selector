import { renderNoticeContent, showNotice } from '/js/dialogs.js';
import { MARKUP_KINDS } from '/js/notice-markup.js';
import { parseNotices } from '/js/notice.js';
import {
  STATUS_LABELS, toolbarKinds, suggestNoticeId, wrapSelection,
  previewTable, noticeBody, filterNotices, problemMessage, problemNote, rowLocked, validToken,
} from '/admin/admin-logic.js';

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = 'lunch-selector-admin:token';
const fields = Object.fromEntries(['id', 'enabled', 'start', 'end', 'title', 'content', 'button', 'link']
  .map((field) => [field, $(`notice-${field}`)]));
let token = '';
try { token = localStorage.getItem(TOKEN_KEY) ?? ''; } catch { /* 저장할 수 없어도 이번 화면에서는 사용해요. */ }
let notices = [];
let today = '';
let editingId = null;
let busy = false;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(label, onClick) {
  const button = element('button', '', label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function rememberToken(value) {
  token = value;
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* 토큰을 화면이나 로그에 노출하지 않아요. */ }
}

function tokenScreen(message = '', { preserveDraft = false } = {}) {
  rememberToken('');
  notices = [];
  today = '';
  if (!preserveDraft) editNotice({}, true);
  $('admin-new').disabled = true;
  $('admin-today').textContent = '';
  $('admin-list-status').textContent = '';
  $('admin-notice-list').replaceChildren();
  $('admin-notice-dialog').close();
  $('admin-notice-dialog').replaceChildren();
  $('admin-main').hidden = true;
  $('admin-token').hidden = false;
  $('admin-token-input').value = '';
  $('admin-token-status').textContent = message;
  $('admin-token-input').focus();
}

function clearProblems() {
  for (const node of document.querySelectorAll('.admin-field-error')) node.textContent = '';
  for (const input of Object.values(fields)) input.removeAttribute('aria-invalid');
  $('admin-form-status').textContent = '';
}

function fieldProblem(field, message) {
  const node = document.querySelector(`.admin-field-error[data-field="${field}"]`);
  if (node) node.textContent = message;
  fields[field]?.setAttribute('aria-invalid', 'true');
}

function formValues() {
  return noticeBody(Object.fromEntries(Object.entries(fields)
    .map(([key, input]) => [key, key === 'enabled' ? input.checked : input.value])));
}

async function api(path, method = 'GET', body, { listAction = false } = {}) {
  const requestToken = token;
  const status = $(listAction ? 'admin-list-status' : method === 'GET' ? 'admin-today' : 'admin-form-status');
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: { Authorization: `Bearer ${requestToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body), cache: 'no-store',
    });
  } catch {
    if (token === requestToken) status.textContent = '관리 서버에 닿지 못했어요';
    return null;
  }
  if (token !== requestToken) return null;
  if (response.status === 401) {
    tokenScreen('토큰이 맞지 않아요. 다시 입력해 주세요', { preserveDraft: true });
    return null;
  }
  let data;
  try { data = await response.json(); } catch { /* 아래에서 상태 코드로 알려요. */ }
  if (token !== requestToken) return null;
  if (response.ok && data?.ok === true) return data;
  const reason = data?.reason;
  if (response.status === 400 && reason === 'invalid-notice') {
    if (listAction) {
      status.textContent = '형식이 맞지 않아 켜고 끌 수 없어요. 열어서 고친 뒤 저장해 주세요';
    } else if (Array.isArray(data.problems)) {
      for (const problem of data.problems) {
        // 서버가 보낸 칸 이름을 선택자에 넣지 않아요.
        if (Object.hasOwn(fields, problem.field)) fieldProblem(problem.field, problemMessage(problem));
      }
    }
  } else if (response.status === 409 && !listAction) {
    fieldProblem('id', '이미 있는 ID예요');
  } else if (response.status === 404 && ['PUT', 'DELETE'].includes(method)) {
    status.textContent = '이미 지워진 공지예요';
    if (method === 'PUT' && !listAction) {
      editingId = null;
      fields.id.readOnly = false;
      $('admin-delete').disabled = true;
      status.textContent = '이미 지워진 공지예요. 다시 저장하면 새 공지로 만들어요';
      renderList();
    }
    await loadList({ listAction });
  } else if (response.status === 503) {
    status.textContent = method === 'GET' ? 'DB에 닿지 못했어요. 잠시 뒤 다시 불러 주세요'
      : 'DB에 닿지 못했어요. 저장됐을 수도 있으니 목록을 새로 불러 확인해 주세요';
  } else if (response.status === 413) {
    status.textContent = '내용이 너무 길어요';
  } else {
    status.textContent = `요청을 처리하지 못했어요 (${reason || response.status})`;
  }
  return null;
}

async function run(task) {
  if (busy) return;
  busy = true;
  $('admin-main').inert = true;
  try { await task(); }
  finally {
    busy = false;
    $('admin-main').inert = false;
  }
}

function renderList() {
  $('admin-notice-list').replaceChildren(...filterNotices(notices, $('admin-filter').value).map((notice) => {
    const item = element('li', 'admin-item');
    if (notice.id === editingId) item.setAttribute('aria-current', 'true');
    item.append(element('span', `admin-badge admin-badge-${notice.status}`, STATUS_LABELS[notice.status]));
    if (notice.siteOrder) item.append(element('span', 'admin-site-order', `사이트 ${notice.siteOrder}번째`));
    const open = action(notice.title || notice.id || '(제목 없음)', () => editNotice(notice));
    open.className = 'admin-open';
    item.append(open, element('p', 'admin-period', `${notice.start} ~ ${notice.end || '계속'}`),
      element('p', 'admin-updated', `고친 시각 ${notice.updatedAt}`));
    const note = problemNote(notice.problems);
    if (note) item.append(element('p', 'admin-problem', note));
    const locked = rowLocked(notice.problems);
    if (locked) item.append(element('p', 'admin-problem', 'ID 형식이 맞지 않아 여기서 고칠 수 없어요. SQL로 고쳐 주세요'));
    const controls = element('div', 'admin-controls');
    const toggle = action(notice.enabled ? '끄기' : '켜기', () => run(async () => {
      $('admin-list-status').textContent = '';
      const result = await api(`/api/notices/${encodeURIComponent(notice.id)}`, 'PUT',
        noticeBody({ ...notice, enabled: !notice.enabled }), { listAction: true });
      if (!result) return;
      if (editingId === notice.id) fields.enabled.checked = result.notice.enabled;
      if (await loadList({ listAction: true })) $('admin-list-status').textContent = result.notice.enabled ? '켰어요' : '껐어요';
    }));
    const remove = action('삭제', () => run(() => deleteNotice(notice, true)));
    toggle.disabled = locked;
    remove.disabled = locked;
    controls.append(
      toggle,
      action('복제', () => copyNotice(notice)),
      remove,
    );
    item.append(controls);
    return item;
  }));
}

async function loadList({ listAction = false } = {}) {
  const data = await api('/api/notices', 'GET', undefined, { listAction });
  if (!data) return false;
  notices = data.notices;
  today = data.today;
  $('admin-today').textContent = `오늘(한국): ${today} · 사이트에 뜨는 공지 ${notices.filter((notice) => notice.siteOrder).length}개`;
  $('admin-new').disabled = false;
  renderList();
  return true;
}

function editNotice(notice, isNew = false) {
  editingId = isNew ? null : notice.id;
  for (const [key, input] of Object.entries(fields)) {
    if (key === 'enabled') input.checked = Boolean(notice[key]);
    else input.value = notice[key] ?? '';
  }
  fields.id.readOnly = !isNew;
  $('admin-delete').disabled = isNew;
  clearProblems();
  renderList();
  renderPreview();
}

function newNotice() {
  if (!today) return;
  editNotice({ id: suggestNoticeId(notices.map(({ id }) => id), today), enabled: false, start: today }, true);
}

function copyNotice(notice) {
  if (!today) return;
  editNotice({ ...notice, id: suggestNoticeId(notices.map(({ id }) => id), today), enabled: false }, true);
}

async function deleteNotice(notice, listAction = false) {
  const listed = notices.find(({ id }) => id === notice.id);
  if (!confirm(`"${listed?.title || notice.id}" 공지를 지울까요? 되돌릴 수 없어요.`)) return;
  const status = $(listAction ? 'admin-list-status' : 'admin-form-status');
  status.textContent = '';
  const result = await api(`/api/notices/${encodeURIComponent(notice.id)}`, 'DELETE', undefined, { listAction });
  if (!result) return;
  if (editingId === notice.id) editNotice({}, true);
  const loaded = await loadList({ listAction });
  if (!token) return;
  if (loaded) status.textContent = '지웠어요';
}

function previewNotice() {
  return parseNotices(previewTable(formValues()))[0];
}

function renderPreview() {
  const preview = $('admin-preview');
  const notice = previewNotice();
  $('admin-popup').disabled = !notice;
  if (!notice) {
    preview.textContent = '제목과 내용을 적으면 여기에 보여요';
    return;
  }
  const actions = element('div', 'rating-actions');
  for (const label of ['오늘 하루 안 보기', '다시 띄우지 않기']) {
    const button = action(label, () => {});
    button.disabled = true;
    actions.append(button);
  }
  const children = [element('h2', 'notice-title', notice.title), renderNoticeContent(notice.content, notice.title)];
  if (notice.link) {
    children.push(Object.assign(element('a', 'notice-link', notice.button), {
      href: notice.link, target: '_blank', rel: 'noopener',
    }));
  }
  preview.replaceChildren(...children, actions);
}

$('admin-token-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy) return;
  const value = $('admin-token-input').value.trim();
  if (!validToken(value)) {
    $('admin-token-status').textContent = '토큰 형식이 맞지 않아요';
    return;
  }
  rememberToken(value);
  $('admin-token-input').value = '';
  $('admin-token').hidden = true;
  $('admin-main').hidden = false;
  run(async () => {
    if (await loadList() && editingId === null && !fields.title.value && !fields.content.value) newNotice();
  });
});
$('admin-token-clear').addEventListener('click', () => tokenScreen());
$('admin-filter').addEventListener('change', renderList);
$('admin-new').addEventListener('click', newNotice);
$('admin-reload').addEventListener('click', () => run(loadList));
$('admin-copy').addEventListener('click', () => copyNotice(formValues()));
$('admin-delete').addEventListener('click', () => run(() => deleteNotice(formValues())));
$('admin-notice-form').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    clearProblems();
    const body = formValues();
    const result = await api(editingId === null ? '/api/notices' : `/api/notices/${encodeURIComponent(editingId)}`,
      editingId === null ? 'POST' : 'PUT', body);
    if (!result) return;
    // 다시 읽기가 실패해도 저장된 ID를 새 공지로 재전송하지 않아요.
    editNotice(result.notice);
    if (await loadList()) {
      const saved = notices.find(({ id }) => id === result.notice.id);
      if (saved) editNotice(saved);
    }
    if (!token) return;
    $('admin-form-status').textContent = '저장했어요';
  });
});
for (const key of ['title', 'content', 'button', 'link']) fields[key].addEventListener('input', renderPreview);
for (const kind of toolbarKinds(MARKUP_KINDS)) {
  $('admin-markup-toolbar').append(action(kind.name, () => {
    const input = fields.content;
    const result = wrapSelection(input.value, input.selectionStart, input.selectionEnd, kind);
    if (!result.changed) {
      if (['link', 'image'].includes(kind.type)) $('admin-form-status').textContent = '한 줄 안에서 골라 주세요';
      return;
    }
    input.value = result.text;
    input.focus();
    input.setSelectionRange(result.selectionStart, result.selectionEnd);
    $('admin-form-status').textContent = '';
    renderPreview();
  }));
}
$('admin-popup').addEventListener('click', () => {
  const notice = previewNotice();
  if (notice) showNotice($('admin-notice-dialog'), notice, 1, 1, () => {});
});
for (const button of $('admin-theme').querySelectorAll('button')) {
  button.addEventListener('click', () => {
    if (button.dataset.theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = button.dataset.theme;
    for (const other of $('admin-theme').querySelectorAll('button')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
  });
}

$('admin-new').disabled = true;
renderPreview();
if (token) {
  $('admin-main').hidden = false;
  run(async () => { if (await loadList()) newNotice(); });
} else tokenScreen();
