import { assert, assertEquals } from "@std/assert";
import { createSqliteD1 } from "@kuboon/kv/d1Sqlite.ts";

import {
  committeeGroup,
  designateCommittee,
  findPublished,
  isCommitteeMember,
  listPublished,
  proposeArticle,
  review,
  withdraw,
} from "./articles.ts";
import { getDb, setDbForTesting } from "./db/mod.ts";
import { addGroupMember, createGroup, findGroup } from "./groups.ts";
import {
  acceptInvitation,
  bootstrapFirstMember,
  createInvitation,
} from "./members.ts";
import { articleInput } from "../controllers/api/articles.ts";

async function setup() {
  setDbForTesting(createSqliteD1());
  const db = await getDb();
  const founder = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  const inv = await createInvitation(db, founder, "麗和 花子");
  const res = await acceptInvitation(db, inv.token, "sub-b");
  assert(res.ok);
  return { db, founder, other: res.member };
}

Deno.test("only the founder designates the committee, and only once", async () => {
  const { db, founder, other } = await setup();
  const group = await createGroup(db, founder, {
    name: "ホームページ委員会",
    description: "",
    joinPolicy: "open",
  });
  assertEquals(
    await designateCommittee(db, other, group),
    "not_founder",
  );
  assertEquals(await designateCommittee(db, founder, group), "designated");
  assertEquals(await designateCommittee(db, founder, group), "already_set");
  assertEquals((await committeeGroup(db))?.id, group.id);
  // 委員会は「管理者が加える」団体になる。
  assertEquals((await findGroup(db, group.id))?.joinPolicy, "managed");
});

Deno.test("committee membership follows the group's membership", async () => {
  const { db, founder, other } = await setup();
  assertEquals(await isCommitteeMember(db, founder), false);
  const group = await createGroup(db, founder, {
    name: "ホームページ委員会",
    description: "",
    joinPolicy: "managed",
  });
  await designateCommittee(db, founder, group);
  assert(await isCommitteeMember(db, founder));
  assertEquals(await isCommitteeMember(db, other), false);
  await addGroupMember(db, group.id, other.id);
  assert(await isCommitteeMember(db, other));
});

Deno.test("a proposal is published only after review, and visibility decides who reads it", async () => {
  const { db, founder, other } = await setup();
  const pub = await proposeArticle(db, other, {
    title: "総会のお知らせ",
    body: "本文",
    visibility: "public",
  }, "mcp");
  const mem = await proposeArticle(db, other, {
    title: "会員限定の連絡",
    body: "本文",
    visibility: "members",
  });
  assertEquals(await listPublished(db, true), []);

  assert(await review(db, founder, pub, "publish", null));
  assert(await review(db, founder, mem, "publish", "ありがとう"));
  assertEquals(await review(db, founder, pub, "reject", null), false);

  assertEquals((await listPublished(db, false)).map((a) => a.id), [pub]);
  assertEquals((await listPublished(db, true)).length, 2);
  assertEquals(await findPublished(db, mem, false), null);
  assertEquals((await findPublished(db, mem, true))?.id, mem);
  assertEquals((await findPublished(db, pub, false))?.source, "mcp");

  assert(await withdraw(db, founder, pub, null));
  assertEquals(await listPublished(db, false), []);
});

Deno.test("a rejected proposal is never published", async () => {
  const { db, founder, other } = await setup();
  const id = await proposeArticle(db, other, {
    title: "t",
    body: "b",
    visibility: "public",
  });
  assert(await review(db, founder, id, "reject", "今回は見送ります"));
  assertEquals(await review(db, founder, id, "publish", null), false);
  assertEquals(await findPublished(db, id, true), null);
});

Deno.test("article input requires a title and a body, and defaults to public", () => {
  assertEquals(
    articleInput({ title: " 題 ", body: "本文" }),
    { title: "題", body: "本文", visibility: "public" },
  );
  assertEquals(
    articleInput({ title: "題", body: "本文", visibility: "members" })
      .valueOf(),
    { title: "題", body: "本文", visibility: "members" },
  );
  assertEquals(typeof articleInput({ title: "", body: "本文" }), "string");
  assertEquals(typeof articleInput({ title: "題" }), "string");
});
