import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Label } from "../src/classifier.ts";

export interface Example { text: string; label: Label; source: string }

function parseCsv(file: string): Record<string, string>[] {
  const rows: string[][] = [[""]];
  let quoted = false;
  const text = readFileSync(file, "utf8");
  for (let i = 0; i < text.length; i++) {
    const row = rows.at(-1)!;
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') row[row.length - 1] += c;
      else if (text[i + 1] === '"') { row[row.length - 1] += c; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  const [head, ...body] = rows.filter((r) => r.length > 1);
  return body.map((r) => Object.fromEntries(head!.map((name, i) => [name, r[i] ?? ""])));
}

const LOOKUP = new Set(["track_order", "track_refund", "delivery_period", "order_status", "Refund_not_showing_up"]);
const label = (intent: string): Label =>
  intent === "get_refund" || intent === "request_refund" ? "refund" : LOOKUP.has(intent) ? "lookup_order" : "unclear";

/** Reads the three public datasets. `heldOut` rows are never trained on. */
export function publicData(dir: string): { train: Example[]; heldOut: Example[] } {
  const bitext = parseCsv(join(dir, "customer-support-llm-chatbot-training-dataset/data/Bitext_Sample_Customer_Support_Training_Dataset_27K_responses-v11.csv"))
    .map((r) => ({ text: r.instruction!.replace(/\{\{Order Number\}\}/g, "1234").replace(/\{\{.*?\}\}/g, ""), label: label(r.intent!), source: "bitext" }));
  const banking = (split: string) =>
    parseCsv(join(dir, `task-specific-datasets/banking_data/${split}.csv`))
      .map((r) => ({ text: r.text!.trim(), label: label(r.category!), source: "banking77" }))
      // This category mixes in plain cancellations, which Peffy can't do.
      .filter((e) => e.label !== "refund" || /refund|money back|return|reimburs/i.test(e.text));
  const clinc = JSON.parse(readFileSync(join(dir, "oos-eval/data/data_full.json"), "utf8")) as Record<string, [string, string][]>;
  const fromClinc = (split: string) => clinc[split]!.map(([text, intent]) => ({ text, label: label(intent), source: "clinc150" }));
  const unique = [...new Map(bitext.map((e) => [e.text, e])).values()];
  return {
    train: [...unique, ...banking("train"), ...fromClinc("train"), ...fromClinc("oos_train")],
    heldOut: [...banking("test"), ...fromClinc("test"), ...fromClinc("oos_test")],
  };
}
