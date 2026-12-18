/**
 * 記事（お知らせ）とホームページ委員会。
 *
 * - **提案**: 会員なら誰でも、サイトから、または手元のエージェント（remote MCP）から記事を
 *   提案できる。公開範囲は `public`（誰でも）か `members`（会員だけ）。
 * - **吟味**: ホームページ委員会の所属者が提案を読み、意見を書き、承認するか見送る。
 *   承認すると公開され、トップページの「お知らせ」に載る。公開後に取り下げることもできる。
 * - **ホームページ委員会**: 団体の一つ。どの団体が委員会かは `site_settings` の
 *   `committee_group_id` で決まる。最初の会員（招待されずに登録した人）が一度だけ指定できる。
 *   以後の委員の出入りは、その団体の管理者が所属者を加えたり外したりして行う。
 */

import { type D1Like, newId } from "./db/mod.ts";
import { findGroup, type Group, roleIn } from "./groups.ts";
import type { Member } from "./members.ts";

export type Visibility = "public" | "members";
export type ArticleStatus = "proposed" | "published" | "rejected" | "withdrawn";
export type ArticleSource = "web" | "mcp";

export interface Article {
  id: string;
  title: string;
  body: string;
  visibility: Visibility;
  status: ArticleStatus;
  source: ArticleSource;
  proposedBy: string;
  proposerName: string;
  createdAt: number;
  updatedAt: number;
  reviewedBy: string | null;
  reviewNote: string | null;
  publishedAt: number | null;
}

export interface ArticleComment {
  id: string;
  memberId: string;
  memberName: string;
  body: string;
  createdAt: number;
}

interface ArticleRow {
  id: string;
  title: string;
  body: string;
  visibility: Visibility;
  status: ArticleStatus;
  source: ArticleSource;
  proposed_by: string;
  proposer_name: string;
  created_at: number;
  updated_at: number;
  reviewed_by: string | null;
  review_note: string | null;
  published_at: number | null;
}

const toArticle = (row: ArticleRow): Article => ({
  id: row.id,
  title: row.title,
  body: row.body,
  visibility: row.visibility,
  status: row.status,
  source: row.source,
  proposedBy: row.proposed_by,
  proposerName: row.proposer_name,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  reviewedBy: row.reviewed_by,
  reviewNote: row.review_note,
  publishedAt: row.published_at,
});

const SELECT = `
  SELECT a.id, a.title, a.body, a.visibility, a.status, a.source, a.proposed_by,
         m.real_name AS proposer_name, a.created_at, a.updated_at, a.reviewed_by,
         a.review_note, a.published_at
    FROM articles a JOIN members m ON m.id = a.proposed_by`;

// --- ホームページ委員会 ---------------------------------------------------------

const COMMITTEE_KEY = "committee_group_id";

export async function committeeGroup(db: D1Like): Promise<Group | null> {
  const row = await db
    .prepare("SELECT value FROM site_settings WHERE key = ?")
    .bind(COMMITTEE_KEY)
    .first<{ value: string }>();
  return row ? await findGroup(db, row.value) : null;
}

/** 委員会の所属者か。委員会がまだ決まっていなければ誰も委員ではない。 */
export async function isCommitteeMember(
  db: D1Like,
  member: Member,
): Promise<boolean> {
  const group = await committeeGroup(db);
  return group !== null && (await roleIn(db, group.id, member.id)) !== null;
}

/** 招待されずに登録した会員（最初の一人）。委員会の指定だけはこの人が行う。 */
export const isFounder = (member: Member): boolean => member.invitedBy === null;

export type DesignateResult = "designated" | "not_founder" | "already_set";

/**
 * どの団体をホームページ委員会にするかを決める。最初の会員だけが、まだ決まっていないときに
 * 一度だけ。委員会は「管理者が加える」団体であるべきなので、そうでなければ切り替える。
 */
export async function designateCommittee(
  db: D1Like,
  actor: Member,
  group: Group,
): Promise<DesignateResult> {
  if (!isFounder(actor)) return "not_founder";
  const res = await db
    .prepare(
      `INSERT INTO site_settings (key, value, updated_by, updated_at)
       VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    )
    .bind(COMMITTEE_KEY, group.id, actor.id, Date.now())
    .run();
  if (res.meta.changes !== 1) return "already_set";
  await db
    .prepare("UPDATE groups SET join_policy = 'managed' WHERE id = ?")
    .bind(group.id)
    .run();
  return "designated";
}

// --- 記事 -------------------------------------------------------------------------

export async function proposeArticle(
  db: D1Like,
  proposer: Member,
  input: { title: string; body: string; visibility: Visibility },
  source: ArticleSource = "web",
): Promise<string> {
  const id = newId();
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO articles (id, title, body, visibility, status, source, proposed_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'proposed', ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.title,
      input.body,
      input.visibility,
      source,
      proposer.id,
      now,
      now,
    )
    .run();
  return id;
}

export async function findArticle(
  db: D1Like,
  id: string,
): Promise<Article | null> {
  const row = await db
    .prepare(`${SELECT} WHERE a.id = ?`)
    .bind(id)
    .first<ArticleRow>();
  return row ? toArticle(row) : null;
}

/**
 * 公開中の記事。`viewerIsMember` が偽なら `public` だけ。新しい順。
 */
export async function listPublished(
  db: D1Like,
  viewerIsMember: boolean,
  limit = 20,
): Promise<Article[]> {
  const { results } = await db
    .prepare(
      `${SELECT} WHERE a.status = 'published' ${
        viewerIsMember ? "" : "AND a.visibility = 'public'"
      } ORDER BY a.published_at DESC LIMIT ?`,
    )
    .bind(limit)
    .all<ArticleRow>();
  return results.map(toArticle);
}

/** 公開中の記事を一つ。読めない（非公開・会員限定を未会員が）なら `null`。 */
export async function findPublished(
  db: D1Like,
  id: string,
  viewerIsMember: boolean,
): Promise<Article | null> {
  const article = await findArticle(db, id);
  if (!article || article.status !== "published") return null;
  if (article.visibility === "members" && !viewerIsMember) return null;
  return article;
}

export async function listByProposer(
  db: D1Like,
  proposer: Member,
): Promise<Article[]> {
  const { results } = await db
    .prepare(`${SELECT} WHERE a.proposed_by = ? ORDER BY a.created_at DESC`)
    .bind(proposer.id)
    .all<ArticleRow>();
  return results.map(toArticle);
}

/** 委員会向け: 状態ごとの一覧（提案中は古い順、それ以外は新しい順）。 */
export async function listByStatus(
  db: D1Like,
  status: ArticleStatus,
  limit = 100,
): Promise<Article[]> {
  const { results } = await db
    .prepare(
      `${SELECT} WHERE a.status = ? ORDER BY ${
        status === "proposed" ? "a.created_at" : "a.updated_at DESC"
      } LIMIT ?`,
    )
    .bind(status, limit)
    .all<ArticleRow>();
  return results.map(toArticle);
}

/** 提案中のものを、提案した本人が直す。 */
export async function editProposal(
  db: D1Like,
  editor: Member,
  id: string,
  input: { title: string; body: string; visibility: Visibility },
  committee: boolean,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE articles SET title = ?, body = ?, visibility = ?, updated_at = ?
        WHERE id = ? AND status = 'proposed' AND (proposed_by = ? OR ?)`,
    )
    .bind(
      input.title,
      input.body,
      input.visibility,
      Date.now(),
      id,
      editor.id,
      committee ? 1 : 0,
    )
    .run();
  return res.meta.changes === 1;
}

export type ReviewDecision = "publish" | "reject";

/** 委員会の判断。提案中のものだけ。承認すれば公開する。 */
export async function review(
  db: D1Like,
  reviewer: Member,
  id: string,
  decision: ReviewDecision,
  note: string | null,
): Promise<boolean> {
  const now = Date.now();
  const res = await db
    .prepare(
      `UPDATE articles
          SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?,
              published_at = CASE WHEN ? = 'published' THEN ? ELSE NULL END,
              updated_at = ?
        WHERE id = ? AND status = 'proposed'`,
    )
    .bind(
      decision === "publish" ? "published" : "rejected",
      reviewer.id,
      now,
      note,
      decision === "publish" ? "published" : "rejected",
      now,
      now,
      id,
    )
    .run();
  return res.meta.changes === 1;
}

/** 公開を取り下げる（委員会）。 */
export async function withdraw(
  db: D1Like,
  reviewer: Member,
  id: string,
  note: string | null,
): Promise<boolean> {
  const now = Date.now();
  const res = await db
    .prepare(
      `UPDATE articles SET status = 'withdrawn', reviewed_by = ?, reviewed_at = ?,
              review_note = ?, updated_at = ?
        WHERE id = ? AND status = 'published'`,
    )
    .bind(reviewer.id, now, note, now, id)
    .run();
  return res.meta.changes === 1;
}

export async function addComment(
  db: D1Like,
  member: Member,
  articleId: string,
  body: string,
): Promise<string> {
  const id = newId();
  await db
    .prepare(
      `INSERT INTO article_comments (id, article_id, member_id, body, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(id, articleId, member.id, body, Date.now())
    .run();
  return id;
}

export async function listComments(
  db: D1Like,
  articleId: string,
): Promise<ArticleComment[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.member_id, m.real_name, c.body, c.created_at
         FROM article_comments c JOIN members m ON m.id = c.member_id
        WHERE c.article_id = ? ORDER BY c.created_at`,
    )
    .bind(articleId)
    .all<{
      id: string;
      member_id: string;
      real_name: string;
      body: string;
      created_at: number;
    }>();
  return results.map((row) => ({
    id: row.id,
    memberId: row.member_id,
    memberName: row.real_name,
    body: row.body,
    createdAt: row.created_at,
  }));
}
