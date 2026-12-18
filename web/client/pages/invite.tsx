import type { Handle } from "@remix-run/component";

import { InviteCard } from "../islands/invite_card.tsx";

export const title = "会員サイトへの招待 — 埼玉県立浦和高等学校同窓会";
export const description = "埼玉県立浦和高等学校同窓会の会員サイトへの招待。";

export const hydrate = true;
/** 会員向けのページ。フッターは一行だけ。 */
export const members = true;

export default function Invite(_handle: Handle) {
  return () => <InviteCard />;
}
