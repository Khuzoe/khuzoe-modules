import assert from "node:assert/strict";
import {coverage} from "./blocks-coverage.mjs";
import {manifest,compile,compose,inventory,exportRules,requirements} from "../scripts/blocks/index.mjs";
import {subclassData} from "../scripts/engine/subclass-data.mjs";
import {subclassSheet} from "../scripts/engine/subclass-model.mjs";

const report=coverage(),data=inventory();
const names=new Set(manifest.rules.map(r=>r.id));
const linked=new Set();
for(const group of ["standard","subclasses","talents","legacy","campaign"]){
  const rows=report[group];
  assert(rows.length>0,group);
  for(const row of rows){
    if(row.status==="native"){
      assert.equal(group,"legacy");
      assert.equal(row.programs.length,0);
    }else{
      assert(["partial","program"].includes(row.status),group+" · "+row.identifier+" manca una regola");
      assert(row.programs.length>0,row.identifier);
    }
    for(const id of [...row.programs,...row.alternatePrograms??[]]){
      assert(names.has(id),id);
      linked.add(id);
    }
    for(const b of row.branches??[]){
      assert(b.program&&row.programs.includes(b.program),row.identifier);
      assert.deepEqual(b.pending,[]);
    }
  }
}
assert.deepEqual(report.unmappedPrograms,[...names].filter(id=>!linked.has(id)));
assert.equal(report.summary.subclasses.compiledBranches+report.summary.talents.compiledBranches,data.branches.length);
for(const row of subclassData.filter(d=>d.stock)){
 const uses=subclassSheet({},row).uses;
 assert(uses?.[0]&&uses[1]?.[0]?.[0]&&uses[1][0][1]==="recoverAll",row.id);
}
const subset=exportRules(["npc.protect","npc.transfer","resource.scale"]);
const restored=compose(JSON.parse(JSON.stringify(subset)));
assert.equal(await restored.run("resource.scale",{level:4,baseLevel:2,base:5,perLevel:5}),15);
const selected=exportRules(["recipe.talent.87.1"]);
assert(selected.rules.some(r=>r.id==="class.metaCost"));
const permit=Object.keys(requirements().ports);
assert.equal(compile(exportRules(),{allow:permit}).manifest.rules.length,names.size);
assert.throws(()=>compile(subset,{allow:[]}),/autorizzata/);
console.log("Mappa cataloghi, dipendenze esterne e riserve di scheda OK",names.size);
