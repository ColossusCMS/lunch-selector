import mysql from 'mysql2/promise';
import { adminNoticeQueries, insertValues, updateValues } from './admin-notices.js';

export function createNoticeStore(db, admin, { timeout = 5000 } = {}) {
  const queries = adminNoticeQueries(db.noticeDatabase);
  const pool = mysql.createPool({
    host: db.host, port: db.port, user: admin.db.user, password: admin.db.password,
    connectionLimit: 2, maxIdle: 2, waitForConnections: true, queueLimit: 0,
    connectTimeout: timeout, charset: 'utf8mb4',
  });
  async function run(sql, values) {
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('관리 DB 응답 시간 초과'), {
        code: 'ADMIN_DB_TIMEOUT',
      })), timeout);
    });
    try {
      const [rows] = await Promise.race([pool.query({ sql, values, timeout }), deadline]);
      return rows;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    list: () => run(queries.list),
    async insert(values) {
      await run(queries.insert, insertValues(values));
      return (await run(queries.one, [values.id]))[0] ?? null;
    },
    async update(id, values) {
      await run(queries.update, updateValues(id, values));
      return (await run(queries.one, [id]))[0] ?? null;
    },
    async remove(id) { return (await run(queries.remove, [id])).affectedRows > 0; },
  };
}
