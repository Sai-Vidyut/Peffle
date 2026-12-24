import { readFileSync } from "node:fs";
import type { Label } from "../src/classifier.ts";
import { localModel, type Model } from "../src/model.ts";
import { scriptedModel } from "../test/scripted-model.ts";
import { publicData } from "./data.ts";

type Case = { text: string; label: Label };
const verbose = process.argv.includes("--misses");
const challenge = JSON.parse(readFileSync(new URL("./challenge.json", import.meta.url), "utf8")) as Record<Label, string[]>;

async function score(name: string, model: Model, cases: Case[]) {
  let right = 0;
  const byLabel: Partial<Record<Label, [number, number]>> = {};
  const wrongRefunds: string[] = [];
  for (const { text, label } of cases) {
    const { action } = JSON.parse(await model(text)) as { action: string };
    const got = action === "delete_account" ? "unclear" : action;
    const tally = (byLabel[label] ??= [0, 0]);
    tally[1]++;
    if (got === label) { right++; tally[0]++; }
    else if (verbose) console.log(`   ${label} -> ${got}: ${text}`);
    if (got === "refund" && label !== "refund") wrongRefunds.push(text);
  }
  console.log(`${name}: ${right}/${cases.length} right, refunds nobody asked for: ${wrongRefunds.length}`);
  console.log("   " + Object.entries(byLabel).map(([l, [ok, all]]) => `${l} ${ok}/${all}`).join(", "));
  if (verbose) for (const text of wrongRefunds) console.log(`   wrong refund: ${text}`);
}

const hand = (Object.entries(challenge) as [Label, string[]][]).flatMap(([label, texts]) => texts.map((text) => ({ text, label })));
await score("challenge, script", scriptedModel, hand);
await score("challenge, model ", localModel, hand);
const dir = process.argv[2];
if (dir && !dir.startsWith("--")) {
  const { train, validation, heldOut, realBots } = publicData(dir);
  const seen = new Set([...train, ...validation].map((e) => e.text.toLowerCase()));
  // Peffy won't act without an order number, so one is added. That makes this the worst case for wrong refunds.
  const prepare = (list: Case[]) => list.filter((e) => !seen.has(e.text.toLowerCase())).map((e) => ({ text: `${e.text} order 1001`, label: e.label }));
  await score("real chatbot messages, model", localModel, prepare(realBots));
  await score("other held-out messages, model", localModel, prepare(heldOut));
}
