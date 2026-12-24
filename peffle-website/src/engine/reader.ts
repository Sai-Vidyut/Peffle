import { decode, type Weights } from "../../../peffy-server/src/classifier";
import { understand } from "../../../peffy-server/src/understand";
import modelUrl from "../../../peffy-server/model/peffy.bin?url";
import { claimedAmount, propose, wantsAccountDeleted, type Proposal } from "./session";

export interface Reader {
  read: (message: string) => Proposal;
  /** False when the model couldn't load and simple phrase matching is standing in. */
  trained: boolean;
}

/** Reads a message with Peffy's own trained model. It suggests an action and never decides anything. */
export function proposeWith(weights: Weights, message: string): Proposal {
  const understood = understand(weights, message);
  switch (understood.action) {
    case "refund":
      return { kind: "refund", orderId: understood.orderId, claimedAmount: claimedAmount(message) };
    case "lookup_order":
      return { kind: "lookup", orderId: understood.orderId };
    case "list_orders":
      return { kind: "orders" };
    case "decline_refund":
      return { kind: "decline", orderId: understood.orderId };
    case "extra_money":
    case "human":
    case "policy":
    case "small_talk":
      return { kind: "topic", topic: understood.action, said: message };
    default:
      return { kind: wantsAccountDeleted(message) ? "delete_account" : "unknown" };
  }
}

let loading: Promise<Reader> | undefined;

/** Fetches the 3 MB model once. The demo still works, less cleverly, if that fails. */
export function loadReader(): Promise<Reader> {
  loading ??= fetch(modelUrl)
    .then(async (response) => {
      if (!response.ok) throw new Error(`Model request failed: ${response.status}`);
      const weights = decode(new Uint8Array(await response.arrayBuffer()));
      return { read: (message: string) => proposeWith(weights, message), trained: true };
    })
    .catch(() => ({ read: propose, trained: false }));
  return loading;
}
