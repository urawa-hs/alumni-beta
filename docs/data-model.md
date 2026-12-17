# 設計メモ（第3版 2026-12-08）

## 決定事項
- ログインは **パスキー / Google / マジックリンク**。Apple は見送る。
- **IdP とアプリを分ける。** IdP は OpenID Connect プロバイダとして作り、将来ほかのサービスもクライアントとして使えるようにする。
- 同窓会の中に **コミュニティ** が複数ある。卒業年はその一種で、ほかに部活別・業種別などがある。権限の詳細は [access-control.md](access-control.md)。
- コミュニティ別の非公開お知らせは、**対象コミュニティの所属者と管理者だけ**が読める。
- 名簿に **住所と電話番号は持たない**。
- 会員本人が、自分の名簿情報の一部を **編集できる**。
- 名簿の **エクスポートはしない**。CSV 出力や一括ダウンロードの機能を作らない。

## 構成

```
            ┌──────────────────────────┐
 会員 ───▶ │ IdP  (id.<domain>)        │  パスキー / Google / マジックリンク
            │  OIDC: 認可コード + PKCE  │  アカウント・セッション・署名鍵
            └──────────┬───────────────┘
                       │ ID トークン（sub, email, amr, sid）
            ┌──────────▼───────────────┐
            │ 同窓会アプリ (<domain>)    │  名簿・招待・管理者権限
            │  OIDC クライアント (RP)    │  お知らせ・通知
            └──────────────────────────┘
   将来: 別サービス B ──(別の client_id、別の sub)──▶ 同じ IdP
```

- **DB は別にする**（IdP 用とアプリ用）。アプリは IdP の DB を直接読まない。
- **IdP は「誰か」だけを知り、アプリは「その人が名簿の誰か」を知る。** 名簿、卒業年、管理者権限は IdP に一切置かない。
- **IdP のドメインは `id.urako.jp`（予定）。** パスキーは RP ID（ドメイン）に紐づく。RP ID を `urako.jp` にしておけば、IdP のホスト名を将来変えても（例: `auth.urako.jp`）パスキーは使い続けられる。その代わり、`urako.jp` のサブドメインはすべて自分で管理し、第三者に貸さないこと。

## IdP 側（`idp/db/migrations/20261207000000_init/up.sql`、15テーブル）

| 区分 | テーブル | 役割 |
|---|---|---|
| アカウント | `accounts` | メールアドレス（確認済み）を持つ「人」 |
| | `idp_admins` | IdP の管理者（クライアント登録など） |
| 認証手段 | `passkeys` | WebAuthn。1人で複数の端末を登録できる |
| | `federated_identities` | Google の `sub` との紐づけ |
| | `email_tokens` | マジックリンク、メール確認、メール変更 |
| | `webauthn_challenges` | チャレンジ（数分で失効） |
| | `sessions` | IdP のブラウザセッション（SSO）。`sid` をクライアントに渡す |
| クライアント | `clients` | redirect_uri（完全一致）、認証方式、同意を省略するか、サインアップ方針 |
| | `subjects` | **pairwise sub**：サービスごとに別の `sub` を出し、サービス間で同じ人だと突き合わせられないようにする |
| | `consents` | サードパーティのサービスへの同意 |
| フロー | `authorization_codes` | 認可コード（60秒、PKCE は S256 必須） |
| | `refresh_tokens` | ローテーションあり。使い回しを検知したら系列ごと失効 |
| | `request_object_jtis` | 署名付きリクエストの使い回し防止 |
| | `signing_keys` | ID トークンの署名鍵。ローテーションでき、秘密鍵は暗号化して保存 |
| 監査 | `audit_logs` | ログイン、ログイン失敗、認証手段の追加と削除 |

方針：
- 対応するのは認可コードフロー + PKCE だけ。implicit フローと動的クライアント登録は作らない。
- **サインアップの可否はクライアントごとに設定する**（`signup_policy`）。同窓会アプリは `signed_request` にする。アプリが署名した認可リクエストに招待 ID が入っているときだけ、新規アカウントを作れる。こうすると、招待URLなしで IdP に直接アクセスしてもアカウントは作れない。
- ID トークンに入れるクレームは `sub` `email` `email_verified` `amr` `sid` `auth_time`。アプリは `amr` を見て認証方式を判断できる。

## アプリ側（`app/db/migrations/20261207000000_init/up.sql`、16テーブル）

| 区分 | テーブル | 役割 |
|---|---|---|
| コミュニティ | `communities` | 卒業年・部活・業種など。卒業年は `cohort_year` を持ち、参加方法は名簿で自動（`roster`）に固定 |
| | `community_memberships` | 卒業年以外の所属（名簿行単位）。申請中・有効、追加経路、肩書き。卒業年への登録はトリガーで拒否 |
| | `effective_memberships`（ビュー） | 卒業年の分とそれ以外をまとめた実際の所属 |
| 名簿 | `roster_entries` / `roster_imports` | 住所・電話は削除。招待送付用の `invite_email` だけ持つ。インポート先はコミュニティ単位 |
| 会員 | `members` | `idp_sub` と名簿を1対1で結ぶ。email は IdP のクレームの写し |
| | `admin_grants` | system / global / community（コミュニティ単位で複数可） |
| | `invitations` | 招待URL。`id` を IdP への署名付きリクエストに入れる |
| IdP 連携 | `oidc_login_states` | state / nonce / PKCE の一時保存 |
| | `sessions` | アプリのセッション。`idp_sid` でログアウトを連動させる |
| お知らせ | `announcements` / `announcement_communities` | scope は global / community。対象は複数のコミュニティを指定できる |
| 通知 | `notification_prefs` / `line_links` / `line_link_tokens` / `push_subscriptions` / `notification_deliveries` | 通知先のメールは `members.email`（IdP で確認済みのもの） |
| 監査 | `audit_logs` | 名簿の閲覧、変更（本人による変更を含む）、インポート、所属の変更、権限変更 |

### 名簿の編集権限（概要。詳細は access-control.md）
| 項目 | 本人 | 卒業年の管理者（担当年） |
|---|---|---|
| 現在の姓・かな（`current_family_name*`） | ○ | ○ |
| 表示名（`members.display_name`） | ○ | × |
| 在学時の氏名・かな、組、外部キー | × | ○ |
| 状態（連絡不能・物故・連絡不要）、管理者メモ、招待用メール | × | ○ |

本人が変更したら `self_updated_at` を更新し、変更前後の値を `audit_logs` に残す。

### エクスポートをしない代わりに
- 一覧画面はページ送りで表示する。一括ダウンロードの API は作らない。
- 名簿の閲覧は `roster.view` として監査ログに残す（誰が、どのコミュニティの名簿を見たか）。

## 主なフロー

**招待からのサインアップ**
1. 会員が招待URL `https://<app>/invite/<token>` を開く。アプリは招待が有効か確認する。
2. アプリは state、nonce、PKCE を `oidc_login_states` に保存する。そのうえで、`invitation_id` と `prompt=create` を入れた署名付きの認可リクエスト（JAR、RFC 9101）を作り、IdP にリダイレクトする。
3. IdP はリクエストの署名と jti を検証する。会員はパスキーか Google でアカウントを作り、メールアドレスを確認する。すでに IdP のアカウントがある人は、そのままログインする。
4. IdP は認可コードをアプリに返す。アプリはコードをトークンと交換し、ID トークンを検証する。
5. アプリは1トランザクションで `members` を作成（`idp_sub` を保存）し、`roster_entry_id` を紐づけ、`invitations.used_at` を更新する。

**通常のログイン**：アプリから IdP へ遷移し、パスキー、Google、マジックリンクのいずれかで認証してアプリに戻る。`idp_sub` に一致する `members` がなければ、「招待URLからサインアップしてください」と表示する。

**ログアウトとアカウント停止**：IdP のログアウトや停止を、バックチャネルログアウトでアプリに通知する。アプリは `sessions.idp_sid` が一致するセッションを失効させる。

**メールアドレスの変更**：IdP 側で変更し、確認する。アプリは次のログイン時に `members.email` を更新する。

## 次の作業の候補
1. Deno + Remix v3 のモノレポ（`idp/`、`app/`）を作り、デプロイ先は Cloudflare Workers + D1 にする
2. IdP：discovery、JWKS、authorize、token、パスキーの登録とログイン、マジックリンク
3. アプリ：OIDC のクライアント部分、招待からのサインアップ、名簿の一覧と編集、インポート
4. お知らせと通知（メール → Web Push → LINE の順）
