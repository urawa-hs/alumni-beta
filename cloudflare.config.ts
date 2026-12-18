/**
 * Cloudflare deployment config, read by the `cf` CLI (`deno task cf deploy`).
 *
 * Cloudflare serves the static build (`web/dist`) as Workers static assets and runs only the
 * server-only routes in the Worker (`web/server/worker.ts`, bundled to `web/worker-dist/worker.js`
 * by `deno task build:worker`). `deno task build:cf` makes both.
 */

import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig((ctx) => ({
  // Not a secret: it is only an identifier, and the API token is what authorizes.
  accountId: "ac92f36f0a2d84353b137574157f7480",
  worker: {
    name: "alumni-beta",
    compatibilityDate: "2026-10-01",
    // id.urako.jp も同じ kbn.one ゾーンのカスタムホスト名なので、既定ではこの Worker からの
    // fetch がゾーンのオリジン側へ回り、IdP の Worker に届かずタイムアウトする（JWKS が取れず
    // ログインも MCP も通らない）。公開インターネット経由で送らせて、外からと同じ経路にする。
    compatibilityFlags: ["global_fetch_strictly_public"],
    entrypoint: "./web/worker-dist/worker.js",
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "none",
      // Only these reach the Worker; every other path is a static file.
      runWorkerFirst: [
        "/api/*",
        "/mcp",
        "/.well-known/jwks.json",
        "/.well-known/oauth-protected-resource",
        "/.well-known/oauth-protected-resource/*",
      ],
    },
    // beta.urako.jp は外部 DNS のまま、kbn.one ゾーンの Cloudflare for SaaS カスタムホスト名
    // として受け、そのゾーン上のルートでこの Worker に届ける（id.urako.jp と同じ方式）。
    // Preview はルートを持てないので本番だけ。
    triggers: ctx.isPreview
      ? []
      : [triggers.fetch({ pattern: "beta.urako.jp/*", zone: "kbn.one" })],
    env: {
      IDP_ORIGIN: bindings.text("https://id.urako.jp"),
      // 会員・招待・DPoP セッションの保存先（web/server/lib/db/mod.ts）。名前で書いているので、
      // 最初のデプロイで作られ、テーブルは最初のリクエストで作られる。
      DB: bindings.d1({ name: "alumni-beta" }),
      // [feature:server-send] Required, so a deploy without it fails rather than signing with a per-isolate key. The
      // `cloudflare` workflow generates it on the first deploy (`web/server/cf_secrets.ts`), and
      // the `rp-signing-key` workflow rotates it.
      RP_SIGNING_KEY_JWK: bindings.secret(),
    },
  },
}));
