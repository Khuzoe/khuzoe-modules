import assert from "node:assert/strict";
import {compose,exportRules,ref,calc} from "../scripts/blocks/index.mjs";
const end=value=>({op:"return",args:{value}});
const main={id:"test.main",on:"cast",steps:[
  {op:"event.start"},
  {op:"program.run",args:{program:"test.each",input:{base:ref("input.power")}},as:"results"},
  end(ref("results"))
]};
const each={id:"test.each",on:"target",steps:[
  {op:"target.each",args:{program:"test.target",input:{base:ref("input.base")}},as:"rows"},
  end(ref("rows"))
]};
const target={id:"test.target",on:"recipient",steps:[
  {op:"hp.add",args:{amount:calc("add",ref("input.base"),ref("input.bonus"))},as:"done"},end(ref("done"))
]};
assert.throws(()=>compose([main]),/assente/);
assert.throws(()=>compose([main,{...each,steps:[{op:"program.run",args:{program:main.id}}]}]),/ciclica/);
const engine=compose([main,each,target]);
assert.deepEqual(engine.describe(main.id).ports,["event.start","target.each","hp.add"]);
let started=0;
const host={
  "event.start":()=>{started++;},
  "target.each":(args,context,run)=>Promise.all(context.map(row=>run({bonus:row.bonus},row))),
  "hp.add":({amount},row)=>row.name+"+"+amount
};
const context=[{name:"A",bonus:2},{name:"B",bonus:4}];
await assert.rejects(engine.run(main.id,{power:5},{...host,"hp.add":undefined},{context}),/hp.add/);
assert.equal(started,0);
assert.deepEqual(await engine.run(main.id,{power:5},host,{context}),["A+7","B+9"]);
const complete=compose(exportRules());
const id="catalog.spell.2014.disintegrate.finish";
const seen=[];
await complete.run(id,{},{
  "target.each":({selection},ctx,run)=>{
    assert.equal(selection,"damageEntries");
    return Promise.all([true,false].map(flag=>run({},flag)));
  },
  "condition.test":({predicate},fatal)=>predicate==="lethalToCharacter"&&fatal,
  "status.confirm":({params},fatal)=>seen.push([params.status,fatal])
});
assert.deepEqual(seen,[["dead",true]]);
console.log("Blocks · composizione, contesti isolati, controllo dipendenze, catalogo",complete.manifest.rules.length);
