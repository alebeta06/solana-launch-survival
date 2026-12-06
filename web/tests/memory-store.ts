// In-memory KvStore: FOR TESTS ONLY (production fails closed without Upstash, web/lib/server/store.ts).
import type { KvStore } from "@/lib/server/store";

export class MemoryStore implements KvStore {
  readonly data = new Map<string, { v: string; exp: number | null }>();
  ops = 0;
  failing = false;
  constructor(private readonly now: () => number) {}
  private live(key: string) {
    const e = this.data.get(key);
    if (e && e.exp !== null && e.exp <= this.now()) { this.data.delete(key); return undefined; }
    return e;
  }
  private op() { this.ops++; if (this.failing) throw new Error("memory store down"); }
  async incr(key: string, ttlSec: number | null) {
    this.op();
    const e = this.live(key) ?? { v: "0", exp: ttlSec === null ? null : this.now() + ttlSec * 1000 };
    e.v = String(Number(e.v) + 1);
    this.data.set(key, e);
    return Number(e.v);
  }
  async get(key: string) { this.op(); return this.live(key)?.v ?? null; }
  async set(key: string, value: string, ttlSec: number) { this.op(); this.data.set(key, { v: value, exp: this.now() + ttlSec * 1000 }); }
}
