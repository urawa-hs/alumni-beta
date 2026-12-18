-- IdP（OpenID Connect プロバイダ）初期スキーマ
-- アプリ（同窓会など）とは別サービス・別 DB。将来ほかのサービスもクライアントとして登録する。
-- ID は UUIDv7 (TEXT)、時刻は UNIX エポック ミリ秒 (INTEGER)、トークンは SHA-256 ハッシュのみ保存。

PRAGMA foreign_keys = ON;

------------------------------------------------------------------
-- アカウント（人）
------------------------------------------------------------------
CREATE TABLE accounts (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL,
  email_verified_at  INTEGER,
  name               TEXT,                    -- 任意。アプリ側の表示名とは独立
  created_at         INTEGER NOT NULL,
  disabled_at        INTEGER,
  deleted_at         INTEGER
);
CREATE UNIQUE INDEX accounts_email ON accounts(lower(email)) WHERE deleted_at IS NULL;

CREATE TABLE idp_admins (
  account_id  TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL
);

------------------------------------------------------------------
-- 認証手段: パスキー / Google / マジックリンク
------------------------------------------------------------------
CREATE TABLE passkeys (
  credential_id  TEXT PRIMARY KEY,           -- base64url
  account_id     TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  public_key     BLOB NOT NULL,              -- COSE 公開鍵
  sign_count     INTEGER NOT NULL DEFAULT 0,
  transports     TEXT,                       -- JSON 配列
  aaguid         TEXT,
  backed_up      INTEGER NOT NULL DEFAULT 0,
  name           TEXT,
  created_at     INTEGER NOT NULL,
  last_used_at   INTEGER
);
CREATE INDEX passkeys_account ON passkeys(account_id);

CREATE TABLE federated_identities (
  provider      TEXT NOT NULL CHECK (provider IN ('google')),
  subject       TEXT NOT NULL,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  email         TEXT,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX federated_identities_account ON federated_identities(account_id);

CREATE TABLE email_tokens (
  token_hash  TEXT PRIMARY KEY,
  purpose     TEXT NOT NULL CHECK (purpose IN ('magic_login','email_verify','email_change')),
  account_id  TEXT REFERENCES accounts(id) ON DELETE CASCADE,  -- サインアップ中は NULL
  email       TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX email_tokens_email ON email_tokens(lower(email), created_at);  -- 送信レート制限用

CREATE TABLE webauthn_challenges (
  id          TEXT PRIMARY KEY,
  challenge   TEXT NOT NULL,
  purpose     TEXT NOT NULL CHECK (purpose IN ('register','authenticate')),
  account_id  TEXT REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL
);

-- IdP 自身のブラウザセッション（SSO の土台）
CREATE TABLE sessions (
  id_hash       TEXT PRIMARY KEY,
  sid           TEXT NOT NULL UNIQUE,        -- ID トークンの sid クレーム（ログアウト連携用）
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amr           TEXT NOT NULL,               -- JSON 配列 例: ["hwk","user"] / ["fed"] / ["otp"]
  auth_time     INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  user_agent    TEXT
);
CREATE INDEX sessions_account ON sessions(account_id);

------------------------------------------------------------------
-- OIDC クライアント（同窓会アプリ、将来の別サービス）
------------------------------------------------------------------
CREATE TABLE clients (
  id                          TEXT PRIMARY KEY,     -- client_id
  name                        TEXT NOT NULL,
  secret_hash                 TEXT,                 -- client_secret_basic 用。private_key_jwt なら NULL
  token_endpoint_auth_method  TEXT NOT NULL
                              CHECK (token_endpoint_auth_method IN ('private_key_jwt','client_secret_basic','none')),
  jwks_json                   TEXT,                 -- private_key_jwt / 署名付きリクエスト検証用の公開鍵
  redirect_uris_json          TEXT NOT NULL,        -- 完全一致のみ
  post_logout_redirect_uris_json TEXT,
  backchannel_logout_uri      TEXT,
  allowed_scopes              TEXT NOT NULL DEFAULT 'openid email profile',
  sector_identifier           TEXT NOT NULL,        -- pairwise sub の単位
  first_party                 INTEGER NOT NULL DEFAULT 0,  -- 1 なら同意画面を省略
  signup_policy               TEXT NOT NULL DEFAULT 'signed_request'
                              CHECK (signup_policy IN ('none','signed_request','open')),
  created_at                  INTEGER NOT NULL,
  disabled_at                 INTEGER
);

-- pairwise subject: サービスごとに別の sub を出し、サービス間で人を突き合わせられないようにする
CREATE TABLE subjects (
  sector_identifier  TEXT NOT NULL,
  account_id         TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sub                TEXT NOT NULL UNIQUE,
  created_at         INTEGER NOT NULL,
  PRIMARY KEY (sector_identifier, account_id)
);

CREATE TABLE consents (
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  client_id   TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  scope       TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  revoked_at  INTEGER,
  PRIMARY KEY (account_id, client_id)
);

------------------------------------------------------------------
-- OIDC フロー（認可コード + PKCE のみ）
------------------------------------------------------------------
CREATE TABLE authorization_codes (
  code_hash       TEXT PRIMARY KEY,
  client_id       TEXT NOT NULL REFERENCES clients(id),
  account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  session_sid     TEXT NOT NULL,
  redirect_uri    TEXT NOT NULL,
  scope           TEXT NOT NULL,
  nonce           TEXT,
  code_challenge  TEXT NOT NULL,             -- S256 のみ
  claims_json     TEXT,                      -- 署名付きリクエストから引き継ぐ値（例: 招待 ID）
  expires_at      INTEGER NOT NULL,          -- 60 秒
  used_at         INTEGER
);

CREATE TABLE refresh_tokens (
  token_hash     TEXT PRIMARY KEY,
  family_id      TEXT NOT NULL,              -- ローテーション系列。再利用検知で系列ごと失効
  client_id      TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  account_id     TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  scope          TEXT NOT NULL,
  created_at     INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL,
  used_at        INTEGER,
  revoked_at     INTEGER
);
CREATE INDEX refresh_tokens_family ON refresh_tokens(family_id);
CREATE INDEX refresh_tokens_account ON refresh_tokens(account_id, client_id);

-- 署名付きリクエスト（JAR）の jti 再利用防止
CREATE TABLE request_object_jtis (
  client_id   TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  jti         TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  PRIMARY KEY (client_id, jti)
);

-- ID トークン署名鍵（秘密鍵はシークレットの KEK で暗号化して保存）
CREATE TABLE signing_keys (
  kid                  TEXT PRIMARY KEY,
  alg                  TEXT NOT NULL CHECK (alg IN ('ES256','EdDSA','RS256')),
  public_jwk           TEXT NOT NULL,
  private_jwk_encrypted BLOB NOT NULL,
  created_at           INTEGER NOT NULL,
  activated_at         INTEGER,
  retired_at           INTEGER               -- 公開鍵は retired 後もしばらく JWKS に残す
);

------------------------------------------------------------------
-- 監査ログ
------------------------------------------------------------------
CREATE TABLE audit_logs (
  id          TEXT PRIMARY KEY,
  account_id  TEXT REFERENCES accounts(id),
  client_id   TEXT,
  action      TEXT NOT NULL,     -- 例: login.passkey, login.fail, passkey.add, email.change
  detail_json TEXT,
  ip          TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX audit_logs_account ON audit_logs(account_id, created_at DESC);
