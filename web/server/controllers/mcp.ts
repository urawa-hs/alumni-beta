/**
 * Remote MCP サーバ（`POST /mcp`、Streamable HTTP の JSON 応答だけ）。
 *
 * 会員が手元の AI エージェントから記事を提案するための入口。認可は id.urako.jp の OAuth 2.1
 * 認可サーバに任せ、ここは保護されたリソース（RFC 9728）として振る舞う:
 *
 * - `GET /.well-known/oauth-protected-resource`（と `/mcp` 付きの同じもの）で、認可サーバが
 *   id.urako.jp であることを知らせる
 * - `Authorization: Bearer` のアクセストークン（id.urako.jp が ES256 で署名した JWT）を、
 *   IdP の JWKS・`iss`・`aud`（この MCP サーバの URL）で検証する。`sub` は id.urako.jp の
 *   ユーザー ID で、ブラウザのログインと同じものなので、会員が引ける
 * - トークンが無い・不正なら 401 と `WWW-Authenticate`（`resource_metadata` 付き）
 *
 * セッションは持たない。リクエストごとに JSON-RPC を一つ処理して JSON で返す。
 */

import { createRemoteJWKSet, jwtVerify } from "jose";

import { getConfig } from "../config.ts";
import {
  addComment,
  findArticle,
  listByProposer,
  listComments,
  listPublished,
  proposeArticle,
} from "../lib/articles.ts";
import { getDb } from "../lib/db/mod.ts";
import { findMemberBySub, type Member } from "../lib/members.ts";
import { articleInput } from "./api/articles.ts";

const { idpOrigin } = getConfig();
const idpJwks = createRemoteJWKSet(
  new URL("/.well-known/jwks.json", idpOrigin),
);

export const MCP_PATH = "/mcp";
const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

/** この MCP サーバの識別子（トークンの `aud`）。 */
export const resourceOf = (origin: string) => `${origin}${MCP_PATH}`;

/** RFC 9728 のメタデータ。 */
export function protectedResourceMetadata(request: Request): Response {
  const origin = new URL(request.url).origin;
  return Response.json({
    resource: resourceOf(origin),
    authorization_servers: [idpOrigin],
    scopes_supported: ["mcp"],
    bearer_methods_supported: ["header"],
    resource_name: "埼玉県立浦和高等学校同窓会 会員サイト",
  }, {
    headers: {
      "cache-control": "public, max-age=3600",
      "access-control-allow-origin": "*",
    },
  });
}

function unauthorized(origin: string, error?: string): Response {
  const params = [
    `resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
    `scope="mcp"`,
  ];
  if (error) params.push(`error="${error}"`);
  return new Response(
    JSON.stringify({ error: error ?? "unauthorized" }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": `Bearer ${params.join(", ")}`,
      },
    },
  );
}

/** アクセストークンを検証して `sub` を返す。だめなら `null`。 */
export async function verifyAccessToken(
  token: string,
  origin: string,
  keys: Parameters<typeof jwtVerify>[1] = idpJwks,
): Promise<string | null> {
  try {
    const resource = resourceOf(origin);
    const { payload } = await jwtVerify(token, keys as never, {
      issuer: idpOrigin,
      audience: [resource, `${resource}/`],
    });
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

// --- JSON-RPC ------------------------------------------------------------------

interface RpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const result = (id: RpcRequest["id"], value: unknown) => ({
  jsonrpc: "2.0",
  id,
  result: value,
});

const rpcError = (id: RpcRequest["id"], code: number, message: string) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
});

const textContent = (text: string, isError = false) => ({
  content: [{ type: "text", text }],
  ...(isError ? { isError: true } : {}),
});

const visibilitySchema = {
  type: "string",
  enum: ["public", "members"],
  description: "public = 誰でも読める / members = 会員だけ。既定は public",
};

export const TOOLS = [
  {
    name: "propose_article",
    title: "記事を提案する",
    description:
      "同窓会サイトの「お知らせ」に載せる記事を提案する。提案はホームページ委員会が吟味し、承認されるとトップページに公開される。提案した直後は公開されない。",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "題名（100文字まで）" },
        body: {
          type: "string",
          description: "本文（プレーンテキスト、20000文字まで）",
        },
        visibility: visibilitySchema,
      },
      required: ["title", "body"],
    },
  },
  {
    name: "list_my_proposals",
    title: "自分の提案の一覧",
    description:
      "自分が提案した記事と、その状態（proposed=吟味中、published=公開中、rejected=見送り、withdrawn=取り下げ）、委員会からのひとこと。",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_proposal",
    title: "提案の詳細",
    description: "自分の提案一つの全文、状態、委員会とのやりとり（意見）。",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "記事の ID" } },
      required: ["id"],
    },
  },
  {
    name: "comment_on_proposal",
    title: "提案に意見を書く",
    description: "自分の提案に、委員会への返事や補足を書く。",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "記事の ID" },
        body: { type: "string", description: "意見（4000文字まで）" },
      },
      required: ["id", "body"],
    },
  },
  {
    name: "list_news",
    title: "公開中のお知らせ",
    description: "サイトに公開中のお知らせ（会員限定を含む）の題名と日付。",
    inputSchema: { type: "object", properties: {} },
  },
] as const;

const date = (ms: number | null) =>
  ms ? new Date(ms).toISOString().slice(0, 10) : "";

async function callTool(
  member: Member,
  name: string,
  args: Record<string, unknown>,
  origin: string,
) {
  const db = await getDb();
  switch (name) {
    case "propose_article": {
      const input = articleInput(args);
      if (typeof input === "string") return textContent(input, true);
      const id = await proposeArticle(db, member, input, "mcp");
      return textContent(
        `提案しました（ID: ${id}）。ホームページ委員会が吟味します。状況は list_my_proposals か ${origin}/propose?id=${id} で確認できます。`,
      );
    }
    case "list_my_proposals": {
      const mine = await listByProposer(db, member);
      if (mine.length === 0) return textContent("まだ提案はありません。");
      return textContent(
        mine.map((a) =>
          `- ${a.title}（ID: ${a.id}、${a.status}、${a.visibility}、${
            date(a.createdAt)
          }）${a.reviewNote ? `\n  委員会から: ${a.reviewNote}` : ""}`
        ).join("\n"),
      );
    }
    case "get_proposal": {
      const article = await findArticle(db, String(args.id ?? ""));
      if (!article || article.proposedBy !== member.id) {
        return textContent("自分の提案の中に、その ID はありません。", true);
      }
      const comments = await listComments(db, article.id);
      return textContent(
        [
          `# ${article.title}`,
          `状態: ${article.status} / 公開範囲: ${article.visibility} / 提案日: ${
            date(article.createdAt)
          }`,
          article.reviewNote ? `委員会から: ${article.reviewNote}` : "",
          "",
          article.body,
          "",
          comments.length
            ? "## 意見\n" +
              comments.map((c) =>
                `- ${c.memberName}（${date(c.createdAt)}）: ${c.body}`
              ).join("\n")
            : "（意見はまだありません）",
        ].filter((line, i) => line !== "" || i > 2).join("\n"),
      );
    }
    case "comment_on_proposal": {
      const article = await findArticle(db, String(args.id ?? ""));
      if (!article || article.proposedBy !== member.id) {
        return textContent("自分の提案の中に、その ID はありません。", true);
      }
      const body = typeof args.body === "string" ? args.body.trim() : "";
      if (!body || body.length > 4000) {
        return textContent("意見を入力してください（4000文字まで）。", true);
      }
      await addComment(db, member, article.id, body);
      return textContent("書きました。");
    }
    case "list_news": {
      const news = await listPublished(db, true);
      if (news.length === 0) {
        return textContent("公開中のお知らせはありません。");
      }
      return textContent(
        news.map((a) =>
          `- ${date(a.publishedAt)} ${a.title}${
            a.visibility === "members" ? "（会員限定）" : ""
          } ${origin}/article?id=${a.id}`
        ).join("\n"),
      );
    }
    default:
      return null;
  }
}

async function handleRpc(
  message: RpcRequest,
  member: Member | null,
  origin: string,
): Promise<object | null> {
  const isNotification = message.id === undefined;
  switch (message.method) {
    case "initialize": {
      const requested = String(message.params?.protocolVersion ?? "");
      return result(message.id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(requested)
          ? requested
          : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: "urako-alumni",
          title: "浦和高校同窓会 会員サイト",
          version: "0.1.0",
        },
        instructions:
          "埼玉県立浦和高等学校同窓会の会員サイト。propose_article でお知らせの記事を提案できる。提案はホームページ委員会が吟味してから公開される。",
      });
    }
    case "ping":
      return result(message.id, {});
    case "tools/list":
      return result(message.id, { tools: TOOLS });
    case "tools/call": {
      if (!member) {
        return result(
          message.id,
          textContent(
            "会員ではありません。同窓会の会員から招待 URL をもらって登録してください。",
            true,
          ),
        );
      }
      const name = String(message.params?.name ?? "");
      const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
      const out = await callTool(member, name, args, origin);
      return out
        ? result(message.id, out)
        : rpcError(message.id, -32602, `unknown tool: ${name}`);
    }
    default:
      if (isNotification) return null;
      return rpcError(
        message.id,
        -32601,
        `method not found: ${message.method}`,
      );
  }
}

/** `POST /mcp`（と、受け付けない `GET` / `DELETE`）。 */
export async function mcpHandler(
  request: Request,
  keys?: Parameters<typeof jwtVerify>[1],
): Promise<Response> {
  const origin = new URL(request.url).origin;
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { allow: "POST" } });
  }

  const auth = request.headers.get("authorization") ?? "";
  const token = auth.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return unauthorized(origin);
  const sub = await verifyAccessToken(token, origin, keys);
  if (!sub) return unauthorized(origin, "invalid_token");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(rpcError(null, -32700, "parse error"), {
      status: 400,
    });
  }

  const member = await findMemberBySub(await getDb(), sub);
  const messages = Array.isArray(body) ? body : [body];
  const replies = [];
  for (const message of messages) {
    if (!message || typeof message !== "object" || !("method" in message)) {
      // クライアントからの応答など、こちらが返すものの無いメッセージ。
      continue;
    }
    const reply = await handleRpc(message as RpcRequest, member, origin);
    if (reply) replies.push(reply);
  }
  if (replies.length === 0) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? replies : replies[0]);
}
