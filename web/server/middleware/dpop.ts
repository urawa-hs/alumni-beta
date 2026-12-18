/**
 * DPoP middleware — verifies RFC 9449 DPoP proofs on incoming requests and
 * exposes the session via `context.get(DpopSession)`.
 *
 * Thin wrapper over `@scope/remix-dpop-session-middleware` so controllers can
 * import a pre-configured middleware + re-export the context key from one
 * place. Sessions have a 1-hour TTL and live in the app's D1 database
 * (`lib/db/mod.ts`: the `DB` binding on Workers, `node:sqlite` on Deno), in the
 * `kv` table `@kuboon/kv` manages.
 */

import { D1KvRepo, type D1Like } from "@kuboon/kv/d1.ts";
import { dpopSession } from "@scope/remix-dpop-session-middleware";
import { createKvSessionStorage } from "@scope/session-storage-kv";
import type { Session } from "@remix-run/session";

import { getDb } from "../lib/db/mod.ts";

export { DpopSession } from "@scope/remix-dpop-session-middleware";

/**
 * A {@link D1Like} that resolves the real database per statement, since the
 * Workers binding cannot be touched at module scope.
 */
const db: D1Like = {
  prepare(sql: string) {
    const statement = (values: unknown[]) => ({
      bind: (...next: unknown[]) => statement(next),
      first: async <T>() =>
        await (await getDb()).prepare(sql).bind(...values).first<T>(),
      all: async <T>() =>
        await (await getDb()).prepare(sql).bind(...values).all<T>(),
      run: async () => await (await getDb()).prepare(sql).bind(...values).run(),
    });
    return statement([]);
  },
};

const sessionStorage = createKvSessionStorage(
  new D1KvRepo<Session["data"]>(db, ["dpop-session"], {
    expireIn: 3_600_000,
  }),
);

export const dpop = dpopSession({ sessionStorage });
