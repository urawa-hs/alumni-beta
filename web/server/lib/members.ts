/**
 * 会員と招待。
 *
 * 会員は IdP（id.urako.jp）のユーザー ID（`idp_sub`）と本名を結ぶ。会員になる道は二つ:
 *
 * - **招待**: 会員が相手の氏名を入れて招待を作ると、専用の URL が出る。開いた人が
 *   id.urako.jp でログインして受けると、その氏名で会員になる。誰が招待したかは
 *   招待と会員の両方に残る。
 * - **最初の一人**: 会員が一人もいないときだけ、ログインした人が自分で会員になれる
 *   （招待する人がいないため）。
 */

import { type D1Like, hashToken, newId, newToken } from "./db/mod.ts";

/** 招待の有効期間（30 日）。 */
export const INVITATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface Member {
  id: string;
  realName: string;
  invitedBy: string | null;
  createdAt: number;
}

interface MemberRow {
  id: string;
  real_name: string;
  invited_by: string | null;
  created_at: number;
}

const toMember = (row: MemberRow): Member => ({
  id: row.id,
  realName: row.real_name,
  invitedBy: row.invited_by,
  createdAt: row.created_at,
});

export async function findMemberBySub(
  db: D1Like,
  sub: string,
): Promise<Member | null> {
  const row = await db
    .prepare(
      "SELECT id, real_name, invited_by, created_at FROM members WHERE idp_sub = ?",
    )
    .bind(sub)
    .first<MemberRow>();
  return row ? toMember(row) : null;
}

export async function findMember(
  db: D1Like,
  id: string,
): Promise<Member | null> {
  const row = await db
    .prepare(
      "SELECT id, real_name, invited_by, created_at FROM members WHERE id = ?",
    )
    .bind(id)
    .first<MemberRow>();
  return row ? toMember(row) : null;
}

export async function countMembers(db: D1Like): Promise<number> {
  const row = await db.prepare("SELECT count(*) AS n FROM members").first<
    { n: number }
  >();
  return Number(row?.n ?? 0);
}

/**
 * 最初の会員を作る。会員が既にいれば `null`。
 *
 * 「0 人なら」の確認と作成を一文にして、同時に二人が来ても一人しか通らないようにする。
 */
export async function bootstrapFirstMember(
  db: D1Like,
  sub: string,
  realName: string,
): Promise<Member | null> {
  const id = newId();
  const now = Date.now();
  const res = await db
    .prepare(
      `INSERT INTO members (id, idp_sub, real_name, invited_by, created_at)
       SELECT ?, ?, ?, NULL, ? WHERE NOT EXISTS (SELECT 1 FROM members)`,
    )
    .bind(id, sub, realName, now)
    .run();
  if (res.meta.changes !== 1) return null;
  return { id, realName, invitedBy: null, createdAt: now };
}

export interface CreatedInvitation {
  id: string;
  /** URL に入れる平文のトークン。保存するのはハッシュだけなので、渡せるのはこの一度きり。 */
  token: string;
  inviteeName: string;
  expiresAt: number;
}

export async function createInvitation(
  db: D1Like,
  inviter: Member,
  inviteeName: string,
): Promise<CreatedInvitation> {
  const id = newId();
  const token = newToken();
  const now = Date.now();
  const expiresAt = now + INVITATION_TTL_MS;
  await db
    .prepare(
      `INSERT INTO invitations (id, token_hash, invitee_name, inviter_id, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, await hashToken(token), inviteeName, inviter.id, now, expiresAt)
    .run();
  return { id, token, inviteeName, expiresAt };
}

export type InvitationStatus = "pending" | "used" | "expired" | "revoked";

export interface InvitationView {
  id: string;
  inviteeName: string;
  inviterId: string;
  inviterName: string;
  status: InvitationStatus;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
}

interface InvitationRow {
  id: string;
  invitee_name: string;
  inviter_id: string;
  inviter_name: string;
  created_at: number;
  expires_at: number;
  used_at: number | null;
  used_by_member_id: string | null;
  revoked_at: number | null;
}

const statusOf = (row: InvitationRow, now: number): InvitationStatus =>
  row.revoked_at !== null
    ? "revoked"
    : row.used_at !== null
    ? "used"
    : row.expires_at <= now
    ? "expired"
    : "pending";

const toView = (row: InvitationRow, now: number): InvitationView => ({
  id: row.id,
  inviteeName: row.invitee_name,
  inviterId: row.inviter_id,
  inviterName: row.inviter_name,
  status: statusOf(row, now),
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  usedAt: row.used_at,
});

const INVITATION_SELECT = `
  SELECT i.id, i.invitee_name, i.inviter_id, m.real_name AS inviter_name,
         i.created_at, i.expires_at, i.used_at, i.used_by_member_id, i.revoked_at
    FROM invitations i JOIN members m ON m.id = i.inviter_id`;

/** トークンから招待を引く。招待 URL を開いた人に「○○さんからの招待」を見せるため。 */
export async function findInvitationByToken(
  db: D1Like,
  token: string,
): Promise<InvitationView | null> {
  const row = await db
    .prepare(`${INVITATION_SELECT} WHERE i.token_hash = ?`)
    .bind(await hashToken(token))
    .first<InvitationRow>();
  return row ? toView(row, Date.now()) : null;
}

export async function listInvitationsBy(
  db: D1Like,
  inviter: Member,
): Promise<InvitationView[]> {
  const { results } = await db
    .prepare(
      `${INVITATION_SELECT} WHERE i.inviter_id = ? ORDER BY i.created_at DESC`,
    )
    .bind(inviter.id)
    .all<InvitationRow>();
  const now = Date.now();
  return results.map((row) => toView(row, now));
}

export type AcceptResult =
  | { ok: true; member: Member }
  | { ok: false; reason: "not_found" | InvitationStatus | "already_member" };

/**
 * 招待を受けて会員になる。
 *
 * 招待の「使用済み」への更新を条件付き UPDATE にして、同じ招待で二人が会員になることを防ぐ。
 * 更新が通った人だけが会員を作る。
 */
export async function acceptInvitation(
  db: D1Like,
  token: string,
  sub: string,
): Promise<AcceptResult> {
  if (await findMemberBySub(db, sub)) {
    return { ok: false, reason: "already_member" };
  }
  const invitation = await findInvitationByToken(db, token);
  if (!invitation) return { ok: false, reason: "not_found" };
  if (invitation.status !== "pending") {
    return { ok: false, reason: invitation.status };
  }

  const id = newId();
  const now = Date.now();
  // 先に招待を押さえる（会員はまだ無いので used_by は後で入れる）。
  const claimed = await db
    .prepare(
      `UPDATE invitations SET used_at = ?
        WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
    )
    .bind(now, invitation.id, now)
    .run();
  if (claimed.meta.changes !== 1) return { ok: false, reason: "used" };

  await db
    .prepare(
      `INSERT INTO members (id, idp_sub, real_name, invited_by, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(id, sub, invitation.inviteeName, invitation.inviterId, now)
    .run();
  await db
    .prepare("UPDATE invitations SET used_by_member_id = ? WHERE id = ?")
    .bind(id, invitation.id)
    .run();
  return {
    ok: true,
    member: {
      id,
      realName: invitation.inviteeName,
      invitedBy: invitation.inviterId,
      createdAt: now,
    },
  };
}

/** 招待を取り消す。自分が出した、まだ使われていない招待だけ。 */
export async function revokeInvitation(
  db: D1Like,
  inviter: Member,
  invitationId: string,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE invitations SET revoked_at = ?
        WHERE id = ? AND inviter_id = ? AND used_at IS NULL AND revoked_at IS NULL`,
    )
    .bind(Date.now(), invitationId, inviter.id)
    .run();
  return res.meta.changes === 1;
}
