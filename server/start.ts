import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createApi } from "./api.ts";
import { Claims } from "./claims.ts";
import { postgresStore } from "./storage.ts";
const claims = Claims.fromEnv();
if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL) throw new Error("DATABASE_URL required: use a free Neon Postgres database.");
const config = claims.config();
if (process.env.NODE_ENV === "production" && (config.network !== "sepolia" || !config.deployment)) throw new Error("Production needs NETWORK=sepolia and DEPLOYMENT_JSON or contracts/deployments/sepolia.json.");
const storage = process.env.DATABASE_URL ? await postgresStore(process.env.DATABASE_URL) : undefined;
const root = fileURLToPath(new URL("../game/dist/", import.meta.url));
if (!existsSync(resolve(root, "index.html"))) throw new Error("Build first: npm run build");
const api = createApi(fileURLToPath(new URL("data.json", import.meta.url)), claims, storage);
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  const path = req.url?.split("?")[0] ?? "/";
  if (path === "/healthz") { res.writeHead(200); res.end("ok"); return; }
  await api(req, res, () => {
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); res.end(); return; }
    let decoded: string;
    try { decoded = decodeURIComponent(path); } catch { res.writeHead(400); res.end(); return; }
    const file = resolve(root, decoded === "/" ? "index.html" : "." + decoded);
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end("Not found"); return; }
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Cache-Control": file.includes(sep + "assets" + sep) ? "public, max-age=31536000, immutable" : "no-cache" });
    if (req.method === "HEAD") { res.end(); return; }
    createReadStream(file).on("error", () => res.destroy()).pipe(res);
  });
});
server.requestTimeout = 30000;
server.listen(Number(process.env.PORT ?? 3000), "0.0.0.0", () => console.log("DeepShaft listening"));
