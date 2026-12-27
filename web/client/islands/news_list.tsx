/**
 * NewsList — 公開中の記事と各団体のお知らせの一覧。トップページと `/news` に置く。
 * 団体のお知らせには団体名の札を付ける。
 *
 * まずログイン不要の `/api/news`（public だけ）を読み、会員だと分かれば会員限定を含む
 * `/api/articles/published` に読み替える。
 */

import {
  clientEntry,
  css,
  type Handle,
  type SerializableValue,
} from "@remix-run/component";

import { routes } from "../routes.ts";
import { connectSession, sessionStore } from "../session.ts";
import { metaStyle } from "../theme.ts";
import { color } from "../tokens.ts";

interface NewsItem {
  id: string;
  title: string;
  visibility: "public" | "members";
  publishedAt: number;
  /** 団体のお知らせなら、その団体。 */
  group: { id: string; name: string } | null;
}

export interface NewsListProps {
  /** 何件まで出すか。 */
  limit?: number;
  [key: string]: SerializableValue;
}

const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

export const NewsList = clientEntry(
  import.meta.url,
  function NewsList(handle: Handle<NewsListProps>) {
    let items: NewsItem[] | null = null;
    let asMember = false;

    handle.queueTask(() => {
      void (async () => {
        try {
          const res = await fetch(routes.api.news.list.href());
          if (res.ok && !asMember) {
            items = ((await res.json()) as { articles: NewsItem[] }).articles;
          }
        } catch { /* 静的配信だけの環境 */ }
        items ??= [];
        handle.update();
      })();
    });
    connectSession(handle, () => {
      if (sessionStore.member && !asMember) {
        asMember = true;
        void sessionStore.api<{ articles: NewsItem[] }>(
          routes.api.articles.published.href(),
        ).then((res) => {
          items = res.articles;
          handle.update();
        }).catch(() => {});
      }
    });

    return () => {
      if (items === null) return <p mix={metaStyle}>読み込み中…</p>;
      const shown = items.slice(0, handle.props.limit ?? items.length);
      if (shown.length === 0) {
        return <p mix={metaStyle}>お知らせはまだありません。</p>;
      }
      return (
        <ul mix={listStyle}>
          {shown.map((item) => (
            <li key={item.id}>
              <time mix={metaStyle}>{formatDate(item.publishedAt)}</time>
              <a href={`${routes.article.href()}?id=${item.id}`}>
                {item.title}
              </a>
              {item.group
                ? <span mix={badgeStyle}>{item.group.name}</span>
                : null}
              {item.visibility === "members"
                ? <span mix={badgeStyle}>会員限定</span>
                : null}
            </li>
          ))}
        </ul>
      );
    };
  },
);

const listStyle = css({
  listStyle: "none",
  padding: 0,
  margin: 0,
  "& li": {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.3rem 1rem",
    alignItems: "baseline",
    paddingBlock: "0.8rem",
    borderBottom: `1px dashed ${color.border}`,
  },
  "& time": { margin: 0 },
});

const badgeStyle = css({
  fontSize: "0.75rem",
  padding: "0.1rem 0.5rem",
  borderRadius: "999px",
  border: `1px solid ${color.border}`,
  color: color.muted,
});
