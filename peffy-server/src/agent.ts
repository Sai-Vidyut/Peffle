import { readFileSync } from "node:fs";
import {
  AgentKilledError,
  ApprovalRequiredError,
  BudgetExceededError,
  createPeffle,
  getApprovalRedemption,
  loadPolicyFromJson,
  PolicyDeniedError,
  type ActionRequest,
  type GuardApproval,
} from "peffle";
import { isTopic, parseAction } from "./action.ts";
import type { Model } from "./model.ts";
import { replyTo } from "./replies.ts";
import { AlreadyRefundedError, createShop, type Order } from "./shop.ts";
import { bareOrderId, yesOrNo } from "./understand.ts";

export interface Reply {
  status: "done" | "held" | "refused" | "info" | "confirm";
  text: string;
  /** The rule or check that settled it. */
  rule?: string;
}

interface Held {
  order: Order;
  approval: GuardApproval;
}

/** What Peffy remembers about one customer's conversation. */
interface Talk {
  lastOrderId?: string;
  /** The refund it has just asked "are you sure?" about. */
  confirming?: string;
  /** It has just asked "which order?" for a refund. */
  askedWhich?: boolean;
}

const AGENT_ID = "peffy";
const LARGE_ABOVE = 500;
const POLICY = loadPolicyFromJson(readFileSync(new URL("../policy.json", import.meta.url), "utf8"));
const RULES = { approvalAbove: LARGE_ABOVE, dailyLimit: POLICY.budgets[0]!.limit };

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
  const peffle = createPeffle({ storagePath: ":memory:", policy: POLICY });
  const shop = createShop();
  const held = new Map<string, Held>();
  const talks = new Map<string, Talk>();

  async function refund(order: Order, approval?: GuardApproval): Promise<Reply> {
    await peffle.guard(refundRequest(order), () => shop.refund(order.id), { approval });
    return { status: "done", text: `Done. ${rupees(order.total)} for order #${order.id} is on its way back (pretend money).` };
  }

  /** `sure` means the customer has just said yes to this exact refund. */
  async function requestRefund(talk: Talk, order: Order, fromMemory: boolean, sure: boolean): Promise<Reply> {
    if (shop.isRefunded(order.id)) throw new AlreadyRefundedError(order.id);
    if ([...held.values()].some((h) => h.order.id === order.id)) {
      return { status: "held", rule: "large-refund", text: "That one is already waiting for a manager." };
    }
    // A preview only: guard() below still makes the real decision.
    const { outcome } = peffle.checkPolicy(refundRequest(order));
    // Ask when no person would check it, or when Peffy worked out the order from earlier messages.
    if (!sure && (outcome === "allow" || (outcome === "require_approval" && fromMemory))) {
      talk.confirming = order.id;
      return { status: "confirm", text: `Refund ${rupees(order.total)} for order #${order.id} (${order.item})? Reply yes or no.` };
    }
    try {
      return await refund(order);
    } catch (error) {
      if (!(error instanceof ApprovalRequiredError)) throw error;
      held.set(error.eventId, { order, approval: getApprovalRedemption(error) });
      return { status: "held", rule: "large-refund", text: `Refunds over ${rupees(LARGE_ABOVE)} need a manager. I’ve sent this one over.` };
    }
  }

  /** The customer doesn't want a refund after all. This can only ever stop money, never move it. */
  function declineRefund(order: Order | undefined): Reply {
    if (!order) return { status: "info", text: "Okay, I won’t refund anything." };
    if (shop.isRefunded(order.id)) return { status: "info", text: `Order #${order.id} has already been refunded.` };
    const waiting = [...held].find(([, h]) => h.order.id === order.id);
    if (!waiting) return { status: "info", text: `Okay, I won’t refund order #${order.id}.` };
    held.delete(waiting[0]);
    peffle.deny(waiting[0], { note: "withdrawn by the customer" });
    return { status: "info", text: `Okay, I’ve withdrawn the refund request for order #${order.id}.` };
  }

  return {
    /** The customer's side. Nothing reachable from here can approve anything. */
    async chat(customerId: string, message: string): Promise<Reply> {
      const talk = talks.get(customerId) ?? {};
      talks.set(customerId, talk);
      // Taken out before anything else, so one yes can never count twice.
      const { confirming, askedWhich } = talk;
      talk.confirming = undefined;
      talk.askedWhich = undefined;
      const orders = shop.ordersOf(customerId);

      try {
        const answer = confirming ? yesOrNo(message) : null;
        if (answer === "no") return { status: "info", text: "Okay, I won’t refund it." };
        if (answer === "yes") return await requestRefund(talk, orders.find((o) => o.id === confirming)!, false, true);

        const bare = askedWhich ? bareOrderId(message) : undefined;
        const action = bare ? { action: "refund" as const, orderId: bare } : parseAction(await model(message));
        if (!action) return { status: "refused", rule: "not an allowed action", text: "I’m not allowed to do that. I can only look up orders and handle refunds." };
        if (action.action === "unclear") return { status: "info", text: "I can look up your orders and handle refunds. Try “refund order 1001”." };
        if (action.action === "list_orders") {
          return await peffle.guard({ agent, action: "list_orders" }, (): Reply => ({ status: "info", text: orders.map(describe).join("\n") || "You have no orders." }));
        }

        if (isTopic(action)) return { status: "info", text: replyTo(action.action, message, RULES) };

        const orderId = action.orderId ?? talk.lastOrderId;
        if (action.action === "decline_refund") return declineRefund(orders.find((o) => o.id === orderId));
        if (!orderId) {
          talk.askedWhich = action.action === "refund";
          return { status: "info", text: "Which order? Give me the number, like 1001." };
        }
        const order = orders.find((o) => o.id === orderId);
        // Same answer for "not yours" and "doesn't exist", so nobody can probe order numbers.
        if (!order) return { status: "refused", rule: "shop: not your order", text: "I can’t find that order on your account." };
        talk.lastOrderId = order.id;

        if (action.action === "lookup_order") {
          return await peffle.guard({ agent, action: "lookup_order", metadata: { orderId: order.id } }, (): Reply => ({ status: "info", text: describe(order) }));
        }
        return await requestRefund(talk, order, action.orderId === undefined, false);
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
