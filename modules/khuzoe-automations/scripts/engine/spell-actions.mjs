import {khuzoeLog} from "../diagnostics.mjs";
import {list,scope,state,live,context,caster,affect,choose,escape,resolveRoll,save,tell,advance,discard,logFailure} from "./spell-tools.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {recipients} from "./dispatch.mjs";
import {standardRule} from "./standard.mjs";
import {plans as commandsPlan} from "../blocks/follow.mjs";
import {plans as specialPlans,specialId} from "../blocks/follow-special.mjs";
import {cleanse} from "./operations.mjs";

const session={};
export function registerCommands(allowed,create,execute){
 Object.assign(session,{allowed,create,execute});
 globalThis.Hooks?.on?.("renderChatMessageHTML",(message,html)=>{
   const id=message.flags?.[scope]?.spellActions;
   if(typeof id!=="string"||!message.author?.isGM&&message.author?.id!==game.user?.id)return;
   for(const button of html.querySelectorAll?.("button[data-khz-cmd]")??[]){
     button.addEventListener("click",async()=>{
       if(button.disabled)return;
       button.disabled=true;
       try{await useCommand(id,Number(button.dataset.khzCmd));}catch(e){logFailure(e);}finally{button.disabled=false;}
     });
   }
 });
}
export async function makeCommands(i,s,extra={}){
 if(!s.commands?.length||i.cancelled())return;
 const remaining=s.remaining??undefined;
 if(remaining===0)return;
 const owner=caster(i);
 const [effect]=await affect(i,owner,{suffix:"-actions",seconds:s.seconds,concentration:s.concentration,label:"Azioni",tick:s.tick??undefined},
  {controls:true,option:i.option,remaining,linked:extra.linked,selected:i.targets.map(t=>t.uuid).filter(Boolean)});
 if(!effect)return;
 const message=await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:i.item.actor}),
  whisper:list(game.users).filter(u=>u.isGM||i.item.actor.testUserPermission?.(u,"OWNER")).map(u=>u.id),
  flags:{[scope]:{spellActions:effect.uuid}},content:"<strong>"+escape(i.item.name)+"</strong>"+
  (remaining?" · "+remaining+" usi iniziali":"")+"<p>Seleziona le pedine per l’effetto.</p>"+
  s.commands.map((v,n)=>'<button type="button" data-khz-cmd="'+n+'">'+escape(v.label)+'</button>').join("")});
 return {effect,message};
}
export async function useCommand(id,index){
 const e=await fromUuid(id);
 if(!live(e))return khuzoeLog.info("Khuzoe · Effetto terminato.");
 if(!Number.isInteger(index)||index<0||!e.parent?.isOwner)return;
 const item=await fromUuid(e.origin);
 const rule=standardRule(item);
 if(!rule?.spell||!session.allowed(rule.id)||item.actor!==e.parent||item.flags?.[scope]?.manualOnly)return;
 return withDocumentLock(e,"commands",async()=>{
   const st=state(e);
   if(!live(e)||!st?.controls||st.spellId!==rule.id||st.remaining===0)return;
   const commands=rule.spell.options?.[st.option]?.commands??rule.spell.commands;
   const cmd=commands?.[index];
   if(!cmd)return;
   const i=context(item,rule,e,session.create);
   i.caption=cmd.label;
   i.targets=recipients(game.user.targets);
   i.manualCommand=true;
   const result=await session.execute(i,cmd);
   if(result===false||i.cancelled())return;
   if(result?.errors?.length)throw result.errors[0];
   await commandsPlan.run("follow.settle",{completed:true,remaining:st.remaining??null,endSource:!!cmd.endSource},{
     "resource.update":({remaining})=>advance(e,{remaining}),
     "resource.report":({remaining})=>tell(i,cmd.label+" · "+remaining+" usi residui",true),
     "effect.remove":({group})=>discard(group==="actions"?e:
       list(e.parent.effects).find(x=>x.origin===e.origin&&state(x)?.identifier===rule.id))
   });
 });
}
// Target iteration remains serial. The second player must not receive a save
// prompt while the first one is still resolving, and effects are actor-local.
async function targetCommand(i,t,program,facts){
 let effect;
 await specialPlans.run(program,facts,{
   "effect.find":({activeOnly,controls})=>{
     effect=list(t.actor.effects).find(x=>x.origin===i.item.uuid&&(!activeOnly||live(x))
       &&state(x)?.library&&Boolean(state(x).controls)===controls);
     return Boolean(effect);
   },
   "effect.remove":()=>discard(effect),
   "check.roll":async ({ability,dc})=>{
     const rolls=await t.actor.rollAbilityCheck({ability},{target:dc},{create:true});
     const total=(rolls?.[0]??rolls)?.total;
     return total==null?null:total>=dc;
   },
   "save.roll":({ability,dc})=>save(i,t,ability,dc),
   "effect.apply":spec=>affect(i,t,spec),
   "condition.clear":({statuses,all})=>cleanse(i,t,statuses,all)
 });
}

export async function commandSpecial(i,s){
 const program=specialId(s.mechanic);
 if(!program)return;
 const owner=caster(i),e=i.effect,st=state(e),actor=i.item.actor;
 const facts={dc:i.dc==null?null:Number(i.dc),level:Number(i.level??0),stat:s.stat??null,count:i.targets?.length??0,
   elapsed:Number(st?.elapsed??0),linked:st?.linked??null};
 // Opaque results stay local, preserving native cancellation and return types.
 let selected,activity,nativeResult;
 const result=await specialPlans.run(program,facts,{
   "item.resolve":async ({uuid})=>{
     selected=await fromUuid(uuid);
     return selected?{sameActor:selected.actor===actor,type:selected.type??null}:null;
   },
   "activity.choose":async ({prompt})=>{
     activity=await choose(i,prompt,list(selected.system.activities));
     return Boolean(activity);
   },
   "activity.use":async config=>{nativeResult=await activity.use(structuredClone(config));},
   "item.choose":async ({type,subtype,prompt})=>{
     selected=await choose(i,prompt,list(actor.items).filter(x=>x.type===type&&(!subtype||x.system.type?.value===subtype)));
     return Boolean(selected);
   },
   "item.use":async ()=>{nativeResult=await selected.use();},
   "item.copy":async ({quantity,appendOrigin,conjured})=>{
     const copy=selected.toObject();
     delete copy._id;
     copy.system.quantity=quantity;
     if(appendOrigin)copy.name+=" · "+i.item.name;
     if(conjured){
       copy.flags??={};
       copy.flags[scope]={conjured:i.item.uuid};
     }
     nativeResult=await actor.createEmbeddedDocuments("Item",[copy]);
   },
   "target.each":async ({program})=>{
     for(const t of i.targets)await targetCommand(i,t,program,facts);
   },
   "save.roll":({ability,dc})=>save(i,owner,ability,dc),
   "effect.apply":async spec=>{nativeResult=await affect(i,owner,spec);},
   "roll.resolve":async spec=>Boolean(await resolveRoll(i,spec)),
   "effect.remove":()=>discard(e)
 });
 return result??nativeResult;
}
