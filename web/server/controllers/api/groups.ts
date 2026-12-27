/**
 * 団体・所属・掲示板の API（/api/groups/*、/api/members）。どれも会員だけが使える。
 *
 * 権限:
 * - 団体を作る、一覧を見る、掲示板を読む: 会員なら誰でも
 * - 参加・退会: `open` の団体なら本人が自由に。`managed` は管理者が加える（退会は本人もできる）
 * - 掲示板に書く、ニックネームを決める: その団体の所属者
 * - 名前・説明・参加方法の変更、所属者の追加・削除・役割の変更: その団体の管理者
 * - 投稿の削除: 書いた本人か、その団体の管理者
 * - 外向けのお知らせを出す・消す: その団体の管理者（読むのは会員なら誰でも。public のものは
 *   `/api/news` でログインせずに読める）
 */

import { createController } from "@remix-run/fetch-router";

import { routes } from "../../../client/routes.ts";
import {
  createAnnouncement,
  deleteAnnouncement,
  listGroupAnnouncements,
} from "../../lib/announcements.ts";
import { getDb } from "../../lib/db/mod.ts";
import {
  addGroupMember,
  createGroup,
  createPost,
  deletePost,
  findGroup,
  type Group,
  type GroupRole,
  type JoinPolicy,
  listGroupMembers,
  listGroups,
  listMembers,
  listPosts,
  removeGroupMember,
  roleIn,
  setNickname,
  setRole,
  updateGroup,
} from "../../lib/groups.ts";
import { findMember, type Member } from "../../lib/members.ts";
import { problem } from "../../lib/problem.ts";
import { dpop } from "../../middleware/dpop.ts";
import { articleInput } from "./articles.ts";
import { requireMember, type SessionContext } from "./members.ts";

const POST_MAX = 4000;
const DESCRIPTION_MAX = 1000;
const NICKNAME_MAX = 30;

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

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.normalize("NFKC").trim();
  if (trimmed.length > max) return null;
  return trimmed;
};

const joinPolicyOf = (value: unknown): JoinPolicy =>
  value === "managed" ? "managed" : "open";

/** 団体の入力（名前・説明・参加方法）を検証する。 */
function groupInput(
  body: Record<string, unknown>,
): { name: string; description: string; joinPolicy: JoinPolicy } | Response {
  const name = text(body.name, 60);
  if (!name) {
    return problem({
      status: 400,
      detail: "団体の名前を入力してください（60文字まで）。",
    });
  }
  const description = text(body.description ?? "", DESCRIPTION_MAX);
  if (description === null) {
    return problem({
      status: 400,
      detail: `説明は${DESCRIPTION_MAX}文字までです。`,
    });
  }
  return { name, description, joinPolicy: joinPolicyOf(body.joinPolicy) };
}

interface GroupContext {
  member: Member;
  group: Group;
  role: GroupRole | null;
}

/** 会員であること、団体があることを確かめ、見ている会員の役割を添える。 */
async function loadGroup(
  context: SessionContext & { params: Record<string, string | undefined> },
): Promise<GroupContext | Response> {
  const member = await requireMember(context);
  if (member instanceof Response) return member;
  const db = await getDb();
  const group = await findGroup(db, context.params.id ?? "");
  if (!group) return problem({ status: 404, detail: "団体が見つかりません。" });
  return { member, group, role: await roleIn(db, group.id, member.id) };
}

const forbidden = (detail: string) => problem({ status: 403, detail });

export const membersDirectoryController = createController(
  routes.api.members,
  {
    middleware: [dpop],
    actions: {
      /** 会員の一覧（本名だけ）。管理者が団体に人を加えるときに使う。 */
      async list(context) {
        const member = await requireMember(context);
        if (member instanceof Response) return member;
        return Response.json({ members: await listMembers(await getDb()) });
      },
    },
  },
);

export const groupsController = createController(routes.api.groups, {
  middleware: [dpop],
  actions: {
    async list(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      return Response.json({ groups: await listGroups(await getDb(), member) });
    },

    async create(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const input = groupInput(await readJson(context.request));
      if (input instanceof Response) return input;
      const group = await createGroup(await getDb(), member, input);
      return Response.json({ group }, { status: 201 });
    },

    async show(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      const db = await getDb();
      return Response.json({
        group: loaded.group,
        myRole: loaded.role,
        members: await listGroupMembers(db, loaded.group.id),
      });
    },

    async update(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (loaded.role !== "admin") {
        return forbidden("団体の管理者だけが変更できます。");
      }
      const input = groupInput(await readJson(context.request));
      if (input instanceof Response) return input;
      await updateGroup(await getDb(), loaded.group.id, input);
      return new Response(null, { status: 204 });
    },

    async join(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (loaded.group.joinPolicy !== "open") {
        return forbidden("この団体には管理者が加えます。");
      }
      await addGroupMember(await getDb(), loaded.group.id, loaded.member.id);
      return new Response(null, { status: 204 });
    },

    async leave(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      const result = await removeGroupMember(
        await getDb(),
        loaded.group.id,
        loaded.member.id,
      );
      if (result === "last_admin") {
        return problem({
          status: 409,
          detail:
            "最後の管理者は抜けられません。先に別の人を管理者にしてください。",
        });
      }
      return new Response(null, { status: 204 });
    },

    async addMember(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (loaded.role !== "admin") {
        return forbidden("団体の管理者だけが人を加えられます。");
      }
      const { memberId } = await readJson(context.request);
      const db = await getDb();
      if (typeof memberId !== "string" || !(await findMember(db, memberId))) {
        return problem({ status: 400, detail: "会員を選んでください。" });
      }
      await addGroupMember(db, loaded.group.id, memberId);
      return new Response(null, { status: 204 });
    },

    async removeMember(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (loaded.role !== "admin") {
        return forbidden("団体の管理者だけが外せます。");
      }
      const result = await removeGroupMember(
        await getDb(),
        loaded.group.id,
        context.params.memberId ?? "",
      );
      if (result === "last_admin") {
        return problem({ status: 409, detail: "最後の管理者は外せません。" });
      }
      return new Response(null, { status: 204 });
    },

    async setRole(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (loaded.role !== "admin") {
        return forbidden("団体の管理者だけが役割を変えられます。");
      }
      const { role } = await readJson(context.request);
      if (role !== "admin" && role !== "member") {
        return problem({
          status: 400,
          detail: "role は admin か member です。",
        });
      }
      const result = await setRole(
        await getDb(),
        loaded.group.id,
        context.params.memberId ?? "",
        role,
      );
      if (result === "last_admin") {
        return problem({ status: 409, detail: "最後の管理者です。" });
      }
      if (result === "not_member") {
        return problem({ status: 404, detail: "所属していません。" });
      }
      return new Response(null, { status: 204 });
    },

    async nickname(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (!loaded.role) {
        return forbidden("所属している団体だけで決められます。");
      }
      const value = text(
        (await readJson(context.request)).nickname ?? "",
        NICKNAME_MAX,
      );
      if (value === null) {
        return problem({
          status: 400,
          detail: `ニックネームは${NICKNAME_MAX}文字までです。`,
        });
      }
      await setNickname(
        await getDb(),
        loaded.group.id,
        loaded.member.id,
        value === "" ? null : value,
      );
      return new Response(null, { status: 204 });
    },

    async posts(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      return Response.json({
        posts: await listPosts(await getDb(), loaded.group.id),
      });
    },

    async createPost(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (!loaded.role) {
        return forbidden("この団体の掲示板に書けるのは所属者だけです。");
      }
      const body = text((await readJson(context.request)).body, POST_MAX);
      if (!body) {
        return problem({
          status: 400,
          detail: `本文を入力してください（${POST_MAX}文字まで）。`,
        });
      }
      const id = await createPost(
        await getDb(),
        loaded.group.id,
        loaded.member,
        body,
      );
      return Response.json({ id }, { status: 201 });
    },

    async deletePost(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      const ok = await deletePost(
        await getDb(),
        loaded.group.id,
        context.params.postId ?? "",
        loaded.member,
      );
      if (!ok) return forbidden("消せるのは書いた本人か管理者だけです。");
      return new Response(null, { status: 204 });
    },

    async announcements(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      return Response.json({
        announcements: await listGroupAnnouncements(
          await getDb(),
          loaded.group.id,
          true,
        ),
      });
    },

    async createAnnouncement(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (loaded.role !== "admin") {
        return forbidden("お知らせを出せるのは団体の管理者だけです。");
      }
      const input = articleInput(await readJson(context.request));
      if (typeof input === "string") {
        return problem({ status: 400, detail: input });
      }
      const id = await createAnnouncement(
        await getDb(),
        loaded.group.id,
        loaded.member,
        input,
      );
      return Response.json({ id }, { status: 201 });
    },

    async deleteAnnouncement(context) {
      const loaded = await loadGroup(context);
      if (loaded instanceof Response) return loaded;
      if (loaded.role !== "admin") {
        return forbidden("お知らせを消せるのは団体の管理者だけです。");
      }
      const ok = await deleteAnnouncement(
        await getDb(),
        loaded.group.id,
        context.params.announcementId ?? "",
      );
      if (!ok) {
        return problem({ status: 404, detail: "お知らせが見つかりません。" });
      }
      return new Response(null, { status: 204 });
    },
  },
});
