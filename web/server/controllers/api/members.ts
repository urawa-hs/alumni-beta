/**
 * ログイン・会員・招待の API（/api/account/*, /api/invitations/*）。
 *
 * どれも DPoP proof を要求する。例外は招待の照会（`GET /api/invitations/lookup?t=`）で、
 * 招待 URL を開いた、まだログインしていない人に「○○さんからの招待」を見せるためのもの。
 * トークンを知っている人にだけ、招待された人の氏名と招待した人の氏名を返す。
 */

import { createController } from "@remix-run/fetch-router";

import { routes } from "../../../client/routes.ts";
import {
  IdpTokenError,
  SESSION_USER_KEY,
  verifyIdpSession,
} from "../../lib/auth.ts";
import { getDb } from "../../lib/db/mod.ts";
import {
  acceptInvitation,
  bootstrapFirstMember,
  countMembers,
  createInvitation,
  findInvitationByToken,
  findMemberBySub,
  listInvitationsBy,
  type Member,
  revokeInvitation,
} from "../../lib/members.ts";
import { problem } from "../../lib/problem.ts";
import { dpop, DpopSession } from "../../middleware/dpop.ts";

const NAME_MAX = 60;

/** DPoP middleware の後ろにある context（`context.get(DpopSession)` が引けるもの）。 */
export interface SessionContext {
  get(key: typeof DpopSession): DpopSession | undefined;
}

/** セッションに記録された IdP のユーザー ID。未ログインなら `null`。 */
export function sessionUserId(context: SessionContext): string | null {
  const value = context.get(DpopSession)?.get(SESSION_USER_KEY);
  return typeof value === "string" ? value : null;
}

/** ログインしていて会員であること。満たさなければ応答（problem）を返す。 */
export async function requireMember(
  context: SessionContext,
): Promise<Member | Response> {
  const sub = sessionUserId(context);
  if (!sub) return problem({ status: 401, detail: "ログインしてください。" });
  const member = await findMemberBySub(await getDb(), sub);
  if (!member) {
    return problem({
      status: 403,
      detail: "会員ではありません。招待 URL から登録してください。",
    });
  }
  return member;
}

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

/** 氏名の入力を整える。空や長すぎるものは `null`。 */
export function normalizeName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (name === "" || name.length > NAME_MAX) return null;
  return name;
}

const memberJson = (member: Member) => ({
  id: member.id,
  realName: member.realName,
  invitedBy: member.invitedBy,
  createdAt: member.createdAt,
});

export const accountController = createController(routes.api.account, {
  middleware: [dpop],
  actions: {
    /** IdP の署名付き JWT を受け取り、このセッションにユーザー ID を記録する。 */
    async session(context) {
      const session = context.get(DpopSession)!;
      const { jws } = await readJson(context.request);
      if (typeof jws !== "string") {
        return problem({ status: 400, detail: "jws がありません。" });
      }
      let sub: string;
      try {
        sub = await verifyIdpSession(jws, session.thumbprint);
      } catch (error) {
        if (error instanceof IdpTokenError) {
          return problem({ status: 401, detail: error.message });
        }
        throw error;
      }
      session.set(SESSION_USER_KEY, sub);
      const db = await getDb();
      const member = await findMemberBySub(db, sub);
      return Response.json({
        userId: sub,
        member: member ? memberJson(member) : null,
        canBootstrap: member ? false : (await countMembers(db)) === 0,
      });
    },

    /** 今のログイン状態と会員情報。 */
    async me(context) {
      const sub = sessionUserId(context);
      if (!sub) {
        return Response.json({
          userId: null,
          member: null,
          canBootstrap: false,
        });
      }
      const db = await getDb();
      const member = await findMemberBySub(db, sub);
      return Response.json({
        userId: sub,
        member: member ? memberJson(member) : null,
        canBootstrap: member ? false : (await countMembers(db)) === 0,
      });
    },

    /** 会員が一人もいないときだけ、自分を最初の会員にする。 */
    async bootstrap(context) {
      const sub = sessionUserId(context);
      if (!sub) {
        return problem({ status: 401, detail: "ログインしてください。" });
      }
      const realName = normalizeName(
        (await readJson(context.request)).realName,
      );
      if (!realName) {
        return problem({ status: 400, detail: "氏名を入力してください。" });
      }
      const member = await bootstrapFirstMember(await getDb(), sub, realName);
      if (!member) {
        return problem({
          status: 409,
          detail: "すでに会員がいます。招待 URL から登録してください。",
        });
      }
      return Response.json({ member: memberJson(member) }, { status: 201 });
    },
  },
});

/** 招待 URL。`from` は招待した人の名前で、URL を見ただけで誰からの招待か分かるように付ける。 */
export function invitationUrl(
  origin: string,
  token: string,
  inviterName: string,
): string {
  const url = new URL(routes.invite.href(), origin);
  url.searchParams.set("t", token);
  url.searchParams.set("from", inviterName);
  return url.href;
}

export const invitationsController = createController(routes.api.invitations, {
  actions: {
    /** 自分が出した招待の一覧。 */
    list: {
      middleware: [dpop],
      async handler(context) {
        const member = await requireMember(context);
        if (member instanceof Response) return member;
        const invitations = await listInvitationsBy(await getDb(), member);
        return Response.json({ invitations });
      },
    },

    /** 招待を作り、URL を返す。トークンの平文を渡せるのはこの応答だけ。 */
    create: {
      middleware: [dpop],
      async handler(context) {
        const member = await requireMember(context);
        if (member instanceof Response) return member;
        const inviteeName = normalizeName(
          (await readJson(context.request)).name,
        );
        if (!inviteeName) {
          return problem({
            status: 400,
            detail:
              `招待する人の氏名を入力してください（${NAME_MAX}文字まで）。`,
          });
        }
        const created = await createInvitation(
          await getDb(),
          member,
          inviteeName,
        );
        return Response.json({
          invitation: {
            id: created.id,
            inviteeName: created.inviteeName,
            expiresAt: created.expiresAt,
            url: invitationUrl(
              new URL(context.request.url).origin,
              created.token,
              member.realName,
            ),
          },
        }, { status: 201 });
      },
    },

    /** 招待 URL を開いた人向け。ログインは要らない。 */
    async lookup(context) {
      const token = new URL(context.request.url).searchParams.get("t") ?? "";
      if (!token) return problem({ status: 400, detail: "t がありません。" });
      const invitation = await findInvitationByToken(await getDb(), token);
      if (!invitation) {
        return problem({ status: 404, detail: "この招待は見つかりません。" });
      }
      return Response.json({
        inviteeName: invitation.inviteeName,
        inviterName: invitation.inviterName,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
      });
    },

    /** 招待を受けて会員になる。 */
    accept: {
      middleware: [dpop],
      async handler(context) {
        const sub = sessionUserId(context);
        if (!sub) {
          return problem({ status: 401, detail: "ログインしてください。" });
        }
        const { token } = await readJson(context.request);
        if (typeof token !== "string" || token === "") {
          return problem({ status: 400, detail: "token がありません。" });
        }
        const result = await acceptInvitation(await getDb(), token, sub);
        if (result.ok) {
          return Response.json({ member: memberJson(result.member) }, {
            status: 201,
          });
        }
        const detail = {
          not_found: "この招待は見つかりません。",
          used: "この招待はすでに使われています。",
          expired:
            "この招待は期限切れです。招待した人に新しい URL をもらってください。",
          revoked: "この招待は取り消されています。",
          pending: "この招待は使えません。",
          already_member: "すでに会員です。",
        }[result.reason];
        return problem({
          status: result.reason === "not_found" ? 404 : 409,
          detail,
          reason: result.reason,
        });
      },
    },

    /** 自分が出した、まだ使われていない招待を取り消す。 */
    revoke: {
      middleware: [dpop],
      async handler(context) {
        const member = await requireMember(context);
        if (member instanceof Response) return member;
        const ok = await revokeInvitation(
          await getDb(),
          member,
          context.params.id ?? "",
        );
        if (!ok) {
          return problem({
            status: 409,
            detail: "取り消せる招待ではありません。",
          });
        }
        return new Response(null, { status: 204 });
      },
    },
  },
});
