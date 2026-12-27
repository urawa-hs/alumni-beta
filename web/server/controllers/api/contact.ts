/**
 * お問い合わせの API（`POST /api/contact`）。ログイン不要。
 *
 * 届いたら保存し、ホームページ委員会の委員にプッシュ通知で知らせる（通知は失敗しても送信は
 * 成功として返す）。委員が読む側は `/api/committee/contacts`（`articles.ts`）。
 *
 * いたずら対策:
 * - `cop()`（両 router）がクロスオリジンのブラウザからの POST を拒否する
 * - フォームには人に見えない `website` 欄がある。ここに何か入っていたら機械の送信とみなし、
 *   保存せずに成功として返す（相手に気づかせない）
 */

import { createController } from "@remix-run/fetch-router";

import { routes } from "../../../client/routes.ts";
import { committeeGroup } from "../../lib/articles.ts";
import { contactInput, createContactMessage } from "../../lib/contact.ts";
import { type D1Like, getDb } from "../../lib/db/mod.ts";
import { problem } from "../../lib/problem.ts";
import { sendRpNotification } from "../../lib/push/client.ts";

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body)
      ? body as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

/** 委員会の所属者の IdP 上の ID（プッシュ通知の宛先）。 */
async function committeeSubs(db: D1Like): Promise<string[]> {
  const group = await committeeGroup(db);
  if (!group) return [];
  const { results } = await db
    .prepare(
      `SELECT m.idp_sub FROM group_members gm JOIN members m ON m.id = gm.member_id
        WHERE gm.group_id = ?`,
    )
    .bind(group.id)
    .all<{ idp_sub: string }>();
  return results.map((row) => row.idp_sub);
}

export const contactController = createController(routes.api.contact, {
  actions: {
    async create(context) {
      const body = await readJson(context.request);
      if (typeof body.website === "string" && body.website !== "") {
        return new Response(null, { status: 204 });
      }
      const input = contactInput(body);
      if (typeof input === "string") {
        return problem({ status: 400, detail: input });
      }
      const db = await getDb();
      await createContactMessage(db, input);

      try {
        const userIds = await committeeSubs(db);
        if (userIds.length > 0) {
          const origin = new URL(context.request.url).origin;
          await sendRpNotification({
            userIds,
            notification: {
              title: "お問い合わせが届きました",
              body: `${input.name} さんから`,
              url: `${origin}${routes.committee.href()}`,
              tag: "contact",
            },
          }, { origin });
        }
      } catch (error) {
        console.warn("contact: push to the committee failed", error);
      }
      return new Response(null, { status: 204 });
    },
  },
});
