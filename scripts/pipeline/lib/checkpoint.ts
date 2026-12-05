// Append-only JSONL checkpoint: one line per finished unit (pool or token), keyed by `key`.
// The caller appends a line only AFTER the API client has written the ledger entry and the raw file, so a line
// here always points to evidence on disk. On load, a truncated LAST line (crash mid-write) is discarded with a
// warning and cut from the file, so the next append starts on a clean line. A bad line anywhere else is corruption:
// load() throws instead of guessing.
import fs from "node:fs";
import path from "node:path";

export interface CheckpointLine {
  key: string;
  /** "ok" = done with data; "error" = terminal non-retryable answer (e.g. 404/422), not retried on resume. */
  status: "ok" | "error";
  [field: string]: unknown;
}

export class CheckpointCorruptError extends Error {}

export class Checkpoint<L extends CheckpointLine = CheckpointLine> {
  private readonly done = new Map<string, L>();
  private loaded = false;

  constructor(readonly file: string, private readonly warn: (msg: string) => void = (m) => process.stderr.write(m + "\n")) {}

  /** Reads the file (if any). Returns the finished units by key; a repeated key keeps its FIRST line. */
  load(): ReadonlyMap<string, L> {
    this.done.clear();
    this.loaded = true;
    if (!fs.existsSync(this.file)) return this.done;
    const text = fs.readFileSync(this.file, "utf8");
    let offset = 0; // byte offset of the end of the last good line
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const isLast = i === lines.length - 1;
      if (isLast && line === "") break; // file ends with "\n": nothing pending
      let parsed: L | undefined;
      try {
        const v = JSON.parse(line) as L;
        if (v && typeof v.key === "string" && (v.status === "ok" || v.status === "error")) parsed = v;
      } catch {
        /* handled below */
      }
      // The last line is complete only if a "\n" follows it.
      if (!parsed || isLast) {
        if (isLast) {
          this.warn(`checkpoint ${path.basename(this.file)}: discarding truncated last line (${Buffer.byteLength(line)} bytes)`);
          fs.truncateSync(this.file, offset);
          break;
        }
        throw new CheckpointCorruptError(`checkpoint ${this.file}: invalid line ${i + 1} (not the last one); not guessing`);
      }
      if (!this.done.has(parsed.key)) this.done.set(parsed.key, parsed);
      offset += Buffer.byteLength(line) + 1;
    }
    return this.done;
  }

  has(key: string): boolean {
    this.assertLoaded();
    return this.done.has(key);
  }

  get size(): number {
    this.assertLoaded();
    return this.done.size;
  }

  /** One write per line (the line and its "\n" together). */
  append(line: L): void {
    this.assertLoaded();
    if (this.done.has(line.key)) throw new Error(`checkpoint: key already done: ${line.key}`);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.appendFileSync(this.file, JSON.stringify(line) + "\n");
    this.done.set(line.key, line);
  }

  private assertLoaded(): void {
    if (!this.loaded) throw new Error("checkpoint: call load() first");
  }
}

/** Writes JSON through a temporary file + rename (never a half-written file under the final name). */
export function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(tmp, file);
}
