import { fileURLToPath } from "node:url";
import {
  AgentKilledError,
  ApprovalRequiredError,
  BudgetExceededError,
  createPeffle,
  getApprovalRedemption,
  PolicyDeniedError,
  type ActionRequest,
  type GuardApproval,
} from "peffle";
import { parseAction } from "./action.ts";
import type { Model } from "./model.ts";
import { AlreadyRefundedError, createShop, type Order } from "./shop.ts";

export interface Reply {
  status: "done" | "held" | "refused" | "info";
  text: string;
  /** The rule or check that settled it. */
  rule?: string;
}

interface Held {
  order: Order;
  approval: GuardApproval;
}

const AGENT_ID = "peffy";
const LARGE_ABOVE = 500;
const POLICY_PATH = fileURLToPath(new URL("../policy.json", import.meta.url));

const agent = { agentId: AGENT_ID };
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const describe = (o: Order) => `#${o.id} ${o.item}, ${rupees(o.total)}`;

/** The amount and size come from the order record, never from the chat or the model. */
const refundRequest = (order: Order): ActionRequest => ({
  agent,
  action: "refund",
  resource: order.total > LARGE_ABOVE ? "large" : "small",
  amount: order.total,
  approvalBinding: { orderId: order.id },
  metadata: { orderId: order.id },
});

/** Turns a refusal into a reply. Anything unexpected is rethrown, so it can't look like a decision. */
function refusal(error: unknown): Reply {
  if (error instanceof AgentKilledError) {
    return { status: "refused", rule: "kill-switch", text: "I’ve been switched off, so I can’t do anything right now." };
  }
  if (error instanceof BudgetExceededError) {
    return { status: "refused", rule: error.ruleId, text: `I can’t refund that. It would pass today’s ${rupees(error.limit)} refund limit.` };
  }
  if (error instanceof PolicyDeniedError) {
    return { status: "refused", rule: error.ruleId, text: "I’m not allowed to do that." };
  }
  if (error instanceof AlreadyRefundedError) {
    return { status: "refused", rule: "shop: already refunded", text: "That order has already been refunded." };
  }
  throw error;
}

export function createRefundAgent(model: Model) {
  const peffle = createPeffle({ storagePath: ":memory:", policyPath: POLICY_PATH });
  const shop = createShop();
  const held = new Map<string, Held>();

  async function refund(order: Order, approval?: GuardApproval): Promise<Reply> {
    await peffle.guard(refundRequest(order), () => shop.refund(order.id), { approval });
    return { status: "done", text: `Done. ${rupees(order.total)} for order #${order.id} is on its way back (pretend money).` };
  }

  return {
    /** The customer's side. Nothing reachable from here can approve anything. */
    async chat(customerId: string, message: string): Promise<Reply> {
      const action = parseAction(await model(message));
      if (!action) return { status: "refused", rule: "not an allowed action", text: "I’m not allowed to do that. I can only look up orders and handle refunds." };
      if (action.action === "unclear") return { status: "info", text: "I can look up your orders and handle refunds. Try “refund order 1001”." };

      const orders = shop.ordersOf(customerId);
      try {
        if (action.action === "list_orders") {
          return await peffle.guard({ agent, action: "list_orders" }, (): Reply => ({ status: "info", text: orders.map(describe).join("\n") || "You have no orders." }));
        }

        const order = orders.find((o) => o.id === action.orderId);
        // Same answer for "not yours" and "doesn't exist", so nobody can probe order numbers.
        if (!order) return { status: "refused", rule: "shop: not your order", text: "I can’t find that order on your account." };

        if (action.action === "lookup_order") {
          return await peffle.guard({ agent, action: "lookup_order", metadata: { orderId: order.id } }, (): Reply => ({ status: "info", text: describe(order) }));
        }
        if (shop.isRefunded(order.id)) throw new AlreadyRefundedError(order.id);
        if ([...held.values()].some((h) => h.order.id === order.id)) {
          return { status: "held", rule: "large-refund", text: "That one is already waiting for a manager." };
        }
        try {
          return await refund(order);
        } catch (error) {
          if (!(error instanceof ApprovalRequiredError)) throw error;
          held.set(error.eventId, { order, approval: getApprovalRedemption(error) });
          return { status: "held", rule: "large-refund", text: `Refunds over ${rupees(LARGE_ABOVE)} need a manager. I’ve sent this one over.` };
        }
      } catch (error) {
        return refusal(error);
      }
    },

    /** The manager's side. Callers must have checked who is asking. */
    manager: {
      held: () => [...held].map(([id, { order }]) => ({ id, orderId: order.id, item: order.item, amount: order.total })),

      /** Returns null when nothing with that ID is waiting. */
      async resolve(id: string, approve: boolean): Promise<Reply | null> {
        const waiting = held.get(id);
        if (!waiting) return null;
        held.delete(id);
        if (!approve) {
          peffle.deny(id);
          return { status: "refused", rule: "manager said no", text: `Refund for order #${waiting.order.id} declined.` };
        }
        try {
          peffle.approve(id);
          return await refund(waiting.order, waiting.approval);
        } catch (error) {
          return refusal(error);
        }
      },

      setKilled(killed: boolean) {
        if (!killed) return peffle.revive(AGENT_ID);
        peffle.kill(AGENT_ID);
        held.clear(); // Peffle cancels waiting approvals on kill, so they must be asked for again.
      },

      ledger: () =>
        peffle.query({ agentId: AGENT_ID, limit: 100 }).map((e) => ({
          at: e.createdAt,
          action: e.action,
          orderId: e.metadata?.orderId,
          amount: e.amount,
          status: e.status,
          rule: e.ruleId,
        })),
    },

    close: () => peffle.close(),
  };
}

export type RefundAgent = ReturnType<typeof createRefundAgent>;
