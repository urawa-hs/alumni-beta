import type { Handle } from "@remix-run/component";

import { GroupsList } from "../islands/groups_list.tsx";

export const title = "団体 — 埼玉県立浦和高等学校同窓会";
export const description =
  "同窓会の団体（期別・部活・地域・有志の会など）の一覧。";

export const hydrate = true;
/** 会員向けのページ。フッターは一行だけ。 */
export const members = true;

export default function Groups(_handle: Handle) {
  return () => (
    <>
      <h1>団体</h1>
      <GroupsList />
    </>
  );
}
