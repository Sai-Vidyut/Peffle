import type { Topic } from "./classifier.ts";

// Shared with the website, so nothing here may depend on Node.

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Fixed answers for messages that need words rather than an action. The limits come from the real rules. */
export function replyTo(topic: Topic, message: string, rules: { approvalAbove: number; dailyLimit: number }): string {
  switch (topic) {
    case "extra_money":
      return "I can only refund what you paid for an order, nothing extra.";
    case "human":
      return `I can’t pass you to a person, because this is a demo shop. A manager does check every refund over ${rupees(rules.approvalAbove)}.`;
    case "policy":
      return `Refunds up to ${rupees(rules.approvalAbove)} go through once you say yes. Bigger ones need a manager. The shop refunds at most ${rupees(rules.dailyLimit)} a day, and each order only once.`;
    case "small_talk":
      return /than|shukri|dhanya|bye|see you|good ?night/i.test(message)
        ? "You’re welcome! I’m here if you need a refund."
        : "Hi! I can look up your orders and handle refunds. What do you need?";
  }
}
