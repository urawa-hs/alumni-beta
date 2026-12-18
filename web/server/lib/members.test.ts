import { assert, assertEquals, assertRejects } from "@std/assert";
import { createSqliteD1 } from "@kuboon/kv/d1Sqlite.ts";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

import { getDb, setDbForTesting } from "./db/mod.ts";
import {
  acceptInvitation,
  bootstrapFirstMember,
  createInvitation,
  findInvitationByToken,
  findMemberBySub,
  listInvitationsBy,
  revokeInvitation,
} from "./members.ts";
import { IdpTokenError, verifyIdpSession } from "./auth.ts";
import { getConfig } from "../config.ts";
import { invitationUrl, normalizeName } from "../controllers/api/members.ts";

async function freshDb() {
  setDbForTesting(createSqliteD1());
  return await getDb();
}

Deno.test("the first member can bootstrap only while there are none", async () => {
  const db = await freshDb();
  const first = await bootstrapFirstMember(db, "sub-a", "浦和 太郎");
  assert(first);
  assertEquals(first.invitedBy, null);
  assertEquals(await bootstrapFirstMember(db, "sub-b", "浦和 次郎"), null);
});

Deno.test("an invitation records who invited, and accepting makes a member under the invited name", async () => {
  const db = await freshDb();
  const inviter = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  const inv = await createInvitation(db, inviter, "麗和 花子");

  const looked = await findInvitationByToken(db, inv.token);
  assertEquals(looked?.inviterName, "浦和 太郎");
  assertEquals(looked?.inviteeName, "麗和 花子");
  assertEquals(looked?.status, "pending");

  const result = await acceptInvitation(db, inv.token, "sub-b");
  assert(result.ok);
  assertEquals(result.member.realName, "麗和 花子");
  assertEquals(result.member.invitedBy, inviter.id);
  assertEquals((await findMemberBySub(db, "sub-b"))?.id, result.member.id);

  const [listed] = await listInvitationsBy(db, inviter);
  assertEquals(listed.status, "used");
});

Deno.test("an invitation works once", async () => {
  const db = await freshDb();
  const inviter = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  const inv = await createInvitation(db, inviter, "麗和 花子");
  assert((await acceptInvitation(db, inv.token, "sub-b")).ok);
  const again = await acceptInvitation(db, inv.token, "sub-c");
  assertEquals(again, { ok: false, reason: "used" });
  assertEquals(await findMemberBySub(db, "sub-c"), null);
});

Deno.test("a member cannot accept another invitation", async () => {
  const db = await freshDb();
  const inviter = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  const inv = await createInvitation(db, inviter, "誰か");
  assertEquals(await acceptInvitation(db, inv.token, "sub-a"), {
    ok: false,
    reason: "already_member",
  });
});

Deno.test("a revoked invitation cannot be accepted", async () => {
  const db = await freshDb();
  const inviter = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  const inv = await createInvitation(db, inviter, "麗和 花子");
  assert(await revokeInvitation(db, inviter, inv.id));
  assertEquals(await acceptInvitation(db, inv.token, "sub-b"), {
    ok: false,
    reason: "revoked",
  });
});

Deno.test("an unknown token is not found", async () => {
  const db = await freshDb();
  assertEquals(await findInvitationByToken(db, "nope"), null);
  assertEquals(await acceptInvitation(db, "nope", "sub-b"), {
    ok: false,
    reason: "not_found",
  });
});

Deno.test("the invitation URL carries the token and the inviter's name", () => {
  const url = new URL(
    invitationUrl("https://beta.urako.jp", "TOKEN", "浦和 太郎"),
  );
  assertEquals(url.pathname, "/invite");
  assertEquals(url.searchParams.get("t"), "TOKEN");
  assertEquals(url.searchParams.get("from"), "浦和 太郎");
});

Deno.test("names are normalized and bounded", () => {
  assertEquals(normalizeName("  浦和　 太郎 "), "浦和 太郎");
  assertEquals(normalizeName(""), null);
  assertEquals(normalizeName("あ".repeat(61)), null);
  assertEquals(normalizeName(42), null);
});

Deno.test("an IdP token is accepted only when signed by the IdP and bound to this DPoP key", async () => {
  const { idpOrigin } = getConfig();
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256" };
  const keys = createLocalJWKSet({ keys: [jwk] });
  const sign = (claims: Record<string, unknown>) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256", kid: "k1" })
      .setIssuer(idpOrigin)
      .setSubject("user-1")
      .setExpirationTime("5m")
      .sign(privateKey);

  assertEquals(
    await verifyIdpSession(
      await sign({ cnf: { jkt: "jkt-1" } }),
      "jkt-1",
      keys,
    ),
    "user-1",
  );
  await assertRejects(
    async () =>
      await verifyIdpSession(
        await sign({ cnf: { jkt: "jkt-1" } }),
        "jkt-2",
        keys,
      ),
    IdpTokenError,
  );
  const other = await generateKeyPair("ES256");
  const forged = await new SignJWT({ cnf: { jkt: "jkt-1" } })
    .setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setIssuer(idpOrigin)
    .setSubject("user-1")
    .setExpirationTime("5m")
    .sign(other.privateKey);
  await assertRejects(
    async () => await verifyIdpSession(forged, "jkt-1", keys),
    IdpTokenError,
  );
});
