/**
 * NavAuth — the navbar's sign-in control, a `@remix-run/component` clientEntry.
 *
 * Rendered into the shell (client/layout.tsx), so it hydrates on every page
 * and reflects the live DPoP session state:
 *   - signed out → a "Sign In" button that redirects straight to the IdP's
 *     `/authorize` (redirect_uri points back at `/my`);
 *   - signed in  → a "マイページ" link to `/my`.
 *
 * Until the async session probe resolves it renders a disabled placeholder so
 * the navbar layout stays stable.
 */

import {
  clientEntry,
  type Handle,
  on,
  type SerializableValue,
} from "@remix-run/component";

import { IDP_ORIGIN } from "../idp.ts";
import { connectSession, sessionStore } from "../session.ts";
import { actionStyle, primaryStyle } from "../theme.ts";

export interface NavAuthProps {
  /** App-relative href of the my-page, e.g. `/my` (carries the deploy prefix). */
  myHref: string;
  [key: string]: SerializableValue;
}

export const NavAuth = clientEntry(
  import.meta.url,
  function NavAuth(handle: Handle<NavAuthProps>) {
    // Re-render whenever the shared session changes (sign-in/out anywhere). The first render
    // matches the server's, even after a client navigation — see `connectSession`.
    const session = connectSession(handle);

    const onSigninClick = () => {
      const redirectUri =
        new URL(handle.props.myHref, globalThis.location.origin).href;
      const params = new URLSearchParams({
        dpop_jkt: sessionStore.thumbprint,
        redirect_uri: redirectUri,
      });
      globalThis.location.href = `${IDP_ORIGIN}/authorize?${params.toString()}`;
    };

    return () => {
      const { ready, userId } = session();
      if (!ready) {
        return (
          <button type="button" mix={actionStyle} disabled>
            ログイン
          </button>
        );
      }
      if (userId !== null) {
        return (
          <a href={handle.props.myHref}>
            マイページ
          </a>
        );
      }
      return (
        <button
          type="button"
          mix={[actionStyle, primaryStyle, on("click", onSigninClick)]}
        >
          ログイン
        </button>
      );
    };
  },
);
