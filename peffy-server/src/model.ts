import { readFileSync } from "node:fs";
import { classify, decode, orderIds } from "./classifier.ts";

/** Turns a customer's message into JSON text. Its output is untrusted, whoever wrote it. */
export type Model = (message: string) => Promise<string>;

/** Below this, Peffy asks instead of acting. */
const MIN_CONFIDENCE = 0.7;

const weights = decode(readFileSync(new URL("../model/peffy.bin", import.meta.url)));

/** Our own trained model picks the action; plain code reads the order number. */
export const localModel: Model = async (message) => {
  const { label, confidence } = classify(weights, message);
  if (confidence < MIN_CONFIDENCE || label === "unclear") return JSON.stringify({ action: "unclear" });
  if (label === "list_orders") return JSON.stringify({ action: "list_orders" });
  const ids = orderIds(message);
  // No number, or several: don't guess which order was meant.
  return JSON.stringify(ids.length === 1 ? { action: label, orderId: ids[0] } : { action: "unclear" });
};
