import {definition,scope,mod,dc,values,martialDie,featureLevel,level,creatureKind,sparkDie} from "./class-model.mjs";
import {features} from "./class-events.mjs";
import {asItem,pay} from "./class-resources.mjs";
import {choose,tell,throwDice,each,makeRoll,resolveRoll,prompt,caster} from "./spell-tools.mjs";
import {attachedEffect,condition} from "./effect-adapter.mjs";
import {rollTargetSavingThrow} from "../target-saves.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";
import {followupOptions} from "./bindings.mjs";
import {restoreGroup} from "./restoration.mjs";
import {relocate} from "./spell-scene.mjs";
import {abilities,pick,rollChosenSkill} from "./class-choices.mjs";
import {recipients} from "./dispatch.mjs";
import {plans} from "../blocks/classes.mjs";
const compute=(name,i,facts={})=>plans.runSync("class."+name,{rank:i.rank,features:[...i.known.keys()],...facts});
async function targetRule(i,t,name,facts={}){
 if(i.cancelled())return;
 let applied;
 await plans.run("class."+name,{dc:i.dc,...facts},{
   "save.roll":async({ability,dc})=>{
     const r=await rollTargetSavingThrow(t,ability,dc,{saveItemUuid:i.item.uuid});
     return !i.cancelled()&&typeof r?.success==="boolean"?r.success:null;
   },
   "choice.confirm":async({prompt})=>!!await choose(i,"Non morto · "+t.name,[prompt])&&!i.cancelled(),
   "condition.apply":async({status})=>{applied=await condition(t.actor,status);},
   "effect.add":async data=>{applied=await effect(i,t,structuredClone(data));},
   "token.relocate":async data=>{applied=await relocate(i,structuredClone(data));}
 });
 return applied;
}

export const effect=(i,t,s)=>attachedEffect(t,i,{id:i.rule.id,edition:i.rule.edition,...s},null,i.create);
const save=(i,t,k)=>rollTargetSavingThrow(t,k,i.dc,{saveItemUuid:i.item.uuid});
const failed=async(i,t,k)=>!i.cancelled()&&(await save(i,t,k))?.success===false;
// Only primitive operations cross the boundary. Rolls, gains and effects
// retain their native return values in this invocation, never in the plan.
const labels={bludgeoning:"Contundente",piercing:"Perforante",slashing:"Tagliente",push:"Spinta",
 stagger:"Svantaggio al prossimo TS e niente AdO",sunder:"Bonus al prossimo attacco contro il bersaglio",
 sap:"Svantaggio al prossimo attacco",hit:"Attacco",damage:"Danni",check:"Prova",save:"TS",current:"Correzione del tiro già effettuato",
 light:"Luce",sound:"Suono",image:"Immagine",odor:"Odore",attack:"Attacco",dash:"Scatto",disengage:"Disimpegno",hide:"Nascondersi"};
const formula=({amount,count,sides,bonus})=>amount!=null?String(amount):count+"d"+sides+(bonus!=null?"+"+bonus:"");
export async function play(i,action,extra={},custom={}){
 const label=k=>k==="slow"?(i.spec.op==="brutal"?"Rallenta di 15 ft":"Rallenta di 10 ft"):labels[k]??k;
 const facts={rank:i.rank,kind:i.spec.op??null,modern:i.spec.edition===2024,features:[...i.known.keys()],
   str:mod(i.owner,"str"),dex:mod(i.owner,"dex"),wisdom:mod(i.owner,"wis"),intelligence:mod(i.owner,"int"),
   die:i.spec.die??null,...extra};
 let result;
 const record=fn=>async args=>{if(!i.cancelled())result=await fn(args);};
 await plans.run("class.action."+action,facts,{
   "choice.pick":async({prompt,options})=>{
     const answer=await choose(i,prompt,options.map(k=>({label:label(k),key:k})));
     return i.cancelled()?null:answer?.key??null;
   },
   "choice.confirm":async({prompt})=>!!await choose(i,"Risposta",[prompt])&&!i.cancelled(),
   "resource.spend":({pool,amount})=>!i.cancelled()&&pay(i,pool,amount),
   "attack.roll":record(data=>unarmed(i,data)),
   "damage.roll":record(({count,sides,type,bonus,save,half})=>resolveRoll(i,{...(save?{save,half:!!half}:{}),
     damage:[[count,sides,type,0,String(bonus??"")]]})),
   "healing.grant":record(args=>restoreGroup(i,formula(args),"healing")),
   "hp.temporary":record(args=>restoreGroup(i,formula(args),"temphp")),
   "effect.add":record(({mode,count,sides,bonus,...data})=>{
      const spec=structuredClone(data);
      if(mode)spec.label=label(mode);
      if(count)spec.changes.push([bonus,count+"d"+sides]);
      return i.buff(spec);
   }),
   "skill.roll":record(({skill})=>i.owner.rollSkill({skill})),
   "token.relocate":record(data=>relocate(i,structuredClone(data))),
   "notice.show":record(({key,message,amount,private:priv})=>tell(i,[message??key,amount].filter(x=>x!=null).join(" "),priv)),
   ...custom
 });
 return result;
}
async function unarmed(i,{count,sides,bonus,type,ability}){
 const data=makeRoll(i,{attack:"M",damage:[[1,sides,type,0,String(bonus)]]});
 data.attack.ability=ability;
 data.attack.type.classification="weapon";
 for(let n=0;n<count&&!i.cancelled();n++){
   const w=await runSyntheticActivityData(structuredClone(data),i.item,i.targets,followupOptions());
   if(!w||w.aborted)break;
 }
}
export const classStrike=(i,id=i.spec.id)=>play(i,"strike",{primal:id==="primal-strike"});
const damage=async(i,n,d,type,bonus="")=>resolveRoll(i,{damage:[[n,d,type,0,String(bonus)]]});
async function turn(i){
 const abjure=i.spec.op==="abjure",modern=i.spec.edition===2024;
 i.dc=dc(i.owner,abjure?"cha":"wis");
 const cr=Math.max(-1,...[...i.known].filter(([id])=>id.startsWith("destroy-undead")).map(([,f])=>
   plans.runSync("class.destroyUndead",{rank:featureLevel(f),fixed:definition(f).cr??null})));
 const sear=compute("sear",i,{modern,abjure,wisdom:mod(i.owner,"wis")});
 const targets=[];
 for(const t of i.targets)if(await failed(i,t,"wis"))targets.push(t);
 if(!targets.length)return;
 if(sear.enabled)await damage({...i,targets},sear.count,sear.sides,sear.type);
 return each({...i,targets},async t=>{
   const rating=Number(t.actor.system.details.cr);
   return targetRule(i,t,"target.turn",{abjure,modern,gm:!!game.user.isGM,kind:creatureKind(t.actor)??null,
      cr:Number.isFinite(rating)?rating:Number.MAX_SAFE_INTEGER,limit:cr});
 });
}
export async function selectCunning(i,max=Infinity){
 const id=i.spec.id,selected=[];
 const fixed=id.split("-cost-")[0],labels={};
 let n=0;
 for(;;){
   const list=[];
   const {automatic,limit}=plans.runSync("class.cunning.options",{fixed,feature:id,rank:i.rank,
     selected,available:Number.isFinite(max)?max-n:Number.MAX_SAFE_INTEGER,features:[...i.known.keys()]},{
       "choice.add":option=>{list.push(option);}
   });
   if(!list.length||selected.length>=limit)break;
   const key=automatic?fixed:await pick(i,"Dadi di furtivo da sostituire",Object.fromEntries(list.map(({key,label,cost})=>[key,label+" · "+cost+"d6"])));
   const chosen=list.find(entry=>entry.key===key);
   if(!chosen||i.cancelled())break;
   selected.push(key);labels[key]=chosen.label;n+=chosen.cost;
 }
 return {n,selected,labels};
}
export async function maneuver(i,plan){
 const {n,selected,labels}=plan??await selectCunning(i);
 if(!n)return;
 i.dc=dc(i.owner,"dex");
 if(!plan)await tell(i,"Riduci il danno furtivo di "+n+"d6 se lo stai gestendo a mano.");
 const errors=[];
 for(const key of selected){
   const label=labels[key];
   if(key==="withdraw"){await targetRule(i,null,"cunning.withdraw");continue;}
   const result=await each(i,t=>targetRule(i,t,"cunning."+key,{label}));
   errors.push(...result.errors);
 }
 return {errors};
}
import {feats as subclassFeatures} from "./subclass-events.mjs";
export async function sneakPlan(w,a,formula,targets,create){
 const minimum=subclassFeatures(a).has(1240);
 const finish=s=>minimum?s.replace(/d6$/i,"d6min3"):s;
 const known=features(a),item=known.get("cunning-strike")??known.get("devious-strikes");
 if(!item||!/^\d+d6$/i.test(formula))return {formula:finish(formula)};
 const spec=definition(item);
 const i={known,instance:w,owner:a,targets:recipients(targets),item,spec,rank:featureLevel(item),rule:spec,create,cancelled:()=>!!w.aborted,level:0};
 const max=parseInt(formula,10),plan=await selectCunning(i,max);
 const left=plans.runSync("class.cunning.remaining",{value:max,cost:plan.n,minimum});
 return {formula:left.count?left.count+"d6"+(left.minimum?"min"+left.minimum:""):"0",resolve:()=>maneuver(i,plan)};
}
async function reduce(i){
 const form=await prompt(i,'<label class="form-group">Danni ricevuti<input name="n" type="number" min="0"></label><label>Ripristina i PF già persi <input name="apply" type="checkbox"></label>',"Riduci");
 if(!form)return;
 const n=Number(form.get("n"));
 if(!Number.isFinite(n))return;
 const {reduction,remaining,heal,counter}=await plans.run("class.reduce",{
   kind:i.spec.op,rank:i.rank,dex:mod(i.owner,"dex"),damage:n,targeted:!!i.selected.length
 },{"dice.roll":({formula,bonus})=>throwDice(i,formula+"+"+bonus)});
 await tell(i,"Riduzione "+reduction+(n>0?" · restano "+remaining:""));
 return play(i,"counter",{damage:n,heal,apply:!!form.get("apply"),counter},{
   "attack.roll":args=>unarmed({...i,targets:i.selected},args),
   "damage.roll":({save,count,sides,type,bonus})=>resolveRoll({...i,targets:i.selected},{save,damage:[[count,sides,type,0,String(bonus)]]})
 });
}
async function reroll(i){
 const check=i.spec.op==="guidance";
 const ability=await pick(i,check?"Nuova prova":"Nuovo TS",abilities);
 if(!ability)return;
 await plans.run("class.retry",{ability,kind:i.spec.op},{
   "ability.roll":async({kind,ability})=>!!(await i.owner[kind==="check"?"rollAbilityCheck":"rollSavingThrow"]({ability}))?.length,
   "resource.spend":()=>pay(i)
 });
}
const step=i=>play(i,"step");
const actionPorts=i=>({
 "choice.pick":({prompt,options})=>choose(i,prompt,options),
 "choice.confirm":async({bonus})=>!!await choose(i,"La prova con +"+bonus+" riesce?",["Sì, spendo Second Wind"]),
 "dice.roll":({formula})=>throwDice(i,formula),
 "resource.spend":({pool,amount})=>pay(i,pool,amount)
});
export const combatActions={
 step,cunningAction:step,cunning:async i=>maneuver(i),turn,abjure:turn,deflect:reduce,slowFall:reduce,guidance:reroll,saveReroll:reroll,indomitable:reroll,
 unarmed:i=>play(i,"unarmed"),forceHit:i=>play(i,"forceHit"),strike:i=>classStrike(i),tactical:i=>play(i,"tactical"),brutal:i=>play(i,"tactical"),
 flurry:i=>play(i,"flurry"),
 vanish:i=>rollChosenSkill(i),
 halfMove:i=>targetRule(i,null,"advance"),
 coordinated:i=>play(i,"coordinated"),
 stun:i=>each(i,t=>targetRule(i,t,"stun")),
 spark:i=>play(i,"spark"),
 focusAim:async i=>{
   const bonus=await plans.run("class.focusAim",{},actionPorts(i));
   if(bonus)return tell(i,"Correzione dell’attacco +"+bonus);
 },
 mind:i=>plans.run("class.mind",{},actionPorts(i)),
 luck:async i=>{
   const v=await plans.run("class.luck",{},actionPorts(i));
   if(v)return tell(i,v);
 },
 relentless:async i=>{
   const f=asItem(i),difficulty=Number(f.flags?.[scope]?.relentlessDC)||10;
   let result;
   await plans.run("class.relentless",{dc:difficulty},{
     "save.roll":async({ability,dc})=>(await rollTargetSavingThrow(caster(i),ability,dc))?.success??null,
     "counter.set":async({key,value})=>{await f.setFlag(scope,key,value);},
     "hp.current":()=>i.owner.system.attributes.hp.value,
     "healing.grant":async({amount})=>{result=await restoreGroup({...i,targets:[caster(i)]},String(amount),"healing");}
   });
   return result;
 },
 slayer:i=>play(i,"slayer")
};
