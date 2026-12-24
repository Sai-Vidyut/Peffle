import { z } from "zod";
import { TOPICS, type Topic } from "./classifier.ts";

const orderId = z.string().regex(/^\d{4}$/);

/**
 * Everything the model may ask for. Unknown actions and extra fields are rejected,
 * so there is no way for it to send an amount or claim an approval.
 */
const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("refund"), orderId: orderId.optional() }),
  z.strictObject({ action: z.literal("lookup_order"), orderId: orderId.optional() }),
  z.strictObject({ action: z.literal("decline_refund"), orderId: orderId.optional() }),
  z.strictObject({ action: z.literal("list_orders") }),
  z.strictObject({ action: z.enum(TOPICS) }),
  z.strictObject({ action: z.literal("unclear") }),
]);

export type Action = z.infer<typeof actionSchema>;

export const isTopic = (action: Action): action is Extract<Action, { action: Topic }> => (TOPICS as readonly string[]).includes(action.action);

/** Returns null for anything that is not exactly one allowed action. */
export function parseAction(raw: string): Action | null {
  try {
    return actionSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}
