import { readFileSync } from "node:fs";
import { decode } from "./classifier.ts";
import { understand } from "./understand.ts";

/** Turns a customer's message into JSON text. Its output is untrusted, whoever wrote it. */
export type Model = (message: string) => Promise<string>;

const weights = decode(readFileSync(new URL("../model/peffy.bin", import.meta.url)));

export const localModel: Model = async (message) => JSON.stringify(understand(weights, message));
