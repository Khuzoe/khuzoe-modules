import {listen} from "./runtime/combat-provider.mjs";
import {scope,values} from "./runtime/provider.mjs";
import {decide} from "./runtime/decision.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {reserveResources,refundResources,commitResources} from "./resource-transactions.mjs";
import {own,key,named} from "./mf-lila-rules.mjs";
import {plans} from "./blocks/party.mjs";
import {extraDice} from "./mf-lila-ports.mjs";

const payments=new WeakMap();
const primula=i=>i?.type==="weapon"&&named(i,"Primula");
const spent=i=>Number(i?.system?.uses?.spent??0);
const warn=text=>{globalThis.ui?.notifications?.warn("Primula · "+text);return false;};
const currentDay=()=>{
  const date=game.modules?.get("khuzoe-calendar")?.api?.getClock?.()?.date;
  if(date)return [date.year,date.monthId,date.day].join("/");
  return Number.isFinite(game.time?.worldTime)?String(Math.floor(game.time.worldTime/86400)):null;
};
export function sourcePrimula(spell){
  if(spell?.type!=="spell"||!spell.actor||own(spell).manualOnly)return;
  const ref=/(?:^|\.)Item\.([a-zA-Z0-9]+)\.Activity\.([a-zA-Z0-9]+)$/.exec(spell.flags?.dnd5e?.cachedFor??"");
  if(!ref)return;
  const item=spell.actor.items.get(ref[1]),activity=item?.system.activities?.get(ref[2]);
  if(!primula(item)||activity?.type!=="cast")return;
  const cost=plans.runSync("party.item-spell",{name:key(spell.name),identifier:key(spell.system?.identifier)});
  if(cost)return {item,...cost,managed:!values(activity.consumption?.targets).length};
}
export function lightning(config){
  const w=config?.workflow,i=w?.item;
  if(!primula(i)||w.activity?.type!=="attack"||!config.rolls?.length)return;
  plans.runSync("party.season",{spring:!!own(i).mfSpring},{
    "damage.addDice":args=>{
      const roll=config.rolls.find(r=>r.options?.type===args.type);
      if(roll){
        if(args.replace&&Array.isArray(roll.parts)&&typeof roll.parts[0]==="string")
          roll.parts[0]=roll.parts[0].replace(/^1d[68]\b/,args.count+"d"+args.sides);
      }else if(!values(w.activity.damage?.parts).some(p=>values(p.types).includes(args.type))){
        config.rolls.push(extraDice(args));
      }
    }
  });
}
export async function primulaMenu(activity){
  const item=activity.item;
  if(!primula(item)||activity.id!=="mf-action")return;
  const spring=own(item).mfSpring;
  const pick=await decide({heading:"Primula · "+(14-spent(item))+"/14",
    text:"Imposta la stagione del tavolo. All’alba conferma il recupero una sola volta.",
    accept:"Applica",entries:[{title:spring?"Termina primavera · 1d6":"Attiva primavera · 1d8",value:"season"},
      {title:spring?"Alba · recupero completo":"Alba · recupera 2d4 + 2",value:"dawn"}]});
  if(!pick)return false;
  return withDocumentLock(item,"mfDawn",async()=>{
    if(pick.value==="season")return item.setFlag(scope,"mfSpring",!spring);
    const day=currentDay();
    const state=plans.runSync("party.dawn-check",{spent:spent(item),repeated:!!day&&own(item).mfDawn===day,
      native:values(item.system.uses.recovery).some(r=>r.period==="dawn")});
    if(state==="repeat")return warn("Recupero già registrato oggi.");
    if(state==="full")return warn("Cariche complete.");
    if(state==="native")return warn("Il recupero all’alba è già configurato sull’oggetto.");
    let updated=false;
    await plans.run("party.dawn",{spring:!!spring,spent:spent(item)},{
      "dice.roll":async({count,sides,bonus})=>(await new Roll(count+"d"+sides+"+"+bonus).evaluate()).total,
      "resource.restore":async({amount})=>{
        updated=!!await item.update({"system.uses.spent":Math.max(0,spent(item)-amount),["flags."+scope+".mfDawn"]:day});
      }
    });
    if(updated)ui.notifications.info("Primula · "+(14-spent(item))+"/14 cariche.");
    return updated;
  });
}
export async function chargePrimula({workflow:w,usage}){
  if(!w||w.workflowOptions?.khuzoeInternalActivity||usage?.consume===false||payments.has(w))return;
  const source=sourcePrimula(w.item);
  if(!source)return;
  const {item,amount,maximum,dc,managed}=source;
  if(!item.system.equipped||item.system.attunement==="required"&&!item.system.attuned)return warn("Impugna lo stocco in sintonia.");
  try{
    const success=await plans.run("party.item-cast",{amount,dc,maximum,equipped:!!item.system.equipped,
      attuned:item.system.attunement!=="required"||!!item.system.attuned,managed:managed&&!values(w.activity?.consumption?.targets).length},{
      "slot.suppress":()=>{usage.consume={...usage.consume,spellSlot:false};usage.scaling=false;},
      "save.setDC":({dc})=>{w.mfPrimula=dc;},
      "resource.initialize":async({maximum})=>!!Number(item.system.uses?.max)||!!await item.update({"system.uses.max":String(maximum)}),
      "resource.reserve":async({amount})=>{
        const receipt=await reserveResources(w.actor,{item,amount,workflow:w});
        if(receipt)payments.set(w,receipt);
        return !!receipt;
      }
    });
    if(!success)return warn("Servono "+amount+" cariche disponibili.");
  }catch(error){return warn(error.message);}
}
async function settle(w){
  const id=payments.get(w);
  if(!id)return;
  payments.delete(w);
  await plans.run("party.item-settle",{published:!!w.itemCardId,countered:!!w.workflowOptions?.khuzoeCountered,aborted:!!w.aborted},{
    "resource.commit":()=>commitResources(id),
    "resource.refund":()=>refundResources(id)
  });
}
export function registerPrimula(){
  listen("dnd5e.preRollDamageV2",lightning);
  listen("midi-qol.preItemRollV2",chargePrimula);
  listen("midi-qol.prePreambleComplete",w=>{if(w.mfPrimula)w.castData.saveDC=w.mfPrimula;});
  listen("midi-qol.postCleanup",settle);
}
