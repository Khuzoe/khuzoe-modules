import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createClient} from "./client.mjs";
import {compose} from "./compose.mjs";
const json=async name=>JSON.parse(await readFile(new URL(name+".json",import.meta.url),"utf8"));
const directory=await json("directory"),manifest=await json("manifest");
const client=createClient({manifest,directory});
const rules=new Map(manifest.rules.map(r=>[r.id,r]));
let checks=0;
for(const row of directory.rows){
 const selection=client.select(row);
 assert.equal(selection.row.source,row.source);
 assert(row.roots.every(r=>row.programs.includes(r)));
 const snapshot={version:manifest.version,rules:row.programs.map(id=>rules.get(id))};
 const isolated=compose(JSON.parse(JSON.stringify(snapshot)));
 for(const root of row.roots)assert.deepEqual(isolated.describe(root),client.describe(root));
 checks++;
}
const heat=client.select({identifier:"heat-metal",type:"spell",edition:2024});
assert.equal(heat.runSync("policy.activity",{action:"pulse",turn:"1",previous:"1"}),false);
assert.equal(heat.runSync("policy.activity",{action:"pulse",turn:"2",previous:"1"}),true);
assert.equal(heat.runSync("policy.activity",{action:"pulse",turn:"2",previous:"1",otherTurn:true}),false);
const warrior=directory.rows.find(r=>r.group==="subclasses"&&r.identifier==="planar-warrior");
assert(warrior);
const selected=client.select(warrior);
for(const [level,die] of [[10,"1d8"],[11,"2d8"]]){
 const changes=[];
 const ops=Object.fromEntries(client.describe("effects.roll").ports.map(op=>[op,v=>{
   if(op==="level.read")return level;
   if(op==="roll.convert")changes.push(v.type);
   if(op==="roll.bonus")changes.push(v.value);
 }]));
 selected.runSync("effects.roll",{kind:"damage",item:"weapon",tags:["planar"],features:[],owner:"source",targetEffects:[]},ops);
 assert.deepEqual(changes,["force",die]);
}
const ward=client.select({identifier:"arcane-ward",type:"feat",edition:2014,group:"legacy"});
const incoming=ward.runSync("legacy.ward.incoming",{type:"fire",amount:19,saved:true,saveMultiplier:0.5});
assert.equal(incoming,9);
assert.deepEqual(ward.runSync("legacy.ward.absorb",{incoming,available:4}),{remaining:5,absorbed:4,available:0});
const turret=client.select({identifier:"create-eldritch-cannon",type:"feat",edition:2014,group:"legacy"});
const swap={kind:"cannon",count:1,enabled:true,modes:["ballista"],mode:"ballista",otherTurn:true};
assert.equal(turret.runSync("companion.switch",swap),"turn");
assert.equal(turret.runSync("companion.switch",{...swap,otherTurn:false}),"ok");
assert.equal(checks,directory.rows.length);
console.log("Verificati",directory.rows.length,"profili e",checks,"esportazioni isolate. Impulso, cambio di livello, protezione e torrette OK.");
