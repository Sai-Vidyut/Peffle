/** A small text classifier: hashed words and letter groups, averaged, then one hidden layer. */
/** Messages that get a fixed answer and never touch an order. */
export const TOPICS = ["extra_money", "human", "policy", "small_talk"] as const;
export type Topic = (typeof TOPICS)[number];
export const LABELS = ["refund", "lookup_order", "list_orders", "unclear", "decline_refund", ...TOPICS] as const;
export type Label = (typeof LABELS)[number];

export const BUCKETS = 32768;
export const DIM = 96;
export const HIDDEN = 128;
export const PARAMETERS = BUCKETS * DIM + DIM * HIDDEN + HIDDEN + HIDDEN * LABELS.length + LABELS.length;

const MONEY = /(?:₹|\brs\.?|\binr)\s*[\d,]+|\b[\d,]+\s*(?:rupees|rs|inr|bucks)\b/g;
const ORDER_ID = /(?<!\d)\d{4}(?!\d)/g;

/** Four-digit numbers that aren't prices. */
export function orderIds(message: string): string[] {
  return [...new Set(message.toLowerCase().replace(MONEY, " ").match(ORDER_ID) ?? [])];
}

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0) % BUCKETS;
}

/** Training and live use share everything below, so the two can't drift apart. */
export function words(message: string): string[] {
  return message
    .normalize("NFKC").toLowerCase().replace(/[’`]/g, "'")
    .replace(MONEY, " <money> ").replace(ORDER_ID, " <id> ").replace(/\d+/g, " <num> ")
    .match(/<\w+>|[\p{L}\p{M}']+|[?!]/gu) ?? [];
}

/** A word and its letter groups, so typos still look like the word they came from. */
export function wordFeatures(word: string): number[] {
  const found = [hash(`w:${word}`)];
  if (word.startsWith("<")) return found;
  const padded = `_${word}_`;
  for (const n of [3, 4]) for (let j = 0; j + n <= padded.length; j++) found.push(hash(`c:${padded.slice(j, j + n)}`));
  return found;
}

export function features(message: string): number[] {
  const list = words(message);
  return [...new Set(list.flatMap((word, i) => [hash(`b:${list[i - 1] ?? "^"} ${word}`), ...wordFeatures(word)]))];
}

export interface Weights {
  embedding: Float32Array;
  hidden: Float32Array;
  hiddenBias: Float32Array;
  output: Float32Array;
  outputBias: Float32Array;
}

export interface Activations { average: Float32Array; hidden: Float32Array; probabilities: Float32Array }

export function forward(w: Weights, active: readonly number[]): Activations {
  const average = new Float32Array(DIM);
  for (const f of active) for (let d = 0; d < DIM; d++) average[d]! += w.embedding[f * DIM + d]! / active.length;
  const hidden = new Float32Array(HIDDEN);
  for (let h = 0; h < HIDDEN; h++) {
    let sum = w.hiddenBias[h]!;
    for (let d = 0; d < DIM; d++) sum += w.hidden[h * DIM + d]! * average[d]!;
    hidden[h] = Math.max(0, sum);
  }
  const scores = LABELS.map((_, l) => {
    let sum = w.outputBias[l]!;
    for (let h = 0; h < HIDDEN; h++) sum += w.output[l * HIDDEN + h]! * hidden[h]!;
    return sum;
  });
  const top = Math.max(...scores);
  const exp = scores.map((s) => Math.exp(s - top));
  const total = exp.reduce((a, b) => a + b, 0);
  return { average, hidden, probabilities: Float32Array.from(exp, (e) => e / total) };
}

const SMALL = [DIM * HIDDEN, HIDDEN, HIDDEN * LABELS.length, LABELS.length] as const;
const HEADER = (1 + SMALL.reduce((a, b) => a + b, 0)) * 4;

/** File layout: scale and small layers as float32, then the embedding as one byte per weight. */
export function encode(w: Weights): Uint8Array {
  const scale = w.embedding.reduce((m, v) => Math.max(m, Math.abs(v)), 0) / 127;
  const bytes = new Uint8Array(HEADER + w.embedding.length);
  new Float32Array(bytes.buffer, 0, HEADER / 4).set([scale, ...w.hidden, ...w.hiddenBias, ...w.output, ...w.outputBias]);
  new Int8Array(bytes.buffer, HEADER).set(w.embedding.map((v) => Math.round(v / scale)));
  return bytes;
}

export function decode(file: Uint8Array): Weights {
  if (file.length !== HEADER + BUCKETS * DIM) throw new Error("Model file has the wrong size");
  const bytes = file.slice();
  const head = new Float32Array(bytes.buffer, 0, HEADER / 4);
  let at = 1;
  const [hidden, hiddenBias, output, outputBias] = SMALL.map((n) => head.slice(at, (at += n))) as [Float32Array, Float32Array, Float32Array, Float32Array];
  return { embedding: Float32Array.from(new Int8Array(bytes.buffer, HEADER), (v) => v * head[0]!), hidden, hiddenBias, output, outputBias };
}

export function classify(w: Weights, message: string): { label: Label; confidence: number } {
  const active = features(message);
  if (active.length === 0) return { label: "unclear", confidence: 1 };
  const { probabilities } = forward(w, active);
  const best = probabilities.indexOf(Math.max(...probabilities));
  return { label: LABELS[best]!, confidence: probabilities[best]! };
}
