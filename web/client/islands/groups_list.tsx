/**
 * GroupsList — `/groups` の団体一覧と、団体を作るフォーム。会員だけが見られる。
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
import { MembersOnly } from "../components/members_only.tsx";

interface GroupSummary {
  id: string;
  name: string;
  description: string;
  joinPolicy: "open" | "managed";
  memberCount: number;
  myRole: "admin" | "member" | null;
}

export const GroupsList = clientEntry(
  import.meta.url,
  function GroupsList(handle: Handle) {
    let groups: GroupSummary[] | null = null;
    let error: string | null = null;
    let busy = false;
    let loadedFor: string | null = null;

    const load = async () => {
      try {
        groups = (await sessionStore.api<{ groups: GroupSummary[] }>(
          routes.api.groups.list.href(),
        )).groups;
      } catch (e) {
        error = (e as Error).message;
      }
      handle.update();
    };

    if (typeof document !== "undefined") {
      sessionStore.addEventListener("change", () => {
        const id = sessionStore.member?.id ?? null;
        if (id && id !== loadedFor) {
          loadedFor = id;
          void load();
        }
        handle.update();
      }, { signal: handle.signal });
      void sessionStore.load();
    }

    const onCreate = (event: SubmitEvent) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const data = new FormData(form);
      busy = true;
      error = null;
      handle.update();
      void (async () => {
        try {
          const { group } = await sessionStore.api<{ group: { id: string } }>(
            routes.api.groups.create.href(),
            {
              method: "POST",
              body: JSON.stringify({
                name: data.get("name"),
                description: data.get("description"),
                joinPolicy: data.get("joinPolicy"),
              }),
            },
          );
          globalThis.location.href = `${routes.group.href()}?id=${group.id}`;
        } catch (e) {
          error = (e as Error).message;
          busy = false;
          handle.update();
        }
      })();
    };

    return () => (
      <MembersOnly>
        <section>
          {groups === null
            ? <p>読み込み中…</p>
            : groups.length === 0
            ? <p mix={metaStyle}>まだ団体がありません。</p>
            : (
              <ul>
                {groups.map((g) => (
                  <li key={g.id}>
                    <a href={`${routes.group.href()}?id=${g.id}`}>{g.name}</a>
                    {" "}
                    <span mix={metaStyle}>
                      {g.memberCount}人
                      {g.joinPolicy === "managed" ? "・管理者が加える団体" : ""}
                      {g.myRole === "admin"
                        ? "・管理者"
                        : g.myRole
                        ? "・所属"
                        : ""}
                    </span>
                    {g.description ? <div>{g.description}</div> : null}
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section mix={cardStyle}>
          <h2>団体を作る</h2>
          <p>
            作った人がその団体の管理者になります。期別・部活・地域・有志の会など、何でも作れます。
          </p>
          <form mix={on<HTMLFormElement, "submit">("submit", onCreate)}>
            <p>
              <label>
                名前 <input name="name" required maxLength={60} />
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
                >
                </textarea>
              </label>
            </p>
            <p>
              <label>
                <input type="radio" name="joinPolicy" value="open" checked />
                {" "}
                会員なら誰でも参加できる
              </label>
              <br />
              <label>
                <input type="radio" name="joinPolicy" value="managed" />{" "}
                管理者が会員を加える
              </label>
            </p>
            <button
              type="submit"
              disabled={busy}
              mix={[actionStyle, primaryStyle]}
            >
              作る
            </button>
          </form>
        </section>
        {error
          ? <p role="alert" data-kind="error" mix={alertStyle}>{error}</p>
          : null}
      </MembersOnly>
    );
  },
);
