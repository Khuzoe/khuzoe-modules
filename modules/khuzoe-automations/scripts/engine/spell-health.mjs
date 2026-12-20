import {plans as spellPlans} from "../blocks/spells.mjs";
import {effectiveMaximum} from "../automation-runtime.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {restoreActor} from "./restoration.mjs";
import {canRestore,restorableStage,restoreStage} from "../composer/progression.mjs";
import {cleanse} from "./operations.mjs";
import {writeSpellDocument,condition,removeSpellEffect} from "./effect-adapter.mjs";
import {state,list,live,hp,tell,throwDice,affect,prompt,each,choose,escape} from "./spell-tools.mjs";
import {shares} from "./spell-plans.mjs";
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
   if(!plans.length||i.cancelled()||plans.some(({num,c})=>!Number.isSafeInteger(num)||num<=0||num>c.system.hd.value||actor.items.get(c.id)!==c))return;
   await spellPlans.run("spell.hit-dice",{
     count:plans.reduce((a,p)=>a+p.num,0),maximum,formula:plans.map(p=>p.num+p.c.system.hd.denomination).join("+")+"+@mod"
   },{
     "resource.spend":()=>actor.updateEmbeddedDocuments("Item",plans.map(({c,num})=>({_id:c.id,"system.hd.spent":Number(c.system.hd.spent||0)+num}))),
     "dice.roll":({formula,label})=>throwDice(i,formula,label),
     "healing.grant":({amount})=>heal(i,t,amount)
   });
 });
}
export async function divide(i,s){
 const defaults=shares(i.targets,s.points),temporary=s.type==="temphp";
 const f=await prompt(i,"<p>"+s.points+(temporary?" PF temporanei":" PF da distribuire")+"</p>"+
   i.targets.map((t,n)=>'<label class="form-group">'+escape(t.name??t.actor.name)+'<input type="number" min="0" name="'+n+'" value="'+defaults[n]+'"></label>').join(""));
 if(!f)return;
 const amounts=i.targets.map((t,n)=>Number(f.get(n)));
 if(amounts.some(n=>!Number.isSafeInteger(n)||n<0)||amounts.reduce((a,b)=>a+b,0)>s.points)return tell(i,"Ripartizione non valida. Nessun PF modificato.",true);
 return each(i,(t,n)=>spellPlans.run("spell.grant",{amount:amounts[n],type:s.type,clear:s.clear},{
   "healing.grant":({amount,type})=>heal(i,t,amount,type),
   "condition.clear":({statuses,all})=>cleanse(i,t,statuses,all)
 }));
}
async function kill(i,t){
 if(i.cancelled()||t.actor.statuses?.has("dead"))return;
 await writeSpellDocument(t.actor,{"system.attributes.hp.value":0});
 await condition(t.actor,"dead");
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
export async function cappedDamage(i,{amount,type,minimum,reduceMaximum}){
 const failed=new Set(i.targets.map(t=>t.actor));
 const saved=recipients((i.result??i.instance).saves);
 return each({...i,targets:[...i.targets,...saved]},t=>withDocumentLock(t.actor,"harm",async()=>{
   const a=t.actor,fail=failed.has(a);
   if(i.cancelled())return;
   await spellPlans.run("spell.cap",{
     type,amount,failed:fail,minimum,hp:hp(t).value,temporary:hp(t).temp??0,duration:reduceMaximum??null
   },{
     "damage.calculate":part=>a.calculateDamage([part],{})?.amount||0,
     "damage.pure":async ({amount,hp:value,temporary})=>{
       if(a.isOwner)return a.applyDamage(amount,{ignore:true});
       const update={"system.attributes.hp.value":value};
       if((hp(t).temp??0)!==temporary)update["system.attributes.hp.temp"]=temporary;
       await writeSpellDocument(a,update);
     },
     "effect.apply":spec=>affect(i,t,spec)
   });
 }));
}

export function targetHealthPorts(i,t){
 const actor=t.actor;
 return {
   "hp.kill":()=>kill(i,t),
   "hp.reset":({full,amount,death})=>writeSpellDocument(actor,{
     "system.attributes.hp.value":full?effectiveMaximum(hp(t)):amount,
     ...(death&&actor.system.attributes.death?{"system.attributes.death.success":0,"system.attributes.death.failure":0}:{})
   }),
   "death.set":({success,failure})=>writeSpellDocument(actor,{
     "system.attributes.death.failure":failure,"system.attributes.death.success":success
   }),
   "hitDice.spend":({maximum})=>spendDice(i,t,maximum),
   "condition.clear":({statuses,all})=>cleanse(i,t,statuses,all),
   "effect.restore":({curseOnly})=>greater(i,t,curseOnly),
   "condition.restore":async ({method})=>{
     for(const e of list(actor.effects))if(!i.cancelled()&&restorableStage(e,method))
       await removeStage(i,e,method,e.flags["khuzoe-automations"].progression.useId);
   },
   "health.maximum":()=>effectiveMaximum(hp(t)),
   "healing.grant":({amount})=>heal(i,t,amount),
   "hp.temporary":({amount})=>heal(i,t,amount,"temphp")
 };
}
