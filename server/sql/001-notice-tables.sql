-- 사용자가 MariaDB에서 직접 실행한다.
-- 비밀번호를 다루는 계정·권한 설정은 docs/SETUP.md의 안내를 따른다.
CREATE DATABASE IF NOT EXISTS lunch_selector_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS lunch_selector_db.notice (
  seq         INT           NOT NULL AUTO_INCREMENT COMMENT '만든 순서. 같은 시작일이면 큰 쪽이 먼저 뜬다',
  id          VARCHAR(40)   NOT NULL COMMENT '공지 ID(영문·숫자·하이픈 1~40자). 사이트가 "다시 띄우지 않기"를 이 값으로 기억한다',
  enabled     TINYINT(1)    NOT NULL DEFAULT 0 COMMENT '사용 여부. 0이면 사이트에 나가지 않는다',
  start_date  DATE          NOT NULL COMMENT '시작일(한국 날짜)',
  end_date    DATE          NULL COMMENT '종료일(한국 날짜). 비면 계속 표시',
  title       VARCHAR(100)  NOT NULL COMMENT '제목',
  content     TEXT          NOT NULL COMMENT '내용. 공지 문법(docs/NOTICE-GUIDE.md)을 그대로 담는다',
  button      VARCHAR(40)   NULL COMMENT '버튼 글씨. 링크가 있을 때만 쓴다',
  link        VARCHAR(2000) NULL COMMENT '버튼의 HTTPS 주소',
  created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (seq),
  UNIQUE KEY uq_notice_id (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
  COMMENT='공지. 관리 페이지에서 쓰고 고친다';
