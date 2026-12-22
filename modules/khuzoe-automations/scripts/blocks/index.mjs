// Standalone public entry point. Imported on demand by the GM API. No bridge
// to the current world, sockets, accounts or documents is exported.
import {compile,VERSION,operators} from "./core.mjs";
import {rules as campaign} from "./campaign.mjs";
import {rules as manual} from "./manual.mjs";
import {rules as reactions} from "./reactions.mjs";
import {rules as native} from "./native.mjs";
import {rules as damage} from "./damage.mjs";
import {rules as activation} from "./activation.mjs";
import {rules as availability} from "./availability.mjs";
import {rules as equipment} from "./equipment.mjs";
import {rules as companions} from "./companions.mjs";
import {rules as featureEvents} from "./feature-events.mjs";
import {rules as effectEvents} from "./effect-events.mjs";
import {rules as formEvents} from "./form-events.mjs";
import {rules as responseEvents} from "./response-events.mjs";
import {rules as standard} from "./standard.mjs";
import {rules as commands} from "./follow.mjs";
import {rules as special} from "./follow-special.mjs";
import {rules as spells} from "./spells.mjs";
import {rules as scenes} from "./scenes.mjs";
import {rules as classes} from "./classes.mjs";
import {rules as recipes,recipeIndex} from "./recipes.mjs";
import {rules as combat} from "./combat.mjs";
import {rules as resources} from "./resources.mjs";
import {rules as traits} from "./traits.mjs";
import {rules as ongoing} from "./ongoing.mjs";
import {rules as gear} from "./gear.mjs";
import {rules as npc} from "./npc.mjs";
import {rules as motion} from "./motion.mjs";
import {rules as party} from "./party.mjs";
import {rules as summon} from "./summon.mjs";
import {rules as sheet} from "./sheet.mjs";
import {rules as scaling} from "./scaling.mjs";
import {rules as rolls} from "./rolls.mjs";
import {rules as progression} from "./progression.mjs";
import {rules as grants} from "./grants.mjs";
import {rules as legacyClasses} from "./legacy-classes.mjs";
import {rules as legacySpells} from "./legacy-spells.mjs";
import {rules as legacyParty} from "./legacy-party.mjs";
import {rules as encounters} from "./encounters.mjs";
import {rules as catalog} from "./catalog.mjs";
export {compile,VERSION,ref,calc,operators} from "./core.mjs";
export {createClient} from "./client.mjs";
export {compose} from "./compose.mjs";
export {recipeFormula} from "./recipes-language.mjs";

const groups={availability,activation,campaign,manual,reactions,native,damage,standard,spells,scenes,classes,recipes,combat,resources,traits,ongoing,gear,npc,party,summon,catalog,encounters,grants,legacyParty,legacyClasses,legacySpells,progression,rolls,sheet,scaling,commands,special,
  equipment,companions,effectEvents,formEvents,responseEvents,featureEvents,motion};
const programs=compile(Object.values(groups).flat());
export const manifest=programs.manifest;
export const {run,runSync,forEvent,describe}=programs;
const index=new Map(manifest.rules.map(r=>[r.id,r]));
// Select a closed set of programs for embedding. Hosts that execute child
// programs per recipient also need the transitive requirements.
function select(ids) {
  if(!Array.isArray(ids))throw TypeError("Elenco di regole richiesto");
  const found=new Set();
  for(const id of ids)found.add(id);
  for(const id of found){
    const rule=index.get(id);
    if(!rule)throw Error("Regola assente · "+id);
    for(const step of rule.steps){
      const child=step.args?.program;
      if(typeof child==="string")found.add(child);
      if(step.op==="action.publish")for(const next of step.args.programs??[])found.add(next);
    }
  }
  return [...found];
}
export function exportRules(ids) {
  const rules=ids===undefined?manifest.rules:select(ids).map(id=>index.get(id));
  return structuredClone({version:VERSION,rules});
}
export function requirements(ids) {
  const selected=select(ids??[...index.keys()]);
  const rows=selected.map(describe);
  const ports=new Map();
  function record(id,op,args,readsResult){
    if(!ports.has(op))ports.set(op,new Map());
    const names=Object.keys(args??{}).sort(),key=names.join(",");
    const p=ports.get(op);
    if(!p.has(key))p.set(key,{fields:names,examples:[],readsResult:false});
    const shape=p.get(key);
    if(shape.examples.length<3&&!shape.examples.includes(id))shape.examples.push(id);
    if(readsResult)shape.readsResult=true;
  }
  for(const id of selected)for(const step of index.get(id).steps){
    if(["guard","set","return"].includes(step.op))continue;
    record(id,step.op,step.args,step.as||step.rollback||step.commit);
    if(step.rollback)record(id,step.rollback,step.args,false);
  }
  return {version:VERSION,operators:[...operators],rules:rows,ports:Object.fromEntries(
    [...ports].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,[...v.values()]]))};
}
export function inventory() {
  const families=Object.fromEntries(Object.entries(groups).map(([k,rows])=>[k,rows.length]));
  const branches=structuredClone(recipeIndex);
  return {version:VERSION,families,programs:index.size,branches};
}
