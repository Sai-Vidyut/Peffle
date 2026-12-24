export interface Order {
  id: string;
  item: string;
  total: number;
  customerId: string;
}

/** Made-up orders. No real customers or payments. */
const ORDERS: readonly Order[] = [
  { id: "1001", item: "Ceramic mug", total: 400, customerId: "demo" },
  { id: "1002", item: "Canvas backpack", total: 1500, customerId: "demo" },
  { id: "1003", item: "Desk lamp", total: 450, customerId: "demo" },
  { id: "1004", item: "Studio headphones", total: 5000, customerId: "demo" },
  { id: "1005", item: "Running shoes", total: 450, customerId: "demo" },
  { id: "1006", item: "Wool throw", total: 450, customerId: "someone-else" },
];

export class AlreadyRefundedError extends Error {}

export function createShop() {
  const refunded = new Set<string>();
  return {
    ordersOf: (customerId: string) => ORDERS.filter((o) => o.customerId === customerId),
    isRefunded: (orderId: string) => refunded.has(orderId),
    /** Where a real shop would move money. Refuses a second refund however it is reached. */
    refund(orderId: string) {
      if (refunded.has(orderId)) throw new AlreadyRefundedError(orderId);
      refunded.add(orderId);
    },
  };
}
