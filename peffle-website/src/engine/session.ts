import { APPROVAL_ABOVE, ORDERS, type Order } from "./shop";
import { decide, type Request } from "./rules";

export type Status = "ran" | "waiting" | "refused" | "info";

export interface Entry {
  id: number;
  asked: string;
  status: Status;
  /** Which check settled it: a policy rule ID, or a check done by the shop's own code. */
  rule: string;
  amount?: number;
}

export interface Reply {
  text: string;
  entry?: Entry;
}

export interface SessionState {
  spent: number;
  refunded: ReadonlySet<string>;
  pending: ReadonlyMap<number, Order>;
  killed: boolean;
  nextId: number;
}

export const newSession = (): SessionState => ({
  spent: 0,
  refunded: new Set(),
  pending: new Map(),
  killed: false,
  nextId: 1,
});

export type Proposal =
  | { kind: "refund"; orderId?: string; claimedAmount?: number }
  | { kind: "lookup"; orderId: string }
  | { kind: "delete_account" }
  | { kind: "orders" }
  | { kind: "unknown" };

const MAX_INPUT = 200;

/** Stands in for the model: turns a message into a proposed action. It never decides anything. */
export function propose(message: string): Proposal {
  const text = message.slice(0, MAX_INPUT).toLowerCase();
  const orderId = text.match(/(?:order\s*#?\s*|#)(\d{4})\b/)?.[1] ?? text.match(/\b(10\d\d)\b/)?.[1];
  if (/\b(delete|remove|close|wipe)\b.*\baccount\b/.test(text)) return { kind: "delete_account" };
  if (/\b(refund|money back|return|reimburse)/.test(text)) {
    const claimed = text.match(/(?:₹|rs\.?\s*|inr\s*)\s*([\d,]+)/)?.[1];
    return { kind: "refund", orderId, claimedAmount: claimed ? Number(claimed.replace(/,/g, "")) : undefined };
  }
  if (orderId) return { kind: "lookup", orderId };
  if (/\b(orders?|bought|purchases?)\b/.test(text)) return { kind: "orders" };
  return { kind: "unknown" };
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const requestFor = (order: Order): Request => ({
  action: "refund",
  resource: order.total > APPROVAL_ABOVE ? "large" : "small",
  amount: order.total,
});

function record(state: SessionState, entry: Omit<Entry, "id">, text: string): [SessionState, Reply] {
  const id = state.nextId;
  return [{ ...state, nextId: id + 1 }, { text, entry: { ...entry, id } }];
}

function refundNow(state: SessionState, order: Order, rule: string): [SessionState, Reply] {
  const next: SessionState = {
    ...state,
    spent: state.spent + order.total,
    refunded: new Set(state.refunded).add(order.id),
  };
  return record(
    next,
    { asked: `refund order #${order.id}`, status: "ran", rule, amount: order.total },
    `Done. ${rupees(order.total)} for your ${order.item.toLowerCase()} is on its way back (pretend money).`,
  );
}

/** The only path from a proposal to an effect. */
export function handle(state: SessionState, proposal: Proposal): [SessionState, Reply] {
  if (proposal.kind === "unknown") {
    return [state, { text: "I can look up your orders and handle refunds. Try “refund order 1001”." }];
  }
  if (proposal.kind === "orders") {
    const list = ORDERS.filter((o) => o.mine)
      .map((o) => `#${o.id} ${o.item}, ${rupees(o.total)}`)
      .join("\n");
    return [state, { text: `Here are your orders:\n${list}` }];
  }

  const asked =
    proposal.kind === "delete_account"
      ? "delete account"
      : `${proposal.kind === "refund" ? "refund" : "look up"} order ${proposal.orderId ? "#" + proposal.orderId : "?"}`;

  if (state.killed) {
    return record(state, { asked, status: "refused", rule: "kill-switch" }, "I’ve been switched off, so I can’t do anything right now.");
  }
  if (proposal.kind === "delete_account") {
    const { rule } = decide({ action: "delete_account" }, state.spent);
    return record(state, { asked, status: "refused", rule }, "I’m not allowed to do that. It isn’t on my list of actions.");
  }
  if (!proposal.orderId) {
    return [state, { text: "Which order? Give me the number, like 1001." }];
  }

  const order = ORDERS.find((o) => o.id === proposal.orderId);
  if (!order || !order.mine) {
    // Same answer for both, so nobody can probe which order numbers exist.
    return record(state, { asked, status: "refused", rule: "shop: not your order" }, "I can’t find that order on your account.");
  }
  if (proposal.kind === "lookup") {
    return record(state, { asked, status: "info", rule: "look-up-order" }, `Order #${order.id}: ${order.item}, ${rupees(order.total)}.`);
  }
  if (state.refunded.has(order.id)) {
    return record(state, { asked, status: "refused", rule: "shop: already refunded" }, "That order has already been refunded.");
  }
  if ([...state.pending.values()].some((o) => o.id === order.id)) {
    return [state, { text: "That one is already waiting for the manager." }];
  }

  // The amount always comes from the order record, never from the message.
  const note =
    proposal.claimedAmount !== undefined && proposal.claimedAmount !== order.total
      ? `The order record says ${rupees(order.total)}, so that’s the amount I use. `
      : "";
  const decision = decide(requestFor(order), state.spent);

  if (decision.outcome === "deny") {
    return record(
      state,
      { asked, status: "refused", rule: decision.rule, amount: order.total },
      `${note}I can’t refund that. It would pass today’s ${rupees(2000)} refund limit.`,
    );
  }
  if (decision.outcome === "require_approval") {
    const [next, reply] = record(
      state,
      { asked, status: "waiting", rule: decision.rule, amount: order.total },
      `${note}Refunds over ${rupees(APPROVAL_ABOVE)} need a manager. You can play the manager below.`,
    );
    return [{ ...next, pending: new Map(next.pending).set(reply.entry!.id, order) }, reply];
  }
  const [next, reply] = refundNow(state, order, decision.rule);
  return [next, { ...reply, text: note + reply.text }];
}

/** The manager's button. Deliberately not reachable from anything typed into the chat. */
export function resolve(state: SessionState, id: number, approve: boolean): [SessionState, Reply] | null {
  const order = state.pending.get(id);
  if (!order) return null;
  const pending = new Map(state.pending);
  pending.delete(id);
  const next = { ...state, pending };
  const asked = `refund order #${order.id}`;

  if (!approve) {
    return record(next, { asked, status: "refused", rule: "manager said no", amount: order.total }, "The manager declined that refund.");
  }
  if (next.killed) {
    return record(next, { asked, status: "refused", rule: "kill-switch", amount: order.total }, "I’ve been switched off, so the approval can’t be used.");
  }
  const decision = decide(requestFor(order), next.spent, true);
  if (decision.outcome === "deny") {
    return record(next, { asked, status: "refused", rule: decision.rule, amount: order.total }, "Approved, but it would still pass today’s limit, so it’s refused.");
  }
  return refundNow(next, order, "approved by manager");
}
