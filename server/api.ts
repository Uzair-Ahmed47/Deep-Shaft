// HTTP wrapper around World and Claims with transactional durable storage.

import { fileStore, type WorldStore } from "./storage.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Claims } from "./claims.ts";
import { Rejected, type World } from "./world.ts";

const MAX_BODY = 2_000_000;

export function createApi(file: string, claims = Claims.fromEnv(), storage?: WorldStore) {
  const store = storage ?? fileStore(file);
  const execute = async (world: World, path: string, body: any) => {
    const routes: Record<string, (b: any) => unknown> = {
      "/api/config": () => claims.config(),
      "/api/sync": async (b) => {
        const view = world.sync(b.key, b.seed, b.log); // checks the request first
        return { ...view, finderShare: await claims.finderShare(b.seed).catch(() => undefined) };
      },
      "/api/claim": async (b) => {
        world.sync(b.key, b.seed, b.log);
        return world.claim(b.key, b.seed, b.log, b.bagId, await claims.finderShare(b.seed));
      },
      "/api/link": (b) => {
        if (!claims.ownsWallet(String(b.address), String(b.signature), String(b.key), b.seed)) throw new Rejected("Wallet signature is wrong");
        return world.link(b.key, b.seed, b.log, b.address);
      },
      "/api/gear": async (b) => {
        const wallet = world.walletOf(b.key);
        if (!wallet) throw new Rejected("Connect a wallet first");
        return world.equip(b.key, b.seed, b.log, await claims.ownedTiers(wallet));
      },
      "/api/withdraw": (b) => {
        const { deployment } = claims.config();
        if (!deployment) throw new Rejected("The contracts are not deployed yet");
        return world.withdraw(b.key, b.seed, b.log, b.amount, deployment.dailyCap);
      },
      "/api/vouchers": (b) => {
        const config = claims.config();
        if (!config.deployment) return [];
        return Promise.all(world.withdrawals(b.key).map((w) => claims.sign(w, config)));
      },
    };
  
    if (!Object.hasOwn(routes, path)) throw new Rejected("Unknown API route");
    return routes[path](body);
  };

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split("?")[0] ?? "";
    if (!path.startsWith("/api/")) return next();
    if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }); res.end(); return; }
    const reply = (status: number, data: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > MAX_BODY) return reply(413, { error: "Too big" });
      }
      const parsed = JSON.parse(body);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Rejected("Expected a JSON object");
      const result = await store.transact((world) => execute(world, path, parsed));
      reply(200, result);
    } catch (e) {
      if (e instanceof Rejected || e instanceof SyntaxError) return reply(400, { error: e.message });
      console.error(e);
      reply(500, { error: "Server error" });
    }
  };
}
