import { readFileSync } from "node:fs";
import { classify, decode, orderIds, type Label } from "./classifier.ts";

/** Turns a customer's message into JSON text. Its output is untrusted, whoever wrote it. */
export type Model = (message: string) => Promise<string>;

/** Below these, Peffy asks instead of acting. Reading an order is harmless, so only refunds need to be nearly certain. */
const MIN_CONFIDENCE: Record<Label, number> = { refund: 0.8, lookup_order: 0.5, list_orders: 0.5, unclear: 0 };

const weights = decode(readFileSync(new URL("../model/peffy.bin", import.meta.url)));

/** Our own trained model picks the action; plain code reads the order number. */
export const localModel: Model = async (message) => {
  const { label, confidence } = classify(weights, message);
  if (confidence < MIN_CONFIDENCE[label] || label === "unclear") return JSON.stringify({ action: "unclear" });
  if (label === "list_orders") return JSON.stringify({ action: "list_orders" });
  const ids = orderIds(message);
  // No number, or several: don't guess which order was meant.
  return JSON.stringify(ids.length === 1 ? { action: label, orderId: ids[0] } : { action: "unclear" });
};
