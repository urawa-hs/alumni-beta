/**
 * 団体の「お知らせ」（外向け）。
 *
 * - 書く・消す: その団体の管理者
 * - 読む: `public` は誰でも（ログイン不要）、`members` は会員だけ
 * - 委員会の吟味は通さない。出した時点で公開され、トップページの「お知らせ」にも並ぶ
 *   （`news.ts` がサイトの記事と合わせて新しい順に並べる）
 */

import type { Visibility } from "./articles.ts";
import { type D1Like, newId } from "./db/mod.ts";
import type { Member } from "./members.ts";

export interface Announcement {
  id: string;
  groupId: string;
  groupName: string;
  title: string;
  body: string;
  visibility: Visibility;
  authorId: string;
  authorName: string;
  createdAt: number;
}

interface Row {
  id: string;
  group_id: string;
  group_name: string;
  title: string;
  body: string;
  visibility: Visibility;
  author_id: string;
  author_name: string;
  created_at: number;
}

const toAnnouncement = (row: Row): Announcement => ({
  id: row.id,
  groupId: row.group_id,
  groupName: row.group_name,
  title: row.title,
  body: row.body,
  visibility: row.visibility,
  authorId: row.author_id,
  authorName: row.author_name,
  createdAt: row.created_at,
});

const SELECT = `
  SELECT a.id, a.group_id, g.name AS group_name, a.title, a.body, a.visibility,
         a.author_id, m.real_name AS author_name, a.created_at
    FROM group_announcements a
    JOIN groups g ON g.id = a.group_id
    JOIN members m ON m.id = a.author_id`;

export async function createAnnouncement(
  db: D1Like,
  groupId: string,
  author: Member,
  input: { title: string; body: string; visibility: Visibility },
): Promise<string> {
  const id = newId();
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO group_announcements (id, group_id, title, body, visibility, author_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      groupId,
      input.title,
      input.body,
      input.visibility,
      author.id,
      now,
      now,
    )
    .run();
  return id;
}

/** 一つの団体のお知らせ。新しい順。 */
export async function listGroupAnnouncements(
  db: D1Like,
  groupId: string,
  viewerIsMember: boolean,
  limit = 50,
): Promise<Announcement[]> {
  const { results } = await db
    .prepare(
      `${SELECT} WHERE a.group_id = ? ${
        viewerIsMember ? "" : "AND a.visibility = 'public'"
      } ORDER BY a.created_at DESC LIMIT ?`,
    )
    .bind(groupId, limit)
    .all<Row>();
  return results.map(toAnnouncement);
}

/** すべての団体のお知らせ。新しい順。 */
export async function listAllAnnouncements(
  db: D1Like,
  viewerIsMember: boolean,
  limit = 20,
): Promise<Announcement[]> {
  const { results } = await db
    .prepare(
      `${SELECT} ${
        viewerIsMember ? "" : "WHERE a.visibility = 'public'"
      } ORDER BY a.created_at DESC LIMIT ?`,
    )
    .bind(limit)
    .all<Row>();
  return results.map(toAnnouncement);
}

/** お知らせを一つ。読めない（会員限定を未会員が）なら `null`。 */
export async function findAnnouncement(
  db: D1Like,
  id: string,
  viewerIsMember: boolean,
): Promise<Announcement | null> {
  const row = await db
    .prepare(`${SELECT} WHERE a.id = ?`)
    .bind(id)
    .first<Row>();
  if (!row) return null;
  if (row.visibility === "members" && !viewerIsMember) return null;
  return toAnnouncement(row);
}

/** お知らせを消す（呼ぶ側で管理者か確かめる）。 */
export async function deleteAnnouncement(
  db: D1Like,
  groupId: string,
  id: string,
): Promise<boolean> {
  const res = await db
    .prepare("DELETE FROM group_announcements WHERE id = ? AND group_id = ?")
    .bind(id, groupId)
    .run();
  return res.meta.changes === 1;
}
