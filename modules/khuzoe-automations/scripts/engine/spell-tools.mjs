import {plans} from "../blocks/spells.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {attachedEffect,writeSpellDocument,removeSpellEffect} from "./effect-adapter.mjs";
import {recipients,perRecipient} from "./dispatch.mjs";
import {independent} from "./targets.mjs";
import {parts,formula} from "./spell-plans.mjs";
import {synthetic,followupOptions} from "./bindings.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";
import {rollTargetSavingThrow} from "../target-saves.mjs";
export const scope="khuzoe-automations";
export const list=x=>Array.from(x?.values?.()??[]);
export const state=e=>e?.flags?.[scope]?.expandedSpell;
export const doc=t=>t?.document??t;
export const live=e=>e&&!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&list(e.parent?.effects).includes(e);
export const logFailure=e=>{console.warn("Khuzoe | Incantesimo",e);khuzoeLog.warn("Khuzoe · Verifica l’effetto dell’incantesimo. Il lancio rimane valido.");};
export const escape=x=>foundry.utils.escapeHTML(String(x??""));
export const caster=i=>doc(i.instance.token)??i.item.actor.getActiveTokens?.(false,true)?.[0]??{actor:i.item.actor};
export const hp=t=>t.actor.system.attributes.hp;
export const each=(i,fn)=>perRecipient(i,fn,independent);
export const tell=async(i,text,priv=false)=>ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:i.item.actor}),
 content:"<strong>"+escape(i.item.name)+"</strong> · "+escape(text),...(priv?{whisper:[game.user.id]}:{})});
export async function throwDice(i,expression,label=""){
 const r=await new Roll(formula(i,expression)).evaluate();
 if(!Number.isFinite(r.total))throw Error("Risultato non valido");
 await r.toMessage({speaker:ChatMessage.getSpeaker({actor:i.item.actor}),flavor:escape(i.item.name+" · "+label)});
 return Number(r.total);
}
export function prompt(i,content,label="Applica"){
 return foundry.applications.api.DialogV2.wait({window:{title:i.item.name},content,
  buttons:[{action:"use",label,callback:(_event,_button,dialog)=>new FormData(dialog.element.querySelector("form")??dialog.element)},
   {action:"skip",label:"Salta",callback:()=>null}],rejectClose:false});
}
export async function choose(i,label,choices){
 if(!choices.length)return;
 const f=await prompt(i,'<label class="form-group">'+escape(label)+'<select name="value">'+
 choices.map((v,n)=>'<option value="'+n+'">'+escape(v?.label??v?.name??v)+'</option>').join("")+'</select></label>');
 return f?choices[Number(f.get("value"))]:undefined;
}
export async function askText(i,label){
 const f=await prompt(i,'<label class="form-group">'+escape(label)+'<input type="text" name="value" maxlength="80"></label>');
 return f?.get?.("value")?.trim();
}
export async function save(i,t,stat,dc=i.dc){
 if(!(dc>0))throw Error("CD non disponibile");
 const r=await rollTargetSavingThrow(t,stat,dc,{isMagicSave:true,saveItemUuid:i.item.uuid});
 return r?.success;
}
export function makeRoll(i,cast,type){
 const data=synthetic(i.item,parts(i,cast,type));
 data.name=i.item.name+" · "+(i.caption??"Effetto");
 if(cast.attack){
   data.type="attack";
   data.attack={ability:"",flat:false,bonus:"",type:{value:cast.attack==="R"?"ranged":"melee",classification:"spell"}};
   data.damage.critical={allow:true};
 }else if(cast.save){
   if(!(i.dc>0))throw Error("CD non disponibile");
   data.type="save";data.save={ability:[cast.save],dc:{calculation:"",formula:String(i.dc)}};
   data.damage.onSave=cast.half?"half":cast.alwaysDamage?"full":"none";
 }
 return data;
}
export async function resolveRoll(i,cast,targets=i.targets,type){
 const tokens=recipients(targets);
 if(!tokens.length||i.cancelled())return;
 const result=await runSyntheticActivityData(makeRoll(i,cast,type),i.item,tokens,followupOptions());
 if(!result||result.aborted)return;
 return result;
}
export function outcome(w,cast,tokens,group=plans.runSync("spell.cast.route",{save:!!cast?.save,attack:!!cast?.attack}).group){
 if(group==="targets")return tokens;
 const selected=recipients(w?.[group]);
 return tokens.filter(t=>selected.some(p=>p.actor===t.actor||p.actor.uuid&&p.actor.uuid===t.actor.uuid));
}
// Use cast outcomes once. No secondary save or damage replay for a native roll.
export async function resolveCast(i,s){
 const w=i.instance,c=s.cast,a=w.activity;
 if(!c||!i.targets.length)return i.targets;
 const route=plans.runSync("spell.cast.route",{
   follow:!!i.follow,save:!!c.save,attack:!!c.attack,half:!!c.half,damage:!!c.damage?.length,
   nativeSave:a?.type==="save"||!!(list(w.saveRolls).length||list(w.saves).length||list(w.failedSaves).length),
   nativeAttack:a?.type==="attack"||!!w.attackRoll,
   rolled:!!(list(w.damageRolls).length||list(w.damageList).length),parts:!!a?.damage?.parts?.length
 });
 if(route.native){
   const targets=outcome(w,c,i.targets,route.group);
   if(route.extra){
     if(targets.length)await resolveRoll(i,{damage:c.damage},targets,i.type);
     if(route.notifyHalf){
       const passed=recipients(w.saves);
       if(passed.length)await tell(i,"Applica metà danno a chi ha superato il tiro.",true);
     }
   }
   return targets;
 }
 i.result=await resolveRoll(i,{...c,alwaysDamage:s.alwaysDamage},i.targets,i.type);
 return i.result?outcome(i.result,c,i.targets,route.group):[];
}
export function affect(i,t,s,extra={}){
 const label=s.label;
 const def={...s,id:i.rule.id+(s.suffix??""),label,edition:i.rule.edition,
  seconds:s.brief?6:s.seconds,extraState:{library:true,spellId:i.rule.id,dc:i.dc,mod:i.abilityMod,
   tick:s.tick,retaliate:s.retaliate,onSpell:s.onSpell,tempBound:s.tempBound,next:s.next,
   rollHook:!!(s.retaliate||s.tether),...extra}};
 return attachedEffect(t,i,def,null,i.create);
}
export async function advance(e,values){
 const data=Object.fromEntries(Object.entries(values).map(([k,v])=>["flags."+scope+".expandedSpell."+k,v]));
 return writeSpellDocument(e,data);
}
export const discard=async e=>{if(live(e))await removeSpellEffect(e);};
export function context(item,rule,e,create){
 const a=item.actor,t=a.getActiveTokens?.(false,true)?.[0]??{actor:a};
 const st=state(e);
 return {instance:{token:t,actor:a},item,rule,targets:[],level:st.level,dc:st.dc,abilityMod:st.mod,create,
  cancelled:()=>!live(e),follow:true,effect:e};
}
