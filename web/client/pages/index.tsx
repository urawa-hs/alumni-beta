/**
 * トップページ。現行サイト（sandbox.urako-tama.com）の構成を写している:
 * About（写真と紹介ページへのリンク）、News、Links、Contact。
 */

import { css, type Handle } from "@remix-run/component";

import { base } from "../base.ts";
import { NewsList } from "../islands/news_list.tsx";
import { routes } from "../routes.ts";
import { sectionHeadingStyle } from "../theme.ts";
import { color } from "../tokens.ts";

export const title = "埼玉県立浦和高等学校同窓会";
export const description =
  "埼玉県立浦和高等学校同窓会（Urawa High School Alumni Association）の会員サイト（試験運用中）。";

/** The shell places the sign-in island, so every page boots the runtime. */
export const hydrate = true;

const aboutLinks = [
  { label: "会長ご挨拶", href: () => routes.about.message.href() },
  { label: "同窓会概要", href: () => routes.about.overview.href() },
  { label: "役員一覧", href: () => routes.about.member.href() },
  { label: "支部情報", href: () => routes.about.branch.href() },
  { label: "沿革", href: () => routes.about.history.href() },
];

const externalLinks = [
  { label: "note", href: "https://note.com/urawa_hs_alumni" },
  { label: "浦和高校HP", href: "https://urawa-h.spec.ed.jp/" },
  { label: "旧同窓会HP", href: "http://urako-tama.com/" },
];

export default function Home(_handle: Handle) {
  return () => (
    <>
      <section mix={aboutGridStyle}>
        <img
          mix={heroStyle}
          src={`${base}/static/img/hero.webp`}
          alt="麗和会館（旧制浦和中学校の校舎）"
          width="1280"
          height="612"
        />
        <div>
          <h2 mix={sectionHeadingStyle}>About</h2>
          <ul mix={linkListStyle}>
            {aboutLinks.map((link) => (
              <li key={link.label}>
                <a href={link.href()}>{link.label}</a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section mix={sectionStyle}>
        <h2 mix={sectionHeadingStyle}>News</h2>
        <NewsList limit={5} />
        <p mix={moreStyle}>
          <a href={routes.news.href()}>All News</a>
        </p>
      </section>

      <section mix={sectionStyle}>
        <h2 mix={sectionHeadingStyle}>Links</h2>
        <ul mix={cardsStyle}>
          {externalLinks.map((link) => (
            <li key={link.label}>
              <a href={link.href} target="_blank" rel="noopener">
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section mix={sectionStyle}>
        <h2 mix={sectionHeadingStyle}>Contact</h2>
        <p>
          同窓会に関するお問い合わせは、事務局（
          <a href="mailto:urako-ob@u.email.ne.jp">urako-ob@u.email.ne.jp</a>
          ）までメールにてお願いいたします。
        </p>
      </section>
    </>
  );
}

const aboutGridStyle = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(16rem, 1fr))",
  gap: "2.5rem",
  alignItems: "start",
  marginBlock: "2rem 3rem",
});

const heroStyle = css({
  width: "100%",
  height: "auto",
  aspectRatio: "1 / 1",
  objectFit: "cover",
  borderRadius: "0.5rem",
});

const linkListStyle = css({
  listStyle: "none",
  padding: 0,
  margin: 0,
  "& li": { borderBottom: `1px dashed ${color.border}` },
  "& a": {
    display: "flex",
    justifyContent: "space-between",
    padding: "1.1rem 0.25rem",
    color: color.fg,
    textDecoration: "none",
  },
  "& a::after": {
    content: '"●"',
    fontSize: "0.5rem",
    color: color.accent,
    alignSelf: "center",
  },
  "& a:hover": { color: color.accent },
});

const sectionStyle = css({ marginBlock: "3rem" });

const moreStyle = css({ textAlign: "right", marginTop: "0.5rem" });

const cardsStyle = css({
  listStyle: "none",
  padding: 0,
  margin: 0,
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(10rem, 1fr))",
  gap: "0.25rem",
  "& a": {
    display: "block",
    textAlign: "center",
    padding: "2rem 1rem",
    borderRadius: "0.25rem",
    background: "linear-gradient(#a8c8e8, #eef2f8)",
    color: "#1f2f45",
    textDecoration: "none",
  },
  "& a:hover": { opacity: 0.85 },
});
