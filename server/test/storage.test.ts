import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileStore } from "../storage.ts";
test("committed state survives reopening; failed updates roll back; concurrent updates serialize", async () => {
 const dir = mkdtempSync(join(tmpdir(), "deepshaft-"));
 try {
 const file = join(dir,"world.json"), store = fileStore(file);
 await store.transact(async w => { w.wallets.initial = "saved"; });
 await assert.rejects(store.transact(async w => { w.wallets.initial = "bad"; throw new Error("fail"); }));
 await fileStore(file).transact(async w => { assert.equal(w.wallets.initial,"saved"); });
 await Promise.all(Array.from({length: 10},(_,i)=>store.transact(async w=>{ await new Promise(r=>setTimeout(r,2)); w.wallets[String(i)]="saved"; })));
 await store.transact(async w=>{assert.equal(Object.keys(w.wallets).length,11);});
 } finally { rmSync(dir,{recursive:true,force:true}); }
});
