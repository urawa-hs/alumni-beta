# alumni-beta

埼玉県立浦和高等学校同窓会の会員サイト（試験運用中）。<https://beta.urako.jp>

- ログインは [id.urako.jp](https://id.urako.jp)（id.kbn.one
  と同じコードの別インスタンス）
- Deno + Remix
  v3。[kuboon/deno-remix-tmpl](https://github.com/kuboon/deno-remix-tmpl)
  から作成
- Cloudflare Workers（静的ページ + `/api/*` の Worker）。beta.urako.jp は
  kbn.one ゾーンの Cloudflare for SaaS カスタムホスト名で受ける
- 設計メモ:
  [docs/data-model.md](docs/data-model.md)、[docs/access-control.md](docs/access-control.md)
  （前の設計セッションのもの。名簿まわりは後日、団体・掲示板・記事は今回の要件で作り直す）

テンプレートの init 手順は [TEMPLATE.md](./TEMPLATE.md)、開発のルールは
[CLAUDE.md](./CLAUDE.md)。

ref: https://github.com/remix-run/remix
