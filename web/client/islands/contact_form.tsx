/**
 * ContactForm — トップページの「お問い合わせ」。ログイン不要で送れ、ホームページ委員会が
 * `/committee` で受け取る。
 *
 * 静的配信だけの環境（API の無い Pages）では送信に失敗するので、そのときは事務局のメール
 * アドレスを案内する。
 */

import { clientEntry, css, type Handle, on } from "@remix-run/component";

import { routes } from "../routes.ts";
import { actionStyle, alertStyle, metaStyle, primaryStyle } from "../theme.ts";
import { color, radius } from "../tokens.ts";

const OFFICE_EMAIL = "urako-ob@u.email.ne.jp";

export const ContactForm = clientEntry(
  import.meta.url,
  function ContactForm(handle: Handle) {
    let state: "idle" | "sending" | "sent" = "idle";
    let error: string | null = null;

    const onSubmit = (event: SubmitEvent) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const data = new FormData(form);
      state = "sending";
      error = null;
      handle.update();
      void (async () => {
        try {
          const res = await fetch(routes.api.contact.create.href(), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              name: data.get("name"),
              email: data.get("email"),
              body: data.get("body"),
              website: data.get("website"),
            }),
          });
          if (!res.ok) {
            const problem = await res.json().catch(() => null) as
              | { detail?: string }
              | null;
            throw new Error(
              problem?.detail ??
                `送信できませんでした。お手数ですが ${OFFICE_EMAIL} へメールでお送りください。`,
            );
          }
          form.reset();
          state = "sent";
        } catch (e) {
          error = (e as Error).message;
          state = "idle";
        }
        handle.update();
      })();
    };

    return () => {
      if (state === "sent") {
        return (
          <p role="status" data-kind="success" mix={alertStyle}>
            お問い合わせを受け付けました。担当の委員会からメールでお返事します。
          </p>
        );
      }
      return (
        <form
          mix={[formStyle, on<HTMLFormElement, "submit">("submit", onSubmit)]}
        >
          <p mix={metaStyle}>
            同窓会に関するお問い合わせは、こちらのフォームからお送りください。ホームページ委員会が受け付け、メールでお返事します。
          </p>
          <label>
            お名前
            <input name="name" required maxLength={60} autoComplete="name" />
          </label>
          <label>
            返信先のメールアドレス
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
            />
          </label>
          <label>
            お問い合わせの内容
            <textarea name="body" rows={6} required maxLength={4000}>
            </textarea>
          </label>
          {/* 人には見えない欄。機械が埋めたら送信を捨てる（server/controllers/api/contact.ts）。 */}
          <label mix={trapStyle} aria-hidden="true">
            ウェブサイト
            <input name="website" tabIndex={-1} autoComplete="off" />
          </label>
          {error
            ? <p role="alert" data-kind="error" mix={alertStyle}>{error}</p>
            : null}
          <p>
            <button
              type="submit"
              disabled={state === "sending"}
              mix={[actionStyle, primaryStyle]}
            >
              {state === "sending" ? "送信中…" : "送信する"}
            </button>
          </p>
        </form>
      );
    };
  },
);

const formStyle = css({
  display: "grid",
  gap: "0.9rem",
  maxWidth: "36rem",
  "& label": { display: "grid", gap: "0.3rem" },
  "& input, & textarea": {
    font: "inherit",
    padding: "0.5rem 0.6rem",
    border: `1px solid ${color.border}`,
    borderRadius: radius.md,
    background: color.bg,
    color: color.fg,
  },
  "& p": { margin: 0 },
});

const trapStyle = css({
  position: "absolute",
  left: "-10000px",
  width: "1px",
  height: "1px",
  overflow: "hidden",
});
