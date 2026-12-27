/**
 * トップページと `/news` の「お知らせ」: 委員会が公開したサイトの記事と、各団体のお知らせを
 * 合わせて新しい順に並べる。ID は UUIDv7 でどちらの表でも重ならないので、一つの ID で
 * どちらからでも引ける（記事ページ `/article?id=` はどちらも同じように見せる）。
 */

import { findAnnouncement, listAllAnnouncements } from "./announcements.ts";
import { findPublished, listPublished, type Visibility } from "./articles.ts";
import type { D1Like } from "./db/mod.ts";

export interface NewsItem {
  id: string;
  title: string;
  body: string;
  visibility: Visibility;
  publishedAt: number;
  /** 団体のお知らせなら、その団体。サイトの記事なら `null`。 */
  group: { id: string; name: string } | null;
}

export async function newsFeed(
  db: D1Like,
  viewerIsMember: boolean,
  limit = 20,
): Promise<NewsItem[]> {
  const [articles, announcements] = await Promise.all([
    listPublished(db, viewerIsMember, limit),
    listAllAnnouncements(db, viewerIsMember, limit),
  ]);
  const items: NewsItem[] = [
    ...articles.map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      visibility: a.visibility,
      publishedAt: a.publishedAt ?? a.updatedAt,
      group: null,
    })),
    ...announcements.map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      visibility: a.visibility,
      publishedAt: a.createdAt,
      group: { id: a.groupId, name: a.groupName },
    })),
  ];
  return items
    .sort((x, y) => y.publishedAt - x.publishedAt)
    .slice(0, limit);
}

export async function findNews(
  db: D1Like,
  id: string,
  viewerIsMember: boolean,
): Promise<NewsItem | null> {
  const article = await findPublished(db, id, viewerIsMember);
  if (article) {
    return {
      id: article.id,
      title: article.title,
      body: article.body,
      visibility: article.visibility,
      publishedAt: article.publishedAt ?? article.updatedAt,
      group: null,
    };
  }
  const a = await findAnnouncement(db, id, viewerIsMember);
  return a
    ? {
      id: a.id,
      title: a.title,
      body: a.body,
      visibility: a.visibility,
      publishedAt: a.createdAt,
      group: { id: a.groupId, name: a.groupName },
    }
    : null;
}
