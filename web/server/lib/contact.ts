/**
 * お問い合わせ。トップページのフォームから、ログインしていない人も送れる。
 *
 * 届いたものはホームページ委員会の委員が `/committee` で読み、対応したら「対応済み」にする。
 * 送信者に返事をするのはメールで（このサイトからは送らない）。
 */

import { type D1Like, newId } from "./db/mod.ts";
import type { Member } from "./members.ts";

export const CONTACT_NAME_MAX = 60;
export const CONTACT_EMAIL_MAX = 254;
export const CONTACT_BODY_MAX = 4000;

export interface ContactInput {
  name: string;
  email: string;
  body: string;
}

export interface ContactMessage extends ContactInput {
  id: string;
  createdAt: number;
  handledAt: number | null;
  handledByName: string | null;
}

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.normalize("NFKC").trim();
  return trimmed.length > max ? null : trimmed;
};

/** メールアドレスとして最低限の形か（@ の前後に何かあり、後ろに . がある）。 */
const looksLikeEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** 入力を検証する。だめなら人向けの理由を返す。 */
export function contactInput(
  body: Record<string, unknown>,
): ContactInput | string {
  const name = text(body.name, CONTACT_NAME_MAX);
  if (!name) return `お名前を入力してください（${CONTACT_NAME_MAX}文字まで）。`;
  const email = text(body.email, CONTACT_EMAIL_MAX);
  if (!email || !looksLikeEmail(email)) {
    return "返信先のメールアドレスを入力してください。";
  }
  const content = text(body.body, CONTACT_BODY_MAX);
  if (!content) {
    return `お問い合わせの内容を入力してください（${CONTACT_BODY_MAX}文字まで）。`;
  }
  return { name, email, body: content };
}

export async function createContactMessage(
  db: D1Like,
  input: ContactInput,
): Promise<string> {
  const id = newId();
  await db
    .prepare(
      `INSERT INTO contact_messages (id, name, email, body, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(id, input.name, input.email, input.body, Date.now())
    .run();
  return id;
}

/** 委員会向け: 未対応は古い順、対応済みは新しい順。 */
export async function listContactMessages(
  db: D1Like,
  handled: boolean,
  limit = 100,
): Promise<ContactMessage[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.name, c.email, c.body, c.created_at, c.handled_at,
              m.real_name AS handled_by_name
         FROM contact_messages c LEFT JOIN members m ON m.id = c.handled_by
        WHERE c.handled_at IS ${handled ? "NOT NULL" : "NULL"}
        ORDER BY ${handled ? "c.handled_at DESC" : "c.created_at"} LIMIT ?`,
    )
    .bind(limit)
    .all<{
      id: string;
      name: string;
      email: string;
      body: string;
      created_at: number;
      handled_at: number | null;
      handled_by_name: string | null;
    }>();
  return results.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    body: row.body,
    createdAt: row.created_at,
    handledAt: row.handled_at,
    handledByName: row.handled_by_name,
  }));
}

/** 対応済みにする。すでに対応済みなら `false`。 */
export async function markContactHandled(
  db: D1Like,
  id: string,
  actor: Member,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE contact_messages SET handled_at = ?, handled_by = ?
        WHERE id = ? AND handled_at IS NULL`,
    )
    .bind(Date.now(), actor.id, id)
    .run();
  return res.meta.changes === 1;
}
