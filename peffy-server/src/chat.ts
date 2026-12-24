import { createInterface } from "node:readline/promises";
import { createRefundAgent } from "./agent.ts";
import { localModel } from "./model.ts";

const agent = createRefundAgent(localModel);
const { manager } = agent;
const HELP = "Manager commands: /held, /approve, /deny, /off, /on, /log. Ctrl+C to leave.";

/** Commands play the manager. On a real server these sit behind a login. */
async function command(name: string): Promise<string> {
  const first = manager.held()[0];
  switch (name) {
    case "/held":
      return manager.held().map((h) => `#${h.orderId} ${h.item}, ₹${h.amount}`).join("\n") || "Nothing is waiting.";
    case "/approve":
    case "/deny":
      return (first && (await manager.resolve(first.id, name === "/approve"))?.text) || "Nothing is waiting.";
    case "/off":
    case "/on":
      manager.setKilled(name === "/off");
      return name === "/off" ? "Peffy is switched off." : "Peffy is back on.";
    case "/log":
      return manager.ledger().map((e) => [e.status, e.action, e.orderId && `#${e.orderId}`, e.rule].filter(Boolean).join("  ")).join("\n") || "Nothing yet.";
    default:
      return HELP;
  }
}

const terminal = createInterface({ input: process.stdin, output: process.stdout, prompt: "you:   " });
console.log(`Chat with Peffy. Try "refund order 1001".\n${HELP}\n`);
terminal.prompt();
for await (const line of terminal) {
  const text = line.trim().slice(0, 200);
  if (text) {
    const reply = text.startsWith("/") ? await command(text) : (await agent.chat("demo", text)).text;
    console.log(`peffy: ${reply}`);
  }
  terminal.prompt();
}
agent.close();
