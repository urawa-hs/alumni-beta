/**
 * 団体・所属・掲示板。
 *
 * - 団体は会員なら誰でも作れる。作った人が管理者（`admin`）になる。
 * - 参加方法は二つ: `open`（会員なら誰でも参加・退会できる）と `managed`（管理者が会員を
 *   加える。ホームページ委員会のように、所属で権限が決まる団体向け）。
 * - ニックネームは団体ごとに本人が決める。無ければ本名で表示する。
 * - 掲示板に書けるのはその団体の所属者だけ。読むのは会員なら誰でもできる。
 */

import { type D1Like, newId } from "./db/mod.ts";
import type { Member } from "./members.ts";

export type JoinPolicy = "open" | "managed";
export type GroupRole = "admin" | "member";

export interface Group {
  id: string;
  name: string;
  description: string;
  joinPolicy: JoinPolicy;
  createdBy: string;
  createdAt: number;
}

export interface GroupSummary extends Group {
  memberCount: number;
  /** 見ている会員の役割。所属していなければ `null`。 */
  myRole: GroupRole | null;
}

export interface GroupMemberView {
  memberId: string;
  realName: string;
  nickname: string | null;
  role: GroupRole;
  joinedAt: number;
}

export interface PostView {
  id: string;
  groupId: string;
  authorId: string;
  authorRealName: string;
  /** 書いた人のこの団体でのニックネーム（今の値）。 */
  authorNickname: string | null;
  body: string;
  createdAt: number;
}

interface GroupRow {
  id: string;
  name: string;
  description: string;
  join_policy: JoinPolicy;
  created_by: string;
  created_at: number;
}

const toGroup = (row: GroupRow): Group => ({
  id: row.id,
  name: row.name,
  description: row.description,
  joinPolicy: row.join_policy,
  createdBy: row.created_by,
  createdAt: row.created_at,
});

export async function createGroup(
  db: D1Like,
  creator: Member,
  input: { name: string; description: string; joinPolicy: JoinPolicy },
): Promise<Group> {
  const id = newId();
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO groups (id, name, description, join_policy, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, input.name, input.description, input.joinPolicy, creator.id, now)
    .run();
  await db
    .prepare(
      `INSERT INTO group_members (group_id, member_id, role, joined_at)
       VALUES (?, ?, 'admin', ?)`,
    )
    .bind(id, creator.id, now)
    .run();
  return {
    id,
    name: input.name,
    description: input.description,
    joinPolicy: input.joinPolicy,
    createdBy: creator.id,
    createdAt: now,
  };
}

export async function findGroup(
  db: D1Like,
  id: string,
): Promise<Group | null> {
  const row = await db
    .prepare(
      `SELECT id, name, description, join_policy, created_by, created_at
         FROM groups WHERE id = ? AND archived_at IS NULL`,
    )
    .bind(id)
    .first<GroupRow>();
  return row ? toGroup(row) : null;
}

/** 名前で団体を引く（ホームページ委員会のように、名前で決まっている団体のため）。 */
export async function findGroupByName(
  db: D1Like,
  name: string,
): Promise<Group | null> {
  const row = await db
    .prepare(
      `SELECT id, name, description, join_policy, created_by, created_at
         FROM groups WHERE name = ? AND archived_at IS NULL
         ORDER BY created_at LIMIT 1`,
    )
    .bind(name)
    .first<GroupRow>();
  return row ? toGroup(row) : null;
}

export async function listGroups(
  db: D1Like,
  viewer: Member,
): Promise<GroupSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.name, g.description, g.join_policy, g.created_by, g.created_at,
              (SELECT count(*) FROM group_members m WHERE m.group_id = g.id) AS member_count,
              (SELECT role FROM group_members m WHERE m.group_id = g.id AND m.member_id = ?) AS my_role
         FROM groups g WHERE g.archived_at IS NULL
         ORDER BY g.created_at`,
    )
    .bind(viewer.id)
    .all<GroupRow & { member_count: number; my_role: GroupRole | null }>();
  return results.map((row) => ({
    ...toGroup(row),
    memberCount: Number(row.member_count),
    myRole: row.my_role ?? null,
  }));
}

export async function updateGroup(
  db: D1Like,
  groupId: string,
  input: { name: string; description: string; joinPolicy: JoinPolicy },
): Promise<void> {
  await db
    .prepare(
      `UPDATE groups SET name = ?, description = ?, join_policy = ? WHERE id = ?`,
    )
    .bind(input.name, input.description, input.joinPolicy, groupId)
    .run();
}

export async function roleIn(
  db: D1Like,
  groupId: string,
  memberId: string,
): Promise<GroupRole | null> {
  const row = await db
    .prepare(
      "SELECT role FROM group_members WHERE group_id = ? AND member_id = ?",
    )
    .bind(groupId, memberId)
    .first<{ role: GroupRole }>();
  return row?.role ?? null;
}

export async function listGroupMembers(
  db: D1Like,
  groupId: string,
): Promise<GroupMemberView[]> {
  const { results } = await db
    .prepare(
      `SELECT gm.member_id, m.real_name, gm.nickname, gm.role, gm.joined_at
         FROM group_members gm JOIN members m ON m.id = gm.member_id
        WHERE gm.group_id = ?
        ORDER BY gm.role = 'admin' DESC, gm.joined_at`,
    )
    .bind(groupId)
    .all<{
      member_id: string;
      real_name: string;
      nickname: string | null;
      role: GroupRole;
      joined_at: number;
    }>();
  return results.map((row) => ({
    memberId: row.member_id,
    realName: row.real_name,
    nickname: row.nickname,
    role: row.role,
    joinedAt: row.joined_at,
  }));
}

/** 所属させる。すでに所属していれば何もしない（`false`）。 */
export async function addGroupMember(
  db: D1Like,
  groupId: string,
  memberId: string,
  role: GroupRole = "member",
): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT INTO group_members (group_id, member_id, role, joined_at)
       VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    )
    .bind(groupId, memberId, role, Date.now())
    .run();
  return res.meta.changes === 1;
}

export type RemoveResult = "removed" | "not_member" | "last_admin";

/**
 * 所属を外す。最後の管理者は外せない（団体を管理できる人がいなくなるため）。
 */
export async function removeGroupMember(
  db: D1Like,
  groupId: string,
  memberId: string,
): Promise<RemoveResult> {
  const role = await roleIn(db, groupId, memberId);
  if (!role) return "not_member";
  if (role === "admin") {
    const row = await db
      .prepare(
        "SELECT count(*) AS n FROM group_members WHERE group_id = ? AND role = 'admin'",
      )
      .bind(groupId)
      .first<{ n: number }>();
    if (Number(row?.n ?? 0) <= 1) return "last_admin";
  }
  await db
    .prepare("DELETE FROM group_members WHERE group_id = ? AND member_id = ?")
    .bind(groupId, memberId)
    .run();
  return "removed";
}

export async function setRole(
  db: D1Like,
  groupId: string,
  memberId: string,
  role: GroupRole,
): Promise<RemoveResult | "updated"> {
  const current = await roleIn(db, groupId, memberId);
  if (!current) return "not_member";
  if (current === "admin" && role === "member") {
    const row = await db
      .prepare(
        "SELECT count(*) AS n FROM group_members WHERE group_id = ? AND role = 'admin'",
      )
      .bind(groupId)
      .first<{ n: number }>();
    if (Number(row?.n ?? 0) <= 1) return "last_admin";
  }
  await db
    .prepare(
      "UPDATE group_members SET role = ? WHERE group_id = ? AND member_id = ?",
    )
    .bind(role, groupId, memberId)
    .run();
  return "updated";
}

export async function setNickname(
  db: D1Like,
  groupId: string,
  memberId: string,
  nickname: string | null,
): Promise<boolean> {
  const res = await db
    .prepare(
      "UPDATE group_members SET nickname = ? WHERE group_id = ? AND member_id = ?",
    )
    .bind(nickname, groupId, memberId)
    .run();
  return res.meta.changes === 1;
}

export async function createPost(
  db: D1Like,
  groupId: string,
  author: Member,
  body: string,
): Promise<string> {
  const id = newId();
  await db
    .prepare(
      `INSERT INTO posts (id, group_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(id, groupId, author.id, body, Date.now())
    .run();
  return id;
}

export async function listPosts(
  db: D1Like,
  groupId: string,
  limit = 100,
): Promise<PostView[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.group_id, p.author_id, m.real_name, gm.nickname, p.body, p.created_at
         FROM posts p
         JOIN members m ON m.id = p.author_id
         LEFT JOIN group_members gm ON gm.group_id = p.group_id AND gm.member_id = p.author_id
        WHERE p.group_id = ? AND p.deleted_at IS NULL
        ORDER BY p.created_at DESC LIMIT ?`,
    )
    .bind(groupId, limit)
    .all<{
      id: string;
      group_id: string;
      author_id: string;
      real_name: string;
      nickname: string | null;
      body: string;
      created_at: number;
    }>();
  return results.map((row) => ({
    id: row.id,
    groupId: row.group_id,
    authorId: row.author_id,
    authorRealName: row.real_name,
    authorNickname: row.nickname,
    body: row.body,
    createdAt: row.created_at,
  }));
}

/** 投稿を消す。書いた本人か、その団体の管理者だけ。 */
export async function deletePost(
  db: D1Like,
  groupId: string,
  postId: string,
  actor: Member,
): Promise<boolean> {
  const isAdmin = (await roleIn(db, groupId, actor.id)) === "admin";
  const res = await db
    .prepare(
      `UPDATE posts SET deleted_at = ?
        WHERE id = ? AND group_id = ? AND deleted_at IS NULL AND (author_id = ? OR ?)`,
    )
    .bind(Date.now(), postId, groupId, actor.id, isAdmin ? 1 : 0)
    .run();
  return res.meta.changes === 1;
}

/** 会員の一覧（管理者が団体に加える人を選ぶため）。本名だけを返す。 */
export async function listMembers(
  db: D1Like,
): Promise<{ id: string; realName: string }[]> {
  const { results } = await db
    .prepare("SELECT id, real_name FROM members ORDER BY real_name")
    .all<{ id: string; real_name: string }>();
  return results.map((row) => ({ id: row.id, realName: row.real_name }));
}
