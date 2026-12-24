import { classify, orderIds, type Label, type Topic, type Weights } from "./classifier.ts";

// Shared with the website, so nothing here may depend on Node.

export type Understood =
  | { action: "refund" | "lookup_order" | "decline_refund"; orderId?: string }
  | { action: "list_orders" | "unclear" | Topic };

/** Below these, Peffy asks the customer to rephrase. A wrong guess can't pay on its own: Peffy confirms first, or a manager decides. */
const MIN_CONFIDENCE: Record<Label, number> = {
  refund: 0.6, lookup_order: 0.5, list_orders: 0.5, unclear: 0,
  decline_refund: 0.6, extra_money: 0.6, human: 0.6, policy: 0.6, small_talk: 0.6,
};

/** The order number when a message is nothing but one, such as "1001" or "order #1001". */
export function bareOrderId(message: string): string | undefined {
  return message.match(/^\s*(?:order\s*)?#?\s*(\d{4})\s*[.!?]*\s*$/i)?.[1];
}

/** The trained model picks the action; plain code reads the order number. */
export function understand(weights: Weights, message: string): Understood {
  const bare = bareOrderId(message);
  if (bare) return { action: "lookup_order", orderId: bare };
  const { label, confidence } = classify(weights, message);
  if (label === "unclear" || confidence < MIN_CONFIDENCE[label]) return { action: "unclear" };
  if (label !== "refund" && label !== "lookup_order" && label !== "decline_refund") return { action: label };
  const ids = orderIds(message);
  // Several numbers: don't guess which order was meant.
  if (ids.length > 1) return { action: "unclear" };
  return ids[0] ? { action: label, orderId: ids[0] } : { action: label };
}

const EXTRA = "(?:[\\s,]+(?:please|pls|plz|ji|sir|bhai|yaar|peffy|thanks|do it|kar do|krdo|karo|go ahead))*";
const YES = new RegExp(`^(?:yes|y|yeah|yep|yup|sure|ok|okay|confirm|confirmed|correct|do it|go ahead|haan|haanji|han|haa|ha|ji|kar do|krdo|karo)${EXTRA}$`);
const NO = /^(?:no|n|nope|nah|nahi|nahin|na|cancel|stop|don'?t|mat karo|rehne do)\b/;

/** Reads the answer to "Refund ₹400 for order #1001?". Only a plain yes counts; "yes but not that one" does not. */
export function yesOrNo(message: string): "yes" | "no" | null {
  const text = message.toLowerCase().replace(/’/g, "'").replace(/[.!]+/g, " ").trim();
  return YES.test(text) ? "yes" : NO.test(text) ? "no" : null;
}
