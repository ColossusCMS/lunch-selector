-- lunch-selector: 가게 테이블
-- 2026-12-16에 ai-selector-module의 ai_selector_db.store를 이 DB로 옮기기로 했다(사용자와 두 프로젝트의 합의).
-- 정의는 그쪽 sql/003-store-tables.sql에 있던 것과 같다. 이제 이 파일이 원본이다.
-- 사용자가 MariaDB에서 직접 실행한다. 001-notice-tables.sql을 실행한 뒤에 실행한다. 여러 번 실행해도 된다.
-- 계정·권한 문장은 비밀번호가 들어가므로 이 파일에 없다. docs/SETUP.md의 "가게 목록 DB 연결" 절에 있다.
-- 옛 테이블의 행을 옮기는 문장은 한 번만 쓰는 것이라 003-store-copy-from-ai-selector.sql에 따로 있다.
--
-- 다른 프로젝트와의 약속
--   ai-selector-module의 뷰 ai_selector_db.reco_category가 이 테이블의 다섯 열을 읽는다:
--   region, kind, categories, active, updated_at.
--   이 다섯 열의 이름·형·뜻(categories는 쉼표로 구분, kind는 '식사'/'카페', active는 1/0)을 바꾸려면
--   먼저 ai-selector-module과 조율한다. 나머지 열은 lunch-selector만 쓴다.

CREATE TABLE IF NOT EXISTS lunch_selector_db.store (
  id           INT          NOT NULL AUTO_INCREMENT,
  region       VARCHAR(40)  NOT NULL COMMENT '지역 이름(ai-selector-module settings.toml의 이름과 같아야 추천이 나온다)',
  name         VARCHAR(60)  NOT NULL COMMENT '가게 이름',
  kind         ENUM('식사','카페') NOT NULL DEFAULT '식사' COMMENT '구분. 식사는 점심 탭, 카페는 카페 탭. 추천은 식사만 쓴다',
  categories   VARCHAR(200) NOT NULL COMMENT '업종. 여러 개면 쉼표로 구분(예: 한식,국밥,해장). 업종 하나는 20자 이하',
  address      VARCHAR(200) NULL COMMENT '주소',
  grp          VARCHAR(60)  NULL COMMENT '그룹(시트의 그룹 칸)',
  closed_days  VARCHAR(60)  NULL COMMENT '정기휴무(예: 월 / 토,일)',
  crowd        VARCHAR(20)  NULL COMMENT '혼잡도(여유, 보통, 혼잡)',
  memo         VARCHAR(300) NULL COMMENT '메모',
  active       TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '쓰는 중인지. 0이면 사이트와 추천에서 빠진다',
  updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_store (region, name, kind),
  KEY ix_store_kind (kind, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  COMMENT='가게 목록. 사용자가 직접 넣고 고친다';
