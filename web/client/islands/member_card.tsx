/**
 * MemberCard — `/my` の会員カード。
 *
 * - 未ログイン: ログインを促す
 * - ログイン済みで会員でない: 招待 URL から登録するよう案内する。会員が一人もいなければ、
 *   氏名を入れて最初の会員になれる
 * - 会員: 自分の氏名と、招待の作成・一覧・取り消し
 *
 * 招待は相手の氏名を入れて作る。できた URL には招待した人（自分）の名前が入り、開いた人には
 * 「○○さんからの招待」と出る。
 */

import { clientEntry, type Handle, on } from "@remix-run/component";

import { routes } from "../routes.ts";
import { sessionStore } from "../session.ts";
import {
  actionStyle,
  alertStyle,
  cardStyle,
  metaStyle,
  primaryStyle,
} from "../theme.ts";

interface InvitationView {
  id: string;
  inviteeName: string;
  status: "pending" | "used" | "expired" | "revoked";
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
}

const STATUS_LABEL: Record<InvitationView["status"], string> = {
  pending: "未使用",
  used: "登録済み",
  expired: "期限切れ",
  revoked: "取り消し",
};

const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString("ja-JP", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

export const MemberCard = clientEntry(
  import.meta.url,
  function MemberCard(handle: Handle) {
    let invitations: InvitationView[] = [];
    let created: { inviteeName: string; url: string } | null = null;
    let message: { kind: "error" | "info"; text: string } | null = null;
    let busy = false;
    let listedFor: string | null = null;

    const loadInvitations = async () => {
      try {
        const res = await sessionStore.api<{ invitations: InvitationView[] }>(
          routes.api.invitations.list.href(),
        );
        invitations = res.invitations;
      } catch (error) {
        message = { kind: "error", text: (error as Error).message };
      }
      handle.update();
    };

    if (typeof document !== "undefined") {
      sessionStore.addEventListener("change", () => {
        const id = sessionStore.member?.id ?? null;
        if (id && id !== listedFor) {
          listedFor = id;
          void loadInvitations();
        }
        handle.update();
      }, { signal: handle.signal });
      void sessionStore.load();
    }

    const run = async (task: () => Promise<void>) => {
      busy = true;
      message = null;
      handle.update();
      try {
        await task();
      } catch (error) {
        message = { kind: "error", text: (error as Error).message };
      } finally {
        busy = false;
        handle.update();
      }
    };

    const onInvite = (event: SubmitEvent) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const name = String(new FormData(form).get("name") ?? "");
      void run(async () => {
        const res = await sessionStore.api<{
          invitation: { inviteeName: string; url: string };
        }>(routes.api.invitations.create.href(), {
          method: "POST",
          body: JSON.stringify({ name }),
        });
        created = res.invitation;
        form.reset();
        await loadInvitations();
      });
    };

    const onBootstrap = (event: SubmitEvent) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const realName = String(new FormData(form).get("realName") ?? "");
      void run(async () => {
        await sessionStore.api(routes.api.account.bootstrap.href(), {
          method: "POST",
          body: JSON.stringify({ realName }),
        });
        await sessionStore.refreshAccount();
      });
    };

    const onCopy = () => {
      if (!created) return;
      void navigator.clipboard.writeText(created.url).then(() => {
        message = { kind: "info", text: "URL をコピーしました。" };
        handle.update();
      });
    };

    const onRevoke = (id: string) =>
      void run(async () => {
        await sessionStore.api(
          routes.api.invitations.revoke.href({ id }),
          { method: "POST" },
        );
        await loadInvitations();
      });

    const alert = () =>
      message
        ? (
          <p role="alert" data-kind={message.kind} mix={alertStyle}>
            {message.text}
          </p>
        )
        : null;

    return () => {
      if (!sessionStore.ready) {
        return (
          <section mix={cardStyle}>
            <p>読み込み中…</p>
          </section>
        );
      }
      if (sessionStore.userId === null) {
        return (
          <section mix={cardStyle}>
            <h2>会員</h2>
            <p>ログインすると、会員の機能が使えます。</p>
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
      const member = sessionStore.member;
      if (!member) {
        return (
          <section mix={cardStyle}>
            <h2>会員</h2>
            {sessionStore.canBootstrap
              ? (
                <>
                  <p>
                    まだ会員が一人もいません。最初の会員として登録できます（会員が一人でもいると、以後は招待
                    URL からの登録になります）。
                  </p>
                  <form
                    mix={on<HTMLFormElement, "submit">("submit", onBootstrap)}
                  >
                    <label>
                      氏名 <input name="realName" required maxLength={60} />
                    </label>{" "}
                    <button
                      type="submit"
                      disabled={busy}
                      mix={[actionStyle, primaryStyle]}
                    >
                      最初の会員として登録
                    </button>
                  </form>
                </>
              )
              : (
                <p>
                  ログインしていますが、まだ会員ではありません。会員から届いた招待
                  URL を開いて登録してください。
                </p>
              )}
            {alert()}
          </section>
        );
      }
      return (
        <section mix={cardStyle}>
          <h2>会員</h2>
          <p>
            {member.realName} さん
            <span mix={metaStyle}>
              {formatDate(member.createdAt)} に登録
            </span>
          </p>

          <p>
            <a href={routes.propose.href()}>記事を提案する</a>
            {" ・ "}
            <a href={routes.committee.href()}>ホームページ委員会</a>
            {" ・ "}
            <a href={routes.groups.href()}>団体</a>
          </p>

          <h3>招待する</h3>
          <p>
            招待する人の氏名を入れると、その人専用の招待 URL ができます。URL
            を開いた人には「{member.realName}さんからの招待」と表示されます。
          </p>
          <form mix={on<HTMLFormElement, "submit">("submit", onInvite)}>
            <label>
              氏名 <input name="name" required maxLength={60} />
            </label>{" "}
            <button
              type="submit"
              disabled={busy}
              mix={[actionStyle, primaryStyle]}
            >
              招待 URL を作る
            </button>
          </form>
          {created
            ? (
              <div>
                <p>
                  {created.inviteeName} さんへの招待 URL（30 日間有効）:
                </p>
                <p>
                  <input
                    readOnly
                    value={created.url}
                    size={50}
                    aria-label="招待 URL"
                  />{" "}
                  <button
                    type="button"
                    mix={[actionStyle, on("click", onCopy)]}
                  >
                    コピー
                  </button>
                </p>
                <p mix={metaStyle}>
                  この URL は今だけ表示されます。メールや LINE
                  で本人に送ってください。
                </p>
              </div>
            )
            : null}
          {alert()}

          <h3>出した招待</h3>
          {invitations.length === 0
            ? <p mix={metaStyle}>まだありません。</p>
            : (
              <ul>
                {invitations.map((inv) => (
                  <li key={inv.id}>
                    {inv.inviteeName} さん — {STATUS_LABEL[inv.status]}
                    <span mix={metaStyle}>
                      {formatDate(inv.createdAt)} 作成
                    </span>
                    {inv.status === "pending"
                      ? (
                        <button
                          type="button"
                          disabled={busy}
                          mix={[
                            actionStyle,
                            on("click", () => onRevoke(inv.id)),
                          ]}
                        >
                          取り消す
                        </button>
                      )
                      : null}
                  </li>
                ))}
              </ul>
            )}
        </section>
      );
    };
  },
);
