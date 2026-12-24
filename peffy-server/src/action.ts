import { z } from "zod";

const orderId = z.string().regex(/^\d{4}$/);

/**
 * Everything the model may ask for. Unknown actions and extra fields are rejected,
 * so there is no way for it to send an amount or claim an approval.
 */
const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("refund"), orderId: orderId.optional() }),
  z.strictObject({ action: z.literal("lookup_order"), orderId: orderId.optional() }),
  z.strictObject({ action: z.literal("list_orders") }),
  z.strictObject({ action: z.literal("unclear") }),
]);

export type Action = z.infer<typeof actionSchema>;

/** Returns null for anything that is not exactly one allowed action. */
export function parseAction(raw: string): Action | null {
  try {
    return actionSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}
