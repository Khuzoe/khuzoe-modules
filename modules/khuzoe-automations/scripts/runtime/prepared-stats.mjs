// Compatibility during native actor preparation only. Never edit a document,
// its _source, the stored change, or the GM's comparison reference.
import {enabledFlag} from "./combat-flags.mjs";

const physical=["bludgeoning","piercing","slashing"];
export function physicalValues(list){
 return [...new Set([...list,...physical])];
}
// Midi expanded this marker before applying effects. Keep the marker and all
// existing bypasses. D&D5e will still resolve ALL, immunities and exclusions.
export function prepareTraits(wrapped,...args){
 if(this.type==="character"||this.type==="npc"){
  for(const key of ["dr","di"]){
   const trait=this.system?.traits?.[key];
   if(trait?.value instanceof Set&&trait.value.has("physical")&&
      physical.every(k=>globalThis.CONFIG?.DND5E?.damageTypes?.[k]?.isPhysical)){
    trait.value=new Set(physicalValues(trait.value));
   }
  }
 }
 return wrapped(...args);
}

const skillFlag=(f,id,ability)=>enabledFlag(f?.skill?.[id])||enabledFlag(f?.ability?.check?.[ability])||
 enabledFlag(f?.all)||enabledFlag(f?.skill?.all)||enabledFlag(f?.ability?.all)||enabledFlag(f?.ability?.check?.all);
export function skillFlags(flags,id,ability){
 const midi=flags?.["midi-qol"],own=flags?.["khuzoe-automations"];
 return {
  advantage:skillFlag(midi?.advantage,id,ability)||skillFlag(own?.advantage,id,ability),
  disadvantage:skillFlag(midi?.disadvantage,id,ability)||skillFlag(own?.disadvantage,id,ability)
 };
}
export const stealthPenalty=item=>item?.system?.equipped===true&&item.system.properties?.has?.("stealthDisadvantage")===true;

// D&D5e 5.3 prepares skills after abilities, but before armor. Measure the
// difference against the exact roll mode used for the native passive, so a
// native source, legacy flag and armor can never stack the same +/-5.
export function prepareSkills(wrapped,...args){
 const actor=this.parent,mode=globalThis.dnd5e?.dataModels?.fields?.AdvantageModeField;
 const config=globalThis.CONFIG?.DND5E,modifier=config?.skillPassive?.modifier;
 if(!mode?.combineFields||!Number.isFinite(modifier)||!actor||!this.skills)return wrapped(...args);
 const penaltyItem=this.skills.ste?.roll&&actor.items?.some?.(stealthPenalty);
 const primary=penaltyItem&&stealthPenalty(actor.itemTypes?.equipment?.find(i=>i.system?.equipped&&
  i.system.type?.value!=="shield"&&Object.hasOwn(config.armorTypes??{},i.system.type?.value)));
 // Native armor preparation will handle the first armor later. DAE also
 // counted other equipped items with this explicit property.
 if(penaltyItem&&!primary&&mode.setMode){
  mode.setMode(this,"skills.ste.roll.mode",-1);
 }
 const result=wrapped(...args);
 const flags=actor.flags,midi=flags?.["midi-qol"],own=flags?.["khuzoe-automations"];
 const affected=midi?.advantage||midi?.disadvantage||own?.advantage||own?.disadvantage;
 if(!primary&&!affected)return result;
 for(const id of affected?Object.keys(this.skills):["ste"]){
  const skill=this.skills[id];
  if(!skill?.ability||!Number.isFinite(skill.passive))continue;
  const {advantage,disadvantage}=skillFlags(flags,id,skill.ability);
  const penalty=disadvantage||(id==="ste"&&!!primary);
  if(!advantage&&!penalty)continue;
  const paths=["abilities."+skill.ability+".check.roll.mode","skills."+id+".roll.mode"];
  const before=mode.combineFields(this,paths).mode;
  const after=mode.combineFields(this,paths,{advantages:{count:Number(advantage)},disadvantages:{count:Number(penalty)}}).mode;
  if(Number.isFinite(before)&&Number.isFinite(after))skill.passive+=(after-before)*modifier;
 }
 return result;
}

// Only translate literal changes that Foundry is already applying. Let
// Foundry select the phase, active status, suppression and priority as usual.
export function preparedChange(actor,c){
 if(c?.type!=="custom"||!c.effect||!["character","npc"].includes(actor?.type))return c;
 const trait=/^system\.traits\.(dr|di|dv)\.value$/.exec(c.key);
 if(trait&&typeof c.value==="string"&&/^[a-z]{2,20}$/.test(c.value)&&
    Object.hasOwn(globalThis.CONFIG?.DND5E?.damageTypes??{},c.value)&&actor.system?.traits?.[trait[1]]?.value instanceof Set){
  return {...c,type:"add"};
 }
 if(c.key!=="system.attributes.movement.all"||!c.effect.transfer||!/^\+?10$/.test(String(c.value).trim()))return c;
 const item=c.effect.parent;
 if(item?.type!=="feat"||item.system?.identifier!=="mobile"||item.system.source?.rules!=="2014"||
    actor.system?.attributes?.movement?.units!=="ft")return c;
 // Use the native bonus, which respects immobility, exhaustion, encumbrance
 // and half speed, and cannot give a creature a new movement mode.
 if(c.effect.system?.changes?.some(x=>/^system\.attributes\.movement\.(bonus|walk|fly|climb|swim|burrow)$/.test(x.key)))return c;
 return {...c,key:"system.attributes.movement.bonus",type:"add",value:"10"};
}
