/**
 * 「一般 / 管理」の表示の切り替え（団体の管理者向け）。
 *
 * 管理者も、ふだんは所属者と同じ「一般」の画面を見る。管理の操作（団体の編集、所属者の管理、
 * お知らせを出す、他人の投稿を消す）は「管理」に切り替えたときだけ出す。
 *
 * これは**見た目だけ**の切り替え。サーバーは常に本当の役割で権限を確かめるので、この値を
 * API に送ることはない。管理者でない人がこの値を変えても {@link isAdminView} は偽のまま。
 */

const KEY = "alumni:admin-view";

/** 保存された好み（既定は「一般」）。サーバー上の描画では常に偽。 */
export function adminViewPreferred(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) === "admin";
  } catch {
    return false;
  }
}

export function setAdminViewPreferred(admin: boolean): void {
  try {
    if (admin) globalThis.localStorage?.setItem(KEY, "admin");
    else globalThis.localStorage?.removeItem(KEY);
  } catch { /* 保存できなくても、この画面の中では切り替わる */ }
}

/** 管理の画面を出すか: 本当に管理者で、かつ「管理」を選んでいるときだけ。 */
export const isAdminView = (realRoleIsAdmin: boolean, preferred: boolean) =>
  realRoleIsAdmin && preferred;
