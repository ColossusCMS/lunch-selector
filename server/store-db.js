import mysql from 'mysql2/promise';

export const STORE_QUERY = 'SELECT region, name, categories, address, grp, closed_days, crowd, memo '
  + 'FROM store WHERE active = 1 AND kind = ? ORDER BY id';

export function createStoreReader(db, { timeout = 3000 } = {}) {
  const pool = mysql.createPool({
    host: db.host, port: db.port, database: db.database, user: db.user, password: db.password,
    connectionLimit: 2, maxIdle: 2, waitForConnections: true, queueLimit: 0,
    connectTimeout: timeout, charset: 'utf8mb4',
  });
  return async function readStoreRows(kind) {
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('가게 DB 응답 시간 초과'), {
        code: 'STORE_DB_TIMEOUT',
      })), timeout);
    });
    try {
      const [rows] = await Promise.race([pool.query({ sql: STORE_QUERY, timeout }, [kind]), deadline]);
      return rows;
    } finally {
      clearTimeout(timer);
    }
  };
}
