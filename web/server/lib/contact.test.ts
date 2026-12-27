import { assert, assertEquals } from "@std/assert";
import { createSqliteD1 } from "@kuboon/kv/d1Sqlite.ts";

import { getDb, setDbForTesting } from "./db/mod.ts";
import {
  contactInput,
  createContactMessage,
  listContactMessages,
  markContactHandled,
} from "./contact.ts";
import { bootstrapFirstMember } from "./members.ts";

Deno.test("contactInput rejects a missing name, a bad address and an empty body", () => {
  const ok = { name: "浦和 太郎", email: "taro@example.jp", body: "質問です" };
  assertEquals(contactInput(ok), ok);
  assertEquals(typeof contactInput({ ...ok, name: " " }), "string");
  assertEquals(typeof contactInput({ ...ok, email: "taro" }), "string");
  assertEquals(typeof contactInput({ ...ok, body: "" }), "string");
  assertEquals(
    typeof contactInput({ ...ok, body: "あ".repeat(4001) }),
    "string",
  );
});

Deno.test("a contact message is listed until the committee marks it handled", async () => {
  setDbForTesting(createSqliteD1());
  const db = await getDb();
  const alice = (await bootstrapFirstMember(db, "sub-a", "浦和 太郎"))!;
  const id = await createContactMessage(db, {
    name: "麗和 花子",
    email: "hanako@example.jp",
    body: "会報が届きません",
  });

  const [open] = await listContactMessages(db, false);
  assertEquals(open.id, id);
  assertEquals(open.handledAt, null);

  assert(await markContactHandled(db, id, alice));
  assertEquals(await markContactHandled(db, id, alice), false);
  assertEquals(await listContactMessages(db, false), []);
  const [done] = await listContactMessages(db, true);
  assertEquals(done.handledByName, "浦和 太郎");
  setDbForTesting(undefined);
});
