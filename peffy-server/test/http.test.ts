import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRefundAgent, type RefundAgent } from "../src/agent.ts";
import { createHttpServer } from "../src/http.ts";
import { scriptedModel } from "./scripted-model.ts";

const TOKEN = "test-only-".repeat(4);
let agent: RefundAgent;
let server: ReturnType<typeof createHttpServer>;
let base: string;

beforeEach(async () => {
  agent = createRefundAgent(scriptedModel);
  server = createHttpServer(agent, TOKEN, { chat: 5, manager: 10 });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  agent.close();
});

async function call(path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(body !== undefined && { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}
const manager = { authorization: `Bearer ${TOKEN}` };

describe("http", () => {
  it("holds, then pays on the manager's approval", async () => {
    const held = await call("/chat", { message: "refund order 1002" });
    expect(held.body.status).toBe("held");
    const [waiting] = (await call("/manager/held", undefined, manager)).body;
    // The customer must not learn the ID, let alone the approval token.
    expect(JSON.stringify(held.body)).not.toContain(waiting.id);
    expect((await call(`/manager/held/${waiting.id}`, { approve: true }, manager)).body.status).toBe("done");
    expect((await call(`/manager/held/${waiting.id}`, { approve: true }, manager)).status).toBe(404);
  });

  it.each<Record<string, string>>([{}, { authorization: "Bearer wrong" }, { authorization: TOKEN }])("keeps strangers out of manager routes: %o", async (headers) => {
    await call("/chat", { message: "refund order 1002" });
    const id = agent.manager.held()[0]!.id;
    expect((await call(`/manager/held/${id}`, { approve: true }, headers)).status).toBe(401);
    expect((await call("/manager/kill", { killed: true }, headers)).status).toBe(401);
    expect((await call("/manager/ledger", undefined, headers)).status).toBe(401);
    expect(agent.manager.held()).toHaveLength(1);
  });

  it("rejects bad input", async () => {
    expect((await call("/chat", { message: "" })).status).toBe(400);
    expect((await call("/chat", { message: "hi", customerId: "someone-else" })).status).toBe(400);
    expect((await call("/chat", { message: "x".repeat(5000) })).status).toBe(413);
    expect((await call("/chat", { message: "hi" }, { "content-type": "text/plain" })).status).toBe(415);
    expect((await call("/nope")).status).toBe(404);
  });

  it("limits chat and token guessing", async () => {
    for (let i = 0; i < 5; i++) expect((await call("/chat", { message: "hi" })).status).toBe(200);
    expect((await call("/chat", { message: "hi" })).status).toBe(429);
    for (let i = 0; i < 10; i++) expect((await call("/manager/held")).status).toBe(401);
    expect((await call("/manager/held", undefined, manager)).status).toBe(429);
  });

  it("refuses to start with a weak manager token", () => {
    expect(() => createHttpServer(agent, "")).toThrow(/MANAGER_TOKEN/);
  });
});
