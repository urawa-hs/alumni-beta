/**
 * InviteCard — `/invite?t=…&from=…` のカード。
 *
 * 招待 URL を開いた人に「○○さんからの招待」を見せ、id.urako.jp でログインしてもらい、
 * 戻ってきたら招待を受けて会員にする。
 *
 * 誰からの招待かは、URL の `from` ではなくサーバーが招待の記録から返す名前で表示する
 * （URL は書き換えられるので）。`from` はサーバーに問い合わせる前の仮の表示にだけ使う。
 */

import { clientEntry, type Handle, on } from "@remix-run/component";

import { routes } from "../routes.ts";
import { connectSession, sessionStore } from "../session.ts";
import { actionStyle, alertStyle, cardStyle, primaryStyle } from "../theme.ts";

interface Lookup {
  inviteeName: string;
  inviterName: string;
  status: "pending" | "used" | "expired" | "revoked";
  expiresAt: number;
}

export const InviteCard = clientEntry(
  import.meta.url,
  function InviteCard(handle: Handle) {
    let token = "";
    let fromHint = "";
    let lookup: Lookup | null = null;
    let error: string | null = null;
    let accepted = false;
    let busy = false;
    let triedAccept = false;

    const accept = async () => {
      busy = true;
      error = null;
      handle.update();
      try {
        await sessionStore.api(routes.api.invitations.accept.href(), {
          method: "POST",
          body: JSON.stringify({ token }),
        });
        accepted = true;
        await sessionStore.refreshAccount();
      } catch (e) {
        error = (e as Error).message;
      } finally {
        busy = false;
        handle.update();
      }
    };

    // IdP から戻ってきてログイン済み・未会員なら、そのまま招待を受ける。招待の確認と
    // ログイン状態のどちらが先に揃っても試せるよう、両方から呼ぶ。
    const maybeAccept = () => {
      if (
        !triedAccept && sessionStore.userId && sessionStore.linked &&
        !sessionStore.member && lookup?.status === "pending"
      ) {
        triedAccept = true;
        void accept();
      }
    };

    // URL を読むのは、最初の描画（サーバーと同じ「招待」の見出し）が済んでから。
    handle.queueTask(() => {
      const params = new URLSearchParams(globalThis.location.search);
      token = params.get("t") ?? "";
      fromHint = params.get("from") ?? "";
      void handle.update();

      void (async () => {
        if (!token) {
          error = "招待 URL が正しくありません。";
          handle.update();
          return;
        }
        const res = await fetch(
          `${routes.api.invitations.lookup.href()}?t=${
            encodeURIComponent(token)
          }`,
        );
        if (res.ok) {
          lookup = await res.json() as Lookup;
          maybeAccept();
        } else {
          error = ((await res.json().catch(() => ({}))) as { detail?: string })
            .detail ?? "招待を確認できませんでした。";
        }
        handle.update();
      })();
    });

    const session = connectSession(handle, maybeAccept);

    return () => {
      const view = session();
      const inviter = lookup?.inviterName ?? fromHint;
      return (
        <section mix={cardStyle}>
          {inviter ? <h2>{inviter}さんからの招待</h2> : <h2>招待</h2>}
          {lookup
            ? (
              <p>
                {lookup.inviteeName}{" "}
                さん、埼玉県立浦和高等学校同窓会の会員サイトに招待されています。
              </p>
            )
            : null}

          {accepted
            ? (
              <>
                <p>登録が完了しました。ようこそ。</p>
                <a href={routes.my.href()}>マイページへ</a>
              </>
            )
            : lookup && lookup.status !== "pending"
            ? (
              <p role="alert" mix={alertStyle} data-kind="error">
                {{
                  used: "この招待はすでに使われています。",
                  expired:
                    "この招待は期限切れです。招待した人に新しい URL をもらってください。",
                  revoked: "この招待は取り消されています。",
                }[lookup.status]}
              </p>
            )
            : view.member
            ? (
              <p>
                すでに会員です（{view.member.realName} さん）。{" "}
                <a href={routes.my.href()}>マイページへ</a>
              </p>
            )
            : lookup
            ? (
              <>
                <p>
                  登録には id.urako.jp（同窓会の会員
                  ID）でログインします。パスキーを作ると、次からは指紋や顔認証でログインできます。
                </p>
                {view.userId
                  ? (
                    <button
                      type="button"
                      disabled={busy}
                      mix={[
                        actionStyle,
                        primaryStyle,
                        on("click", () => void accept()),
                      ]}
                    >
                      この招待で登録する
                    </button>
                  )
                  : (
                    <button
                      type="button"
                      disabled={!view.ready}
                      mix={[
                        actionStyle,
                        primaryStyle,
                        on("click", () => sessionStore.signIn()),
                      ]}
                    >
                      id.urako.jp でログインして登録
                    </button>
                  )}
              </>
            )
            : null}

          {error
            ? <p role="alert" mix={alertStyle} data-kind="error">{error}</p>
            : null}
        </section>
      );
    };
  },
);
