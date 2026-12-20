import {plans} from "./blocks/traits.mjs";
// The same roll can heal several actors. Replace the rolled dice only on this
// beneficiary's copy, before normal immunities, modifiers and HP limits.
export async function nanissHealing(actor,parts,rolls) {
  const active=Array.from(actor?.effects?.values?.()??[]).some(e=>
    e.flags?.cat?.identifier==="khuzoe-naniss-maximized-healing" && !e.disabled && !e.isSuppressed &&
    e.active!==false && !e.duration?.expired);
  if (!active) return parts;
  let changed;
  for (const [index,p] of parts.entries()) {
    const roll=rolls?.[index];
    if (p.type!=="healing" || !roll?.dice?.length || !roll.formula) continue;
    const maximum=await plans.run("trait.maximize",{type:p.type,dice:true,enabled:active,value:Number(p.value)},{
      "dice.maximize":async()=>{
        const n=Number((await new Roll(roll.formula,roll.data??{}).evaluate({maximize:true})).total);
        return Number.isFinite(n)?n:null;
      }
    });
    if (!Number.isFinite(maximum) || maximum<=Number(p.value)) continue;
    changed??=parts.slice();
    changed[index]={...p,value:maximum};
  }
  return changed??parts;
}
