/**
 * Committee — `/committee`。ホームページ委員会のページ。
 *
 * - 委員会がまだ決まっていなければ、最初の会員にだけ「委員会にする団体」を選ぶフォームを出す
 * - 委員には、吟味中・公開中・見送り・取り下げの記事の一覧（各提案は `/propose?id=` で吟味する）
 * - 委員には、トップページのフォームから届いたお問い合わせも見せる（未対応・対応済み）
 * - 委員でなければ、どの団体が委員会かだけを見せる
 */

import { clientEntry, css, type Handle, on } from "@remix-run/component";

import { MembersOnly } from "../components/members_only.tsx";
import { routes } from "../routes.ts";
import { connectSession, sessionStore } from "../session.ts";
import {
  actionStyle,
  alertStyle,
  cardStyle,
  metaStyle,
  primaryStyle,
} from "../theme.ts";
import { STATUS_LABEL } from "../components/article_status.ts";

type Status = keyof typeof STATUS_LABEL;

interface CommitteeStatus {
  group: { id: string; name: string } | null;
  isCommittee: boolean;
  canDesignate: boolean;
}

interface ContactMessage {
  id: string;
  name: string;
  email: string;
  body: string;
  createdAt: number;
  handledAt: number | null;
  handledByName: string | null;
}

interface Summary {
  id: string;
  title: string;
  excerpt: string;
  status: Status;
  source: "web" | "mcp";
  visibility: "public" | "members";
  proposerName: string;
  createdAt: number;
}

export const Committee = clientEntry(
  import.meta.url,
  function Committee(handle: Handle) {
    let status: CommitteeStatus | null = null;
    let tab: Status = "proposed";
    let articles: Summary[] = [];
    let groups: { id: string; name: string }[] = [];
    let error: string | null = null;
    let busy = false;
    let loadedFor: string | null = null;
    let contactsHandled = false;
    let contacts: ContactMessage[] = [];

    const loadContacts = async () => {
      contacts = (await sessionStore.api<{ messages: ContactMessage[] }>(
        `${routes.api.committee.contacts.href()}${
          contactsHandled ? "?handled=1" : ""
        }`,
      )).messages;
      handle.update();
    };

    const markDone = (id: string) => {
      error = null;
      void sessionStore.api(
        routes.api.committee.contactDone.href({ id }),
        { method: "POST" },
      ).then(loadContacts).catch((e) => {
        error = (e as Error).message;
        handle.update();
      });
    };

    const loadList = async () => {
      articles = (await sessionStore.api<{ articles: Summary[] }>(
        `${routes.api.committee.list.href()}?status=${tab}`,
      )).articles;
      handle.update();
    };

    const load = async () => {
      try {
        status = await sessionStore.api<CommitteeStatus>(
          routes.api.committee.status.href(),
        );
        if (status.isCommittee) await Promise.all([loadList(), loadContacts()]);
        if (status.canDesignate) {
          groups = (await sessionStore.api<{ groups: typeof groups }>(
            routes.api.groups.list.href(),
          )).groups;
        }
      } catch (e) {
        error = (e as Error).message;
      }
      handle.update();
    };

    connectSession(handle, () => {
      const me = sessionStore.member?.id ?? null;
      if (me && me !== loadedFor) {
        loadedFor = me;
        void load();
      }
    });

    const onDesignate = (event: SubmitEvent) => {
      event.preventDefault();
      const groupId = new FormData(event.currentTarget as HTMLFormElement).get(
        "groupId",
      );
      busy = true;
      error = null;
      handle.update();
      void sessionStore.api(routes.api.committee.designate.href(), {
        method: "POST",
        body: JSON.stringify({ groupId }),
      }).then(load).catch((e) => {
        error = (e as Error).message;
      }).finally(() => {
        busy = false;
        handle.update();
      });
    };

    return () => (
      <MembersOnly>
        <h1>ホームページ委員会</h1>
        {status === null ? <p>読み込み中…</p> : status.group === null
          ? (
            status.canDesignate
              ? (
                <section mix={cardStyle}>
                  <p>
                    委員会はまだ決まっていません。委員会にする団体を選んでください（あとから変えられません）。先に「団体」で「ホームページ委員会」を作っておくと選べます。選んだ団体は「管理者が会員を加える」団体になり、その所属者が委員になります。
                  </p>
                  <form
                    mix={on<HTMLFormElement, "submit">("submit", onDesignate)}
                  >
                    <select name="groupId" required>
                      <option value="">団体を選ぶ</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>{g.name}</option>
                      ))}
                    </select>{" "}
                    <button
                      type="submit"
                      disabled={busy}
                      mix={[actionStyle, primaryStyle]}
                    >
                      委員会にする
                    </button>
                  </form>
                </section>
              )
              : <p>委員会はまだ決まっていません。</p>
          )
          : (
            <>
              <p>
                委員は団体「
                <a href={`${routes.group.href()}?id=${status.group.id}`}>
                  {status.group.name}
                </a>
                」の所属者です。委員の出入りは、その団体の管理者が行います。
              </p>
              {status.isCommittee
                ? (
                  <>
                    <p>
                      {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={tab === s ? "true" : "false"}
                          mix={[
                            actionStyle,
                            tab === s ? primaryStyle : null,
                            on<HTMLButtonElement, "click">("click", () => {
                              tab = s;
                              void loadList();
                            }),
                          ]}
                        >
                          {STATUS_LABEL[s]}
                        </button>
                      ))}
                    </p>
                    {articles.length === 0
                      ? <p mix={metaStyle}>ありません。</p>
                      : (
                        <ul>
                          {articles.map((a) => (
                            <li key={a.id}>
                              <a href={`${routes.propose.href()}?id=${a.id}`}>
                                {a.title}
                              </a>{" "}
                              <span mix={metaStyle}>
                                {a.proposerName} さん
                                {a.source === "mcp"
                                  ? "（エージェントから）"
                                  : ""}
                                {" ・ "}
                                {a.visibility === "members"
                                  ? "会員だけ"
                                  : "誰でも"}
                                {" ・ "}
                                {new Date(a.createdAt).toLocaleString("ja-JP")}
                              </span>
                              <div mix={metaStyle}>{a.excerpt}</div>
                            </li>
                          ))}
                        </ul>
                      )}
                    <h2>お問い合わせ</h2>
                    <p mix={metaStyle}>
                      トップページのフォームから届いたものです。返事は書かれたメールアドレスへメールで送り、済んだら「対応済み」にしてください。
                    </p>
                    <p>
                      {[false, true].map((handled) => (
                        <button
                          key={String(handled)}
                          type="button"
                          aria-pressed={contactsHandled === handled
                            ? "true"
                            : "false"}
                          mix={[
                            actionStyle,
                            contactsHandled === handled ? primaryStyle : null,
                            on<HTMLButtonElement, "click">("click", () => {
                              contactsHandled = handled;
                              void loadContacts();
                            }),
                          ]}
                        >
                          {handled ? "対応済み" : "未対応"}
                        </button>
                      ))}
                    </p>
                    {contacts.length === 0
                      ? <p mix={metaStyle}>ありません。</p>
                      : contacts.map((c) => (
                        <article key={c.id} mix={cardStyle}>
                          <p mix={metaStyle}>
                            {c.name} さん（
                            <a href={`mailto:${c.email}`}>{c.email}
                            </a>）{" ・ "}
                            {new Date(c.createdAt).toLocaleString("ja-JP")}
                            {c.handledAt
                              ? ` ・ ${c.handledByName ?? ""} さんが対応済み`
                              : ""}
                          </p>
                          <p mix={preStyle}>{c.body}</p>
                          {c.handledAt ? null : (
                            <button
                              type="button"
                              mix={[
                                actionStyle,
                                on<HTMLButtonElement, "click">(
                                  "click",
                                  () => markDone(c.id),
                                ),
                              ]}
                            >
                              対応済みにする
                            </button>
                          )}
                        </article>
                      ))}
                  </>
                )
                : <p>委員だけが提案を吟味できます。</p>}
            </>
          )}
        {error
          ? <p role="alert" data-kind="error" mix={alertStyle}>{error}</p>
          : null}
      </MembersOnly>
    );
  },
);

const preStyle = css({ whiteSpace: "pre-wrap", overflowWrap: "anywhere" });
