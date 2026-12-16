import {khuzoeLog} from "../diagnostics.mjs";
import {list,scope,state,live,context,doc,caster,affect,hp,choose,escape,throwDice,resolveRoll,save,tell,advance,discard,prompt,logFailure} from "./spell-tools.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {recipients} from "./dispatch.mjs";
import {standardRule} from "./standard.mjs";
import {charges} from "./spell-plans.mjs";
import {condition} from "./effect-adapter.mjs";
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
 const remaining=charges(i,s);
 if(remaining===0)return;
 const owner=caster(i);
 const [effect]=await affect(i,owner,{suffix:"-actions",seconds:s.seconds||(["glyph-of-warding","symbol","linked-glyphs","drawmijs-instant-summons"].includes(i.rule.id)?0:60),concentration:s.concentration,label:"Azioni",tick:s.tick==="charge"?"charge":undefined},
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
   if(!i.targets.length&&(cmd.heal||cmd.roll||cmd.statuses||cmd.move||["escape","grip","break","strength","maze","hitDice"].includes(cmd.mechanic))){
     if(cmd.heal)i.targets=[caster(i)];
     else return tell(i,"Seleziona le pedine per l’azione.",true);
   }
   const result=await session.execute(i,cmd);
   if(result===false||i.cancelled())return;
   if(result?.errors?.length)throw result.errors[0];
   if(st.remaining!=null){
      const left=Math.max(0,st.remaining-1);
      await advance(e,{remaining:left});
      await tell(i,cmd.label+" · "+left+" usi residui",true);
      if(!left){
        if(rule.id==="produce-flame"){
           const glow=list(e.parent.effects).find(x=>x.origin===e.origin&&state(x)?.identifier===rule.id);
           await discard(glow);
        }
        await discard(e);
      }
   }
 });
}
export async function commandSpecial(i,s){
 const owner=caster(i),e=i.effect,st=state(e);
 switch(s.mechanic){
 case "linked":{
   const link=st.linked&&await fromUuid(st.linked);
   if(!link||link.actor!==i.item.actor||link.type!=="spell")return false;
   const activity=await choose(i,"Attività custodita",list(link.system.activities));
   if(!activity)return false;
   return activity.use({consume:{spellSlot:false,resources:false,action:false}});
 }
 case "potion":{
   const a=i.item.actor;
   const model=await choose(i,"Modello di pozione",list(a.items).filter(x=>x.type==="consumable"&&x.system.type?.value==="potion"));
   if(!model)return false;
   const copy=model.toObject();delete copy._id;
   copy.system.quantity=1;copy.name+=" · "+i.item.name;
   copy.flags??={};copy.flags[scope]={conjured:i.item.uuid};
   return a.createEmbeddedDocuments("Item",[copy]);
 }
 case "weaponRoll":{
   const item=await choose(i,"Arma",list(i.item.actor.items).filter(t=>t.type==="weapon"));
   if(!item)return false;
   return item.use();
 }
 case "escape":{
   const stat=s.stat;
   for(const t of i.targets){
     const effect=list(t.actor.effects).find(x=>x.origin===i.item.uuid&&live(x)&&state(x)?.library&&!state(x).controls);
     if(effect&&await save(i,t,stat))await discard(effect);
   }
   return;
 }
 case "strength":case "maze":{
   for(const t of i.targets){
     const maze=s.mechanic==="maze",target=maze?20:i.dc+(i.level>=6?10:i.level>=4?5:0);
     const rolls=await t.actor.rollAbilityCheck({ability:maze?"int":"str"},{target},{create:true});
     if(maze&&(rolls?.[0]??rolls)?.total>=target){
       const fx=list(t.actor.effects).find(x=>x.origin===i.item.uuid&&state(x)?.library&&!state(x)?.controls);
       await discard(fx);
     }
   }
   return;
 }
 case "break":
   for(const t of i.targets)await cleanse(i,t,["charmed","frightened","possessed"],true);
   return;
 case "grip":for(const t of i.targets)await affect(i,t,{statuses:["restrained"],seconds:6});return;
 case "dash":return affect(i,owner,{suffix:"-dash",seconds:6,changes:[["speedFactor",2]],expiry:["turnEnd"]});
 case "zephyr":return affect(i,owner,{suffix:"-strike",seconds:6,changes:[["weaponAdvantage"],["weaponDamage","1d8[force]"],["speed",30]],expiry:["1Attack","turnEnd"]});
 case "fortune":return affect(i,owner,{suffix:"-boon",seconds:6,changes:[["attackAdvantage"],["saveAdvantage","all"],["checkAdvantage","all"]],expiry:["1Attack","1Save","1Check"]});
 case "fatigue":return save(i,owner,"con",15);
 case "detonate":{
   if(!i.targets.length)return false;
   const result=await resolveRoll(i,{save:"dex",half:true,damage:[[12+(st.elapsed??0),6,"fire",1]]});
   if(result)await discard(e);
   return !!result;
 }
 }
}
