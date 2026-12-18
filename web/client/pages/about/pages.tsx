/**
 * 同窓会紹介ページ（/about/*）。本文は `content/about.ts` にあり、ここは見た目だけを持つ。
 *
 * 5 ページとも同じ形の page module なので、1 ファイルにまとめて `aboutPages` として出す。
 * `server/router.tsx` がこれを routes.about の各ルートに割り当てる。
 */

import { css, type Handle, type RemixNode } from "@remix-run/component";

import { base } from "../../base.ts";
import { about } from "../../content/about.ts";
import type { PageModule } from "../../layout.tsx";
import { sectionHeadingStyle } from "../../theme.ts";
import { color } from "../../tokens.ts";

const SITE = "埼玉県立浦和高等学校同窓会";

function page(
  heading: string,
  description: string,
  body: () => RemixNode,
): PageModule {
  return {
    title: `${heading} — ${SITE}`,
    description,
    hydrate: true,
    default: (_handle: Handle) => () => (
      <article>
        <h1 mix={sectionHeadingStyle}>{heading}</h1>
        {body()}
      </article>
    ),
  };
}

const message = page(
  "会長ご挨拶",
  `${about.message.speaker}のご挨拶。`,
  () => (
    <>
      <div mix={messageHeadStyle}>
        <img
          src={`${base}/static/img/chairman.webp`}
          alt="村井満 会長"
          width="320"
          height="271"
        />
        <p mix={speakerStyle}>{about.message.speaker}</p>
      </div>
      {about.message.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
      <p mix={signatureStyle}>
        {about.message.signature.map((line, i) => (
          <span key={i}>
            {line}
            <br />
          </span>
        ))}
      </p>
    </>
  ),
);

const overview = page(
  "同窓会概要",
  "埼玉県立浦和高等学校同窓会の事務局・目的・事業。",
  () => (
    <dl mix={definitionStyle}>
      {about.overview.map(([label, lines]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {lines.map((line, i) => (
              <span key={i}>
                {line}
                <br />
              </span>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  ),
);

const member = page(
  "役員一覧",
  "埼玉県立浦和高等学校同窓会の役員一覧。",
  () => (
    <>
      {about.members.map(([role, names]) => (
        <section key={role} mix={groupStyle}>
          <h2>{role}</h2>
          <ul mix={namesStyle}>
            {names.map((name) => <li key={name}>{name}</li>)}
          </ul>
        </section>
      ))}
    </>
  ),
);

const branch = page(
  "支部情報",
  "地域・職域同窓会、期別同窓会、部活OB会の一覧。",
  () => (
    <>
      {about.branches.map(([kind, names]) => (
        <section key={kind} mix={groupStyle}>
          <h2>{kind}</h2>
          <ul mix={namesStyle}>
            {names.map((name) => <li key={name}>{name}</li>)}
          </ul>
        </section>
      ))}
    </>
  ),
);

const history = page(
  "沿革",
  "浦和中学校同窓会の発足から現在までの歩み。",
  () => (
    <ol mix={timelineStyle}>
      {about.history.map(([year, events]) => (
        <li key={year}>
          <h2>{year}</h2>
          <dl>
            {events.map(([date, text]) => (
              <div key={date + text}>
                <dt>{date}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ol>
  ),
);

export const aboutPages = { message, overview, member, branch, history };

// --- styles -----------------------------------------------------------------

const messageHeadStyle = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "end",
  gap: "1.5rem",
  marginBlock: "1.5rem",
  "& img": {
    width: "min(20rem, 100%)",
    height: "auto",
    borderRadius: "0.5rem",
  },
});

const speakerStyle = css({ fontSize: "1.2rem", letterSpacing: "0.1em" });

const signatureStyle = css({ textAlign: "right", marginTop: "2rem" });

const definitionStyle = css({
  "& > div": {
    display: "grid",
    gridTemplateColumns: "8rem 1fr",
    gap: "1rem",
    paddingBlock: "1rem",
    borderBottom: `1px dashed ${color.border}`,
  },
  "& dt": { fontWeight: 600 },
  "& dd": { margin: 0 },
});

const groupStyle = css({
  marginBlock: "2rem",
  "& h2": {
    fontSize: "1.1rem",
    borderBottom: `1px solid ${color.border}`,
    paddingBottom: "0.3rem",
  },
});

const namesStyle = css({
  listStyle: "none",
  padding: 0,
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(11rem, 1fr))",
  gap: "0.4rem 1rem",
});

const timelineStyle = css({
  listStyle: "none",
  padding: 0,
  "& > li": {
    display: "grid",
    gridTemplateColumns: "6rem 1fr",
    gap: "1rem",
    paddingBlock: "1rem",
    borderBottom: `1px dashed ${color.border}`,
  },
  "& h2": { fontSize: "1.1rem", margin: 0 },
  "& dl": { margin: 0 },
  "& dl > div": { display: "grid", gridTemplateColumns: "6rem 1fr" },
  "& dt": { color: color.muted },
  "& dd": { margin: 0, marginBottom: "0.4rem" },
});
