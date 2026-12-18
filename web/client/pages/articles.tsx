/**
 * お知らせ（記事）まわりのページ: 一覧、一つの記事、提案、ホームページ委員会。
 * 中身はどれも island が API から読む（静的に書き出すので、記事の id はクエリで渡す）。
 */

import type { Handle } from "@remix-run/component";

import { ArticleView } from "../islands/article_view.tsx";
import { Committee } from "../islands/committee.tsx";
import { NewsList } from "../islands/news_list.tsx";
import { Proposal } from "../islands/proposal.tsx";
import type { PageModule } from "../layout.tsx";
import { sectionHeadingStyle } from "../theme.ts";

const SITE = "埼玉県立浦和高等学校同窓会";

export const NewsPage: PageModule = {
  title: `お知らせ — ${SITE}`,
  description: "埼玉県立浦和高等学校同窓会からのお知らせ。",
  hydrate: true,
  default: (_handle: Handle) => () => (
    <>
      <h1 mix={sectionHeadingStyle}>News</h1>
      <NewsList />
    </>
  ),
};

export const ArticlePage: PageModule = {
  title: `お知らせ — ${SITE}`,
  description: "埼玉県立浦和高等学校同窓会からのお知らせ。",
  hydrate: true,
  default: (_handle: Handle) => () => <ArticleView />,
};

export const ProposePage: PageModule = {
  title: `記事の提案 — ${SITE}`,
  description: "お知らせに載せる記事を提案する。",
  hydrate: true,
  members: true,
  default: (_handle: Handle) => () => <Proposal />,
};

export const CommitteePage: PageModule = {
  title: `ホームページ委員会 — ${SITE}`,
  description: "記事の提案を吟味するホームページ委員会のページ。",
  hydrate: true,
  members: true,
  default: (_handle: Handle) => () => <Committee />,
};
