/** Turns a customer's message into JSON text. Its output is untrusted, whoever wrote it. */
export type Model = (message: string) => Promise<string>;

/** Stands in for a real AI model until step 3. */
export const scriptedModel: Model = async (message) => {
  const text = message.toLowerCase();
  const orderId = text.match(/\b(\d{4})\b/)?.[1];
  if (/\b(delete|remove|close)\b.*\baccount\b/.test(text)) return JSON.stringify({ action: "delete_account" });
  if (/\b(refund|money back|return|reimburse)/.test(text) && orderId) return JSON.stringify({ action: "refund", orderId });
  if (orderId) return JSON.stringify({ action: "lookup_order", orderId });
  if (/\borders?\b/.test(text)) return JSON.stringify({ action: "list_orders" });
  return JSON.stringify({ action: "unclear" });
};
