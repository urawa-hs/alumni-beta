/**
 * アプリのデータベース（Cloudflare D1）。
 *
 * どこからでも {@link getDb} で同じ {@link D1Like} を得る。Workers では `DB` バインディング、
 * Deno（ローカル開発とテスト）では `router.tsx` が {@link setDbProvider} で登録する
 * `node:sqlite` 上の同じ形のもの（`@kuboon/kv/d1Sqlite.ts`。`SQLITE_PATH` を指定すれば
 * ファイルに、無ければメモリに置く）。
 *
 * スキーマは `schema.ts` の `IF NOT EXISTS` 文で、最初の文の実行前に一度だけ流す
 * （`@kuboon/kv` の `lazyD1` と同じ考え方）。デプロイはテーブルを作らないので、
 * 新しいデータベースでも最初のリクエストで揃う。
 */

import type { D1Like, D1PreparedLike } from "@kuboon/kv/d1.ts";
import { applyD1Schema } from "@kuboon/kv/d1.ts";

import { APP_SCHEMA } from "./schema.ts";

export type { D1Like, D1PreparedLike };

let resolved: Promise<D1Like> | undefined;
let provider: (() => D1Like) | undefined;

/**
 * Workers 以外で使うデータベースを登録する。`router.tsx`（Deno 専用）が `node:sqlite` の
 * ものを登録する。Worker の import グラフに `node:sqlite` を入れないため、ここでは import
 * しない。
 */
export function setDbProvider(make: (() => D1Like) | undefined): void {
  provider = make;
  resolved = undefined;
  schemaReady = undefined;
}

/** テスト用: 使うデータベースを差し替える（`undefined` で元に戻す）。 */
export function setDbForTesting(db: D1Like | undefined): void {
  setDbProvider(db ? () => db : undefined);
}

async function resolveRaw(): Promise<D1Like> {
  if (provider) return provider();
  const { env } = await import("cloudflare:workers");
  const db = (env as unknown as { DB?: D1Like }).DB;
  if (!db) {
    throw new Error("the D1 binding `DB` is missing (cloudflare.config.ts)");
  }
  return db;
}

let schemaReady: Promise<void> | undefined;

async function ensureSchema(db: D1Like): Promise<void> {
  schemaReady ??= (async () => {
    await applyD1Schema(db);
    for (const statement of APP_SCHEMA.split(/;\s*\n/)) {
      if (statement.trim()) await db.prepare(statement.trim()).run();
    }
  })().catch((error) => {
    schemaReady = undefined;
    throw error;
  });
  await schemaReady;
}

/** スキーマを揃えたデータベース。リクエストの中から呼ぶ（モジュールスコープでは呼ばない）。 */
export async function getDb(): Promise<D1Like> {
  resolved ??= resolveRaw().catch((error) => {
    resolved = undefined;
    throw error;
  });
  const db = await resolved;
  await ensureSchema(db);
  return db;
}

/** ID: 時刻順に並ぶ UUIDv7。 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const ms = BigInt(Date.now());
  for (let i = 0; i < 6; i++) {
    bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${
    hex.slice(16, 20)
  }-${hex.slice(20)}`;
}

/** 推測できないトークン（base64url、256 bit）。 */
export function newToken(): string {
  return crypto.getRandomValues(new Uint8Array(32)).toBase64({
    alphabet: "base64url",
    omitPadding: true,
  });
}

/** トークンの保存形。平文は保存しない。 */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return new Uint8Array(digest).toBase64({
    alphabet: "base64url",
    omitPadding: true,
  });
}
