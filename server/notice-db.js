import mysql from 'mysql2/promise';
import { noticeQuery } from './notices.js';

/** @returns {() => Promise<object[]>} */
export function createNoticeReader(db, { timeout = 3000 } = {}) {
  const sql = noticeQuery(db.noticeDatabase);
  const pool = mysql.createPool({
    host: db.host, port: db.port, user: db.user, password: db.password,
    connectionLimit: 2, maxIdle: 2, waitForConnections: true, queueLimit: 0,
    connectTimeout: timeout, charset: 'utf8mb4',
  });
  return async function readNoticeRows() {
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('공지 DB 응답 시간 초과'), {
        code: 'NOTICE_DB_TIMEOUT',
      })), timeout);
    });
    try {
      const [rows] = await Promise.race([pool.query({ sql, timeout }), deadline]);
      return rows;
    } finally {
      clearTimeout(timer);
    }
  };
}
