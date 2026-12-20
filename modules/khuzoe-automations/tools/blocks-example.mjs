// Eseguire con Node.js dalla cartella esportata. Nessun client Foundry richiesto.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {compose} from "./compose.mjs";
import {ref,calc,VERSION} from "./core.mjs";

const source=JSON.parse(await readFile(new URL("manifest.json",import.meta.url),"utf8"));
const game=compose(source);

// Reazione a un colpo. Lo stato rimane nell'applicazione chiamante.
async function hit({accept=true,applied=true,conscious=true}={}){
  const host={source:20,target:18,reserved:false,used:false,deferred:0};
  const damage=7;
  const ports={
    "reaction.ready":()=>!host.used&&!host.reserved,
    "target.valid":({excludeSelf,group})=>excludeSelf&&group==="alliedAuras",
    "event.claim":()=>true, // Nell'app reale, prenotare l'evento una volta sola.
    "reaction.offer":async()=>accept,
    "reaction.reserve":()=>host.reserved=true,
    "damage.prevent":({amount})=>amount===damage,
    "damage.defer":({amount})=>{host.deferred=amount;},
    "damage.pure":({amount,recipient})=>{host[recipient]-=amount;return true;},
    "resource.commit":()=>{host.used=true;host.reserved=false;},
    "resource.refund":()=>{host.reserved=false;}
  };
  const intercepted=await game.run("npc.protect",{amount:damage,transfer:false,unreducible:false},ports);
  if(intercepted)await game.run("npc.transfer",{applied,conscious,amount:host.deferred},ports);
  else if(applied)host.target-=damage;
  return [host.source,host.target,host.used,host.reserved];
}
assert.deepEqual(await hit(),[13,18,true,false]);
assert.deepEqual(await hit({accept:false}),[20,11,false,false]);
assert.deepEqual(await hit({applied:false}),[20,18,false,false]);
assert.deepEqual(await hit({conscious:false}),[20,11,false,false]);

// Nuova regola definita interamente come dati. Stesso blocco di verifica,
// nuova formula e nuovo evento, senza modifiche al motore.
const custom=compose({version:VERSION,rules:[{
  id:"demo.guard",on:"damage.before",steps:[
    {op:"guard",args:{test:calc("gt",ref("input.hit"),0),otherwise:0}},
    {op:"reaction.offer",as:"accepted",args:{amount:ref("input.hit")}},
    {op:"guard",args:{test:ref("accepted"),otherwise:0}},
    {op:"return",args:{value:calc("min",ref("input.hit"),ref("input.limit"))}}
  ]
}]},{allow:["reaction.offer"]});
assert.equal(await custom.run("demo.guard",{hit:7,limit:4},{"reaction.offer":()=>true}),4);
assert.equal(await custom.run("demo.guard",{hit:7,limit:4},{"reaction.offer":()=>false}),0);
console.log("OK · reazione, rinuncia, annullamento, ripristino, regola ricomposta");
