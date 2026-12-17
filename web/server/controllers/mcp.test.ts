import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { createSqliteD1 } from "@kuboon/kv/d1Sqlite.ts";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

import { getConfig } from "../config.ts";
import { listByProposer } from "../lib/articles.ts";
import { getDb, setDbForTesting } from "../lib/db/mod.ts";
import { bootstrapFirstMember } from "../lib/members.ts";
import { mcpHandler, protectedResourceMetadata } from "./mcp.ts";

const ORIGIN = "https://beta.urako.jp";
const { idpOrigin } = getConfig();

const { publicKey, privateKey } = await generateKeyPair("ES256");
const keys = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256" }],
});

const token = (sub: string, audience = `${ORIGIN}/mcp`) =>
  new SignJWT({ scope: "mcp" })
    .setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setIssuer(idpOrigin)
    .setSubject(sub)
    .setAudience(audience)
    .setExpirationTime("5m")
    .sign(privateKey);

const rpc = async (
  body: unknown,
  bearer?: string,
): Promise<Response> =>
  await mcpHandler(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify(body),
    }),
    keys,
  );

async function setup() {
  setDbForTesting(createSqliteD1());
  const db = await getDb();
  const member = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  return { db, member };
}

Deno.test("the protected resource metadata names id.urako.jp", async () => {
  const res = protectedResourceMetadata(
    new Request(`${ORIGIN}/.well-known/oauth-protected-resource`),
  );
  const body = await res.json();
  assertEquals(body.resource, `${ORIGIN}/mcp`);
  assertEquals(body.authorization_servers, [idpOrigin]);
});

Deno.test("no token or a wrong audience gets 401 with the metadata URL", async () => {
  await setup();
  const none = await rpc({ jsonrpc: "2.0", id: 1, method: "ping" });
  assertEquals(none.status, 401);
  assertStringIncludes(
    none.headers.get("www-authenticate") ?? "",
    `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
  );
  const wrong = await rpc(
    { jsonrpc: "2.0", id: 1, method: "ping" },
    await token("sub-a", "https://elsewhere.example/mcp"),
  );
  assertEquals(wrong.status, 401);
});

Deno.test("initialize and tools/list answer", async () => {
  await setup();
  const init = await (await rpc({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {} },
  }, await token("sub-a"))).json();
  assertEquals(init.result.protocolVersion, "2025-06-18");

  const initialized = await rpc(
    { jsonrpc: "2.0", method: "notifications/initialized" },
    await token("sub-a"),
  );
  assertEquals(initialized.status, 202);

  const list = await (await rpc(
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    await token("sub-a"),
  )).json();
  assert(
    list.result.tools.some((t: { name: string }) =>
      t.name === "propose_article"
    ),
  );
});

Deno.test("a member proposes an article from an agent", async () => {
  const { db, member } = await setup();
  const res = await (await rpc({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "propose_article",
      arguments: {
        title: "総会のお知らせ",
        body: "本文",
        visibility: "members",
      },
    },
  }, await token("sub-a"))).json();
  assertEquals(res.result.isError, undefined);
  const [article] = await listByProposer(db, member);
  assertEquals(article.title, "総会のお知らせ");
  assertEquals(article.source, "mcp");
  assertEquals(article.status, "proposed");
  assertEquals(article.visibility, "members");
});

Deno.test("a signed-in non-member is told to register", async () => {
  await setup();
  const res = await (await rpc({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "list_news", arguments: {} },
  }, await token("sub-stranger"))).json();
  assertEquals(res.result.isError, true);
});
