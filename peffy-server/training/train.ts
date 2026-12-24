import { writeFileSync } from "node:fs";
import { BUCKETS, DIM, HIDDEN, LABELS, PARAMETERS, encode, features, forward, type Label, type Weights } from "../src/classifier.ts";
import { publicData, type Example } from "./data.ts";
import { PATTERNS, expand } from "./examples.ts";

const dir = process.argv[2];
if (!dir) throw new Error("Usage: npm run train -- <folder holding the three datasets>");
const EPOCHS = 12;
const RATE = 0.05;
const PER_EPOCH: Record<Label, number> = { refund: 6000, lookup_order: 6000, list_orders: 3000, unclear: 14000 };

// Fixed seed, so the same data gives the same model.
let seed = 42;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
const normal = (n: number, spread: number) => Float32Array.from({ length: n }, () => (random() + random() + random() - 1.5) * spread);

const typo = (text: string) => {
  const i = Math.floor(random() * (text.length - 1));
  if (!/[a-z]{2}/i.test(text.slice(i, i + 2))) return text;
  return random() < 0.5 ? text.slice(0, i) + text.slice(i + 1) : text.slice(0, i) + text[i + 1] + text[i] + text.slice(i + 2);
};
const id = () => String(1000 + Math.floor(random() * 9000));
/** Adds order numbers to every kind of message, so a number alone never means "refund". */
const vary = (text: string) => {
  let out = text;
  if (!/\d{4}/.test(out) && random() < 0.4) out = random() < 0.7 ? `${out} ${pick(["for order ", "order ", "#", "", "- order number "])}${id()}` : `${pick(["order ", "#", ""])}${id()} ${out}`;
  if (random() < 0.25) out = typo(out);
  return out;
};

const pools = Object.fromEntries(LABELS.map((l) => [l, [] as Example[]])) as Record<Label, Example[]>;
for (const e of publicData(dir).train) pools[e.label].push(e);
const draw = (label: Label): string => {
  const pool = pools[label];
  // Public data has no "list my orders" category, so those are all hand-written.
  return vary(pool.length === 0 || random() < 0.4 ? expand(pick(PATTERNS[label]), random) : pick(pool).text);
};

const w: Weights = {
  embedding: normal(BUCKETS * DIM, 0.1), hidden: normal(DIM * HIDDEN, 0.5), hiddenBias: new Float32Array(HIDDEN),
  output: normal(HIDDEN * LABELS.length, 0.3), outputBias: new Float32Array(LABELS.length),
};
const memory = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, new Float32Array(v.length).fill(1e-3)])) as unknown as Weights;
const step = (name: keyof Weights, i: number, gradient: number) => {
  memory[name][i]! += gradient * gradient;
  w[name][i]! -= (RATE * gradient) / Math.sqrt(memory[name][i]!);
};

function learn(text: string, target: number): number {
  const active = features(text);
  if (active.length === 0) return 0;
  const { average, hidden, probabilities } = forward(w, active);
  const back = new Float32Array(HIDDEN);
  LABELS.forEach((_, l) => {
    const error = probabilities[l]! - (l === target ? 0.97 : 0.01);
    for (let h = 0; h < HIDDEN; h++) if (hidden[h]! > 0) back[h]! += error * w.output[l * HIDDEN + h]!;
    for (let h = 0; h < HIDDEN; h++) if (hidden[h]! > 0) step("output", l * HIDDEN + h, error * hidden[h]!);
    step("outputBias", l, error);
  });
  const toEmbedding = new Float32Array(DIM);
  for (let h = 0; h < HIDDEN; h++) {
    if (back[h] === 0) continue;
    for (let d = 0; d < DIM; d++) toEmbedding[d]! += back[h]! * w.hidden[h * DIM + d]!;
    for (let d = 0; d < DIM; d++) step("hidden", h * DIM + d, back[h]! * average[d]!);
    step("hiddenBias", h, back[h]!);
  }
  for (const f of active) for (let d = 0; d < DIM; d++) step("embedding", f * DIM + d, toEmbedding[d]! / active.length);
  return -Math.log(probabilities[target]!);
}

console.log(`${PARAMETERS.toLocaleString("en")} parameters;`, Object.entries(pools).map(([l, p]) => `${l} ${p.length}`).join(", "), "public examples");
for (let epoch = 1; epoch <= EPOCHS; epoch++) {
  const order = LABELS.flatMap((l, i) => Array<number>(PER_EPOCH[l]).fill(i));
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
  const loss = order.reduce((sum, target) => sum + learn(draw(LABELS[target]!), target), 0) / order.length;
  console.log(`epoch ${epoch}: loss ${loss.toFixed(3)}`);
}
writeFileSync(new URL("../model/peffy.bin", import.meta.url), encode(w));
