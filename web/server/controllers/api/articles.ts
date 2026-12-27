/**
 * 記事（お知らせ）とホームページ委員会の API。
 *
 * - `/api/news/*`: 公開中の `public` 記事と団体のお知らせ。ログイン不要（トップページの「お知らせ」）
 * - `/api/articles/*`: 会員向け。会員限定の記事も含めた公開記事、提案、自分の提案、意見
 * - `/api/committee/*`: ホームページ委員会の所属者向け。提案の吟味、承認・見送り・取り下げ。
 *   委員会の指定だけは最初の会員
 */

import { createController } from "@remix-run/fetch-router";

import { routes } from "../../../client/routes.ts";
import {
  addComment,
  type Article,
  type ArticleStatus,
  committeeGroup,
  designateCommittee,
  editProposal,
  findArticle,
  isCommitteeMember,
  isFounder,
  listByProposer,
  listByStatus,
  listComments,
  proposeArticle,
  review,
  type Visibility,
  withdraw,
} from "../../lib/articles.ts";
import { listContactMessages, markContactHandled } from "../../lib/contact.ts";
import { getDb } from "../../lib/db/mod.ts";
import { findGroup } from "../../lib/groups.ts";
import { findNews, newsFeed } from "../../lib/news.ts";
import type { Member } from "../../lib/members.ts";
import { problem } from "../../lib/problem.ts";
import { dpop } from "../../middleware/dpop.ts";
import { requireMember } from "./members.ts";

export const TITLE_MAX = 100;
export const BODY_MAX = 20000;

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
  const trimmed = value.trim();
  return trimmed.length > max ? null : trimmed;
};

/** 記事の入力を検証する。MCP からの提案もこれを通す。 */
export function articleInput(
  body: Record<string, unknown>,
): { title: string; body: string; visibility: Visibility } | string {
  const title = text(body.title, TITLE_MAX);
  if (!title) return `題名を入力してください（${TITLE_MAX}文字まで）。`;
  const content = text(body.body, BODY_MAX);
  if (!content) return `本文を入力してください（${BODY_MAX}文字まで）。`;
  const visibility = body.visibility === "members" ? "members" : "public";
  return { title, body: content, visibility };
}

/** 一覧向けの形（本文は先頭だけ）。 */
export const summary = (a: Article) => ({
  id: a.id,
  title: a.title,
  excerpt: a.body.slice(0, 120),
  visibility: a.visibility,
  status: a.status,
  source: a.source,
  proposerName: a.proposerName,
  createdAt: a.createdAt,
  updatedAt: a.updatedAt,
  publishedAt: a.publishedAt,
  reviewNote: a.reviewNote,
});

async function requireCommittee(
  context: Parameters<typeof requireMember>[0],
): Promise<Member | Response> {
  const member = await requireMember(context);
  if (member instanceof Response) return member;
  if (!(await isCommitteeMember(await getDb(), member))) {
    return problem({
      status: 403,
      detail: "ホームページ委員会の委員だけが使えます。",
    });
  }
  return member;
}

export const newsController = createController(routes.api.news, {
  actions: {
    /** 公開中の public 記事（ログイン不要）。 */
    async list() {
      return Response.json({ articles: await newsFeed(await getDb(), false) });
    },
    async show(context) {
      const article = await findNews(
        await getDb(),
        context.params.id ?? "",
        false,
      );
      if (!article) {
        return problem({ status: 404, detail: "記事が見つかりません。" });
      }
      return Response.json({ article });
    },
  },
});

export const articlesController = createController(routes.api.articles, {
  middleware: [dpop],
  actions: {
    /** 会員向け: 会員限定を含めた公開記事。 */
    async published(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      return Response.json({ articles: await newsFeed(await getDb(), true) });
    },

    async publishedOne(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const article = await findNews(
        await getDb(),
        context.params.id ?? "",
        true,
      );
      if (!article) {
        return problem({ status: 404, detail: "記事が見つかりません。" });
      }
      return Response.json({ article });
    },

    /** 記事を提案する。 */
    async propose(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const input = articleInput(await readJson(context.request));
      if (typeof input === "string") {
        return problem({ status: 400, detail: input });
      }
      const id = await proposeArticle(await getDb(), member, input, "web");
      return Response.json({ id }, { status: 201 });
    },

    async mine(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const articles = await listByProposer(await getDb(), member);
      return Response.json({ articles: articles.map(summary) });
    },

    /** 提案の全文と意見。提案した本人と委員だけ。 */
    async show(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const db = await getDb();
      const article = await findArticle(db, context.params.id ?? "");
      const committee = await isCommitteeMember(db, member);
      if (!article || (article.proposedBy !== member.id && !committee)) {
        return problem({ status: 404, detail: "記事が見つかりません。" });
      }
      return Response.json({
        article,
        comments: await listComments(db, article.id),
        canReview: committee,
      });
    },

    /** 提案中の記事を直す（提案した本人か委員）。 */
    async edit(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const input = articleInput(await readJson(context.request));
      if (typeof input === "string") {
        return problem({ status: 400, detail: input });
      }
      const db = await getDb();
      const ok = await editProposal(
        db,
        member,
        context.params.id ?? "",
        input,
        await isCommitteeMember(db, member),
      );
      if (!ok) {
        return problem({
          status: 409,
          detail: "直せるのは提案中の記事だけです。",
        });
      }
      return new Response(null, { status: 204 });
    },

    /** 意見を書く（提案した本人か委員）。 */
    async comment(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const db = await getDb();
      const article = await findArticle(db, context.params.id ?? "");
      if (
        !article ||
        (article.proposedBy !== member.id &&
          !(await isCommitteeMember(db, member)))
      ) {
        return problem({ status: 404, detail: "記事が見つかりません。" });
      }
      const body = text((await readJson(context.request)).body, 4000);
      if (!body) {
        return problem({ status: 400, detail: "意見を入力してください。" });
      }
      await addComment(db, member, article.id, body);
      return new Response(null, { status: 201 });
    },
  },
});

const STATUSES: ArticleStatus[] = [
  "proposed",
  "published",
  "rejected",
  "withdrawn",
];

export const committeeController = createController(routes.api.committee, {
  middleware: [dpop],
  actions: {
    /** 委員会はどの団体か、自分は委員か、指定できるか。 */
    async status(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const db = await getDb();
      const group = await committeeGroup(db);
      return Response.json({
        group: group ? { id: group.id, name: group.name } : null,
        isCommittee: await isCommitteeMember(db, member),
        canDesignate: group === null && isFounder(member),
      });
    },

    /** 委員会にする団体を決める（最初の会員が、一度だけ）。 */
    async designate(context) {
      const member = await requireMember(context);
      if (member instanceof Response) return member;
      const db = await getDb();
      const { groupId } = await readJson(context.request);
      const group = typeof groupId === "string"
        ? await findGroup(db, groupId)
        : null;
      if (!group) {
        return problem({ status: 400, detail: "団体を選んでください。" });
      }
      const result = await designateCommittee(db, member, group);
      if (result === "not_founder") {
        return problem({
          status: 403,
          detail: "委員会を指定できるのは最初の会員だけです。",
        });
      }
      if (result === "already_set") {
        return problem({
          status: 409,
          detail: "委員会はすでに決まっています。",
        });
      }
      return new Response(null, { status: 204 });
    },

    /** 状態ごとの記事（?status=proposed など）。 */
    async list(context) {
      const member = await requireCommittee(context);
      if (member instanceof Response) return member;
      const status = new URL(context.request.url).searchParams.get("status");
      const which = STATUSES.includes(status as ArticleStatus)
        ? status as ArticleStatus
        : "proposed";
      const articles = await listByStatus(await getDb(), which);
      return Response.json({ articles: articles.map(summary) });
    },

    /** 承認（公開）か見送り。 */
    async review(context) {
      const member = await requireCommittee(context);
      if (member instanceof Response) return member;
      const { decision, note } = await readJson(context.request);
      if (decision !== "publish" && decision !== "reject") {
        return problem({
          status: 400,
          detail: "decision は publish か reject です。",
        });
      }
      const ok = await review(
        await getDb(),
        member,
        context.params.id ?? "",
        decision,
        text(note ?? "", 2000) || null,
      );
      if (!ok) {
        return problem({ status: 409, detail: "提案中の記事ではありません。" });
      }
      return new Response(null, { status: 204 });
    },

    /** 公開を取り下げる。 */
    async withdraw(context) {
      const member = await requireCommittee(context);
      if (member instanceof Response) return member;
      const { note } = await readJson(context.request);
      const ok = await withdraw(
        await getDb(),
        member,
        context.params.id ?? "",
        text(note ?? "", 2000) || null,
      );
      if (!ok) {
        return problem({ status: 409, detail: "公開中の記事ではありません。" });
      }
      return new Response(null, { status: 204 });
    },

    /** お問い合わせ（?handled=1 で対応済み）。 */
    async contacts(context) {
      const member = await requireCommittee(context);
      if (member instanceof Response) return member;
      const handled =
        new URL(context.request.url).searchParams.get("handled") === "1";
      return Response.json({
        messages: await listContactMessages(await getDb(), handled),
      });
    },

    /** お問い合わせを対応済みにする。 */
    async contactDone(context) {
      const member = await requireCommittee(context);
      if (member instanceof Response) return member;
      const ok = await markContactHandled(
        await getDb(),
        context.params.id ?? "",
        member,
      );
      if (!ok) {
        return problem({ status: 409, detail: "すでに対応済みです。" });
      }
      return new Response(null, { status: 204 });
    },
  },
});
