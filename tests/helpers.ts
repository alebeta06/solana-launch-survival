// Shared test helpers (not a test file: the runner only picks up tests/*.test.ts).

/** Virtual clock: sleep() parks a timer; drive() advances time to the next timer once all ready work has run. */
export class VClock {
  t = 0;
  private timers: { at: number; seq: number; r: () => void }[] = [];
  private seq = 0;
  constructor(start = 0) { this.t = start; }
  now = () => this.t;
  sleep = (ms: number) => new Promise<void>((r) => this.timers.push({ at: this.t + Math.max(0, ms), seq: this.seq++, r }));
  advance(ms: number) { this.t += ms; }
  async drive<T>(p: Promise<T>): Promise<T> {
    let done = false;
    p.then(() => (done = true), () => (done = true));
    while (!done) {
      await new Promise((r) => setImmediate(r));
      if (done || !this.timers.length) continue;
      this.timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
      const x = this.timers.shift()!;
      this.t = Math.max(this.t, x.at);
      x.r();
    }
    return p;
  }
}

/** Minimal Response for CgClient (status, text(), headers.get). */
export const reply = (status: number, body: unknown) =>
  ({ status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), headers: { get: () => null } }) as unknown as Response;
