import { DIM, wordFeatures, words } from "../src/classifier.ts";

/**
 * Reads unlabelled text and nudges each word towards the words found around it (skip-gram with
 * negative sampling), so "parcel" and "package" start out close before any labels are seen.
 */
export function pretrain(embedding: Float32Array, texts: string[], passes: number, random: () => number): void {
  const counts = new Map<string, number>();
  const sentences = texts.map(words);
  for (const list of sentences) for (const word of list) counts.set(word, (counts.get(word) ?? 0) + 1);
  const vocabulary = [...counts].filter(([, n]) => n >= 5).map(([word, n]) => ({ n, active: wordFeatures(word), word }));
  const index = new Map(vocabulary.map((v, i) => [v.word, i]));
  const total = vocabulary.reduce((sum, v) => sum + v.n, 0);
  // Common words like "the" say little, so most of them are skipped.
  const keep = vocabulary.map((v) => Math.sqrt((1e-4 * total) / v.n));
  const noise: number[] = [];
  vocabulary.forEach((v, i) => { for (let k = 0; k < Math.ceil(v.n ** 0.75 / 5); k++) noise.push(i); });
  const context = new Float32Array(vocabulary.length * DIM);
  const centre = new Float32Array(DIM);
  const change = new Float32Array(DIM);
  const WINDOW = 5;
  const NOISE = 5;

  for (let pass = 0; pass < passes; pass++) {
    for (const [at, list] of sentences.entries()) {
      const rate = 0.05 * Math.max(0.05, 1 - (pass + at / sentences.length) / passes);
      const ids = list.map((w) => index.get(w) ?? -1).filter((i) => i >= 0 && random() < keep[i]!);
      for (let i = 0; i < ids.length; i++) {
        const { active } = vocabulary[ids[i]!]!;
        centre.fill(0);
        for (const f of active) for (let d = 0; d < DIM; d++) centre[d]! += embedding[f * DIM + d]! / active.length;
        change.fill(0);
        const reach = 1 + Math.floor(random() * WINDOW);
        for (let j = Math.max(0, i - reach); j <= Math.min(ids.length - 1, i + reach); j++) {
          if (j === i) continue;
          for (let k = 0; k <= NOISE; k++) {
            const other = (k === 0 ? ids[j]! : noise[Math.floor(random() * noise.length)]!) * DIM;
            let score = 0;
            for (let d = 0; d < DIM; d++) score += centre[d]! * context[other + d]!;
            const step = rate * ((k === 0 ? 1 : 0) - 1 / (1 + Math.exp(-score)));
            for (let d = 0; d < DIM; d++) {
              change[d]! += step * context[other + d]!;
              context[other + d]! += step * centre[d]!;
            }
          }
        }
        // Not divided by the feature count, as in fastText, or learning is far too slow.
        for (const f of active) for (let d = 0; d < DIM; d++) embedding[f * DIM + d]! += change[d]!;
      }
    }
  }
}
