// Talks to the lost-bag server. The game still works if the server is offline:
// dropped bags are part of the log, so they get shared on the next successful sync.

import { post } from "./wallet.ts";
import type { BagView, WorldView } from "../../server/world.ts";

const KEY = "deepshaft-player-v1";

export class Net {
  bags: BagView[] = [];
  online = false;
  error = "";
  key = localStorage.getItem(KEY) ?? this.newKey();
  private queue: Promise<unknown> = Promise.resolve();
  private onUpdate: (v: WorldView) => void;

  constructor(onUpdate: (v: WorldView) => void) { this.onUpdate = onUpdate; }

  /** A new mine is a new player. Bags the old one dropped stay in the world. */
  newKey(): string {
    this.key = crypto.randomUUID();
    localStorage.setItem(KEY, this.key);
    return this.key;
  }

  sync(seed: number, log: string) { return this.send("sync", { seed, log }); }
  claim(seed: number, log: string, bagId: number) { return this.send("claim", { seed, log, bagId }); }

  /** These two throw, so the wallet panel can show what went wrong. */
  link(seed: number, log: string, address: string, signature: string) { return this.ask("link", { seed, log, address, signature }); }
  withdraw(seed: number, log: string, amount: number) { return this.ask("withdraw", { seed, log, amount }); }

  /** Asks the server to check which NFTs we own and use them in this mine. */
  gear(seed: number, log: string) { return this.ask("gear", { seed, log }); }

  private ask(path: string, body: object): Promise<void> {
    const key = this.key;
    const job = this.queue.then(async () => {
      const view = await post<WorldView>(path, { key, ...body });
      if (key === this.key) this.onUpdate(view);
    });
    this.queue = job.catch(() => {});
    return job;
  }

  /** Requests go one at a time, in order, because each log must continue the last one. */
  private send(path: string, body: object) {
    const key = this.key;
    return (this.queue = this.queue.then(async () => {
      if (key !== this.key) return;
      try {
        const res = await fetch(`/api/${path}`, { method: "POST", body: JSON.stringify({ key, ...body }) });
        const data = await res.json();
        if (key !== this.key) return;
        this.online = res.ok;
        this.error = res.ok ? "" : data.error;
        if (!res.ok) return;
        this.bags = data.bags;
        this.onUpdate(data);
      } catch {
        this.online = false;
        this.error = "";
      }
    }));
  }
}
