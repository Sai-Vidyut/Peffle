import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Label } from "../src/classifier.ts";

export interface Example {
  text: string;
  label: Label;
  source: string;
  /** The dataset's own, finer category. Learning it as a side task teaches the model more than four labels can. */
  intent: string;
}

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
const REPLIES: Record<string, Label> = {
  check_refund_policy: "policy",
  contact_human_agent: "human", contact_customer_service: "human", CHAT_WITH_AGENT: "human", CHAT_WITH_AN_AGENT: "human", CALL_CENTER: "human", CONTACT_NUMBER: "human",
  greeting: "small_talk", goodbye: "small_talk", thank_you: "small_talk", GREETINGS_DAY: "small_talk", THANKS: "small_talk",
};
const label = (intent: string): Label =>
  intent === "get_refund" || intent === "request_refund" ? "refund" : LOOKUP.has(intent) ? "lookup_order" : (REPLIES[intent] ?? "unclear");

/** Real messages sent to live shopping and gaming chatbots. */
function hint3(dir: string, split: "train" | "test"): Example[] {
  const byHand = JSON.parse(readFileSync(new URL("./hint3-test-labels.json", import.meta.url), "utf8")) as Record<string, Partial<Record<Label | "skip", number[]>>>;
  const lookup = /^(ORDER_STATUS|DELAY_IN_PARCEL|DELAY_IN_DELIVERY)$/;
  return ["curekart", "sofmattress", "powerplay11"].flatMap((bot) =>
    parseCsv(join(dir, `HINT3/dataset/v2/${split}/${bot}_${split}.csv`)).flatMap((row, i): Example[] => {
      const text = row.sentence!.trim();
      const intent = row.label!;
      const example = (l: Label) => [{ text, label: l, source: `hint3-${bot}`, intent }];
      if (split === "test") {
        // These rows mix refunds, refund status and exchanges, so they were labelled by hand.
        const own = (Object.entries(byHand[bot]!) as [Label | "skip", number[]][]).find(([, rows]) => rows.includes(i))?.[0];
        if (own) return own === "skip" ? [] : example(own);
      } else if (/REFUND|RETURN/.test(intent)) {
        if (/status|received my re|not received|where|when|how much time/i.test(text)) return /refund|return/i.test(text) ? example("lookup_order") : [];
        if (/policy/i.test(text)) return example("policy");
        if (/replac|exchange|query|information|about/i.test(text)) return example("unclear");
        return /refund|return|money back/i.test(text) ? example("refund") : [];
      }
      if (intent === "ORDER_QUERY") return [];
      return example(lookup.test(intent) ? "lookup_order" : label(intent));
    }));
}

/** Opening messages from ABCD's customer service chats, where the reason for writing is known. */
function abcd(dir: string, split: "train" | "dev" | "test"): Example[] {
  type Chat = { scenario: { flow: string; subflow: string }; original: [string, string][] };
  const all = JSON.parse(gunzipSync(readFileSync(join(dir, "abcd/data/abcd_v1.1.json.gz"))).toString("utf8")) as Record<string, Chat[]>;
  return all[split]!.flatMap(({ scenario: { flow, subflow }, original }): Example[] => {
    const text = original.find(([who, said]) => who === "customer" && said.split(" ").length > 4)?.[1];
    if (!text) return [];
    const example = (label: Label) => [{ text, label, source: "abcd", intent: subflow }];
    const asksBack = /refund|return|money back|reimburs|send (it|this|them) back/i.test(text);
    const asksWhere = /status|where|when|track|update|check|arriv|yet|late/i.test(text);
    if (flow === "product_defect") {
      if (subflow === "refund_status") return asksBack && asksWhere ? example("lookup_order") : [];
      return asksBack && subflow !== "refund_update" && !/status|policy/i.test(text) ? example("refund") : [];
    }
    if (flow === "shipping_issue" && subflow === "status") return asksWhere ? example("lookup_order") : [];
    if ((subflow === "missing" || /^status_delivery/.test(subflow)) && !asksBack) {
      return /arriv|receiv|deliver|where|late|miss|got|come|here/i.test(text) ? example("lookup_order") : [];
    }
    if (flow === "shipping_issue" || flow === "order_issue") return [];
    return asksBack ? [] : example("unclear");
  });
}

/** Things people said to a home assistant. */
function homeAssistant(dir: string): Example[] {
  const [head, ...rows] = readFileSync(join(dir, "NLU-Evaluation-Data/AnnotatedData/NLU-Data-Home-Domain-Annotated-All.csv"), "utf8").split(/\r?\n/).map((l) => l.split(";"));
  const scenario = head!.indexOf("scenario");
  const answer = head!.indexOf("answer");
  // Takeaway messages are about real orders, so calling them "unclear" would confuse it.
  return rows.filter((r) => r.length === head!.length && r[scenario] !== "takeaway" && r[answer] !== "null")
    .map((r) => ({ text: r[answer]!, label: "unclear" as const, source: "nlu-evaluation", intent: `${r[scenario]}_${r[head!.indexOf("intent")]}` }));
}

/** Reads the public datasets. `heldOut`, `realBots` and `validation` are not in `train`. */
export function publicData(dir: string): { train: Example[]; heldOut: Example[]; realBots: Example[]; validation: Example[] } {
  const bitext = parseCsv(join(dir, "customer-support-llm-chatbot-training-dataset/data/Bitext_Sample_Customer_Support_Training_Dataset_27K_responses-v11.csv"))
    .map((r) => ({ text: r.instruction!.replace(/\{\{Order Number\}\}/g, "1234").replace(/\{\{.*?\}\}/g, ""), label: label(r.intent!), source: "bitext", intent: r.intent! }));
  const banking = (split: string) =>
    parseCsv(join(dir, `task-specific-datasets/banking_data/${split}.csv`))
      .map((r) => ({ text: r.text!.trim(), label: label(r.category!), source: "banking77", intent: r.category! }))
      // This category mixes in plain cancellations, which Peffy can't do.
      .filter((e) => e.label !== "refund" || /refund|money back|return|reimburs/i.test(e.text));
  const clinc = JSON.parse(readFileSync(join(dir, "oos-eval/data/data_full.json"), "utf8")) as Record<string, [string, string][]>;
  const fromClinc = (split: string) => clinc[split]!.map(([text, intent]) => ({ text, label: label(intent), source: "clinc150", intent }));
  const unique = [...new Map(bitext.map((e) => [e.text, e])).values()];
  return {
    train: [...unique, ...banking("train"), ...fromClinc("train"), ...fromClinc("oos_train"), ...abcd(dir, "train"), ...homeAssistant(dir)],
    // Chatbots the rest of the data knows nothing about, so they show how it copes with a new shop.
    validation: [...hint3(dir, "train"), ...abcd(dir, "dev")],
    realBots: hint3(dir, "test"),
    heldOut: [...banking("test"), ...fromClinc("test"), ...fromClinc("oos_test"), ...abcd(dir, "test")],
  };
}

/** Plain customer service text with no labels, for learning which words go together. Leaves out all validation and test chats. */
export function rawText(dir: string): string[] {
  type Chat = { original: [string, string][] };
  const chats = JSON.parse(gunzipSync(readFileSync(join(dir, "abcd/data/abcd_v1.1.json.gz"))).toString("utf8")) as Record<string, Chat[]>;
  const answers = parseCsv(join(dir, "customer-support-llm-chatbot-training-dataset/data/Bitext_Sample_Customer_Support_Training_Dataset_27K_responses-v11.csv"));
  return [
    ...chats.train!.flatMap((c) => c.original.filter(([who]) => who !== "action").map(([, said]) => said)),
    ...answers.map((r) => `${r.instruction} ${r.response}`.replace(/\{\{.*?\}\}/g, "1234")),
    ...publicData(dir).train.map((e) => e.text),
  ];
}
