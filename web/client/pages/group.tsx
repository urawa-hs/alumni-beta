import type { Handle } from "@remix-run/component";

import { GroupView } from "../islands/group_view.tsx";

export const title = "団体 — 埼玉県立浦和高等学校同窓会";
export const description = "同窓会の団体と掲示板。";

export const hydrate = true;
/** 会員向けのページ。フッターは一行だけ。 */
export const members = true;

export default function GroupPage(_handle: Handle) {
  return () => <GroupView />;
}
