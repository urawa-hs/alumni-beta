import type { Handle } from "@remix-run/component";

import { IDP_ORIGIN } from "../idp.ts";
import { MemberCard } from "../islands/member_card.tsx";
import { PushCard } from "../islands/push_card.tsx";
import { SignOutButton } from "../islands/signout_button.tsx";

export const title = "マイページ — 埼玉県立浦和高等学校同窓会";
export const description = "会員のマイページ。";

/** The cards are islands. */
export const hydrate = true;
/** 会員向けのページ。フッターは一行だけ。 */
export const members = true;

export default function My(_handle: Handle) {
  return () => (
    <>
      <meta name="idp-origin" content={IDP_ORIGIN} />
      <h1>マイページ</h1>
      <MemberCard />

      <PushCard idpOrigin={IDP_ORIGIN} />

      <SignOutButton />
    </>
  );
}
