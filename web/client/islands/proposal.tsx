/**
 * Proposal — `/propose`。
 *
 * - `?id` なし: 記事を提案するフォームと、自分の提案の一覧
 * - `?id=…`: 一つの提案。全文、状態、意見のやりとり。提案中なら本人と委員が直せる。
 *   委員には承認（公開）・見送り・公開の取り下げも出す
 */

import { clientEntry, css, type Handle, on } from "@remix-run/component";

import { STATUS_LABEL } from "../components/article_status.ts";
import { MembersOnly } from "../components/members_only.tsx";
import { routes } from "../routes.ts";
import { sessionStore } from "../session.ts";
import {
  actionStyle,
  alertStyle,
  cardStyle,
  dangerStyle,
  metaStyle,
  primaryStyle,
} from "../theme.ts";

type Status = "proposed" | "published" | "rejected" | "withdrawn";

interface Summary {
  id: string;
  title: string;
  status: Status;
  source: "web" | "mcp";
  visibility: "public" | "members";
  createdAt: number;
  reviewNote: string | null;
}

interface Full {
  id: string;
  title: string;
  body: string;
  visibility: "public" | "members";
  status: Status;
  source: "web" | "mcp";
  proposedBy: string;
  proposerName: string;
  createdAt: number;
  reviewNote: string | null;
  publishedAt: number | null;
}

interface Comment {
  id: string;
  memberName: string;
  body: string;
  createdAt: number;
}

const date = (ms: number) => new Date(ms).toLocaleString("ja-JP");

export const Proposal = clientEntry(
  import.meta.url,
  function Proposal(handle: Handle) {
    let id = "";
    let mine: Summary[] = [];
    let full: Full | null = null;
    let comments: Comment[] = [];
    let canReview = false;
    let editing = false;
    let error: string | null = null;
    let notice: string | null = null;
    let busy = false;
    let loadedFor: string | null = null;

    const load = async () => {
      try {
        if (id) {
          const res = await sessionStore.api<
            { article: Full; comments: Comment[]; canReview: boolean }
          >(routes.api.articles.show.href({ id }));
          full = res.article;
          comments = res.comments;
          canReview = res.canReview;
        } else {
          mine = (await sessionStore.api<{ articles: Summary[] }>(
            routes.api.articles.mine.href(),
          )).articles;
        }
      } catch (e) {
        error = (e as Error).message;
      }
      handle.update();
    };

    const run = (task: () => Promise<unknown>, done?: string) => {
      busy = true;
      error = null;
      notice = null;
      handle.update();
      void (async () => {
        try {
          await task();
          notice = done ?? null;
          await load();
        } catch (e) {
          error = (e as Error).message;
        } finally {
          busy = false;
          handle.update();
        }
      })();
    };

    const post = (href: string, body?: unknown) =>
      sessionStore.api(href, {
        method: "POST",
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    if (typeof document !== "undefined") {
      id = new URLSearchParams(globalThis.location.search).get("id") ?? "";
      sessionStore.addEventListener("change", () => {
        const me = sessionStore.member?.id ?? null;
        if (me && me !== loadedFor) {
          loadedFor = me;
          void load();
        }
        handle.update();
      }, { signal: handle.signal });
      void sessionStore.load();
    }

    const submit = (
      handler: (
        data: FormData,
        form: HTMLFormElement,
        submitter: HTMLButtonElement | null,
      ) => void,
    ) =>
      on<HTMLFormElement, "submit">("submit", (event) => {
        event.preventDefault();
        const form = event.currentTarget as HTMLFormElement;
        handler(
          new FormData(form),
          form,
          (event as SubmitEvent).submitter as HTMLButtonElement | null,
        );
      });

    const click = (handler: () => void) =>
      on<HTMLButtonElement, "click">("click", handler);

    const articleFields = (initial?: Full) => (
      <>
        <p>
          <label>
            題名
            <br />
            <input
              name="title"
              required
              maxLength={100}
              size={50}
              defaultValue={initial?.title ?? ""}
            />
          </label>
        </p>
        <p>
          <label>
            本文
            <br />
            <textarea
              name="body"
              required
              rows={12}
              cols={60}
              maxLength={20000}
              defaultValue={initial?.body ?? ""}
            >
            </textarea>
          </label>
        </p>
        <p>
          公開範囲:{" "}
          <label>
            <input
              type="radio"
              name="visibility"
              value="public"
              defaultChecked={(initial?.visibility ?? "public") === "public"}
            />{" "}
            誰でも
          </label>{" "}
          <label>
            <input
              type="radio"
              name="visibility"
              value="members"
              defaultChecked={initial?.visibility === "members"}
            />{" "}
            会員だけ
          </label>
        </p>
      </>
    );

    const fieldsOf = (data: FormData) => ({
      title: data.get("title"),
      body: data.get("body"),
      visibility: data.get("visibility"),
    });

    const messages = () => (
      <>
        {error
          ? <p role="alert" data-kind="error" mix={alertStyle}>{error}</p>
          : null}
        {notice ? <p role="status" mix={alertStyle}>{notice}</p> : null}
      </>
    );

    const detail = (a: Full) => {
      const canEdit = a.status === "proposed" &&
        (a.proposedBy === sessionStore.member?.id || canReview);
      return (
        <>
          <h1>{a.title}</h1>
          <p mix={metaStyle}>
            {STATUS_LABEL[a.status]} ・{" "}
            {a.visibility === "members" ? "会員だけに公開" : "誰でも読める"}
            {" ・ "}
            {a.proposerName} さんの提案
            {a.source === "mcp" ? "（エージェントから）" : ""} ・{" "}
            {date(a.createdAt)}
          </p>
          {a.reviewNote
            ? <p mix={cardStyle}>委員会から: {a.reviewNote}</p>
            : null}
          {editing
            ? (
              <form
                mix={submit((data) =>
                  run(async () => {
                    await post(
                      routes.api.articles.edit.href({ id: a.id }),
                      fieldsOf(data),
                    );
                    editing = false;
                  }, "直しました。")
                )}
              >
                {articleFields(a)}
                <button
                  type="submit"
                  disabled={busy}
                  mix={[actionStyle, primaryStyle]}
                >
                  保存
                </button>
              </form>
            )
            : <div mix={bodyStyle}>{a.body}</div>}

          <p>
            {canEdit && !editing
              ? (
                <button
                  type="button"
                  mix={[
                    actionStyle,
                    click(() => {
                      editing = true;
                      handle.update();
                    }),
                  ]}
                >
                  直す
                </button>
              )
              : null}
          </p>

          {canReview && a.status === "proposed"
            ? (
              <section mix={cardStyle}>
                <h2>委員会の判断</h2>
                <form
                  mix={submit((data, _form, submitter) => {
                    const decision = submitter?.value;
                    run(
                      () =>
                        post(routes.api.committee.review.href({ id: a.id }), {
                          decision,
                          note: data.get("note"),
                        }),
                      decision === "publish"
                        ? "公開しました。"
                        : "見送りました。",
                    );
                  })}
                >
                  <label>
                    提案した人へのひとこと（任意）
                    <br />
                    <textarea name="note" rows={2} cols={60} maxLength={2000}>
                    </textarea>
                  </label>
                  <br />
                  <button
                    type="submit"
                    name="decision"
                    value="publish"
                    disabled={busy}
                    mix={[actionStyle, primaryStyle]}
                  >
                    承認して公開する
                  </button>{" "}
                  <button
                    type="submit"
                    name="decision"
                    value="reject"
                    disabled={busy}
                    mix={[actionStyle, dangerStyle]}
                  >
                    見送る
                  </button>
                </form>
              </section>
            )
            : null}

          {canReview && a.status === "published"
            ? (
              <p>
                <a href={`${routes.article.href()}?id=${a.id}`}>公開ページ</a>
                {" "}
                <button
                  type="button"
                  disabled={busy}
                  mix={[
                    actionStyle,
                    dangerStyle,
                    click(() =>
                      run(
                        () =>
                          post(
                            routes.api.committee.withdraw.href({ id: a.id }),
                          ),
                        "公開を取り下げました。",
                      )
                    ),
                  ]}
                >
                  公開を取り下げる
                </button>
              </p>
            )
            : null}

          {messages()}

          <section>
            <h2>意見</h2>
            {comments.length === 0
              ? <p mix={metaStyle}>まだありません。</p>
              : (
                <ul>
                  {comments.map((c) => (
                    <li key={c.id}>
                      <span mix={metaStyle}>
                        {c.memberName} ・ {date(c.createdAt)}
                      </span>
                      <div mix={bodyStyle}>{c.body}</div>
                    </li>
                  ))}
                </ul>
              )}
            <form
              mix={submit((data, form) =>
                run(async () => {
                  await post(routes.api.articles.comment.href({ id: a.id }), {
                    body: data.get("body"),
                  });
                  form.reset();
                })
              )}
            >
              <textarea
                name="body"
                rows={3}
                cols={60}
                required
                maxLength={4000}
                aria-label="意見"
              >
              </textarea>
              <br />
              <button type="submit" disabled={busy} mix={actionStyle}>
                意見を書く
              </button>
            </form>
          </section>
          <p>
            <a href={routes.propose.href()}>自分の提案の一覧へ</a>
            {canReview
              ? (
                <>
                  {" ・ "}
                  <a href={routes.committee.href()}>委員会のページへ</a>
                </>
              )
              : null}
          </p>
        </>
      );
    };

    return () => (
      <MembersOnly>
        {id
          ? (full ? detail(full) : error ? messages() : <p>読み込み中…</p>)
          : (
            <>
              <h1>記事を提案する</h1>
              <p>
                提案した記事は、ホームページ委員会が吟味して、承認されるとトップページの「お知らせ」に載ります。
                手元の AI エージェント（remote MCP）からも提案できます。
              </p>
              <form
                mix={submit((data, form) =>
                  run(async () => {
                    const { id: created } = await post(
                      routes.api.articles.propose.href(),
                      fieldsOf(data),
                    ) as { id: string };
                    form.reset();
                    globalThis.location.href =
                      `${routes.propose.href()}?id=${created}`;
                  })
                )}
              >
                {articleFields()}
                <button
                  type="submit"
                  disabled={busy}
                  mix={[actionStyle, primaryStyle]}
                >
                  提案する
                </button>
              </form>
              {messages()}
              <h2>自分の提案</h2>
              {mine.length === 0
                ? <p mix={metaStyle}>まだありません。</p>
                : (
                  <ul>
                    {mine.map((m) => (
                      <li key={m.id}>
                        <a href={`${routes.propose.href()}?id=${m.id}`}>
                          {m.title}
                        </a>{" "}
                        <span mix={metaStyle}>
                          {STATUS_LABEL[m.status]} ・ {date(m.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
            </>
          )}
      </MembersOnly>
    );
  },
);

const bodyStyle = css({ whiteSpace: "pre-wrap", lineHeight: 1.8 });
