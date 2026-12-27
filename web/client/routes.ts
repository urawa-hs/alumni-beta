/**
 * Every URL the app answers, in one place.
 *
 * `server/router.tsx` maps these to the controllers that answer them, and everything that links
 * reads `routes.my.href()` rather than rebuilding `${base}/my` at each call site.
 *
 * The map is built with the deploy prefix as its base, so hrefs are correct under a GitHub Pages
 * repo sub-path or a PR preview URL without anyone prepending anything. On Cloudflare `base` is
 * empty.
 *
 * Two kinds of route live here and they are deployed differently:
 *
 * - **Pages** (`home`, `hydration`, `my`) are rendered to static HTML by the GitHub Pages build as
 *   well as served from the static build by Cloudflare.
 * - **Server routes** (`jwks` and everything under `api`) only exist on the live server. Nothing
 *   links to them, so the static build's crawl never reaches them, and they are not in
 *   `entryPoints`. The client may still name them (`routes.api.notify.href()`), which is why the
 *   shapes are stated here — a static deploy simply has no server to answer them.
 */

import { get, post, route } from "@remix-run/fetch-router/routes";

import { base } from "./base.ts";

export const routes = route(base, {
  home: get("/"),
  // 同窓会紹介。本文は content/about.ts
  about: route("about", {
    message: get("/message"),
    overview: get("/overview"),
    member: get("/member"),
    branch: get("/branch"),
    history: get("/history"),
  }),
  // [feature:hydration-demo]
  hydration: get("/hydration"),
  // [feature:signin] (the push card on this page is [feature:push])
  my: get("/my"),
  // 招待 URL を開いた人のページ（?t=トークン&from=招待した人）
  invite: get("/invite"),
  // 団体の一覧と、一つの団体（?id=）。静的に書き出すので id はクエリで渡す。
  groups: get("/groups"),
  group: get("/group"),
  // お知らせ（記事）: 一覧、一つ（?id=）、提案、ホームページ委員会
  news: get("/news"),
  article: get("/article"),
  propose: get("/propose"),
  committee: get("/committee"),
  // [feature:fullscreen]
  fullscreen: get("/fullscreen"),
  // [feature:showcase]
  showcase: get("/showcase"),
  // [feature:spa]
  spa: route("spa", {
    /** One view of the SPA demo; the build generates each as its own static file. */
    show: get("/:id"),
  }),
  // [feature:blog]
  blog: route("blog", {
    index: get("/"),
    /** One article. Articles are Markdown files; `server/blog/` answers this by reading the slug's file. */
    show: get("/:slug"),
  }),
  // [feature:server-send] RP public JWKS — lets the IdP verify our `private_key_jwt` assertions.
  jwks: get("/.well-known/jwks.json"),
  // Remote MCP（server/controllers/mcp.ts）と、その保護リソースのメタデータ（RFC 9728）
  mcp: post("/mcp"),
  oauthResource: get("/.well-known/oauth-protected-resource"),
  oauthResourceMcp: get("/.well-known/oauth-protected-resource/mcp"),
  api: route("api", {
    // ログインと会員（server/controllers/api/members.ts）
    account: route("account", {
      /** IdP の署名付き JWT を渡して、このアプリのセッションにユーザー ID を記録する */
      session: post("/session"),
      me: get("/me"),
      /** 会員が一人もいないときだけ、自分を最初の会員にする */
      bootstrap: post("/bootstrap"),
    }),
    members: route("members", { list: get("/") }),
    // 公開中の public 記事（ログイン不要）
    news: route("news", { list: get("/"), show: get("/:id") }),
    // 会員向けの記事 API
    articles: route("articles", {
      published: get("/published"),
      publishedOne: get("/published/:id"),
      propose: post("/"),
      mine: get("/mine"),
      show: get("/:id"),
      edit: post("/:id/edit"),
      comment: post("/:id/comments"),
    }),
    // トップページの「お問い合わせ」フォーム（ログイン不要）
    contact: route("contact", { create: post("/") }),
    // ホームページ委員会
    committee: route("committee", {
      status: get("/"),
      designate: post("/designate"),
      list: get("/articles"),
      review: post("/articles/:id/review"),
      withdraw: post("/articles/:id/withdraw"),
      /** お問い合わせ（?handled=1 で対応済み） */
      contacts: get("/contacts"),
      contactDone: post("/contacts/:id/done"),
    }),
    groups: route("groups", {
      list: get("/"),
      create: post("/"),
      show: get("/:id"),
      update: post("/:id/update"),
      join: post("/:id/join"),
      leave: post("/:id/leave"),
      addMember: post("/:id/members"),
      removeMember: post("/:id/members/:memberId/remove"),
      setRole: post("/:id/members/:memberId/role"),
      nickname: post("/:id/nickname"),
      posts: get("/:id/posts"),
      createPost: post("/:id/posts"),
      deletePost: post("/:id/posts/:postId/delete"),
      /** 団体の外向けのお知らせ（書く・消すは管理者） */
      announcements: get("/:id/announcements"),
      createAnnouncement: post("/:id/announcements"),
      deleteAnnouncement: post("/:id/announcements/:announcementId/delete"),
    }),
    invitations: route("invitations", {
      list: get("/"),
      create: post("/"),
      /** 招待 URL を開いた人向け（ログイン不要） */
      lookup: get("/lookup"),
      accept: post("/accept"),
      revoke: post("/:id/revoke"),
    }),
    // [feature:server-send] Server-initiated push fan-out (delegates to the IdP). Not DPoP-protected.
    notify: post("/notify"),
    // [feature:turso] Turso (libSQL) + @remix-run/data-table sample.
    turso: get("/turso"),
    // [feature:protected-api] DPoP-protected JSON endpoints; `server/router.tsx` puts the DPoP middleware on this group.
    protected: route("protected", {
      get: get("/"),
      post: post("/"),
    }),
  }),
});
