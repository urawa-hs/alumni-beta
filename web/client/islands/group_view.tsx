/**
 * GroupView — `/group?id=…` の一つの団体。画面全体を使うアプリ風の画面で、下（横長の窓では横）
 * のタブバー（`@remix-kbn/apple-ui` の `TabView`）で三つを切り替える。タブは URL の `#hash`。
 *
 * - **タイムライン**（`#timeline`、既定）: 所属者の掲示板。X（Twitter）のように、上の投稿欄から
 *   短く書き、新しい順に流れる。30 秒ごとに読み直す。画像の添付は無い
 * - **お知らせ**（`#news`）: 団体の外向けのお知らせ。管理者が出し、`public` のものはトップページの
 *   「お知らせ」にも載る
 * - **設定**（`#settings`）: 団体の説明、参加・退会、ニックネーム、所属者。管理者には団体の編集と
 *   所属者の管理も
 *
 * 管理者も、ふだんは所属者と同じ「一般」の画面を見る。右上の切り替えで「管理」にしたときだけ
 * 管理の操作を出す（`lib/admin_view.ts`。見た目だけで、権限はサーバーが本当の役割で確かめる）。
 *
 * 名前の表示は「ニックネーム（本名）」。ニックネームが無ければ本名だけ。
 */

import { clientEntry, css, type Handle, on } from "@remix-run/component";
import { type Tab, TabView } from "@remix-kbn/apple-ui/tabview";

import { MembersOnly } from "../components/members_only.tsx";
import {
  adminViewPreferred,
  isAdminView,
  setAdminViewPreferred,
} from "../lib/admin_view.ts";
import { routes } from "../routes.ts";
import { connectSession, sessionStore } from "../session.ts";
import {
  actionStyle,
  alertStyle,
  cardStyle,
  dangerStyle,
  metaStyle,
  primaryStyle,
} from "../theme.ts";
import { color, contentWidth, radius } from "../tokens.ts";

interface Group {
  id: string;
  name: string;
  description: string;
  joinPolicy: "open" | "managed";
}

interface GroupMember {
  memberId: string;
  realName: string;
  nickname: string | null;
  role: "admin" | "member";
}

interface Post {
  id: string;
  authorId: string;
  authorRealName: string;
  authorNickname: string | null;
  body: string;
  createdAt: number;
}

interface Announcement {
  id: string;
  title: string;
  body: string;
  visibility: "public" | "members";
  authorName: string;
  createdAt: number;
}

type TabKey = "timeline" | "news" | "settings";

const POST_MAX = 4000;
const REFRESH_MS = 30_000;

export const displayName = (nickname: string | null, realName: string) =>
  nickname ? `${nickname}（${realName}）` : realName;

const absoluteTime = (ms: number) =>
  new Date(ms).toLocaleString("ja-JP", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** タイムラインの時刻: 「たった今」「5分」「3時間」、それより前は日付。 */
const relativeTime = (ms: number, now: number) => {
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 1) return "たった今";
  if (minutes < 60) return `${minutes}分`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}時間`;
  const date = new Date(ms);
  return date.getFullYear() === new Date(now).getFullYear()
    ? `${date.getMonth() + 1}月${date.getDate()}日`
    : date.toLocaleDateString("ja-JP");
};

/** アイコン代わりの丸: 名前の一文字目と、ID から決まる色。 */
const avatarHue = (id: string) =>
  [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);

function Avatar(handle: Handle<{ id: string; name: string }>) {
  return () => (
    <span
      aria-hidden="true"
      mix={avatarStyle}
      style={{ background: `hsl(${avatarHue(handle.props.id)} 45% 45%)` }}
    >
      {[...handle.props.name.trim()][0] ?? "？"}
    </span>
  );
}

const icon = (path: string) => (
  <svg
    viewBox="0 0 24 24"
    width="24"
    height="24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d={path} />
  </svg>
);

const TABS: Record<TabKey, Tab> = {
  timeline: {
    label: "タイムライン",
    href: "#timeline",
    icon: icon("M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z"),
  },
  news: {
    label: "お知らせ",
    href: "#news",
    icon: icon(
      "M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1zM16 8a5 5 0 0 1 0 8",
    ),
  },
  settings: {
    label: "設定",
    href: "#settings",
    icon: icon(
      "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
    ),
  },
};

const tabOf = (hash: string): TabKey =>
  hash === "#news" ? "news" : hash === "#settings" ? "settings" : "timeline";

export const GroupView = clientEntry(
  import.meta.url,
  function GroupView(handle: Handle) {
    let id = "";
    let group: Group | null = null;
    let myRole: "admin" | "member" | null = null;
    let members: GroupMember[] = [];
    let posts: Post[] = [];
    let announcements: Announcement[] = [];
    let directory: { id: string; realName: string }[] | null = null;
    let error: string | null = null;
    let busy = false;
    let loadedFor: string | null = null;
    let tab: TabKey = "timeline";
    let adminPreferred = false;
    let draftLength = 0;
    let now = Date.now();

    const loadPosts = async () => {
      posts = (await sessionStore.api<{ posts: Post[] }>(
        routes.api.groups.posts.href({ id }),
      )).posts;
      now = Date.now();
    };

    const load = async () => {
      try {
        const res = await sessionStore.api<
          { group: Group; myRole: typeof myRole; members: GroupMember[] }
        >(routes.api.groups.show.href({ id }));
        group = res.group;
        myRole = res.myRole;
        members = res.members;
        await loadPosts();
        announcements = (await sessionStore.api<
          { announcements: Announcement[] }
        >(routes.api.groups.announcements.href({ id }))).announcements;
        if (myRole === "admin" && directory === null) {
          directory = (await sessionStore.api<
            { members: { id: string; realName: string }[] }
          >(routes.api.members.list.href())).members;
        }
      } catch (e) {
        error = (e as Error).message;
      }
      handle.update();
    };

    const run = (task: () => Promise<unknown>) => {
      busy = true;
      error = null;
      handle.update();
      void (async () => {
        try {
          await task();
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

    // `id`・タブ・表示の好みは URL と localStorage から読むので、最初の描画（サーバーと同じ）の後で。
    let located = false;
    handle.queueTask(() => {
      id = new URLSearchParams(globalThis.location.search).get("id") ?? "";
      tab = tabOf(globalThis.location.hash);
      adminPreferred = adminViewPreferred();
      located = true;
      addEventListener("hashchange", () => {
        tab = tabOf(globalThis.location.hash);
        handle.update();
      }, { signal: handle.signal });
      const timer = setInterval(() => {
        if (document.visibilityState !== "visible" || !group || busy) return;
        void loadPosts().then(() => handle.update()).catch(() => {});
      }, REFRESH_MS);
      handle.signal.addEventListener("abort", () => clearInterval(timer));
      handle.update();
    });
    const session = connectSession(handle, () => {
      const me = sessionStore.member?.id ?? null;
      if (me && me !== loadedFor && id) {
        loadedFor = me;
        void load();
      }
    });

    const submit = (handler: (form: HTMLFormElement, data: FormData) => void) =>
      on<HTMLFormElement, "submit">("submit", (event) => {
        event.preventDefault();
        const form = event.currentTarget as HTMLFormElement;
        handler(form, new FormData(form));
      });

    const click = (handler: () => void) =>
      on<HTMLButtonElement, "click">("click", handler);

    const onPost = submit((form, data) => {
      run(async () => {
        await post(routes.api.groups.createPost.href({ id }), {
          body: data.get("body"),
        });
        form.reset();
        draftLength = 0;
      });
    });

    const onAnnounce = submit((form, data) => {
      run(async () => {
        await post(routes.api.groups.createAnnouncement.href({ id }), {
          title: data.get("title"),
          body: data.get("body"),
          visibility: data.get("visibility"),
        });
        form.reset();
      });
    });

    const onNickname = submit((_form, data) => {
      run(() =>
        post(routes.api.groups.nickname.href({ id }), {
          nickname: data.get("nickname"),
        })
      );
    });

    const onAddMember = submit((_form, data) => {
      run(() =>
        post(routes.api.groups.addMember.href({ id }), {
          memberId: data.get("memberId"),
        })
      );
    });

    const onEdit = submit((_form, data) => {
      run(() =>
        post(routes.api.groups.update.href({ id }), {
          name: data.get("name"),
          description: data.get("description"),
          joinPolicy: data.get("joinPolicy"),
        })
      );
    });

    const joinButton = () =>
      group?.joinPolicy === "open"
        ? (
          <button
            type="button"
            disabled={busy}
            mix={[
              actionStyle,
              primaryStyle,
              click(() => run(() => post(routes.api.groups.join.href({ id })))),
            ]}
          >
            参加する
          </button>
        )
        : null;

    // --- タイムライン -------------------------------------------------------------

    const timeline = (meId: string | undefined, admin: boolean) => {
      const mine = members.find((m) => m.memberId === meId);
      return (
        <>
          {myRole
            ? (
              <form mix={[composerStyle, onPost]}>
                <Avatar
                  id={meId ?? ""}
                  name={mine?.nickname ?? mine?.realName ?? ""}
                />
                <div>
                  <textarea
                    name="body"
                    rows={3}
                    required
                    maxLength={POST_MAX}
                    placeholder="みんなに伝えたいことは？"
                    aria-label="投稿"
                    mix={[
                      on<HTMLTextAreaElement, "input">("input", (event) => {
                        draftLength =
                          (event.currentTarget as HTMLTextAreaElement).value
                            .length;
                        handle.update();
                      }),
                      on<HTMLTextAreaElement, "keydown">("keydown", (event) => {
                        // ⌘/Ctrl + Enter で送る
                        if (
                          event.key === "Enter" &&
                          (event.metaKey || event.ctrlKey)
                        ) {
                          event.preventDefault();
                          (event.currentTarget as HTMLTextAreaElement).form
                            ?.requestSubmit();
                        }
                      }),
                    ]}
                  >
                  </textarea>
                  <p mix={composerFootStyle}>
                    <span
                      mix={metaStyle}
                      data-over={draftLength > POST_MAX - 200 ? "" : undefined}
                    >
                      {draftLength > 0 ? `${draftLength} / ${POST_MAX}` : ""}
                    </span>
                    <button
                      type="submit"
                      disabled={busy || draftLength === 0}
                      mix={[actionStyle, primaryStyle, pillStyle]}
                    >
                      投稿する
                    </button>
                  </p>
                </div>
              </form>
            )
            : (
              <section mix={[cardStyle, bannerStyle]}>
                <p>
                  {group?.joinPolicy === "open"
                    ? "この団体に参加すると、タイムラインに書き込めます。"
                    : "タイムラインに書き込めるのは、管理者が加えた所属者だけです。"}
                </p>
                {joinButton()}
              </section>
            )}

          {posts.length === 0
            ? <p mix={[metaStyle, emptyStyle]}>まだ投稿がありません。</p>
            : (
              <ol mix={feedStyle}>
                {posts.map((p) => (
                  <li key={p.id}>
                    <article mix={postStyle}>
                      <Avatar
                        id={p.authorId}
                        name={p.authorNickname ?? p.authorRealName}
                      />
                      <div>
                        <header mix={postHeadStyle}>
                          <strong>
                            {p.authorNickname ?? p.authorRealName}
                          </strong>
                          {p.authorNickname
                            ? <span mix={metaStyle}>{p.authorRealName}</span>
                            : null}
                          <span mix={metaStyle} aria-hidden="true">・</span>
                          <time
                            mix={metaStyle}
                            dateTime={new Date(p.createdAt).toISOString()}
                            title={absoluteTime(p.createdAt)}
                          >
                            {relativeTime(p.createdAt, now)}
                          </time>
                        </header>
                        <p mix={postBodyStyle}>{p.body}</p>
                        {p.authorId === meId || admin
                          ? (
                            <button
                              type="button"
                              disabled={busy}
                              mix={[
                                textButtonStyle,
                                click(() => {
                                  if (!confirm("この投稿を消しますか？")) {
                                    return;
                                  }
                                  run(() =>
                                    post(
                                      routes.api.groups.deletePost.href({
                                        id,
                                        postId: p.id,
                                      }),
                                    )
                                  );
                                }),
                              ]}
                            >
                              消す
                            </button>
                          )
                          : null}
                      </div>
                    </article>
                  </li>
                ))}
              </ol>
            )}
        </>
      );
    };

    // --- お知らせ -----------------------------------------------------------------

    const news = (admin: boolean) => (
      <>
        <p mix={metaStyle}>
          団体の外向けのお知らせです。「誰でも」のものはトップページの「お知らせ」にも載ります。
        </p>
        {admin
          ? (
            <form mix={[cardStyle, stackStyle, onAnnounce]}>
              <h2>お知らせを出す</h2>
              <label>
                題名
                <input name="title" required maxLength={100} />
              </label>
              <label>
                本文
                <textarea name="body" rows={6} required maxLength={20000}>
                </textarea>
              </label>
              <fieldset mix={fieldsetStyle}>
                <legend>読める人</legend>
                <label>
                  <input
                    type="radio"
                    name="visibility"
                    value="public"
                    defaultChecked
                  />{" "}
                  誰でも（トップページにも載る）
                </label>
                <label>
                  <input type="radio" name="visibility" value="members" />{" "}
                  会員だけ
                </label>
              </fieldset>
              <p>
                <button
                  type="submit"
                  disabled={busy}
                  mix={[actionStyle, primaryStyle]}
                >
                  お知らせを出す
                </button>
              </p>
            </form>
          )
          : myRole === "admin"
          ? (
            <p mix={metaStyle}>
              お知らせを出すには、右上で「管理」に切り替えてください。
            </p>
          )
          : null}
        {announcements.length === 0
          ? <p mix={[metaStyle, emptyStyle]}>まだお知らせはありません。</p>
          : announcements.map((a) => (
            <article key={a.id} mix={[cardStyle, announcementStyle]}>
              <h3>
                <a href={`${routes.article.href()}?id=${a.id}`}>{a.title}</a>
              </h3>
              <p mix={metaStyle}>
                {new Date(a.createdAt).toLocaleDateString("ja-JP")}
                {" ・ "}
                {a.visibility === "members" ? "会員だけ" : "誰でも"}
                {" ・ "}
                {a.authorName} さん
              </p>
              <p mix={postBodyStyle}>{a.body}</p>
              {admin
                ? (
                  <button
                    type="button"
                    disabled={busy}
                    mix={[
                      actionStyle,
                      dangerStyle,
                      click(() => {
                        if (!confirm("このお知らせを消しますか？")) return;
                        run(() =>
                          post(
                            routes.api.groups.deleteAnnouncement.href({
                              id,
                              announcementId: a.id,
                            }),
                          )
                        );
                      }),
                    ]}
                  >
                    消す
                  </button>
                )
                : null}
            </article>
          ))}
      </>
    );

    // --- 設定 ---------------------------------------------------------------------

    const settings = (meId: string | undefined, admin: boolean) => {
      const mine = members.find((m) => m.memberId === meId);
      const g = group!;
      return (
        <>
          <section mix={sectionStyle}>
            <h2>この団体について</h2>
            {g.description
              ? <p mix={postBodyStyle}>{g.description}</p>
              : <p mix={metaStyle}>説明はまだありません。</p>}
            <p mix={metaStyle}>
              {members.length}人
              {g.joinPolicy === "managed"
                ? "・管理者が会員を加える団体"
                : "・会員なら誰でも参加できる団体"}
            </p>
            <p>
              {myRole === null ? joinButton() : (
                <button
                  type="button"
                  disabled={busy}
                  mix={[
                    actionStyle,
                    click(() => {
                      if (!confirm(`「${g.name}」を退会しますか？`)) return;
                      run(() => post(routes.api.groups.leave.href({ id })));
                    }),
                  ]}
                >
                  退会する
                </button>
              )}
            </p>
          </section>

          {mine
            ? (
              <section mix={sectionStyle}>
                <h2>この団体でのニックネーム</h2>
                <form mix={[inlineFormStyle, onNickname]}>
                  <input
                    name="nickname"
                    maxLength={30}
                    defaultValue={mine.nickname ?? ""}
                    placeholder={mine.realName}
                    aria-label="ニックネーム"
                  />
                  <button type="submit" disabled={busy} mix={actionStyle}>
                    保存
                  </button>
                </form>
                <p mix={metaStyle}>
                  空にすると本名で表示されます。ニックネームを決めても、本名は括弧で添えて表示されます。
                </p>
              </section>
            )
            : null}

          {admin
            ? (
              <section mix={[cardStyle, stackStyle]}>
                <h2>団体を編集</h2>
                <form mix={[stackStyle, onEdit]}>
                  <label>
                    名前
                    <input
                      name="name"
                      required
                      maxLength={60}
                      defaultValue={g.name}
                    />
                  </label>
                  <label>
                    説明
                    <textarea
                      name="description"
                      rows={3}
                      maxLength={1000}
                      defaultValue={g.description}
                    >
                    </textarea>
                  </label>
                  <fieldset mix={fieldsetStyle}>
                    <legend>参加のしかた</legend>
                    <label>
                      <input
                        type="radio"
                        name="joinPolicy"
                        value="open"
                        defaultChecked={g.joinPolicy === "open"}
                      />{" "}
                      会員なら誰でも参加できる
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="joinPolicy"
                        value="managed"
                        defaultChecked={g.joinPolicy === "managed"}
                      />{" "}
                      管理者が会員を加える
                    </label>
                  </fieldset>
                  <p>
                    <button
                      type="submit"
                      disabled={busy}
                      mix={[actionStyle, primaryStyle]}
                    >
                      保存
                    </button>
                  </p>
                </form>
              </section>
            )
            : null}

          <section mix={sectionStyle}>
            <h2>所属者</h2>
            <p mix={metaStyle}>
              管理者は、団体の編集、所属者の追加・削除・役割の変更、お知らせを出すこと、どの投稿でも消すことができます。
            </p>
            <ul mix={memberListStyle}>
              {members.map((m) => (
                <li key={m.memberId}>
                  <Avatar id={m.memberId} name={m.nickname ?? m.realName} />
                  <span mix={memberNameStyle}>
                    {displayName(m.nickname, m.realName)}
                    {m.role === "admin"
                      ? <span mix={roleBadgeStyle}>管理者</span>
                      : null}
                  </span>
                  {admin && m.memberId !== meId
                    ? (
                      <span>
                        <button
                          type="button"
                          disabled={busy}
                          mix={[
                            actionStyle,
                            click(() =>
                              run(() =>
                                post(
                                  routes.api.groups.setRole.href({
                                    id,
                                    memberId: m.memberId,
                                  }),
                                  {
                                    role: m.role === "admin"
                                      ? "member"
                                      : "admin",
                                  },
                                )
                              )
                            ),
                          ]}
                        >
                          {m.role === "admin" ? "管理者を外す" : "管理者にする"}
                        </button>{" "}
                        <button
                          type="button"
                          disabled={busy}
                          mix={[
                            actionStyle,
                            dangerStyle,
                            click(() => {
                              if (
                                !confirm(
                                  `${
                                    displayName(m.nickname, m.realName)
                                  } さんを外しますか？`,
                                )
                              ) return;
                              run(() =>
                                post(
                                  routes.api.groups.removeMember.href({
                                    id,
                                    memberId: m.memberId,
                                  }),
                                )
                              );
                            }),
                          ]}
                        >
                          外す
                        </button>
                      </span>
                    )
                    : null}
                </li>
              ))}
            </ul>

            {admin && directory
              ? (
                <form mix={[inlineFormStyle, onAddMember]}>
                  <select name="memberId" required aria-label="加える会員">
                    <option value="">会員を選んでください</option>
                    {directory
                      .filter((d) => !members.some((m) => m.memberId === d.id))
                      .map((d) => (
                        <option key={d.id} value={d.id}>{d.realName}</option>
                      ))}
                  </select>
                  <button type="submit" disabled={busy} mix={actionStyle}>
                    加える
                  </button>
                </form>
              )
              : null}
          </section>
        </>
      );
    };

    return () => {
      const meId = session().member?.id;
      const admin = isAdminView(myRole === "admin", adminPreferred);
      return (
        <div mix={appStyle} data-admin-view={admin ? "" : undefined}>
          <TabView
            tabs={[TABS.timeline, TABS.news, TABS.settings]}
            selected={TABS[tab].href}
            label="団体のメニュー"
          >
            <div mix={columnStyle}>
              <header mix={topBarStyle}>
                <a href={routes.groups.href()} mix={backStyle}>‹ 団体</a>
                <h1 mix={titleStyle}>{group?.name ?? "団体"}</h1>
                {myRole === "admin"
                  ? (
                    <button
                      type="button"
                      aria-pressed={admin ? "true" : "false"}
                      mix={[
                        viewToggleStyle,
                        click(() => {
                          adminPreferred = !adminPreferred;
                          setAdminViewPreferred(adminPreferred);
                          handle.update();
                        }),
                      ]}
                    >
                      {admin ? "管理表示中・一般に戻す" : "管理に切り替え"}
                    </button>
                  )
                  : null}
              </header>
              <MembersOnly>
                {located && !id ? <p>団体が指定されていません。</p> : null}
                {error
                  ? (
                    <p role="alert" data-kind="error" mix={alertStyle}>
                      {error}
                    </p>
                  )
                  : null}
                {group
                  ? tab === "timeline"
                    ? timeline(meId, admin)
                    : tab === "news"
                    ? news(admin)
                    : settings(meId, admin)
                  : id && !error
                  ? <p>読み込み中…</p>
                  : null}
              </MembersOnly>
            </div>
          </TabView>
        </div>
      );
    };
  },
);

const appStyle = css({
  height: "100dvh",
  borderTop: "3px solid transparent",
  boxSizing: "border-box",
  "&[data-admin-view]": { borderTopColor: "#d97706" },
});

const columnStyle = css({
  maxWidth: contentWidth,
  marginInline: "auto",
  paddingInline: "1rem",
  paddingBottom: "1rem",
  "& h2": { fontSize: "1.05rem", marginBlock: "0 0.6rem" },
});

const topBarStyle = css({
  position: "sticky",
  top: 0,
  zIndex: 1,
  display: "flex",
  alignItems: "center",
  gap: "0.75rem",
  paddingBlock: "0.75rem",
  paddingTop: "max(0.75rem, env(safe-area-inset-top))",
  marginBottom: "0.5rem",
  background: color.bg,
  borderBottom: `1px solid ${color.border}`,
});

const backStyle = css({ textDecoration: "none", whiteSpace: "nowrap" });

const titleStyle = css({
  flex: 1,
  minWidth: 0,
  margin: 0,
  fontSize: "1.15rem",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

const viewToggleStyle = css({
  font: "inherit",
  fontSize: "0.8rem",
  cursor: "pointer",
  padding: "0.25rem 0.7rem",
  borderRadius: "999px",
  border: `1px solid ${color.border}`,
  background: "transparent",
  color: color.muted,
  whiteSpace: "nowrap",
  '&[aria-pressed="true"]': {
    borderColor: "#d97706",
    background: "#d97706",
    color: "#fff",
  },
});

const avatarStyle = css({
  flex: "none",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "2.5rem",
  height: "2.5rem",
  borderRadius: "50%",
  color: "#fff",
  fontWeight: 700,
});

const composerStyle = css({
  display: "grid",
  gridTemplateColumns: "auto 1fr",
  gap: "0.75rem",
  paddingBlock: "0.75rem",
  borderBottom: `1px solid ${color.border}`,
  "& textarea": {
    width: "100%",
    boxSizing: "border-box",
    font: "inherit",
    fontSize: "1.05rem",
    border: "none",
    resize: "vertical",
    background: "transparent",
    color: color.fg,
    paddingBlock: "0.5rem",
    "&:focus": { outline: "none" },
  },
});

const composerFootStyle = css({
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: "0.75rem",
  margin: 0,
  paddingTop: "0.5rem",
  borderTop: `1px solid ${color.border}`,
  "& [data-over]": { color: "#d97706" },
});

const pillStyle = css({ borderRadius: "999px", paddingInline: "1.1rem" });

const bannerStyle = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.75rem",
  "& p": { margin: 0 },
});

const feedStyle = css({ listStyle: "none", padding: 0, margin: 0 });

const postStyle = css({
  display: "grid",
  gridTemplateColumns: "auto 1fr",
  gap: "0.75rem",
  paddingBlock: "0.85rem",
  borderBottom: `1px solid ${color.border}`,
});

const postHeadStyle = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "baseline",
  gap: "0.35rem",
  "& span, & time": { margin: 0 },
});

const postBodyStyle = css({
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  margin: "0.25rem 0",
  lineHeight: 1.7,
});

const textButtonStyle = css({
  font: "inherit",
  fontSize: "0.8rem",
  padding: 0,
  border: "none",
  background: "none",
  color: color.muted,
  cursor: "pointer",
  "&:hover:not(:disabled)": { color: "#dc2626" },
});

const emptyStyle = css({ textAlign: "center", paddingBlock: "2rem" });

const stackStyle = css({
  display: "grid",
  gap: "0.75rem",
  "& label": { display: "grid", gap: "0.3rem" },
  "& input:not([type=radio]), & textarea": {
    font: "inherit",
    padding: "0.5rem 0.6rem",
    border: `1px solid ${color.border}`,
    borderRadius: radius.md,
    background: color.bg,
    color: color.fg,
  },
  "& p, & h2": { margin: 0 },
});

const fieldsetStyle = css({
  border: "none",
  padding: 0,
  margin: 0,
  display: "grid",
  gap: "0.3rem",
  "& label": { display: "block" },
});

const announcementStyle = css({
  marginBlock: "0.75rem",
  "& h3": { margin: "0 0 0.25rem", fontSize: "1.05rem" },
});

const sectionStyle = css({
  paddingBlock: "1rem",
  borderBottom: `1px solid ${color.border}`,
});

const inlineFormStyle = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "0.5rem",
  alignItems: "center",
  marginBlock: "0.5rem",
  "& input, & select": {
    font: "inherit",
    padding: "0.4rem 0.6rem",
    border: `1px solid ${color.border}`,
    borderRadius: radius.md,
    background: color.bg,
    color: color.fg,
  },
});

const memberListStyle = css({
  listStyle: "none",
  padding: 0,
  margin: 0,
  "& > li": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.6rem",
    paddingBlock: "0.5rem",
  },
});

const memberNameStyle = css({ flex: 1, minWidth: "10rem" });

const roleBadgeStyle = css({
  marginInlineStart: "0.5rem",
  fontSize: "0.75rem",
  padding: "0.05rem 0.5rem",
  borderRadius: "999px",
  border: `1px solid ${color.accent}`,
  color: color.accent,
});
