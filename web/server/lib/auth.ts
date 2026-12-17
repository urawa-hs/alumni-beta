/**
 * このアプリのログイン状態。
 *
 * ブラウザは DPoP 鍵を一つ持ち、それで id.urako.jp にログインする。ログイン後に IdP の
 * `GET /session` が返す `jws`（IdP が ES256 で署名した JWT。`sub` がユーザー ID、`cnf.jkt` が
 * DPoP 鍵の thumbprint）を、同じ鍵の DPoP proof を付けて `POST /api/session` に送る。
 * サーバーは署名と `cnf.jkt` を確かめ、このアプリの DPoP セッション（鍵の thumbprint が ID）に
 * ユーザー ID を記録する。以後の API はその鍵の proof だけで誰かが分かる。
 *
 * ブラウザが「自分は誰それ」と言うだけでは信じない。信じるのは IdP の署名だけ。
 */

import { createRemoteJWKSet, jwtVerify } from "jose";

import { getConfig } from "../config.ts";

const { idpOrigin } = getConfig();

const jwks = createRemoteJWKSet(new URL("/.well-known/jwks.json", idpOrigin));

/** セッションに記録するキー。 */
export const SESSION_USER_KEY = "userId";

export class IdpTokenError extends Error {}

/**
 * IdP が発行した JWT を検証し、ユーザー ID を返す。
 *
 * @param jws IdP の `GET /session` が返した `jws`
 * @param thumbprint このリクエストの DPoP 鍵の thumbprint。JWT の `cnf.jkt` と一致すること
 */
export async function verifyIdpSession(
  jws: string,
  thumbprint: string,
  keys: Parameters<typeof jwtVerify>[1] = jwks,
): Promise<string> {
  let payload;
  try {
    ({ payload } = await jwtVerify(jws, keys as never, { issuer: idpOrigin }));
  } catch (error) {
    throw new IdpTokenError(`invalid IdP token: ${(error as Error).message}`);
  }
  const jkt = (payload.cnf as { jkt?: unknown } | undefined)?.jkt;
  if (jkt !== thumbprint) {
    throw new IdpTokenError("the IdP token is bound to a different DPoP key");
  }
  if (typeof payload.sub !== "string" || payload.sub === "") {
    throw new IdpTokenError("the IdP token has no subject");
  }
  return payload.sub;
}
