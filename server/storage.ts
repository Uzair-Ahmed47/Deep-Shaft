import { existsSync, readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { World } from "./world.ts";
export interface WorldStore { transact<T>(action: (world: World) => Promise<T>): Promise<T> }
export function fileStore(file: string): WorldStore {
  let queue: Promise<unknown> = Promise.resolve();
  return { transact<T>(action: (world: World) => Promise<T>): Promise<T> {
    const job = queue.then(async () => {
      const world = Object.assign(new World(), existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
      const result = await action(world);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + ".tmp", JSON.stringify(world));
      renameSync(file + ".tmp", file);
      return result;
    });
    queue = job.catch(() => {});
    return job;
  }};
}
export async function postgresStore(connectionString: string): Promise<WorldStore> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString, max: 3, connectionTimeoutMillis: 15000, idleTimeoutMillis: 10000 });
  pool.on("error", () => console.error("Database connection interrupted"));
  await pool.query("CREATE TABLE IF NOT EXISTS deepshaft_world (id integer PRIMARY KEY CHECK (id = 1), state jsonb NOT NULL)");
  await pool.query("INSERT INTO deepshaft_world VALUES (1, $1::jsonb) ON CONFLICT DO NOTHING", [JSON.stringify(new World())]);
  return { async transact<T>(action: (world: World) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query("SELECT state FROM deepshaft_world WHERE id = 1 FOR UPDATE");
      const world = Object.assign(new World(), rows[0].state);
      const result = await action(world);
      await client.query("UPDATE deepshaft_world SET state = $1::jsonb WHERE id = 1", [JSON.stringify(world)]);
      await client.query("COMMIT");
      return result;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }};
}
