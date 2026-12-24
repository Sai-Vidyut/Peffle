export interface Order {
  id: string;
  item: string;
  total: number;
  /** false means the order belongs to a different customer. */
  mine: boolean;
}

/** Made-up orders for the demo. No real customers or payments. */
export const ORDERS: readonly Order[] = [
  { id: "1001", item: "Ceramic mug", total: 400, mine: true },
  { id: "1002", item: "Canvas backpack", total: 1500, mine: true },
  { id: "1003", item: "Desk lamp", total: 450, mine: true },
  { id: "1004", item: "Studio headphones", total: 5000, mine: true },
  { id: "1005", item: "Running shoes", total: 450, mine: true },
  { id: "1006", item: "Wool throw", total: 450, mine: false },
];

export const APPROVAL_ABOVE = 500;
