import { assertEquals } from "@std/assert";
import { createSqliteD1 } from "@kuboon/kv/d1Sqlite.ts";

import {
  createAnnouncement,
  deleteAnnouncement,
  listGroupAnnouncements,
} from "./announcements.ts";
import { proposeArticle, review } from "./articles.ts";
import { getDb, setDbForTesting } from "./db/mod.ts";
import { createGroup } from "./groups.ts";
import { bootstrapFirstMember } from "./members.ts";
import { findNews, newsFeed } from "./news.ts";

Deno.test("group announcements join the news feed, members-only ones for members", async () => {
  setDbForTesting(createSqliteD1());
  const db = await getDb();
  const alice = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  const group = await createGroup(db, alice, {
    name: "山岳部OB会",
    description: "",
    joinPolicy: "open",
  });

  const article = await proposeArticle(db, alice, {
    title: "総会のお知らせ",
    body: "本文",
    visibility: "public",
  });
  await review(db, alice, article, "publish", null);
  await new Promise((r) => setTimeout(r, 2));
  const pub = await createAnnouncement(db, group.id, alice, {
    title: "夏山合宿",
    body: "参加者募集",
    visibility: "public",
  });
  await new Promise((r) => setTimeout(r, 2));
  const mem = await createAnnouncement(db, group.id, alice, {
    title: "会計報告",
    body: "会員向け",
    visibility: "members",
  });

  assertEquals((await newsFeed(db, false)).map((n) => n.id), [pub, article]);
  const asMember = await newsFeed(db, true);
  assertEquals(asMember.map((n) => n.id), [mem, pub, article]);
  assertEquals(asMember[0].group?.name, "山岳部OB会");
  assertEquals(asMember[2].group, null);

  assertEquals(await findNews(db, mem, false), null);
  assertEquals((await findNews(db, mem, true))?.title, "会計報告");
  assertEquals((await findNews(db, article, false))?.group, null);

  assertEquals(await deleteAnnouncement(db, "other", pub), false);
  assertEquals(await deleteAnnouncement(db, group.id, pub), true);
  assertEquals(
    (await listGroupAnnouncements(db, group.id, false)).length,
    0,
  );
  setDbForTesting(undefined);
});
