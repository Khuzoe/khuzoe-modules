import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {createClient} from "./client.mjs";

const load=async file=>JSON.parse(await readFile(new URL(file,import.meta.url),"utf8"));
const client=createClient({manifest:await load("manifest.json"),directory:await load("directory.json")});
const flame=client.select({type:"spell",identifier:"sacred-flame",edition:2024});
assert.equal(flame.fallback,false);
const facts={activity:"utility",single:true,selected:true,groupPresent:true};
assert.equal(flame.plan({...facts,rolledDamage:true}),null);
let roll;
const plan=flame.plan(facts);
await flame.run(plan.entry,{level:0,casterLevel:11,dc:15},{"roll.saveDamage":args=>{roll=args;}});
assert.equal(roll.number,3);
assert.equal(roll.faces,8);
const heat=client.select({type:"spell",identifier:"heat-metal",edition:2024});
assert.equal(heat.fallback,true);
assert.deepEqual(heat.events("spell.cast"),["spell.proc.heat-metal.cast"]);
assert.equal(client.select({type:"spell",identifier:"heat-metal",edition:2024,fallback:false}),null);
const ring=client.select({type:"campaign",identifier:"Anello della Costituzione"});
assert(ring.row.programs.includes("gear.traits")&&ring.row.programs.includes("party.constitution"));
const closed=await client.run("reaction.interrupt",{local:true,remote:true,level:3},{
 "reaction.local":()=>({closed:true}),"reaction.remote":()=>assert.fail(),"workflow.stop":()=>assert.fail(),"check.roll":()=>assert.fail()
});
assert.equal(closed,false);
console.log("OK · scelta edizione, nessun doppio danno, "+roll.number+"d"+roll.faces+", profilo di campagna, reazione chiusa");
