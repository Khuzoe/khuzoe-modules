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
import {abilities,pick} from "./class-choices.mjs";
import {recipients} from "./dispatch.mjs";

export const effect=(i,t,s)=>attachedEffect(t,i,{id:i.rule.id,edition:i.rule.edition,...s},null,i.create);
const save=(i,t,k)=>rollTargetSavingThrow(t,k,i.dc,{saveItemUuid:i.item.uuid});
const failed=async(i,t,k)=>!i.cancelled()&&(await save(i,t,k))?.success===false;
const types={bludgeoning:"Contundente",piercing:"Perforante",slashing:"Tagliente"};
const damage=async(i,n,d,type,bonus="")=>resolveRoll(i,{damage:[[n,d,type,0,String(bonus)]]});
const monkDie=i=>martialDie(i.rank,i.spec.edition===2024||i.known.has("martial-arts-die"));
async function unarmed(i,number=1,force=false){
 const ability=mod(i.owner,"str")>mod(i.owner,"dex")?"str":"dex";
 const data=makeRoll(i,{attack:"M",damage:[[1,monkDie(i),force?"force":"bludgeoning",0,String(mod(i.owner,ability))]]});
 data.attack.ability=ability;
 data.attack.type.classification="weapon";
 for(let n=0;n<number&&!i.cancelled();n++){
   const w=await runSyntheticActivityData(structuredClone(data),i.item,i.targets,followupOptions());
   if(!w||w.aborted)break;
 }
}
export async function classStrike(i,id=i.spec.id){
 const primal=id==="primal-strike",improved=primal?"improved-elemental-fury":"improved-blessed-strikes";
 const type=await choose(i,"Tipo di danno",primal?["cold","fire","lightning","thunder"]:["radiant","necrotic"]);
 if(type)await damage(i,i.rank>=14||i.known.has(improved)?2:1,8,type);
}
async function turn(i){
 const abjure=i.spec.op==="abjure",modern=i.spec.edition===2024;
 i.dc=dc(i.owner,abjure?"cha":"wis");
 const cr=Math.max(-1,...[...i.known].filter(([id])=>id.startsWith("destroy-undead")).map(([,f])=>definition(f).cr??[.5,1,2,3,4][[8,11,14,17].filter(n=>featureLevel(f)>=n).length]));
 const sear=modern&&!abjure&&i.known.has("sear-undead");
 const targets=[];
 for(const t of i.targets)if(await failed(i,t,"wis"))targets.push(t);
 if(!targets.length)return;
 if(sear)await damage({...i,targets},Math.max(1,mod(i.owner,"wis")),8,"radiant");
 return each({...i,targets},async t=>{
   const canDestroy=!modern&&game.user.isGM&&creatureKind(t.actor)==="undead"&&Number(t.actor.system.details.cr)<=cr;
   if(canDestroy&&await choose(i,"Non morto · "+t.name,["Segna come morto al posto di scacciarlo"]))return condition(t.actor,"dead");
   return effect(i,t,{seconds:60,expiry:["isDamaged"],statuses:["frightened",...(!abjure&&modern?["incapacitated"]:[])],label:abjure?"Abiurato":"Scacciato"});
 });
}
async function tactical(i,brutal){
 const modes=brutal?{push:"Spinta",slow:"Rallenta di 15 ft",stagger:"Svantaggio al prossimo TS e niente AdO",sunder:"Bonus al prossimo attacco contro il bersaglio"}:{push:"Spinta",slow:"Rallenta di 10 ft",sap:"Svantaggio al prossimo attacco"};
 const key=await pick(i,"Effetto",modes);
 if(!key)return;
 if(brutal){
   const type=await pick(i,"Tipo di danno",types);
   if(!type)return;
   await damage(i,i.rank>=17?2:1,10,type);
 }
 if(key==="push")return relocate(i,{});
 return i.buff({seconds:6,label:modes[key],changes:[{slow:["speed",brutal?-15:-10],stagger:["penalty","ability.save.all"],sap:["penalty","attack.all"],sunder:["grantHit","1d10"]}[key]],
   expiry:[{slow:"turnStartSource",stagger:"isSave",sap:"1Attack",sunder:"isAttacked"}[key],"turnStartSource"]});
}
const maneuvers={
 poison:[1,"Veleno","con","poisoned",60],trip:[1,"Sbilanciare","dex","prone"],withdraw:[1,"Ritirata"],
 daze:[2,"Frastornare","con",null,6],"knock-out":[6,"Mettere KO","con","unconscious",60],obscure:[3,"Accecare","dex","blinded",6]
};
export async function selectCunning(i,max=Infinity){
 const id=i.spec.id,selected=[];
 const fixed=id.split("-cost-")[0];
 let n=0;
 const limit=!maneuvers[fixed]&&(i.known.has("improved-cunning-strike")||i.rank>=11)?2:1;
 for(let j=0;j<limit;j++){
   const list=Object.entries(maneuvers).filter(([k,[cost]])=>!selected.includes(k)&&cost+n<=max&&
    (maneuvers[fixed]?k===fixed:cost===1||id==="devious-strikes"||i.rank>=14||i.known.has("devious-strikes")));
   const k=maneuvers[fixed]&&list.length?fixed:await pick(i,"Dadi di furtivo da sostituire",Object.fromEntries(list.map(([k,[cost,label]])=>[k,label+" · "+cost+"d6"])));
   if(!k)break;
   selected.push(k);n+=maneuvers[k][0];
 }
 return {n,selected};
}
export async function maneuver(i,plan){
 const {n,selected}=plan??await selectCunning(i);
 if(!n)return;
 i.dc=dc(i.owner,"dex");
 if(!plan)await tell(i,"Riduci il danno furtivo di "+n+"d6 se lo stai gestendo a mano.");
 const errors=[];
 for(const key of selected){
   const [,label,k,status,seconds]=maneuvers[key];
   if(!k){await relocate(i,{selfMove:true});continue;}
   const result=await each(i,async t=>{
     if(!await failed(i,t,k))return;
     if(status==="prone")return condition(t.actor,status);
     return effect(i,t,{id:"cunning-"+key,seconds,label,statuses:status?[status]:[],repeat:seconds===60?k:undefined,
       expiry:key==="knock-out"?["isDamaged"]:seconds===6?["turnEnd"]:[]});
   });
   errors.push(...result.errors);
 }
 return {errors};
}
import {feats as subclassFeatures} from "./subclass-events.mjs";
export async function sneakPlan(w,a,formula,targets,create){
 const finish=s=>subclassFeatures(a).has(1240)?s.replace(/d6$/i,"d6min3"):s;
 const known=features(a),item=known.get("cunning-strike")??known.get("devious-strikes");
 if(!item||!/^\d+d6$/i.test(formula))return {formula:finish(formula)};
 const spec=definition(item);
 const i={known,instance:w,owner:a,targets:recipients(targets),item,spec,rank:featureLevel(item),rule:spec,create,cancelled:()=>!!w.aborted,level:0};
 const max=parseInt(formula,10),plan=await selectCunning(i,max);
 return {formula:plan.n===max?"0":finish((max-plan.n)+"d6"),resolve:()=>maneuver(i,plan)};
}
async function reduce(i){
 const fall=i.spec.op==="slowFall";
 const form=await prompt(i,'<label class="form-group">Danni ricevuti<input name="n" type="number" min="0"></label><label>Ripristina i PF già persi <input name="apply" type="checkbox"></label>',"Riduci");
 if(!form)return;
 const total=fall?5*i.rank:await throwDice(i,"1d10+"+(i.rank+mod(i.owner,"dex")));
 const n=Number(form.get("n"));
 await tell(i,"Riduzione "+total+(n>0?" · restano "+Math.max(0,n-total):""));
 if(n>0&&form.get("apply"))await restoreGroup(i,String(Math.min(n,total)),"healing");
 if(fall||!(n>0)||n>total||!i.selected.length)return;
 if(!await choose(i,"Risposta",["Spendi 1 punto e colpisci i bersagli selezionati"]))return;
 if(!await pay(i,"ki"))return;
 const data={...i,targets:i.selected};
 if(i.spec.edition===2014)return unarmed(data);
 return resolveRoll(data,{save:"dex",damage:[[2,monkDie(i),"bludgeoning",0,String(mod(i.owner,"dex"))]]});
}
async function reroll(i){
 const check=i.spec.op==="guidance";
 const ability=await pick(i,check?"Nuova prova":"Nuovo TS",abilities);
 if(!ability)return;
 const rolled=await i.owner[check?"rollAbilityCheck":"rollSavingThrow"]({ability});
 if(rolled?.length)await pay(i);
}
async function step(i){
 const v=await pick(i,"Movimento",{dash:"Scatto",disengage:"Disimpegno",...(i.spec.op==="cunningAction"?{hide:"Nascondersi"}:{})});
 if(!v||!await pay(i))return;
 if(v==="hide")return i.owner.rollSkill({skill:"ste"});
 return i.buff({seconds:6,label:(v==="dash"?"Scatto":"Disimpegno")+(i.spec.op==="step"?" · salto ×2":""),changes:v==="dash"?[["speedFactor",2]]:[],expiry:["turnEnd"]});
}
export const combatActions={
 step,cunningAction:step,cunning:async i=>maneuver(i),turn,abjure:turn,deflect:reduce,slowFall:reduce,guidance:reroll,saveReroll:reroll,indomitable:reroll,
 unarmed:i=>unarmed(i),forceHit:i=>unarmed(i,1,true),strike:i=>classStrike(i),tactical:i=>tactical(i,false),brutal:i=>tactical(i,true),
 flurry:async i=>{if(await pay(i))return unarmed(i,i.known.has("heightened-focus")?3:2);},
 vanish:i=>i.owner.rollSkill({skill:"ste"}),
 halfMove:i=>relocate(i,{selfMove:true}),
 coordinated:async i=>{const type=await pick(i,"Tipo di danno",types);if(type)return damage(i,2,6,type);},
 stun:i=>each(i,async t=>{if(await failed(i,t,"con"))return effect(i,t,{statuses:["stunned"],seconds:6,expiry:["turnEndSource"]});}),
 spark:async i=>{
   const type=await choose(i,"Scintilla divina",["healing","necrotic","radiant"]);
   if(!type||!await pay(i))return;
   const n=sparkDie(i.rank),m=mod(i.owner,"wis");
   if(type==="healing")return restoreGroup(i,n+"d8+"+m,"healing");
   return resolveRoll(i,{save:"con",half:true,damage:[[n,8,type,0,String(m)]]});
 },
 focusAim:async i=>{
   const n=await choose(i,"Punti da spendere",[1,2,3]);
   if(n&&await pay(i,"ki",n))return tell(i,"Correzione dell’attacco +"+(2*n));
 },
 mind:async i=>{
   const n=await throwDice(i,"1d10");
   if(await choose(i,"La prova con +"+n+" riesce?",["Sì, spendo Second Wind"]))return pay(i);
 },
 luck:async i=>{
   const v=await choose(i,"Correzione",["L’attacco colpisce","Prova con 20 sul dado"]);
   if(v&&await pay(i))return tell(i,v);
 },
 relentless:async i=>{
   const f=asItem(i),difficulty=Number(f.flags?.[scope]?.relentlessDC)||10;
   const r=await rollTargetSavingThrow(caster(i),"con",difficulty);
   if(!r)return;
   await f.setFlag(scope,"relentlessDC",difficulty+5);
   if(r.success&&i.owner.system.attributes.hp.value===0)return restoreGroup({...i,targets:[caster(i)]},"1","healing");
 },
 slayer:async i=>{
   const k=await pick(i,"Saggezza da aggiungere",{hit:"Attacco",damage:"Danni"});
   if(!k)return;
   const n=mod(i.owner,"wis");
   if(k==="hit"||n<=0)return tell(i,k+" "+n);
   const type=await pick(i,"Tipo",types);
   if(type)return damage(i,0,0,type,n);
 }
};
