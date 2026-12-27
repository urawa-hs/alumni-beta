/**
 * アプリのテーブル。すべて `IF NOT EXISTS` で、起動ごとに流しても何も変わらない。
 *
 * ID は UUIDv7（TEXT）、時刻は UNIX エポックのミリ秒（INTEGER）。招待トークンは
 * SHA-256 のハッシュだけを保存する。
 *
 * 列を足すときは、既存のデータベースにも効くよう、ここに `ALTER TABLE` ではなく
 * 新しいテーブルか、別の移行の仕組みを用意すること（`CREATE TABLE IF NOT EXISTS` は
 * 既存のテーブルを変えない）。
 */

export const APP_SCHEMA = `
CREATE TABLE IF NOT EXISTS members (
  id          TEXT PRIMARY KEY,
  idp_sub     TEXT NOT NULL UNIQUE,
  real_name   TEXT NOT NULL,
  invited_by  TEXT REFERENCES members(id),
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invitations (
  id                TEXT PRIMARY KEY,
  token_hash        TEXT NOT NULL UNIQUE,
  invitee_name      TEXT NOT NULL,
  inviter_id        TEXT NOT NULL REFERENCES members(id),
  created_at        INTEGER NOT NULL,
  expires_at        INTEGER NOT NULL,
  used_at           INTEGER,
  used_by_member_id TEXT REFERENCES members(id),
  revoked_at        INTEGER
);
CREATE INDEX IF NOT EXISTS invitations_inviter ON invitations(inviter_id, created_at);

-- 団体。会員なら誰でも作れ、作った人が管理者になる。
-- join_policy: open = 会員なら誰でも参加・退会できる / managed = 管理者が会員を加える
CREATE TABLE IF NOT EXISTS groups (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  join_policy  TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open','managed')),
  created_by   TEXT NOT NULL REFERENCES members(id),
  created_at   INTEGER NOT NULL,
  archived_at  INTEGER
);

-- 団体への所属。ニックネームは団体ごと（無ければ本名で表示）。
CREATE TABLE IF NOT EXISTS group_members (
  group_id   TEXT NOT NULL REFERENCES groups(id),
  member_id  TEXT NOT NULL REFERENCES members(id),
  role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  nickname   TEXT,
  joined_at  INTEGER NOT NULL,
  PRIMARY KEY (group_id, member_id)
);
CREATE INDEX IF NOT EXISTS group_members_member ON group_members(member_id);

-- 団体の掲示板。書けるのはその団体の所属者、読めるのは会員なら誰でも。
CREATE TABLE IF NOT EXISTS posts (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES groups(id),
  author_id   TEXT NOT NULL REFERENCES members(id),
  body        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  deleted_at  INTEGER
);
CREATE INDEX IF NOT EXISTS posts_group ON posts(group_id, created_at);

-- サイト全体の設定（例: committee_group_id = ホームページ委員会の団体）。
CREATE TABLE IF NOT EXISTS site_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_by  TEXT REFERENCES members(id),
  updated_at  INTEGER NOT NULL
);

-- 記事（お知らせ）。会員が提案し、ホームページ委員会が吟味して承認すると公開される。
-- visibility: public = 誰でも読める / members = 会員だけ
-- status: proposed（提案中）→ published（承認・公開）または rejected（見送り）。
--         公開を取り下げると withdrawn。
-- source: web = サイトから / mcp = 手元のエージェントから（remote MCP）
CREATE TABLE IF NOT EXISTS articles (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  visibility    TEXT NOT NULL CHECK (visibility IN ('public','members')),
  status        TEXT NOT NULL DEFAULT 'proposed'
                CHECK (status IN ('proposed','published','rejected','withdrawn')),
  source        TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web','mcp')),
  proposed_by   TEXT NOT NULL REFERENCES members(id),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  reviewed_by   TEXT REFERENCES members(id),
  reviewed_at   INTEGER,
  review_note   TEXT,
  published_at  INTEGER
);
CREATE INDEX IF NOT EXISTS articles_status ON articles(status, published_at);
CREATE INDEX IF NOT EXISTS articles_proposer ON articles(proposed_by, created_at);

-- 提案への意見（委員会の吟味のやりとり）。提案した人と委員が書ける。
CREATE TABLE IF NOT EXISTS article_comments (
  id          TEXT PRIMARY KEY,
  article_id  TEXT NOT NULL REFERENCES articles(id),
  member_id   TEXT NOT NULL REFERENCES members(id),
  body        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS article_comments_article ON article_comments(article_id, created_at);

-- トップページの「お問い合わせ」フォームから届いたもの。ログイン不要で送れ、
-- ホームページ委員会の委員が読む。対応したら handled_at を入れる。
CREATE TABLE IF NOT EXISTS contact_messages (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  handled_by  TEXT REFERENCES members(id),
  handled_at  INTEGER
);
CREATE INDEX IF NOT EXISTS contact_messages_created ON contact_messages(handled_at, created_at);

-- 団体の外向けの「お知らせ」。団体の管理者が出し、委員会の吟味を通さずすぐ公開される。
-- public は誰でも、members は会員だけが読める。トップページの「お知らせ」にも並ぶ。
CREATE TABLE IF NOT EXISTS group_announcements (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  visibility  TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','members')),
  author_id   TEXT NOT NULL REFERENCES members(id),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS group_announcements_group ON group_announcements(group_id, created_at);
CREATE INDEX IF NOT EXISTS group_announcements_created ON group_announcements(created_at);
`;
