import type { Handle } from "@remix-run/component";

import { GroupView } from "../islands/group_view.tsx";

export const title = "団体 — 埼玉県立浦和高等学校同窓会";
export const description = "同窓会の団体のタイムライン・お知らせ・設定。";

export const hydrate = true;

/**
 * 画面全体を使うアプリ風の画面。サイトのヘッダーとフッターは付けず、下（横長の窓では横）の
 * タブバーで切り替える（`islands/group_view.tsx`）。
 */
export const bare = true;

/** タブバーを画面の端まで置き、`env(safe-area-inset-*)` を効かせる。 */
export const viewport =
  "width=device-width, initial-scale=1, viewport-fit=cover";

export default function GroupPage(_handle: Handle) {
  return () => <GroupView />;
}
