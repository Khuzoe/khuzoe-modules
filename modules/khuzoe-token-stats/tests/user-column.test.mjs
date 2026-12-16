import test from "node:test";
import assert from "node:assert/strict";
import {registerPerformance,UserColumn} from "../scripts/user-column.mjs";

const field=()=>({textContent:"",classList:{toggle(){}}});
const remote=query=>({user:{id:"peer",active:true,query},fps:field(),ping:field(),next:0});
globalThis.document={hidden:false};
globalThis.CONFIG={queries:{}};
globalThis.game={user:{id:"self",hasPermission:permission=>permission==="QUERY_USER"},settings:{get:()=>true}};

test("the session query returns just rounded measurements or opts out",()=>{
  registerPerformance();
  const reply=CONFIG.queries["khuzoe-token-stats.performance"];
  globalThis.canvas={ready:true,fps:{values:[60,58,56]}};
  game.time={averageLatency:16.5};
  assert.deepEqual(reply(),{fps:58,ping:17});
  canvas.ready=false;
  game.time.averageLatency=NaN;
  assert.deepEqual(reply(),{fps:null,ping:null});
  game.settings.get=()=>false;
  assert.equal(reply(),null);
  game.settings.get=()=>true;
});

test("redraws do not resend a pending query or reuse a result after a user leaves",async()=>{
  const col=new UserColumn();
  let resolve,count=0;
  const row=remote(()=>{count++;return new Promise(done=>{resolve=done;});});
  col.rows.set("peer",row);
  col.refreshStats();
  col.refreshStats();
  assert.equal(count,1);
  col.rows.delete("peer");
  resolve({fps:45,ping:14});
  await Promise.resolve();
  assert.equal(row.fps.textContent,"");
  assert.equal(row.pending,false);
});

test("each row shows its own readings and clears unavailable or invalid values",async()=>{
  const col=new UserColumn();
  const row=remote(async()=>({fps:52,ping:0}));
  col.rows.set("peer",row);
  await col.requestStats(row);
  assert.equal(row.fps.textContent,"52 FPS");
  assert.equal(row.ping.textContent,"0 ms");
  row.user.query=async()=>({fps:-12,ping:"8"});
  await col.requestStats(row);
  assert.equal(row.fps.textContent,"—");
  assert.equal(row.ping.textContent,"—");
  row.user.query=async()=>{throw new Error("timeout");};
  await col.requestStats(row);
  assert.ok(row.next>Date.now());
  assert.equal(row.pending,false);
});
