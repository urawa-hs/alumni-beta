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
`;
