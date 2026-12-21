/**
 * GroupView — `/group?id=…` の一つの団体: 説明、所属者、参加・退会、ニックネーム、掲示板。
 * 管理者には、団体の編集と所属者の管理も出す。
 *
 * 名前の表示は「ニックネーム（本名）」。ニックネームが無ければ本名だけ。
 */

import { clientEntry, css, type Handle, on } from "@remix-run/component";

import { MembersOnly } from "../components/members_only.tsx";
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

export const displayName = (nickname: string | null, realName: string) =>
  nickname ? `${nickname}（${realName}）` : realName;

const formatTime = (ms: number) =>
  new Date(ms).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export const GroupView = clientEntry(
  import.meta.url,
  function GroupView(handle: Handle) {
    let id = "";
    let group: Group | null = null;
    let myRole: "admin" | "member" | null = null;
    let members: GroupMember[] = [];
    let posts: Post[] = [];
    let directory: { id: string; realName: string }[] | null = null;
    let error: string | null = null;
    let busy = false;
    let editing = false;
    let loadedFor: string | null = null;

    const load = async () => {
      try {
        const res = await sessionStore.api<
          { group: Group; myRole: typeof myRole; members: GroupMember[] }
        >(routes.api.groups.show.href({ id }));
        group = res.group;
        myRole = res.myRole;
        members = res.members;
        posts = (await sessionStore.api<{ posts: Post[] }>(
          routes.api.groups.posts.href({ id }),
        )).posts;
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

    // `id` は URL から読むので、最初の描画（サーバーと同じ）が済んでから。
    let located = false;
    handle.queueTask(() => {
      id = new URLSearchParams(globalThis.location.search).get("id") ?? "";
      located = true;
    });
    const session = connectSession(handle, () => {
      const me = sessionStore.member?.id ?? null;
      if (me && me !== loadedFor && id) {
        loadedFor = me;
        void load();
      }
    });

    const formValue = (event: SubmitEvent, name: string) => {
      event.preventDefault();
      return new FormData(event.currentTarget as HTMLFormElement).get(name);
    };

    const onPost = (event: SubmitEvent) => {
      const body = formValue(event, "body");
      const form = event.currentTarget as HTMLFormElement;
      run(async () => {
        await post(routes.api.groups.createPost.href({ id }), { body });
        form.reset();
      });
    };

    const onNickname = (event: SubmitEvent) => {
      const nickname = formValue(event, "nickname");
      run(() => post(routes.api.groups.nickname.href({ id }), { nickname }));
    };

    const onAddMember = (event: SubmitEvent) => {
      const memberId = formValue(event, "memberId");
      run(() => post(routes.api.groups.addMember.href({ id }), { memberId }));
    };

    const onEdit = (event: SubmitEvent) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget as HTMLFormElement);
      run(async () => {
        await post(routes.api.groups.update.href({ id }), {
          name: data.get("name"),
          description: data.get("description"),
          joinPolicy: data.get("joinPolicy"),
        });
        editing = false;
      });
    };

    const submit = (handler: (event: SubmitEvent) => void) =>
      on<HTMLFormElement, "submit">("submit", handler);

    const click = (handler: () => void) =>
      on<HTMLButtonElement, "click">("click", handler);

    return () => {
      const me = session().member;
      const mine = members.find((m) => m.memberId === me?.id);
      return (
        <MembersOnly>
          {located && !id ? <p>団体が指定されていません。</p> : null}
          {group
            ? (
              <>
                <h1>{group.name}</h1>
                {group.description ? <p>{group.description}</p> : null}
                <p mix={metaStyle}>
                  {members.length}人
                  {group.joinPolicy === "managed"
                    ? "・管理者が会員を加える団体"
                    : "・会員なら誰でも参加できる団体"}
                </p>

                <p>
                  {myRole === null && group.joinPolicy === "open"
                    ? (
                      <button
                        type="button"
                        disabled={busy}
                        mix={[
                          actionStyle,
                          primaryStyle,
                          click(() =>
                            run(() => post(routes.api.groups.join.href({ id })))
                          ),
                        ]}
                      >
                        参加する
                      </button>
                    )
                    : null}
                  {myRole !== null
                    ? (
                      <button
                        type="button"
                        disabled={busy}
                        mix={[
                          actionStyle,
                          click(() =>
                            run(() =>
                              post(routes.api.groups.leave.href({ id }))
                            )
                          ),
                        ]}
                      >
                        退会する
                      </button>
                    )
                    : null}
                  {myRole === "admin"
                    ? (
                      <button
                        type="button"
                        mix={[
                          actionStyle,
                          click(() => {
                            editing = !editing;
                            handle.update();
                          }),
                        ]}
                      >
                        団体を編集
                      </button>
                    )
                    : null}
                </p>

                {editing
                  ? (
                    <section mix={cardStyle}>
                      <h2>団体を編集</h2>
                      <form mix={submit(onEdit)}>
                        <p>
                          <label>
                            名前{" "}
                            <input
                              name="name"
                              required
                              maxLength={60}
                              defaultValue={group.name}
                            />
                          </label>
                        </p>
                        <p>
                          <label>
                            説明
                            <br />
                            <textarea
                              name="description"
                              rows={3}
                              cols={40}
                              maxLength={1000}
                              defaultValue={group.description}
                            >
                            </textarea>
                          </label>
                        </p>
                        <p>
                          <label>
                            <input
                              type="radio"
                              name="joinPolicy"
                              value="open"
                              defaultChecked={group.joinPolicy === "open"}
                            />{" "}
                            会員なら誰でも参加できる
                          </label>
                          <br />
                          <label>
                            <input
                              type="radio"
                              name="joinPolicy"
                              value="managed"
                              defaultChecked={group.joinPolicy === "managed"}
                            />{" "}
                            管理者が会員を加える
                          </label>
                        </p>
                        <button
                          type="submit"
                          disabled={busy}
                          mix={[actionStyle, primaryStyle]}
                        >
                          保存
                        </button>
                      </form>
                    </section>
                  )
                  : null}

                {error
                  ? (
                    <p role="alert" data-kind="error" mix={alertStyle}>
                      {error}
                    </p>
                  )
                  : null}

                <section>
                  <h2>掲示板</h2>
                  {myRole
                    ? (
                      <form mix={submit(onPost)}>
                        <textarea
                          name="body"
                          rows={3}
                          cols={50}
                          required
                          maxLength={4000}
                          aria-label="投稿"
                        >
                        </textarea>
                        <br />
                        <button
                          type="submit"
                          disabled={busy}
                          mix={[actionStyle, primaryStyle]}
                        >
                          投稿する
                        </button>
                      </form>
                    )
                    : (
                      <p mix={metaStyle}>
                        書き込めるのはこの団体の所属者だけです。
                      </p>
                    )}
                  {posts.length === 0
                    ? <p mix={metaStyle}>まだ投稿がありません。</p>
                    : (
                      <ul mix={postsStyle}>
                        {posts.map((p) => (
                          <li key={p.id}>
                            <span mix={metaStyle}>
                              {displayName(p.authorNickname, p.authorRealName)}
                              {" ・ "}
                              {formatTime(p.createdAt)}
                            </span>
                            <p mix={postBodyStyle}>{p.body}</p>
                            {p.authorId === me?.id || myRole === "admin"
                              ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  mix={[
                                    actionStyle,
                                    dangerStyle,
                                    click(() =>
                                      run(() =>
                                        post(
                                          routes.api.groups.deletePost.href({
                                            id,
                                            postId: p.id,
                                          }),
                                        )
                                      )
                                    ),
                                  ]}
                                >
                                  消す
                                </button>
                              )
                              : null}
                          </li>
                        ))}
                      </ul>
                    )}
                </section>

                <section>
                  <h2>所属者</h2>
                  <ul>
                    {members.map((m) => (
                      <li key={m.memberId}>
                        {displayName(m.nickname, m.realName)}
                        {m.role === "admin" ? "（管理者）" : ""}
                        {myRole === "admin" && m.memberId !== me?.id
                          ? (
                            <>
                              {" "}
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
                                {m.role === "admin"
                                  ? "管理者を外す"
                                  : "管理者にする"}
                              </button>{" "}
                              <button
                                type="button"
                                disabled={busy}
                                mix={[
                                  actionStyle,
                                  dangerStyle,
                                  click(() =>
                                    run(() =>
                                      post(
                                        routes.api.groups.removeMember.href({
                                          id,
                                          memberId: m.memberId,
                                        }),
                                      )
                                    )
                                  ),
                                ]}
                              >
                                外す
                              </button>
                            </>
                          )
                          : null}
                      </li>
                    ))}
                  </ul>

                  {mine
                    ? (
                      <form mix={submit(onNickname)}>
                        <label>
                          この団体でのニックネーム{" "}
                          <input
                            name="nickname"
                            maxLength={30}
                            defaultValue={mine.nickname ?? ""}
                            placeholder={mine.realName}
                          />
                        </label>{" "}
                        <button
                          type="submit"
                          disabled={busy}
                          mix={actionStyle}
                        >
                          保存
                        </button>
                        <span mix={metaStyle}>
                          空にすると本名で表示されます。
                        </span>
                      </form>
                    )
                    : null}

                  {myRole === "admin" && directory
                    ? (
                      <form mix={submit(onAddMember)}>
                        <label>
                          会員を加える{" "}
                          <select name="memberId" required>
                            <option value="">選んでください</option>
                            {directory
                              .filter((d) =>
                                !members.some((m) => m.memberId === d.id)
                              )
                              .map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.realName}
                                </option>
                              ))}
                          </select>
                        </label>{" "}
                        <button
                          type="submit"
                          disabled={busy}
                          mix={actionStyle}
                        >
                          加える
                        </button>
                      </form>
                    )
                    : null}
                </section>
              </>
            )
            : id && !error
            ? <p>読み込み中…</p>
            : null}
          {!group && error
            ? <p role="alert" data-kind="error" mix={alertStyle}>{error}</p>
            : null}
          <p>
            <a href={routes.groups.href()}>団体の一覧へ</a>
          </p>
        </MembersOnly>
      );
    };
  },
);

const postsStyle = css({
  listStyle: "none",
  padding: 0,
  "& > li": {
    paddingBlock: "0.75rem",
    borderBottom: "1px solid var(--border)",
  },
});

const postBodyStyle = css({ whiteSpace: "pre-wrap", margin: "0.3rem 0" });
