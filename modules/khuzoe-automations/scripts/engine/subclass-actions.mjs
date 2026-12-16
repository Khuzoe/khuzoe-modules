import {values,mod,dc,completeCost} from "./class-model.mjs";
import {expression,numbers,possibleTypes,branches,ability} from "./subclass-model.mjs";
import {expandMenu,isMenu} from "./subclass-menus.mjs";
import {buff,tagged} from "./subclass-effects.mjs";
import {special,failed,distribute,damage} from "./subclass-resolution.mjs";
import {option,prepareActivity,recoverSpell,slots,saved,inputNumber,remember} from "./subclass-options.mjs";
import {choose,tell,each,caster,throwDice,discard,advance,state} from "./spell-tools.mjs";
import {condition} from "./effect-adapter.mjs";
import {exchange,pay,pool,recover} from "./class-resources.mjs";
import {restoreActor,restoreGroup} from "./restoration.mjs";
import {cleanse} from "./operations.mjs";
import {recipients} from "./dispatch.mjs";
import {selectedTokens} from "./selection.mjs";
import {resolveSummon} from "./companions.mjs";
import {relocate} from "./spell-scene.mjs";
const options=new Set("spells list anyspell portent chooseelement skilltemp skillpick expertise language toolpick style copy weapon gear store".split(" "));
const native=new Set("sp spcheck psionic castschool form attack multi command".split(" "));
const cost=(i,code)=>{
 const [kind,n="1"]=code.split(".");
 if(kind!=="free")i.payment=[kind,Number(expression(i,n))];
};
async function prepare(i){
 const d=i.spec,branchesForItem=branches(d.recipe);
 const path=branchesForItem.length===1?branchesForItem[0]:await choose(i,d.hint??"Scegli l’effetto",branchesForItem);
 if(!path)return;
 i.caption=path.label||undefined;
 const steps=[],pending=[...path.steps];
 if(d.cost)cost(i,d.cost);
 while(pending.length){
   const [key,x,y,z,w]=pending.shift();
   if(i.cancelled())return;
   if(i.program?.plan?.[key]){
     const result=await i.program.plan[key](i,x,y,z,w);
     if(!result)return;
     if(result.steps)pending.unshift(...result.steps);
     if(result.run)steps.push(["planned",result.run]);
     continue;
   }
   if(isMenu(key)){
     const branch=await expandMenu(i,key,x);
     if(!branch)return;
     i.caption=branch.label;
     if(key==="stelle"&&["Dardo","Cura"].includes(i.caption))i.payment=null;
     pending.unshift(...branch.steps);
     continue;
   }
   if(key==="use"){cost(i,x);continue;}
   if(key==="input"||key==="number"){
     const minimum=key==="number"&&d.n!==700?1:0;
     i.number=await inputNumber(i,d.hint??(key==="input"?"Importo di riferimento":"Punti o dadi da spendere"),minimum,Math.max(1,minimum));
     if(i.number==null)return;
     continue;
   }
   if(key==="slot"){
     if(completeCost(i.instance.activity)){
       i.number=i.level||await inputNumber(i,"Livello dello slot già speso",1);
       if(!i.number)return;
     }else{
       i.slot=await choose(i,"Spendi uno slot",slots(i.owner));
       if(!i.slot){if(!slots(i.owner).length)await tell(i,"Nessuno slot disponibile.",true);return;}
       i.number=i.slot.rank;
     }
     continue;
   }
   if(key==="element"||key==="cantrip"){
     i.element=await choose(i,"Tipo di danno",possibleTypes[x]??possibleTypes.all);
     if(!i.element)return;
     if(key==="cantrip"){
        i.number=await inputNumber(i,"Danno totale del trucchetto",0,1);
        if(i.number==null)return;
        steps.push(["d","floor(X/2)",i.element]);
     }
     continue;
   }
   if(key==="split"){
     i.split=await distribute(i,x,y);if(!i.split)return;
   }
   if(native.has(key)){
     // The transformation adapter reserves the real form cost after the picker succeeds.
     if(key==="form")i.payment=null;
     const fn=await prepareActivity(i,key,x,y);
     if(!fn)return;
     steps.push(["native",fn,key]);continue;
   }
   if(key==="d"||key==="a"){
     const type=possibleTypes[y]?await choose(i,"Tipo di danno",possibleTypes[y]):y==="element"?i.element:y;
     if(!type)return;
     steps.push([key,x,type,z,w]);continue;
   }
   steps.push([key,x,y,z,w]);
 }
 if(!i.explicit&&steps.some(([key,,tags])=>["f","a","d","palm","fearSplit","pole","unarmed","weaponDie"].includes(key)||key==="b"&&/\b(charmed|stunned|blinded|poisoned|frightened|incapacitated|restrained|vulnerable)\b/.test(tags))&&!await choose(i,"Nessun bersaglio esplicito",["Applica a "+i.owner.name]))return;
 if(i.cancelled())return;
 if(i.payment?.[1]&&!await pay(i,...i.payment))return;
 if(i.slot&&!await exchange(i,null,i.slot,-1,0)){await tell(i,"Lo slot è cambiato. Controlla la scheda.",true);return;}
 if(i.rune){
   const used=saved(i).runes??[];
   if(used.includes(i.rune))await tell(i,"Runa già segnata in questo riposo · "+i.rune,true);
   else await remember(i,"runes",[...used,i.rune]);
 }
 return steps;
}
async function apply(i,[key,x,y,z,w]){
 const handler=i.program?.actions?.[key];
 if(typeof handler==="function")return handler(i,x,y,z,w);
 if(options.has(key))return option(i,key,x);
 switch(key){
  case "planned":return x();
  case "native":{
    const result=await x();
    if(result===false||!result){i.targets=[];return;}
    if(y==="attack"&&result.hitTargets)i.targets=recipients(result.hitTargets);
    return;
  }
  case "f":return failed(i,x,y);
  case "d":case "a":return damage(i,x,y,z,w,key==="a");
  case "h":case "t":case "selftemp":return restoreGroup(key==="selftemp"?{...i,targets:[caster(i)]}:i,expression(i,x),key==="h"?"healing":"temphp");
  case "b":case "selfbuff":return buff(i,x,y,key==="selfbuff");
  case "clean":case "cleanone":return each(i,t=>cleanse(i,t,x.split(","),key==="clean"));
  case "prone":return each(i,t=>condition(t.actor,"prone"));
  case "split":return each(i,(t,n)=>i.split[n]>0&&restoreActor(t.actor,{value:i.split[n],type:y==="temp"?"temphp":"healing"},i.instance));
  case "summon":return resolveSummon({...i,rule:{id:"find-familiar",spell:{seconds:Number(x)},edition:i.spec.edition}});
  case "dismiss":{const e=tagged(i.owner,x,i.owner);if(e)await discard(e);return;}
  case "selfmove":return relocate(i,{selfMove:true});
  case "go":return relocate(i,{});
  case "recover":case "lowest":return recoverSpell(i,x??"lowest");
  case "refill":{
    const f=await pool(i,x);
    if(!f)return tell(i,"Riserva non trovata. Verifica la scheda.",true);
    return recover(i.owner,f,await throwDice(i,expression(i,y)));
  }
  default:return special(i,key,x,y);
 }
}
async function bastion(i){
 const wards=i.targets.map(t=>tagged(t.actor,"bastion")).filter(Boolean);
 if(!wards.length)return false;
 const mode=await choose(i,"Bastione della Legge",["Usa i dadi esistenti","Crea una nuova protezione"]);
 if(!mode)return true;
 if(mode.startsWith("Crea"))return false;
 for(const ward of wards){
    const pool=state(ward).dice;
    const n=await inputNumber(i,ward.parent.name+" · dadi disponibili "+pool,1);
    if(!n||n>pool)continue;
    const target=i.targets.find(t=>t.actor===ward.parent);
    if(n===pool)await discard(ward);else await advance(ward,{dice:pool-n});
    await special({...i,targets:[target]},"reduce",n+"d8");
 }
 return true;
}
export const runSubclass=(raw,create)=>runFeatureProgram(raw,create,raw.rule.sub);
// Shared interpreter for origin-specific commands. The provider can collect
// choices before the payment boundary and reuse the common resolution steps.
export async function runFeatureProgram(raw,create,d,program){
 const a=raw.owner;
 const targets=recipients(raw.targets),explicit=values(raw.instance.targets).length>0;
 const selected=explicit?[]:recipients(selectedTokens(raw.instance));
 const i={...raw,create,spec:d,program,stats:numbers(a,d),targets:!explicit&&selected.length?selected:targets,
    explicit:explicit||!!selected.length,errors:[],dc:dc(a,ability(d)),abilityMod:mod(a,ability(d)),symbiotic:!!tagged(a,"symbiotic")};
 if(!d.recipe||!i.targets.length)return;
 if(program?.setup&&!await program.setup(i))return;
 if([776,1124].includes(d.n)&&await bastion(i))return;
 const steps=await prepare(i);
 if(!steps||i.cancelled())return;
 const count=i.targets.length;
 if(d.hint)await tell(i,d.hint,true);
 for(const step of steps){
   if(i.cancelled()||!i.targets.length)break;
   const result=await apply(i,step);
   if(result?.errors?.length)i.errors.push(...result.errors);
 }
 return {count,errors:i.errors};
}
