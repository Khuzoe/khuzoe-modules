import {khuzoeLog} from "../diagnostics.mjs";
// Serializable instructions shared by the GM API and a future visual editor.
// No paths, executable strings, UUIDs or client-supplied callbacks in stored data.
import {scope,values,doc} from "./provider.mjs";
import {effectUtils,actorUtils,documentUtils} from "./documents.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {restoreActor} from "../engine/restoration.mjs";
const types=["heal","temp","status","armor","speed","resist"];
const recipients=["targets","caster","failedSaves","hitTargets"];
const wards=["acid","cold","fire","force","lightning","necrotic","poison","psychic","radiant","thunder","bludgeoning","piercing","slashing"];
const statuses=["blinded","charmed","deafened","frightened","grappled","invisible","poisoned","prone","restrained","stunned"];
const fields={armor:"system.attributes.ac.bonus",speed:"system.attributes.movement.walk",resist:"system.traits.dr.value"};
function check(v,message){if(!v)throw Error(message);}
export function normalize(raw){
 check(raw?.version===1&&typeof raw.name==="string"&&raw.name.trim()&&raw.name.length<=100,"Nome o versione non validi");
 check(Array.isArray(raw.steps)&&raw.steps.length>0&&raw.steps.length<=32,"Inserisci da 1 a 32 passaggi");
 const steps=raw.steps.map(({type,to="targets",value,seconds=60},i)=>{
   const label="Passaggio "+(i+1);
   check(types.includes(type)&&recipients.includes(to),label+" · azione o destinatario non valido");
   if(type==="status")check(statuses.includes(value),label+" · condizione non prevista");
   else if(type==="resist")check(wards.includes(value),label+" · resistenza non prevista");
   else check(Number.isSafeInteger(value)&&value>=1&&value<=9999,label+" · valore non valido");
   if(type in fields)check(Number.isSafeInteger(seconds)&&seconds>=1&&seconds<=31536000,label+" · durata non valida");
   return {type,to,value,...(type in fields?{seconds}:{})};
 });
 return {name:raw.name.trim(),version:1,steps};
}
export function plan(raw,w){
 const data=normalize(raw);
 return data.steps.map(step=>{
   const selected=step.to==="caster"?[w.actor]:values(w[step.to]).map(t=>doc(t)?.actor);
   if(step.to==="targets"&&!selected.length)selected.push(w.actor);
   const actors=[...new Map(selected.filter(Boolean).map(a=>[a.uuid??a,a])).values()];
   return {step,actors};
 });
}
export async function execute(raw,w,apply){
 if(!w||w.aborted)return [];
 const outcomes=[];
 for(const [i,{step,actors}] of plan(raw,w).entries())for(const actor of actors){
   if(w.aborted)return outcomes;
   const record={actor:actor.uuid,step:i,ok:false};
   try{await apply(actor,step,i);record.ok=true;}
   catch(e){record.error=String(e.message??e);}
   outcomes.push(record);
 }
 return outcomes;
}
export function recipeService(){
 const pending=new WeakMap();
 const edit=fn=>withDocumentLock({id:scope},"recipes",fn);
 function finish(w){
   if(!w?.item||w.aborted||w.workflowOptions?.khuzoeInternalActivity)return;
   const id=w.item.flags?.[scope]?.recipe;
   if(!id||w.activity?.id!=="KhzRecipeUse0001")return;
   if(pending.has(w))return pending.get(w);
   const raw=game.settings.get(scope,"recipes").find(r=>r.id===id);
   if(!raw)return;
   const task=Promise.resolve().then(()=>execute(raw,w,async(actor,s,i)=>{
     if(["heal","temp"].includes(s.type))return restoreActor(actor,{type:s.type==="heal"?"healing":"temphp",value:s.value},w);
     if(s.type==="status")return actorUtils.applyConditions(actor,[s.value]);
     const change={key:fields[s.type],value:String(s.value),type:"add",priority:20};
     const data={name:raw.name,img:w.item.img,type:"base",origin:w.item.uuid,transfer:false,
        duration:{units:"seconds",value:s.seconds,expiry:"turnStart",expired:false},
        system:{changes:[change]},flags:{[scope]:{recipeId:id,step:i},dae:{expiryMode:"delete"}}};
     return withDocumentLock(actor,"recipe:"+w.item.uuid+":"+id+":"+i,async()=>{
     const old=values(actor.effects).filter(e=>e.origin===w.item.uuid&&e.flags?.[scope]?.recipeId===id&&e.flags[scope].step===i);
     if(old.length){
       await documentUtils.update(old[0],{...data,start:{time:game.time.worldTime},disabled:false});
     }else await effectUtils.createEffects(actor,[data]);
     });
   })).then(rows=>{
     const failed=rows.filter(r=>!r.ok);
     if(failed.length){console.warn("Khuzoe | Regola personalizzata",failed);khuzoeLog.warn("Khuzoe · Verifica "+failed.length+" applicazioni di "+raw.name);}
     return rows;
   });
   pending.set(w,task);return task;
 }
 const api={
   schema:()=>structuredClone({version:1,types,recipients,wards,statuses}),
   validate:normalize,list:()=>structuredClone(game.settings.get(scope,"recipes")),
   preview:(raw,w)=>plan(raw,w).map(({step,actors})=>({step,targets:actors.map(a=>a.uuid)})),
   async save(raw,id){
     check(game.user.isGM,"Riservato al GM");
     const data=normalize(raw);
     return edit(async()=>{
     const all=api.list();
     if(id)check(all.some(r=>r.id===id),"Regola non trovata");
     id??=foundry.utils.randomID();
     await game.settings.set(scope,"recipes",[...all.filter(r=>r.id!==id),{id,...data}]);
     return id;
     });
   },
   async remove(id){
     check(game.user.isGM,"Riservato al GM");
     await edit(()=>game.settings.set(scope,"recipes",api.list().filter(r=>r.id!==id)));
   },
   itemData(id){
     const d=api.list().find(r=>r.id===id);
     check(d,"Regola non trovata");
     const key="KhzRecipeUse0001";
     return {name:d.name,type:"feat",flags:{[scope]:{recipe:id}},system:{identifier:"khuzoe-"+id.toLowerCase(),source:{rules:"2014"},
       activities:{[key]:{_id:key,type:"utility",name:d.name,activation:{type:"special",override:true},range:{units:"any",override:true},
        target:{override:true,prompt:false,affects:{type:"creature",count:""},template:{}},consumption:{targets:[],spellSlot:false}}}}};
   }
 };
 return {api:Object.freeze(api),finish};
}
