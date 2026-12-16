// 시트 연결 설정. 처음 한 번만 고치면 된다.

import { FEEDBACK_FIELDS } from './feedback.js?v=93d6ff6556d2';

// 릴리스 때 화면에 표시할 앱 버전은 여기서 갱신한다.
export const APP_VERSION = 'v2.9';

// 추천 서버의 HTTPS 주소. 비워두면 추천 줄을 숨긴다.
export const RECOMMEND_URL = 'https://colossuskim.duckdns.org:29187';
export const RECOMMEND_MODE = 'lunch';
// 다른 데 갔다가 돌아왔을 때, 추천을 받은 지 이 시간(밀리초)이 넘었으면 다시 받는다.
export const RECOMMEND_REFRESH_AFTER = 10 * 60 * 1000;

// 가게 목록을 받을 서버의 HTTPS 주소(끝 슬래시 없이). 비워두면 시트만 읽는다.
export const STORES_URL = 'https://colossuskim.duckdns.org:29187';

// 공지를 받을 서버의 HTTPS 주소(끝 슬래시 없이). 비워두면 시트만 읽는다.
export const NOTICES_URL = 'https://colossuskim.duckdns.org:29187';

export const ABOUT_URL = 'https://github.com/ColossusCMS/lunch-selector';

/** 시트 주소의 /d/ 와 /edit 사이 값. 편집 링크와 gviz 방식에 쓴다. */
export const SHEET_ID = '1tJtC2QynaFjZUGeonxpqhsQaZse2lrBYwQC8x85Yub4';

/**
 * "웹에 게시"(전체 문서, CSV) 주소에서 /pub 까지. 비워두면 SHEET_ID로 gviz 주소를 만든다.
 * 둘 다 비우면 data/sample-stores.csv를 읽는다.
 */
export const PUBLISH_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vQWy__V0_6ECJT2UuhK7vNYLbu0R5bF5tsjLofOgSu0uWXXLya3qnUOexOowE7Cksc-IXcMpg7hhkU0/pub';

/**
 * 상단 전환 버튼 하나가 시트 탭 하나다. 열 구성은 탭마다 같다.
 * gid는 그 탭을 열었을 때 주소창의 #gid= 값(게시 방식), tab은 탭 이름(gviz 방식).
 * 쓰는 방식의 값이 비어 있는 모드는 버튼에서 빠지고, 남은 모드가 하나면 버튼을 숨긴다.
 */
export const MODES = [
  { id: 'lunch', label: '🍱 점심', heading: '🍱 오늘 점심 뭐 먹지?', tab: '점심메뉴', gid: '0' },
  { id: 'cafe', label: '☕ 카페', heading: '☕ 오늘 카페 어디 가지?', tab: '다과(커피)메뉴', gid: '611891333' },
];

/**
 * 카카오 JavaScript 키. 비워두면 지도 기능이 꺼진다.
 * 카카오디벨로퍼스 [앱] > [플랫폼 키] > [JavaScript 키] > [JavaScript SDK 도메인]에
 * 사이트 주소를 등록한 키만 동작하므로 공개돼도 괜찮다.
 */
export const KAKAO_MAP_KEY = 'c509755e4abe6ed93589ebd11fc0dcb7';

export const RATING = {
  // 구글 폼의 .../formResponse로 끝나는 전송 주소.
  formUrl: 'https://docs.google.com/forms/d/e/1FAIpQLScpC8jPRQPfMx2tBS_RlzOKpHa5flSRJwOGyUrrd5NZ8Na3Nw/formResponse',
  // 평점 탭을 "웹에 게시"한 전체 CSV 주소.
  csvUrl: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQWy__V0_6ECJT2UuhK7vNYLbu0R5bF5tsjLofOgSu0uWXXLya3qnUOexOowE7Cksc-IXcMpg7hhkU0/pub?gid=918939752&single=true&output=csv',
  // 폼의 미리 채워진 링크에서 찾은 질문별 entry.숫자 ID.
  entries: { region: 'entry.984834608', mode: 'entry.434634594', name: 'entry.1793193481', stars: 'entry.73675555' },
};

export const NOTICE = { gid: '580874591' };

export const FEEDBACK = {
  formUrl: 'https://docs.google.com/forms/d/e/1FAIpQLSecWJzqrdzrhN0CgldgdqiHmkfPsq7QZvJQJbfYA8v1_EnyeQ/formResponse',
  entries: {
    feature: 'entry.1410298134',
    result: 'entry.212274172',
    comment: 'entry.1590812819',
    region: 'entry.843951537',
    weather: 'entry.129957015',
    categories: 'entry.1251237933',
    source: 'entry.341670665',
    store: 'entry.577077389',
    version: 'entry.512805220',
  },
};

export function feedbackEnabled(feedback) {
  return [feedback?.formUrl, ...FEEDBACK_FIELDS.map((key) => feedback?.entries?.[key])]
    .every((value) => typeof value === 'string' && value.trim().length > 0);
}

export function ratingEnabled(rating) {
  return [rating?.formUrl, rating?.csvUrl,
    ...['mode', 'region', 'name', 'stars'].map((key) => rating?.entries?.[key])]
    .every((value) => typeof value === 'string' && value.trim().length > 0);
}

const SAMPLE_URL = 'data/sample-stores.csv';

/** @typedef {{ id: string, label: string, heading: string, tab: string, gid: string }} Mode */

/**
 * @param {Mode[]} modes
 * @param {string} publishUrl
 * @returns {Mode[]}
 */
export function availableModes(modes, publishUrl) {
  return modes.filter((mode) => (publishUrl ? mode.gid : mode.tab));
}

/**
 * @param {Mode[]} list
 * @param {string | null} savedId
 * @returns {Mode | null}
 */
export function initialMode(list, savedId) {
  return list.find((mode) => mode.id === savedId) ?? list[0] ?? null;
}

/**
 * @param {{ sheetId: string, publishUrl: string, mode: Mode }} opts
 * @returns {string}
 */
export function buildDataUrl({ sheetId, publishUrl, mode }) {
  if (publishUrl) return `${publishUrl}?gid=${encodeURIComponent(mode.gid)}&single=true&output=csv`;
  if (!sheetId) return SAMPLE_URL;
  return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(mode.tab)}`;
}

/**
 * @param {string} sheetId
 * @param {string} gid
 * @returns {string | null}
 */
export function buildEditUrl(sheetId, gid) {
  if (!sheetId) return null;
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
  return gid ? `${url}#gid=${gid}` : url;
}

export const modes = () => availableModes(MODES, PUBLISH_URL);
/** @param {Mode} mode */
export const dataUrl = (mode) => buildDataUrl({ sheetId: SHEET_ID, publishUrl: PUBLISH_URL, mode });
/** @param {Mode} mode */
export const editUrl = (mode) => buildEditUrl(SHEET_ID, mode.gid);
