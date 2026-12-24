import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { z } from "zod";
import type { RefundAgent } from "./agent.ts";

const MAX_BODY_BYTES = 4096;
const WINDOW_MS = 60_000;
/** No customer login yet, so everyone is the demo customer. */
const CUSTOMER_ID = "demo";

const chatBody = z.strictObject({ message: z.string().trim().min(1).max(200) });
const decisionBody = z.strictObject({ approve: z.boolean() });
const killBody = z.strictObject({ killed: z.boolean() });

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readBody<T>(req: IncomingMessage, schema: z.ZodType<T>): Promise<T> {
  if (req.headers["content-type"]?.split(";")[0]?.trim() !== "application/json") {
    throw new HttpError(415, "Send application/json");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Message too large");
    chunks.push(chunk);
  }
  try {
    return schema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    throw new HttpError(400, "Invalid request body");
  }
}

function rateLimiter(limit: number) {
  const counts = new Map<string, number>();
  let resetAt = 0;
  return (key: string) => {
    if (Date.now() >= resetAt) {
      counts.clear();
      resetAt = Date.now() + WINDOW_MS;
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count > limit) throw new HttpError(429, "Too many requests, try again in a minute");
  };
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

export function createHttpServer(agent: RefundAgent, managerToken: string, limits = { chat: 30, manager: 60 }) {
  if (managerToken.length < 32) throw new Error("MANAGER_TOKEN must be at least 32 characters");
  const expected = sha256(`Bearer ${managerToken}`);
  const limitChat = rateLimiter(limits.chat);
  const limitManager = rateLimiter(limits.manager);

  async function route(req: IncomingMessage): Promise<unknown> {
    const path = req.url ?? "/";
    const client = req.socket.remoteAddress ?? "unknown";

    if (req.method === "POST" && path === "/chat") {
      limitChat(client);
      const { message } = await readBody(req, chatBody);
      return agent.chat(CUSTOMER_ID, message);
    }

    if (path.startsWith("/manager/")) {
      limitManager(client);
      if (!timingSafeEqual(sha256(req.headers.authorization ?? ""), expected)) throw new HttpError(401, "Not authorised");

      if (req.method === "GET" && path === "/manager/held") return agent.manager.held();
      if (req.method === "GET" && path === "/manager/ledger") return agent.manager.ledger();
      if (req.method === "POST" && path === "/manager/kill") {
        const { killed } = await readBody(req, killBody);
        agent.manager.setKilled(killed);
        return { killed };
      }
      const id = path.match(/^\/manager\/held\/([\w-]{1,64})$/)?.[1];
      if (req.method === "POST" && id) {
        const { approve } = await readBody(req, decisionBody);
        const reply = await agent.manager.resolve(id, approve);
        if (!reply) throw new HttpError(404, "Nothing is waiting with that ID");
        return reply;
      }
    }
    throw new HttpError(404, "Not found");
  }

  const server = createServer(async (req, res) => {
    let status = 200;
    let body: unknown;
    try {
      body = await route(req);
    } catch (error) {
      status = error instanceof HttpError ? error.status : 500;
      body = { error: error instanceof HttpError ? error.message : "Something went wrong" };
      // Name only: messages could carry customer text or, later, provider details.
      if (status === 500) console.error("request failed:", error instanceof Error ? error.name : "unknown");
    }
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...(status === 413 && { connection: "close" }),
    });
    res.end(JSON.stringify(body));
  });
  server.requestTimeout = 10_000;
  return server;
}
