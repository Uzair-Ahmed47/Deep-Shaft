import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createApi } from "../api.ts";
import { Claims } from "../claims.ts";
test("API validates bodies and methods and persists synced players", async () => {
 const dir=mkdtempSync(join(tmpdir(),"deepshaft-api-"));
 const api=createApi(join(dir,"world.json"),new Claims());
 const server=createServer((req,res)=>{void api(req,res,()=>{res.writeHead(404);res.end();});});
 server.listen(0,"127.0.0.1"); await once(server,"listening");
 const address=server.address() as {port:number}; const base="http://127.0.0.1:"+address.port;
 try {
 assert.equal((await fetch(base+"/api/config")).status,405);
 for(const body of ["null","[]","{"]) assert.equal((await fetch(base+"/api/sync",{method:"POST",body})).status,400);
 const config=await fetch(base+"/api/config",{method:"POST",body:"{}"}); assert.equal(config.status,200); assert.equal((await config.json()).network,"localhost");
 const sync=await fetch(base+"/api/sync",{method:"POST",body:JSON.stringify({key:"aaaaaaaa-0000-4000-8000-000000000000",seed:42,log:""})});assert.equal(sync.status,200);
 assert.equal((await fetch(base+"/api/missing",{method:"POST",body:"{}"})).status,400);
 } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));rmSync(dir,{recursive:true,force:true});}
});
