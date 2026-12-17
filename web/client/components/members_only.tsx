/**
 * MembersOnly — 会員にだけ中身を見せる枠。島（island）の中で使う部品で、それ自体は島ではない。
 *
 * 未ログイン・未会員の人には、ログインや招待の案内を出す。
 */

import { type Handle, on, type RemixNode } from "@remix-run/component";

import { routes } from "../routes.ts";
import { sessionStore } from "../session.ts";
import { actionStyle, cardStyle, primaryStyle } from "../theme.ts";

export function MembersOnly(handle: Handle<{ children: RemixNode }>) {
  if (typeof document !== "undefined") {
    sessionStore.addEventListener("change", () => handle.update(), {
      signal: handle.signal,
    });
  }
  return () => {
    if (!sessionStore.ready) return <p>読み込み中…</p>;
    if (sessionStore.userId === null) {
      return (
        <section mix={cardStyle}>
          <p>会員向けのページです。ログインしてください。</p>
          <button
            type="button"
            mix={[
              actionStyle,
              primaryStyle,
              on("click", () => sessionStore.signIn()),
            ]}
          >
            id.urako.jp でログイン
          </button>
        </section>
      );
    }
    if (!sessionStore.member) {
      return (
        <section mix={cardStyle}>
          <p>
            会員向けのページです。会員から届いた招待 URL から登録してください。
          </p>
          <a href={routes.my.href()}>マイページへ</a>
        </section>
      );
    }
    return <>{handle.props.children}</>;
  };
}
