-- lunch-selector: 옛 가게 테이블의 행을 새 테이블로 복사한다 (한 번만 쓰는 이관용)
-- 사용자가 MariaDB에서 직접 실행한다. 002-store-table.sql을 실행한 뒤에 실행한다.
--
-- 하는 일
--   ai_selector_db.store의 모든 행을 lunch_selector_db.store로 그대로 복사한다(id와 updated_at 포함).
--   옛 테이블은 고치지도 지우지도 않는다. 지우는 것은 ai-selector-module 쪽 일이다.
--   이미 복사된 행(같은 id, 또는 같은 지역·이름·구분)은 건너뛴다. 그래서 다시 실행해도 행이 겹치지 않는다.
--   다만 처음 복사한 뒤 옛 테이블에서 고친 내용은 다시 실행해도 따라오지 않는다.
--   복사한 뒤에는 가게를 새 테이블에서만 고친다.
-- ai_selector_db.store가 없으면(그쪽에서 이미 지웠으면) 이 파일은 오류로 끝난다. 그때는 실행할 필요가 없다.

INSERT IGNORE INTO lunch_selector_db.store
  (id, region, name, kind, categories, address, grp, closed_days, crowd, memo, active, updated_at)
SELECT
  id, region, name, kind, categories, address, grp, closed_days, crowd, memo, active, updated_at
FROM ai_selector_db.store;

-- 확인: 두 쪽의 구분별 행 수가 같아야 한다.
SELECT '옛 테이블' AS 어디, kind, COUNT(*) AS 행수, SUM(active) AS 쓰는중 FROM ai_selector_db.store GROUP BY kind
UNION ALL
SELECT '새 테이블', kind, COUNT(*), SUM(active) FROM lunch_selector_db.store GROUP BY kind;
