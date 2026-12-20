import {values,completeCost,mod,dc} from "./class-model.mjs";
import {configOf,talentAbility,chosenScore} from "./talent-model.mjs";
import {planCast} from "./talent-spells.mjs";
import {runFeatureProgram} from "./subclass-actions.mjs";
import {choose,each,escape,caster,prompt} from "./spell-tools.mjs";
import {activeTalents} from "./talent-passives.mjs";
import {abilities,pick} from "./class-choices.mjs";
import {effect} from "./class-combat.mjs";
import {asItem} from "./class-resources.mjs";
import {plans} from "../blocks/recipes.mjs";

async function hitDice(i,{sides,minimum,maximum,program,healing}){
 const rows=values(i.owner.items).filter(f=>f.type==="class"&&sides.some(n=>"d"+n===f.system.hd?.denomination));
 if(!rows.length)return 0;
 const form=await prompt(i,"<p>Dadi vita da spendere</p>"+rows.map((f,k)=>{
   const hd=f.system.hd;
   return '<label class="form-group">'+escape(f.name+" · "+hd.value+" "+hd.denomination)+'<input type="number" step="1" min="0" name="n'+k+'" value="'+Number(k===0)+'"></label>';
 }).join(""));
 if(!form||i.cancelled())return null;
 const use=rows.map((f,k)=>({f,n:Number(form.get("n"+k))})).filter(x=>x.n);
 if(!use.length)return null;
 const feats=activeTalents(i.owner),pieces=[];
 for(const {f,n} of use){
   if(!Number.isFinite(n))return null;
   const die=plans.runSync(program,{n,sides:Number(f.system.hd.denomination.slice(1)),minimum,maximum,healing,maximize:feats.has(215),minimumThree:feats.has(230)});
   if(!die)return null;
   pieces.push(die.fixed??die.count+"d"+die.sides+(die.floor?"min"+die.floor:""));
 }
 i.prepared={use,formula:pieces.join("+"),type:null};
 return use.length;
}
const adapter={
 context(i){
   i.selected=i.targets;
   i.buff=(data,targets=false)=>each(targets?i:{...i,targets:[caster(i)]},t=>effect(i,t,data));
   i.effectState={talentItem:asItem(i).id,prepaid:!!completeCost(i.instance.activity)};
   return {stat:i.spec.stat??null,style:configOf(i.item).style??null,score:!!chosenScore(i.item)};
 },
 ports:i=>({
   "ability.select":({label,allowed,preferred})=>{
     const entries=[...allowed].sort((a,b)=>Number(b===preferred)-Number(a===preferred)).map(key=>[key,abilities[key]]);
     return pick(i,label,Object.fromEntries(entries));
   },
   "ability.apply":({stat,fixed,weapon})=>{
     i.spec.stat=stat;
     i.stats.M=i.abilityMod=mod(i.owner,stat);
     i.stats.V=Number(i.owner.system.abilities?.[stat]?.value??10);
     i.rank=i.stats.L;
     i.dc=fixed??dc(i.owner,stat);
     if(weapon)i.weaponAttack=true;
   },
   "actor.choose":async({label,visible,field})=>{
     const model=await choose(i,label,values(game.actors).filter(a=>(!visible||a.visible)&&a.system.attributes?.[field]));
     if(model)return Number(model.system.attributes.hp.effectiveMax??model.system.attributes.hp.max);
   },
   "token.snapshot":()=>{
     const origin=caster(i),tokens=[...new Set([origin,...i.targets])],scene=origin?.parent;
     const sameScene=!!scene&&tokens.every(t=>t?.parent===scene);
     if(sameScene)i.prepared={tokens,positions:tokens.map(t=>({x:t.x,y:t.y})),scene};
     return {sameScene,count:tokens.length,owned:tokens.every(t=>t?.isOwner),names:tokens.map(t=>t?.name).join(" → ")};
   },
   "hitDice.select":args=>hitDice(i,args),
   "spell.prepare":async({kind,stock,program})=>{
     const activity=await planCast(i,kind,program,stock);
     if(!activity)return false;
     i.activities.push(activity);
     return true;
   }
 })
};
export function runTalent(raw,create){
 const d=raw.rule.talent;
 return runFeatureProgram(raw,create,{...d,stat:talentAbility(raw.owner,raw.item,d)},adapter);
}
