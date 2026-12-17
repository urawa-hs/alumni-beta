# web/tests — ブラウザ smoke

opt-in のブラウザテスト。デフォルトの `deno task test`
には含まれず、`deno task test:browser` で明示的に起動する。 lightpanda
バイナリは @lightpanda/browser 2.x がプラットフォーム別パッケージ
（`@lightpanda/browser-linux-x64` など）として同梱するので、別途の取得手順は
要らない。バイナリの版は @lightpanda/browser の版で決まる（nightly
ではない）。別の版を使いたいときは `LIGHTPANDA_EXECUTABLE_PATH` で指す。

## 前提

- ルーターは起動時に `Deno.bundle` で client を bundle する
  (`web/server/assets.ts`) ので、事前のビルド手順は不要。

## 実行

```bash
deno task test:browser    # root から
```

## カバー範囲

- `browser_hydration.test.ts` — `/hydration` を開き、`globalThis.__rmxReady`
  が立つまで待ってから `button[aria-label="increment"]` をクリックし、`<output>`
  の数値が +1 される事を assert する。SSR → chunk の動的 import →
  `handle.update()` のフル経路を exercise する。
