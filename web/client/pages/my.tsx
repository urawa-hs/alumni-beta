import type { Handle } from "@remix-run/component";

import { IDP_ORIGIN } from "../idp.ts";
import { PushCard } from "../islands/push_card.tsx";
import { SignOutButton } from "../islands/signout_button.tsx";

export const title = "マイページ — 埼玉県立浦和高等学校同窓会";
export const description = "会員のマイページ。";

/** The cards are islands. */
export const hydrate = true;

export default function My(_handle: Handle) {
  return () => (
    <>
      <meta name="idp-origin" content={IDP_ORIGIN} />
      <h1>マイページ</h1>
      <p>
        ログインには id.urako.jp（同窓会の会員 ID）を使います。 右上の「Sign
        In」から、パスキーなどでログインしてください。
      </p>

      <PushCard idpOrigin={IDP_ORIGIN} />

      <SignOutButton />
    </>
  );
}
