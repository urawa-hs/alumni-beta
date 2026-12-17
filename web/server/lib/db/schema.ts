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
`;
