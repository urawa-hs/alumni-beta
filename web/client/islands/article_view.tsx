/**
 * ArticleView — `/article?id=…` の公開記事か団体のお知らせ。public ならログイン不要、会員限定なら
 * 会員だけ。
 */

import { clientEntry, css, type Handle } from "@remix-run/component";

import { routes } from "../routes.ts";
import { sessionStore } from "../session.ts";
import { metaStyle } from "../theme.ts";

interface ArticleData {
  id: string;
  title: string;
  body: string;
  visibility: "public" | "members";
  publishedAt: number;
  /** 団体のお知らせなら、その団体。 */
  group: { id: string; name: string } | null;
}

export const ArticleView = clientEntry(
  import.meta.url,
  function ArticleView(handle: Handle) {
    let id = "";
    let article: ArticleData | null = null;
    let state: "loading" | "found" | "missing" = "loading";
    let triedMember = false;

    const tryMember = () => {
      if (triedMember || !sessionStore.member || article) return;
      triedMember = true;
      void sessionStore.api<{ article: ArticleData }>(
        routes.api.articles.publishedOne.href({ id }),
      ).then((res) => {
        article = res.article;
        state = "found";
        handle.update();
      }).catch(() => {
        state = "missing";
        handle.update();
      });
    };

    handle.queueTask(() => {
      id = new URLSearchParams(globalThis.location.search).get("id") ?? "";
      void (async () => {
        try {
          const res = await fetch(routes.api.news.show.href({ id }));
          if (res.ok) {
            article = ((await res.json()) as { article: ArticleData }).article;
            state = "found";
          } else {
            // 会員限定かもしれない。会員なら読み直す。
            await sessionStore.load();
            if (sessionStore.member) tryMember();
            else state = "missing";
          }
        } catch {
          state = "missing";
        }
        handle.update();
      })();
      sessionStore.addEventListener("change", () => {
        if (state !== "found") tryMember();
      }, { signal: handle.signal });
    });

    return () => {
      if (state === "loading") return <p mix={metaStyle}>読み込み中…</p>;
      if (!article) {
        return (
          <p>
            記事が見つかりません。会員限定の記事は、ログインした会員だけが読めます。
          </p>
        );
      }
      return (
        <article>
          <h1>{article.title}</h1>
          <p mix={metaStyle}>
            {new Date(article.publishedAt).toLocaleDateString("ja-JP")}
            {article.visibility === "members" ? " ・ 会員限定" : ""}
            {article.group
              ? (
                <>
                  {" ・ "}
                  <a href={`${routes.group.href()}?id=${article.group.id}`}>
                    {article.group.name}
                  </a>
                  {" のお知らせ"}
                </>
              )
              : null}
          </p>
          <div mix={bodyStyle}>{article.body}</div>
          <p>
            <a href={routes.news.href()}>お知らせの一覧へ</a>
          </p>
        </article>
      );
    };
  },
);

const bodyStyle = css({ whiteSpace: "pre-wrap", lineHeight: 1.9 });
