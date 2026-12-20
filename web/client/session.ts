/**
 * Shared DPoP session store for the browser.
 *
 * The navbar (NavAuth) and the /my cards (SignOutButton, PushCard, DemoCard) all need the
 * same session: this browser's DPoP key plus a `/session` probe against the
 * IdP. The islands are code-split out of one graph (`server/assets.ts`), so
 * this module is emitted once into a chunk they share and there is exactly one
 * instance. The DPoP init + `/session` probe run once
 * ({@link DpopSessionStore.load} is idempotent), and a typed `change` event
 * keeps every subscriber in sync — signing out in one card immediately updates
 * the navbar.
 *
 * Subscribe with `sessionStore.addEventListener("change", cb, { signal })`
 * using a clientEntry's `handle.signal` so the listener is removed on unmount.
 */

import { init } from "@kuboon/dpop";
import { type Handle, TypedEventTarget } from "@remix-run/component";

import { IDP_ORIGIN } from "./idp.ts";
import { routes } from "./routes.ts";

/** このアプリの会員。`/api/account/*` が返す形。 */
export interface MemberInfo {
  id: string;
  realName: string;
  invitedBy: string | null;
  createdAt: number;
}

interface AccountState {
  userId: string | null;
  member: MemberInfo | null;
  canBootstrap: boolean;
}

export type FetchDpop = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

type SessionEventMap = { change: Event };

class DpopSessionStore extends TypedEventTarget<SessionEventMap> {
  /** DPoP-bound fetch, available once {@link load} resolves (null if init failed). */
  fetchDpop: FetchDpop | null = null;
  /** This browser's DPoP key thumbprint — needed to start the sign-in flow. */
  thumbprint = "";
  /** IdP user id, or `null` when signed out / not yet loaded. */
  userId: string | null = null;
  /** True once the initial probe has resolved (success or failure). */
  ready = false;
  /**
   * このアプリの会員情報。IdP にログインしていても会員とは限らない（招待を受けて初めて会員）。
   * サーバーが無い（静的配信だけの）環境や未ログインでは `null`。
   */
  member: MemberInfo | null = null;
  /** 会員が一人もおらず、自分が最初の会員になれる。 */
  canBootstrap = false;
  /** このアプリのサーバーにログインを伝えられたか（`/api/account/session` が通ったか）。 */
  linked = false;

  #loading?: Promise<void>;

  /**
   * Generate/reuse the DPoP key and probe the IdP `/session` — once. Concurrent
   * and later callers share the single in-flight/resolved probe, so N
   * components trigger one `/session` request. Always resolves (even if DPoP
   * init fails) so subscribers leave the loading state.
   */
  load(): Promise<void> {
    return (this.#loading ??= (async () => {
      try {
        const { fetchDpop, thumbprint } = await init();
        this.fetchDpop = fetchDpop;
        this.thumbprint = thumbprint;
        try {
          const response = await fetchDpop(`${IDP_ORIGIN}/session`);
          if (response.ok) {
            const session = (await response.json()) as {
              userId: string | null;
              jws?: string;
            };
            this.userId = session.userId ?? null;
            if (this.userId && session.jws) await this.#link(session.jws);
          }
        } catch {
          // Signed out: the cross-origin probe can 401 or reject.
          this.userId = null;
        }
      } catch {
        // DPoP init failed (e.g. no IndexedDB) — stay signed-out but ready.
      } finally {
        this.ready = true;
        this.#emitChange();
      }
    })());
  }

  /**
   * IdP の署名付き JWT をこのアプリのサーバーに渡し、同じ DPoP 鍵のセッションにユーザー ID を
   * 記録してもらう。会員情報も一緒に返る。
   */
  async #link(jws: string): Promise<void> {
    if (!this.fetchDpop) return;
    try {
      const response = await this.fetchDpop(
        new URL(routes.api.account.session.href(), globalThis.location.origin)
          .href,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jws }),
        },
      );
      if (!response.ok) return;
      this.#applyAccount(await response.json() as AccountState);
      this.linked = true;
    } catch {
      // サーバーの無い環境（静的配信）では何もしない。
    }
  }

  #applyAccount(state: AccountState): void {
    this.member = state.member;
    this.canBootstrap = state.canBootstrap;
  }

  /** 会員になった直後など、サーバーの会員情報を読み直す。 */
  async refreshAccount(): Promise<void> {
    if (!this.fetchDpop) return;
    const response = await this.fetchDpop(
      new URL(routes.api.account.me.href(), globalThis.location.origin).href,
    );
    if (response.ok) {
      this.#applyAccount(await response.json() as AccountState);
      this.#emitChange();
    }
  }

  /** このアプリの API を DPoP 付きで呼ぶ。エラーは problem の `detail` を投げる。 */
  async api<T>(href: string, init?: RequestInit): Promise<T> {
    await this.load();
    if (!this.fetchDpop) {
      throw new Error("このブラウザではログインできません。");
    }
    const response = await this.fetchDpop(
      new URL(href, globalThis.location.origin).href,
      init?.body
        ? {
          ...init,
          headers: { "content-type": "application/json", ...init.headers },
        }
        : init,
    );
    if (!response.ok) {
      let detail = `エラー (${response.status})`;
      try {
        detail = ((await response.json()) as { detail?: string }).detail ??
          detail;
      } catch { /* not JSON */ }
      throw new Error(detail);
    }
    return response.status === 204 ? undefined as T : await response.json();
  }

  /** IdP のログイン画面へ。戻り先はこのページ（`returnTo` で変えられる）。 */
  signIn(returnTo: string = globalThis.location.href): void {
    const params = new URLSearchParams({
      dpop_jkt: this.thumbprint,
      redirect_uri: returnTo,
    });
    globalThis.location.href = `${IDP_ORIGIN}/authorize?${params.toString()}`;
  }

  /** Sign out at the IdP, then notify every subscriber. */
  async signOut(): Promise<void> {
    if (!this.fetchDpop) return;
    await this.fetchDpop(`${IDP_ORIGIN}/session/logout`, { method: "POST" });
    this.userId = null;
    this.member = null;
    this.linked = false;
    this.#emitChange();
  }

  #emitChange(): void {
    this.dispatchEvent(new Event("change"));
  }
}

export const sessionStore: DpopSessionStore = new DpopSessionStore();

/** 島から読むログイン状態。 */
export interface SessionView {
  readonly ready: boolean;
  readonly userId: string | null;
  readonly member: MemberInfo | null;
  readonly canBootstrap: boolean;
  readonly linked: boolean;
}

/** サーバーが HTML を描くときの状態。ブラウザでも、島の最初の描画はこれで描く。 */
const SERVER_VIEW: SessionView = {
  ready: false,
  userId: null,
  member: null,
  canBootstrap: false,
  linked: false,
};

/**
 * 島をログイン状態につなぐ。
 *
 * 返す関数は、島の最初の描画（hydration）が済むまでは {@link SERVER_VIEW} を返し、済んだら
 * `sessionStore` を返す。描画の中ではこの関数で状態を読むこと。
 *
 * `sessionStore` を描画で直接読んではいけない理由: ストアはページをまたいで生きているので、
 * サイト内の移動（クライアント側のナビゲーション）で次のページの島が hydrate する時点では、
 * もうログイン済みになっている。そのまま描くとサーバーの HTML（読み込み中）と食い違い、
 * Hydration mismatch になる。
 *
 * 購読と `load()` は `handle.queueTask()` の中、つまり最初の描画がコミットされた後に行う
 * （サーバーでは走らない）。`onChange` はつないだ直後に一度、その後は変化のたびに呼ぶ。
 * ストアがすでに読み込み済みでも、一度は呼ばれる。
 *
 * @param handle 島（またはその中の部品）のハンドル
 * @param onChange ログイン状態が変わったときにすること。再描画はこちらでする
 * @returns 描画中に読むログイン状態
 */
export function connectSession(
  // deno-lint-ignore no-explicit-any
  handle: Handle<any, any>,
  onChange?: () => void,
): () => SessionView {
  let connected = false;
  handle.queueTask(() => {
    connected = true;
    const changed = () => {
      onChange?.();
      void handle.update();
    };
    sessionStore.addEventListener("change", changed, { signal: handle.signal });
    changed();
    void sessionStore.load();
  });
  return () => connected ? sessionStore : SERVER_VIEW;
}
