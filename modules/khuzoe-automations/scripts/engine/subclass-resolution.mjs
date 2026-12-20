import {dc,scope,values,completeCost} from "./class-model.mjs";
import {expression,possibleTypes,ability} from "./subclass-model.mjs";
import {choose,each,live,discard,escape,caster,tell,throwDice,makeRoll,outcome,prompt} from "./spell-tools.mjs";
import {inputNumber} from "./subclass-options.mjs";
import {followupOptions} from "./bindings.mjs";
import {pool,left} from "./class-resources.mjs";
import {restoreActor} from "./restoration.mjs";
import {rollTargetSavingThrow} from "../target-saves.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";
import {writeBalances,executionId} from "../automation-runtime.mjs";
import {withDocumentLock} from "../operation-locks.mjs";

import {plans} from "../blocks/recipes.mjs";
const result=(w,i)=>w&&!w.aborted&&!i.cancelled();
export async function damage(i,raw,type,stat,mode,attack=false){
 if(!i.targets.length||i.cancelled())return;
 const cast={save:attack?undefined:stat,attack:attack?(stat==="ranged"?"R":"M"):undefined,half:mode==="half",damage:[[1,6,type]]};
 const data=makeRoll(i,cast);
 const formula=expression(i,raw);
 Object.assign(data.damage.parts[0],{number:null,denomination:0,custom:{enabled:true,formula}});
 if(attack){
   const key=i.attackStat??(i.spec.n===20||i.spec.n===438?"str":raw.includes("+D")?"dex":ability(i.spec));
   if(i.weaponAttack)data.attack.type.classification="weapon";
   data.attack.ability=key;
 }
 const w=await runSyntheticActivityData(data,i.item,i.targets,followupOptions());
 i.last=w;
 i.targets=result(w,i)?outcome(w,cast,i.targets):[];
}
export async function failed(i,stat,by){
 const threshold=by&&by!=="combat"?dc(i.owner,by):i.dc;
 if(by&&by!=="combat")i.dc=threshold;
 const targets=[];
 for(const t of i.targets){
   if(i.cancelled())break;
   try{
     const s=await rollTargetSavingThrow(t,stat,threshold,{saveItemUuid:i.item.uuid});
     if(s?.success===false)targets.push(t);
     if(!s)await tell(i,"TS non risolto · "+t.actor.name,true);
   }catch(e){i.errors.push(e);}
 }
 i.targets=targets;
}
export async function distribute(i,total,mode,program){
 let remaining=total;
 const form=await prompt(i,'<p>Distribuisci '+total+' punti. Puoi modificare la proposta.</p>'+i.targets.map((t,k)=>{
   const hp=t.actor.system.attributes.hp,maximum=hp.effectiveMax??hp.max;
   const suggested=plans.runSync(program,{remaining,mode,count:i.targets.length,total,maximum,hp:hp.value});
   remaining-=suggested;
   return '<label class="form-group">'+escape(t.actor.name+" · "+hp.value+"/"+maximum)+'<input type="number" step="1" min="0" name="p'+k+'" value="'+suggested+'"></label>';
 }).join(""));
 if(!form||i.cancelled())return;
 const parts=i.targets.map((_,k)=>Number(form.get("p"+k)));
 if(parts.every(Number.isFinite))return parts;
}
const maximum=a=>Number(a.system.attributes.hp.effectiveMax??a.system.attributes.hp.max);
export async function setHp(i,t,value,before){
 const a=t.actor,hp=a.system.attributes.hp;
 const current=hp.value,next=Math.min(maximum(a),Math.max(0,Math.floor(value)));
 if(current===next||!Number.isFinite(next)||!await choose(i,"Conferma modifica dei PF",[a.name+" · "+current+" → "+next]))return;
 if(before&&!await before())return;
 return withDocumentLock(a,"restore",async()=>{
    if(i.cancelled()||current!==hp.value)return;
    if(!await writeBalances(a,{"system.attributes.hp.value":next},{key:executionId(i.instance),event:"Privilegio"}))throw Error("PF da verificare su "+a.name);
    return true;
 });
}
export function adjustments(i){
 let ward;
 return {
   "resource.info":async args=>{
     ward=await pool(i,args.pool);
     return ward?{active:ward.flags?.[scope]?.wardCreated!==false,amount:left(ward)}:null;
   },
   "target.each":async({program,input})=>{
     if(program!=="recipe.adjust")throw Error("Programma bersaglio non supportato");
     for(const t of i.targets){
       if(i.cancelled())break;
       let stale=false;
       const resolved=await plans.run(program,{...input,self:t.actor===i.owner},{
         "damage.request":({maximum})=>inputNumber(i,t.actor.name+" · danno già sottratto ai PF"+
           (maximum==null?"":" · riduzione fino a "+maximum),0,0),
         "hp.confirm":async({amount})=>{
           const correction=await choose(i,"Riduzione "+amount,["Restituisci i PF già persi","Segnala l’importo in chat"]);
           if(!correction||i.cancelled())return null;
           return correction.startsWith("Restituisci")?"restore":"report";
         },
         "resource.debit":async({amount})=>{
           if(completeCost(i.instance.activity))return true;
           const debit=await withDocumentLock(i.owner,"arcane-ward",async()=>{
             if(i.cancelled()||!i.owner.items.has(ward.id)||left(ward)<amount)return false;
             const spent=Number(ward.system.uses.spent??0)+amount;
             await ward.update({"system.uses.spent":spent});
             return Number(ward.system.uses.spent)===spent;
           });
           if(!debit){stale=true;return false;}
           if(ward.flags?.[scope]?.wardCreated)await (await import("../arcane-ward.mjs")).syncWardIcon(i.owner);
           return true;
         },
         "damage.pickType":()=>choose(i,"Tipo del danno trasferito",possibleTypes.all),
         "damage.deal":async({amount,type})=>{
           const copy={...i,targets:[caster(i)]};
           await damage(copy,amount,type);
           return !!result(copy.last,i);
         },
         "hp.restore":({amount,type})=>restoreActor(t.actor,{value:amount,type},i.instance),
         "message.send":args=>tell(i,args.text,args.private),
         "damage.report":({amount})=>tell(i,t.actor.name+" · riduzione "+amount)
       });
       if(stale||input.ward&&resolved)break;
     }
   }
 };
}
export async function inspectTargets(i,fields){
 if(!game.user.isGM&&!i.targets.every(t=>t.actor.isOwner))return tell(i,"Il GM verifica i tratti nascosti dei bersagli scelti.",true);
 for(const t of i.targets){
   const s=t.actor.system;
   const info=fields[0]==="type"?s.details?.type?.value:fields[0]==="effects"?values(t.actor.effects).filter(live).map(e=>e.name).join(", "):
     fields.map(k=>k+" · "+values(s.traits[k]?.value).join(", ")).join(" / ");
   await tell(i,t.actor.name+" · "+(info||"—"),true);
 }
}
export const rollSkill=async(a,skill,advantage=false)=>{
 if(!a.isOwner||!a.rollSkill)return;
 const rolls=await a.rollSkill({skill,advantage},{configure:false});
 return (Array.isArray(rolls)?rolls[0]:rolls)?.total;
};
