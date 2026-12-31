/** Shape of fixtures/paris/index.json, and a loader. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ParisDocument } from "@first-print/watcher";
import type { Download } from "./download";

export type ParisIndexEntry = ParisDocument & { size: number; sha256: string } & Download["meta"];

export interface ParisIndexFile {
  description: string;
  generated_by: string;
  extractors: string[];
  licence: string;
  entries: ParisIndexEntry[];
}

export const loadParisIndex = (root: string): ParisIndexFile =>
  JSON.parse(readFileSync(join(root, "fixtures/paris/index.json"), "utf8")) as ParisIndexFile;
