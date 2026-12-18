-- 同窓会アプリ 初期スキーマ
-- 認証は IdP（別サービス）に任せる。このDBはパスキーやメール認証の情報を持たない。
-- ID は UUIDv7 (TEXT)、時刻は UNIX エポック ミリ秒 (INTEGER)、トークンは SHA-256 ハッシュのみ保存。
-- 決定事項: 住所・電話は持たない / 本人が一部を編集できる / 名簿のエクスポートはしない
-- 卒業年は「コミュニティ」の一種。部活別・業種別なども同じ仕組みで扱う

PRAGMA foreign_keys = ON;

------------------------------------------------------------------
-- コミュニティ（卒業年・部活・業種など）と名簿
------------------------------------------------------------------
CREATE TABLE communities (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('cohort','club','industry','other')),
  slug         TEXT NOT NULL UNIQUE,          -- URL 用 例: 1998, baseball, it
  name         TEXT NOT NULL,                 -- 例: 第50回卒, 野球部, IT・通信
  description  TEXT,
  cohort_year  INTEGER UNIQUE,                -- kind='cohort' のときだけ
  -- 参加方法: roster=名簿の卒業年で自動 / managed=管理者が追加 / request=申請して承認 / open=自由参加
  join_policy  TEXT NOT NULL CHECK (join_policy IN ('roster','managed','request','open')),
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_by   TEXT REFERENCES members(id),
  created_at   INTEGER NOT NULL,
  archived_at  INTEGER,
  CHECK ((kind = 'cohort') = (cohort_year IS NOT NULL)),
  CHECK ((kind = 'cohort') = (join_policy = 'roster'))
);

CREATE TABLE roster_entries (
  id                        TEXT PRIMARY KEY,
  cohort_year               INTEGER NOT NULL REFERENCES communities(cohort_year),  -- 卒業年コミュニティへの所属はここで決まる
  external_key              TEXT,
  class_name                TEXT,
  -- 在学時の情報（管理者のみ編集）
  family_name               TEXT NOT NULL,
  given_name                TEXT NOT NULL,
  family_name_kana          TEXT,
  given_name_kana           TEXT,
  -- 本人も編集できる項目
  current_family_name       TEXT,
  current_family_name_kana  TEXT,
  hidden_from_members       INTEGER NOT NULL DEFAULT 0,  -- 1 なら会員向けの所属者一覧に出さない（本人が設定）
  -- 招待送付用の連絡先（管理者のみ。サインアップ後の通知先は IdP のメール）
  invite_email              TEXT,
  status                    TEXT NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active','unreachable','deceased','opted_out')),
  admin_note                TEXT,
  created_at                INTEGER NOT NULL,
  updated_at                INTEGER NOT NULL,
  self_updated_at           INTEGER,
  deleted_at                INTEGER
);
CREATE INDEX roster_entries_cohort ON roster_entries(cohort_year, family_name_kana);
CREATE UNIQUE INDEX roster_entries_external_key
  ON roster_entries(cohort_year, external_key) WHERE external_key IS NOT NULL;

-- インポート: 卒業年コミュニティ宛ては名簿行を作成・更新、
-- それ以外のコミュニティ宛ては既存の名簿行と照合して所属を追加する
CREATE TABLE roster_imports (
  id            TEXT PRIMARY KEY,
  community_id  TEXT NOT NULL REFERENCES communities(id),
  imported_by   TEXT NOT NULL REFERENCES members(id),
  filename      TEXT NOT NULL,
  mode          TEXT NOT NULL CHECK (mode IN ('append','upsert')),
  status        TEXT NOT NULL DEFAULT 'previewed'
                CHECK (status IN ('previewed','committed','failed','cancelled')),
  rows_total    INTEGER NOT NULL DEFAULT 0,
  rows_created  INTEGER NOT NULL DEFAULT 0,
  rows_updated  INTEGER NOT NULL DEFAULT 0,
  rows_skipped  INTEGER NOT NULL DEFAULT 0,
  errors_json   TEXT,
  created_at    INTEGER NOT NULL,
  committed_at  INTEGER
);

-- 卒業年以外のコミュニティへの所属（名簿行単位。未サインアップの人も所属できる）
CREATE TABLE community_memberships (
  community_id     TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  roster_entry_id  TEXT NOT NULL REFERENCES roster_entries(id) ON DELETE CASCADE,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active')),
  source           TEXT NOT NULL CHECK (source IN ('admin','import','request','self')),
  title            TEXT,                       -- 任意の肩書き 例: 主将, OB会長
  decided_by       TEXT REFERENCES members(id),
  created_at       INTEGER NOT NULL,
  decided_at       INTEGER,
  PRIMARY KEY (community_id, roster_entry_id)
);
CREATE INDEX community_memberships_entry ON community_memberships(roster_entry_id);

-- 卒業年コミュニティは名簿から自動で決まるので、明示的な所属は作らせない
CREATE TRIGGER community_memberships_no_cohort
BEFORE INSERT ON community_memberships
WHEN (SELECT kind FROM communities WHERE id = NEW.community_id) = 'cohort'
BEGIN
  SELECT RAISE(ABORT, 'cohort membership is derived from roster_entries.cohort_year');
END;

------------------------------------------------------------------
-- 会員（IdP の sub と名簿を結ぶ）
------------------------------------------------------------------
CREATE TABLE members (
  id                TEXT PRIMARY KEY,
  idp_sub           TEXT NOT NULL UNIQUE,     -- IdP がこのアプリ向けに出す pairwise sub
  roster_entry_id   TEXT UNIQUE REFERENCES roster_entries(id),  -- 名簿外の管理者は NULL
  display_name      TEXT NOT NULL,            -- 本人が編集できる
  email             TEXT,                     -- IdP の email クレームの写し（ログインごとに更新）
  email_synced_at   INTEGER,
  created_at        INTEGER NOT NULL,
  disabled_at       INTEGER
);

CREATE TABLE admin_grants (
  id           TEXT PRIMARY KEY,
  member_id    TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  -- system / global は全体、community はコミュニティ単位（複数持てる）
  role         TEXT NOT NULL CHECK (role IN ('system','global','community')),
  community_id TEXT REFERENCES communities(id) ON DELETE CASCADE,
  granted_by   TEXT REFERENCES members(id),
  created_at   INTEGER NOT NULL,
  CHECK ((role = 'community') = (community_id IS NOT NULL))
);
CREATE UNIQUE INDEX admin_grants_unique_role
  ON admin_grants(member_id, role) WHERE community_id IS NULL;
CREATE UNIQUE INDEX admin_grants_unique_community
  ON admin_grants(member_id, community_id) WHERE community_id IS NOT NULL;
CREATE INDEX admin_grants_community ON admin_grants(community_id);

-- 実効的な所属（卒業年は名簿から、ほかは community_memberships の active から）
CREATE VIEW effective_memberships AS
  SELECT c.id AS community_id, r.id AS roster_entry_id
    FROM roster_entries r JOIN communities c ON c.cohort_year = r.cohort_year
   WHERE r.deleted_at IS NULL
  UNION ALL
  SELECT m.community_id, m.roster_entry_id
    FROM community_memberships m JOIN roster_entries r ON r.id = m.roster_entry_id
   WHERE m.status = 'active' AND r.deleted_at IS NULL;

CREATE TABLE invitations (
  id                 TEXT PRIMARY KEY,        -- IdP への署名付きリクエストに入れる値
  token_hash         TEXT NOT NULL UNIQUE,    -- 招待 URL のトークン
  roster_entry_id    TEXT NOT NULL REFERENCES roster_entries(id),
  created_by         TEXT NOT NULL REFERENCES members(id),
  via_community_id   TEXT REFERENCES communities(id),  -- どのコミュニティの管理者権限で発行したか（global 以上は NULL）
  expires_at         INTEGER NOT NULL,
  used_at            INTEGER,
  used_by_member_id  TEXT REFERENCES members(id),
  revoked_at         INTEGER,
  created_at         INTEGER NOT NULL
);
CREATE INDEX invitations_entry ON invitations(roster_entry_id);

------------------------------------------------------------------
-- IdP との連携（OIDC の RP 側）
------------------------------------------------------------------
-- 認可リクエスト中の一時状態（state / nonce / PKCE）
CREATE TABLE oidc_login_states (
  state_hash      TEXT PRIMARY KEY,
  code_verifier   TEXT NOT NULL,
  nonce           TEXT NOT NULL,
  invitation_id   TEXT REFERENCES invitations(id),  -- 招待経由のサインアップ時
  return_to       TEXT,
  expires_at      INTEGER NOT NULL
);

CREATE TABLE sessions (
  id_hash       TEXT PRIMARY KEY,
  member_id     TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  idp_sid       TEXT,                         -- バックチャネルログアウトで一括失効するため
  amr           TEXT,                         -- IdP から受け取った認証方式
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  user_agent    TEXT
);
CREATE INDEX sessions_member ON sessions(member_id);
CREATE INDEX sessions_idp_sid ON sessions(idp_sid);

------------------------------------------------------------------
-- お知らせ
------------------------------------------------------------------
CREATE TABLE announcements (
  id            TEXT PRIMARY KEY,
  scope         TEXT NOT NULL CHECK (scope IN ('global','community')),
  visibility    TEXT NOT NULL CHECK (visibility IN ('public','members')),
  -- members: global はサインインした会員全員、community は対象コミュニティの所属者と管理者のみ
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','scheduled','published','archived')),
  publish_at    INTEGER,
  published_at  INTEGER,
  notify        INTEGER NOT NULL DEFAULT 1,
  author_id     TEXT NOT NULL REFERENCES members(id),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  deleted_at    INTEGER
);
CREATE INDEX announcements_published ON announcements(status, published_at DESC);

-- scope='community' の対象（複数コミュニティを管理する人が1本で送れるよう多対多）
CREATE TABLE announcement_communities (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  community_id    TEXT NOT NULL REFERENCES communities(id),
  PRIMARY KEY (announcement_id, community_id)
);
CREATE INDEX announcement_communities_community ON announcement_communities(community_id);

------------------------------------------------------------------
-- 通知
------------------------------------------------------------------
CREATE TABLE notification_prefs (
  member_id  TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  channel    TEXT NOT NULL CHECK (channel IN ('email','line','webpush')),
  enabled    INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (member_id, channel)
);

CREATE TABLE line_links (
  member_id      TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  line_user_id   TEXT NOT NULL UNIQUE,
  linked_at      INTEGER NOT NULL,
  unfollowed_at  INTEGER
);

CREATE TABLE line_link_tokens (
  token_hash  TEXT PRIMARY KEY,
  member_id   TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);

CREATE TABLE push_subscriptions (
  id              TEXT PRIMARY KEY,
  member_id       TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  endpoint        TEXT NOT NULL UNIQUE,
  p256dh          TEXT NOT NULL,
  auth            TEXT NOT NULL,
  user_agent      TEXT,
  created_at      INTEGER NOT NULL,
  last_success_at INTEGER,
  failure_count   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX push_subscriptions_member ON push_subscriptions(member_id);

CREATE TABLE notification_deliveries (
  id               TEXT PRIMARY KEY,
  announcement_id  TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  member_id        TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  channel          TEXT NOT NULL CHECK (channel IN ('email','line','webpush')),
  status           TEXT NOT NULL DEFAULT 'queued'
                   CHECK (status IN ('queued','sent','failed','skipped')),
  attempts         INTEGER NOT NULL DEFAULT 0,
  last_error       TEXT,
  created_at       INTEGER NOT NULL,
  sent_at          INTEGER,
  UNIQUE (announcement_id, member_id, channel)
);
CREATE INDEX notification_deliveries_status ON notification_deliveries(status, created_at);

------------------------------------------------------------------
-- 監査ログ
------------------------------------------------------------------
CREATE TABLE audit_logs (
  id           TEXT PRIMARY KEY,
  actor_id     TEXT REFERENCES members(id),
  action       TEXT NOT NULL,   -- 例: roster.view, roster.update, roster.self_update, roster.import, membership.approve, admin.grant
  target_type  TEXT,
  target_id    TEXT,
  community_id TEXT,
  detail_json  TEXT,            -- 変更前後の値
  ip           TEXT,
  created_at   INTEGER NOT NULL
);
CREATE INDEX audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX audit_logs_community ON audit_logs(community_id, created_at DESC);
