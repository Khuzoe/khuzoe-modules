import {effectiveMaximum} from "../automation-runtime.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {restoreActor,restoreGroup} from "./restoration.mjs";
import {canRestore,restorableStage,restoreStage} from "../composer/progression.mjs";
import {cleanse} from "./operations.mjs";
import {writeSpellDocument,condition,removeSpellEffect} from "./effect-adapter.mjs";
import {state,list,live,hp,tell,throwDice,affect,prompt,each,choose,escape,resolveRoll,save} from "./spell-tools.mjs";
import {poolTargets,shares,word,growth} from "./spell-plans.mjs";
import {recipients} from "./dispatch.mjs";

export const heal=(i,t,value,type="healing")=>value>0&&!i.cancelled()?restoreActor(t.actor,{type,value},i.instance):undefined;
export async function spendDice(i,t,maximum){
 const actor=t.actor;
 const classes=list(actor.items).filter(c=>c.type==="class"&&c.system.hd?.value>0&&/^d(6|8|10|12)$/.test(c.system.hd.denomination));
 if(!classes.length)return tell(i,"Nessun dado vita disponibile per "+actor.name,true);
 const f=await prompt(i,"<p>"+escape(actor.name)+" · scegli fino a "+maximum+" dadi vita.</p>"+classes.map((c,n)=>
 '<label class="form-group">'+escape(c.name+" "+c.system.hd.denomination)+'<input type="number" name="'+n+'" min="0" max="'+Math.min(maximum,c.system.hd.value)+'" value="0"></label>').join(""),"Spendi e cura");
 if(!f)return;
 return withDocumentLock(actor,"hit-dice",async()=>{
   const plans=classes.map((c,n)=>({c,num:Number(f.get(n))})).filter(p=>p.num!==0);
   if(!plans.length||i.cancelled()||plans.some(({num,c})=>!Number.isSafeInteger(num)||num<=0||num>c.system.hd.value||actor.items.get(c.id)!==c)
     ||plans.reduce((a,p)=>a+p.num,0)>maximum)return;
   await actor.updateEmbeddedDocuments("Item",plans.map(({c,num})=>({_id:c.id,"system.hd.spent":Number(c.system.hd.spent||0)+num})));
   await heal(i,t,await throwDice(i,plans.map(p=>p.num+p.c.system.hd.denomination).join("+")+"+@mod","Dadi vita"));
 });
}
async function divide(i,s){
 const defaults=shares(i.targets,s.points),temporary=s.points===120;
 const f=await prompt(i,"<p>"+s.points+(temporary?" PF temporanei":" PF da distribuire")+"</p>"+
   i.targets.map((t,n)=>'<label class="form-group">'+escape(t.name??t.actor.name)+'<input type="number" min="0" name="'+n+'" value="'+defaults[n]+'"></label>').join(""));
 if(!f)return;
 const amounts=i.targets.map((t,n)=>Number(f.get(n)));
 if(amounts.some(n=>!Number.isSafeInteger(n)||n<0)||amounts.reduce((a,b)=>a+b,0)>s.points)return tell(i,"Ripartizione non valida. Nessun PF modificato.",true);
 return each(i,async(t,n)=>{
   if(!amounts[n])return;
   await heal(i,t,amounts[n],temporary?"temphp":"healing");
   if(!temporary)await cleanse(i,t,["blinded","deafened","diseased"],true);
 });
}
async function kill(i,t){
 if(i.cancelled()||t.actor.statuses?.has("dead"))return;
 await writeSpellDocument(t.actor,{"system.attributes.hp.value":0});
 await condition(t.actor,"dead");
}
async function resurrect(i,t){
 const full=["resurrection","true-resurrection"].includes(i.rule.id);
 if(hp(t).value>0&&!t.actor.statuses?.has("dead"))return;
 if(!await prompt(i,"<p>Riporta in vita "+escape(t.actor.name)+"?</p>","Conferma"))return;
 if(i.cancelled())return;
 await cleanse(i,t,["dead","unconscious","dying","poisoned",...(full?["diseased"]:[])],true);
 const attrs=t.actor.system.attributes;
 await writeSpellDocument(t.actor,{"system.attributes.hp.value":full?effectiveMaximum(hp(t)):1,
  ...(attrs.death?{"system.attributes.death.success":0,"system.attributes.death.failure":0}:{})});
 if(["raise-dead","resurrection"].includes(i.rule.id))await affect(i,t,{seconds:345600,label:"Recupero · riduci la penalità dopo un riposo lungo",changes:[["allChecks",-4],["allSaves",-4],["attacks",-4]]},{recovery:4});
}
async function removeStage(i,e,identifier,useId){
 const actor=e.parent;
 if(actor.isOwner||game.user.isGM)return restoreStage(actor,e.id,identifier,useId);
 const {remote}=await import("../runtime/combat-bridge.mjs");
 const result=await remote.executeAsGM("restoreCondition",{actorUuid:actor.uuid,itemUuid:i.item.uuid,effectId:e.id,useId});
 if(result!==true)throw Error("Verifica la rimozione della trasformazione");
}
async function greater(i,t,curse){
 const actor=t.actor;
 const eligible=list(actor.effects).filter(e=>live(e)&&!e.transfer&&(canRestore(e,curse)??(curse?/curs|malediz/i.test(e.name)||state(e)?.identifier==="bestow-curse":
  list(e.statuses).some(s=>["charmed","petrified"].includes(s))||/curs|malediz|feeblemind|harm/i.test(e.name)
  ||e.system?.changes?.some(c=>/abilities\....\.value|hp\.tempmax/.test(c.key)&&Number(c.value)<0))));
 const n=actor.system.attributes.exhaustion;
 const choices=eligible.map(e=>({label:e.name,e,useId:e.flags?.["khuzoe-automations"]?.progression?.useId}));
 if(!curse&&n>0)choices.push({label:"Rimuovi un livello di indebolimento",reduce:true});
 if(!choices.length)return tell(i,actor.name+" · nessun effetto compatibile riconosciuto.",true);
 const value=await choose(i,actor.name,choices);
 if(i.cancelled()||!value)return;
 if(value.reduce&&actor.system.attributes.exhaustion===n)return writeSpellDocument(actor,{"system.attributes.exhaustion":n-1});
 if(!live(value.e)||canRestore(value.e,curse)===false)return;
 if(value.useId)return removeStage(i,value.e,curse?"remove-curse":"greater-restoration",value.useId);
 return removeSpellEffect(value.e);
}
async function harm(i){
 const failed=new Set(i.targets.map(t=>t.actor));
 const saved=recipients((i.result??i.instance).saves);
 const amount=await throwDice(i,"14d6","Necrotico · minimo 1 PF");
 return each({...i,targets:[...i.targets,...saved]},t=>withDocumentLock(t.actor,"harm",async()=>{
   const a=t.actor,fail=failed.has(a);
   const part={type:"necrotic",value:fail?amount:Math.floor(amount/2)};
   const loss=a.calculateDamage([part],{})?.amount;
   if(!Number.isFinite(loss)||loss<=0||hp(t).value<1||i.cancelled())return;
   const absorbed=Math.min(loss,hp(t).temp||0),actual=Math.min(loss-absorbed,hp(t).value-1);
   if(!(actual+absorbed>0))return;
   const update={"system.attributes.hp.value":hp(t).value-actual};
   if(absorbed)update["system.attributes.hp.temp"]=hp(t).temp-absorbed;
   if(a.isOwner)await a.applyDamage(actual+absorbed,{ignore:true});
   else await writeSpellDocument(a,update);
   if(fail&&actual>0)await affect(i,t,{seconds:3600,label:"Massimo ridotto",changes:[["maximum",-actual]]});
 }));
}
export async function health(i,s,op){
 const id=i.rule.id;
 switch(op){
 case "divide":return divide(i,s);
 case "pool":{
   const asleep=id==="sleep";
   const tokens=poolTargets(i.targets,await throwDice(i,((asleep?5:6)+growth(i)*2)+(asleep?"d8":"d10"),"Riserva PF"),asleep);
   return each({...i,targets:tokens},t=>affect(i,t,s));
 }
 case "harm":return harm(i);
 case "flood":{
   const dead=t=>t.actor.system.details?.type?.value==="undead";
   const living=i.targets.filter(t=>!dead(t));
   if(living.length)await resolveRoll(i,{save:"con",half:true,damage:[[5,12,"necrotic"]]},living);
   return each({...i,targets:i.targets.filter(dead)},async t=>heal(i,t,Math.floor(await throwDice(i,"5d12","PF temporanei")/2),"temphp"));
 }
 case "feast":{
   const amount=await throwDice(i,"2d10","PF massimi");
   return each(i,async t=>{
     const prior=effectiveMaximum(hp(t));
     await cleanse(i,t,["poisoned","diseased"],true);
     await affect(i,t,{...s,changes:[...s.changes,["maximum",amount]]});
     await heal(i,t,Math.min(amount,Math.max(0,effectiveMaximum(hp(t))-prior)));
   });
 }
 }
 const errors=[];
 for(const t of i.targets){
  if(i.cancelled())break;
  try{
   const current=hp(t).value;
   if(op==="stable"&&current===0&&!t.actor.statuses?.has("dead")&&t.actor.system.attributes.death)
     await writeSpellDocument(t.actor,{"system.attributes.death.failure":0,"system.attributes.death.success":3});
   if(op==="kill"&&current<=100)await kill(i,t);
   if(op==="threshold"&&current<=s.limit)await affect(i,t,s);
   if(op==="word"){
     const effect=word(current);
     if(effect?.kill)await kill(i,t);else if(effect)await affect(i,t,effect);
   }
   if(op==="revive")await resurrect(i,t);
   if(op==="hitDice")await spendDice(i,t,i.hitLimit??Math.max(2,i.level));
   if(op==="greater"||op==="curse")await greater(i,t,op==="curse");
   if(op==="wish"){
    await heal(i,t,effectiveMaximum(hp(t)));
    for(const e of list(t.actor.effects))if(!i.cancelled()&&restorableStage(e,"wish"))
      await removeStage(i,e,"wish",e.flags["khuzoe-automations"].progression.useId);
    await cleanse(i,t,["blinded","deafened","poisoned","paralyzed","stunned","petrified","charmed","diseased"],true);
   }
  }catch(e){errors.push(e);}
 }
 return {errors};
}
