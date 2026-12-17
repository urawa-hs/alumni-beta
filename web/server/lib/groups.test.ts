import { assert, assertEquals } from "@std/assert";
import { createSqliteD1 } from "@kuboon/kv/d1Sqlite.ts";

import { getDb, setDbForTesting } from "./db/mod.ts";
import {
  addGroupMember,
  createGroup,
  createPost,
  deletePost,
  listGroupMembers,
  listGroups,
  listPosts,
  removeGroupMember,
  roleIn,
  setNickname,
  setRole,
} from "./groups.ts";
import {
  acceptInvitation,
  bootstrapFirstMember,
  createInvitation,
  type Member,
} from "./members.ts";

async function setup() {
  setDbForTesting(createSqliteD1());
  const db = await getDb();
  const alice = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  const inv = await createInvitation(db, alice, "麗和 花子");
  const res = await acceptInvitation(db, inv.token, "sub-b");
  assert(res.ok);
  const bob: Member = res.member;
  return { db, alice, bob };
}

Deno.test("the creator of a group is its admin", async () => {
  const { db, alice } = await setup();
  const group = await createGroup(db, alice, {
    name: "高30回",
    description: "",
    joinPolicy: "open",
  });
  assertEquals(await roleIn(db, group.id, alice.id), "admin");
  const [summary] = await listGroups(db, alice);
  assertEquals(summary.myRole, "admin");
  assertEquals(summary.memberCount, 1);
});

Deno.test("nicknames are per group and fall back to the real name", async () => {
  const { db, alice, bob } = await setup();
  const g1 = await createGroup(db, alice, {
    name: "サッカー部OB会",
    description: "",
    joinPolicy: "open",
  });
  const g2 = await createGroup(db, alice, {
    name: "高30回",
    description: "",
    joinPolicy: "open",
  });
  await addGroupMember(db, g1.id, bob.id);
  await addGroupMember(db, g2.id, bob.id);
  assert(await setNickname(db, g1.id, bob.id, "はなちゃん"));

  const inG1 = (await listGroupMembers(db, g1.id)).find((m) =>
    m.memberId === bob.id
  );
  const inG2 = (await listGroupMembers(db, g2.id)).find((m) =>
    m.memberId === bob.id
  );
  assertEquals(inG1?.nickname, "はなちゃん");
  assertEquals(inG2?.nickname, null);
  assertEquals(inG2?.realName, "麗和 花子");

  await createPost(db, g1.id, bob, "こんにちは");
  const [post] = await listPosts(db, g1.id);
  assertEquals(post.authorNickname, "はなちゃん");
  assertEquals(post.authorRealName, "麗和 花子");
});

Deno.test("the last admin cannot leave or be demoted", async () => {
  const { db, alice, bob } = await setup();
  const group = await createGroup(db, alice, {
    name: "ホームページ委員会",
    description: "",
    joinPolicy: "managed",
  });
  assertEquals(await removeGroupMember(db, group.id, alice.id), "last_admin");
  assertEquals(await setRole(db, group.id, alice.id, "member"), "last_admin");

  await addGroupMember(db, group.id, bob.id);
  assertEquals(await setRole(db, group.id, bob.id, "admin"), "updated");
  assertEquals(await removeGroupMember(db, group.id, alice.id), "removed");
});

Deno.test("a post can be deleted by its author or a group admin, not by others", async () => {
  const { db, alice, bob } = await setup();
  const group = await createGroup(db, alice, {
    name: "有志の会",
    description: "",
    joinPolicy: "open",
  });
  await addGroupMember(db, group.id, bob.id);

  const byAlice = await createPost(db, group.id, alice, "管理者の投稿");
  assertEquals(await deletePost(db, group.id, byAlice, bob), false);

  const byBob = await createPost(db, group.id, bob, "会員の投稿");
  assert(await deletePost(db, group.id, byBob, alice));
  assertEquals((await listPosts(db, group.id)).map((p) => p.id), [byAlice]);
});
