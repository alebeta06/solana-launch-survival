// Minimal headless Chromium over the DevTools protocol, for the few tests that need real layout (jsdom has none).
// Binary: CHROME_BIN, else the newest chrome-headless-shell in the Playwright cache. No new dependency: Node's WebSocket and fetch.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function chromeBin(): string | null {
  if (process.env.CHROME_BIN) return fs.existsSync(process.env.CHROME_BIN) ? process.env.CHROME_BIN : null;
  const cache = path.join(os.homedir(), ".cache/ms-playwright");
  if (!fs.existsSync(cache)) return null;
  const dirs = fs.readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse();
  for (const d of dirs) {
    const bin = path.join(cache, d, "chrome-headless-shell-linux64", "chrome-headless-shell");
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

export interface Page { evaluate<T>(expression: string): Promise<T>; close(): void }

/** Opens `html` at `width` px wide and returns a page to evaluate expressions in. */
export async function openPage(bin: string, html: string, width: number): Promise<Page> {
  const port = 9400 + Math.floor(Math.random() * 500);
  const proc: ChildProcess = spawn(bin, [`--remote-debugging-port=${port}`, "--no-sandbox", "--disable-gpu", "about:blank"], { stdio: "ignore" });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let targets: { type: string; webSocketDebuggerUrl: string }[] | undefined;
  for (let i = 0; i < 100 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await wait(100); } }
  if (!targets) { proc.kill(); throw new Error("chromium did not start"); }
  const ws = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pending = new Map<number, (d: any) => void>();
  ws.addEventListener("message", (m) => { const d = JSON.parse(String(m.data)); if (d.id && pending.has(d.id)) { pending.get(d.id)!(d); pending.delete(d.id); } });
  const send = (method: string, params: object = {}) => new Promise<any>((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
  const frame = (await send("Page.getFrameTree")).result.frameTree.frame.id;
  await send("Page.setDocumentContent", { frameId: frame, html });
  await wait(100);
  return {
    async evaluate<T>(expression: string) {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true });
      if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "evaluate failed");
      return r.result.result.value as T;
    },
    close() { ws.close(); proc.kill(); },
  };
}
