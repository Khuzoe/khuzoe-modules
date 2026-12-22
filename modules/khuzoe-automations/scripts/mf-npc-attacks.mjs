import {scope, values, doc, toolkit} from "./runtime/provider.mjs";
import {pickSceneTargets} from "./runtime/scene-targets.mjs";
import {forceMovement} from "./runtime/forced-motion.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";
import {tokenFootprint} from "./summon-placement.mjs";
import {pickPoint} from "./summon-dialog.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {decide} from "./blocks/form-events.mjs";

const canonical = s => String(s ?? "").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
export const named = (item, key) => canonical(item?.system?.identifier) === canonical(key) || canonical(item?.name) === canonical(key);
export const byName = (actor,key) => values(actor?.items).find(i => named(i,key) && !i.flags?.[scope]?.manualOnly);
export const isElathel = actor => decide("npc.psionic",{npc:actor?.type==="npc",
  melee:!!byName(actor,"psychic-strike-melee"),ranged:!!byName(actor,"psychic-strike-ranged")});
import {plans} from "./blocks/party.mjs";
const dice = ({count,sides,bonus="",type,scaling})=>({number:count,denomination:sides,bonus:String(bonus),types:[type],
  custom:{enabled:false,formula:""},scaling:{mode:scaling?"whole":"",number:scaling??null,formula:""}});
const attackKey="KhzMfCrushRoll01";
const psychicProfile=(actor,melee)=>plans.runSync("party.psychic",{charisma:Number(actor.system.abilities.cha.mod),
  proficiency:Number(actor.system.attributes.prof),melee});
const base = (raw,type,key,range)=>({_id:key,type,name:raw.name,activation:{type:"action",value:1,override:true},
  effects:[],consumption:{targets:[],spellSlot:type==="save"},
  target:{override:true,affects:{type:"creature",count:type==="attack"?"1":""},prompt:false},
  range:{override:true,units:"ft",value:String(range)}});
export function attackData(item,melee=false) {
  const raw=item.toObject();
  const old=Object.values(raw.system.activities??{}).find(x=>x.type==="attack");
  const key=old?._id??attackKey;
  // Only the copy for this cast gets the tree's force damage. Never merge
  // a cloned Strike's psychic base damage, callbacks or effects.
  raw.system.identifier="psychic-crush";
  const profile=psychicProfile(item.actor,melee);
  raw.system.activities={[key]:{...base(raw,"attack",key,profile.range),
    attack:{flat:true,bonus:String(profile.bonus),type:{value:profile.melee?"melee":"ranged",classification:"spell"}},
    damage:{includeBase:false,parts:[dice(profile.damage)]}}};
  raw.flags={...raw.flags,cat:{},[scope]:{...raw.flags?.[scope],mfRoll:"crush"}};
  raw.effects=[];
  return raw;
}
export function telekineticData(item) {
  const raw=item.toObject();
  const old=Object.values(raw.system.activities??{}).find(x=>x.type==="save");
  const key=old?._id??"KhzMfCrushSave01";
  const profile=plans.runSync("party.telekinetic");
  const act=base(raw,"save",key,profile.range);
  act.target={override:true,template:{type:profile.shape,size:String(profile.size),units:"ft",count:"1"},affects:{type:"creature",count:""},prompt:true};
  act.save={ability:[profile.ability],dc:old?.save?.dc??{calculation:"spellcasting",formula:""}};
  act.damage={onSave:profile.onSave,parts:[dice(profile.damage)]};
  raw.system.activities={[key]:act};
  raw.flags={...raw.flags,[scope]:{...raw.flags?.[scope],mfRoll:"telekinetic"}};
  return raw;
}
export function npcCopy(raw,actor){
  return toolkit().utils.itemUtils.syntheticItem(raw,actor);
}
export function psychicDc(item) {
  const live=item.actor.items?.get?.(item.id)??item;
  const n=Number(live.flags?.[scope]?.crushDC ?? values(live.system?.activities).find(a=>a.type==="save" && values(a.save?.ability).includes("str"))?.save?.dc?.value);
  return plans.runSync("party.psychic-dc",{dc:Number.isFinite(n)?n:0,proficiency:Number(item.actor.system.attributes.prof),charisma:Number(item.actor.system.abilities.cha.mod)});
}
export const ownCrushTurn = (actor,w) => {
  const turn=game.combat?.combatant;
  return decide("npc.turn",{started:!!game.combat?.started,hasToken:!!turn?.tokenId,
    token:turn?.tokenId===doc(w.token)?.id,actor:turn?.actor?.uuid===actor.uuid});
};

export async function chooseBlow(actor,index,count,single=false) {
  const scene=globalThis.canvas?.scene;
  if(!scene)return null;
  const crush=byName(actor,"psychic-crush");
  const choices=[],profile=decide("npc.attacks",{single,available:!!crush});
  if(profile.normal)for(const mode of profile.modes)choices.push(
    [mode==="melee"?"Mischia":"Distanza",byName(actor,"psychic-strike-"+mode),mode==="melee"]);
  if(profile.special)for(const mode of profile.modes)choices.push(
    [mode==="melee"?"Crush · mischia":"Crush · distanza",crush,mode==="melee"]);
  const selected=await foundry.applications.api.DialogV2.wait({
    modal:false,rejectClose:false,window:{title:single?"Psychic Crush":"Multiattack · "+(index+1)+"/"+count},
    position:{width:430,top:72},classes:["khuzoe-choice"],
    content:"<p>Bersaglia sulla mappa con <kbd>T</kbd> e scegli il colpo.</p>",
    buttons:[...choices.map(([label],i)=>({action:"hit"+i,label,callback:()=>choices[i]})),
      {action:"stop",label:single?"Annulla":"Termina",callback:()=>null}]
  });
  if(!Array.isArray(selected)||!selected[1]||scene!==globalThis.canvas?.scene)return null;
  const [,item,melee]=selected;
  const ids=await pickSceneTargets({sceneId:scene.id,title:item.name,max:profile.maximum},true);
  const target=scene.tokens.get(ids?.[0]);
  if(!target?.actor||scene!==globalThis.canvas?.scene||actor.items.get(item.id)!==item)return null;
  const source=doc(actor.token??actor.getActiveTokens?.(false,true)?.find(t=>doc(t).parent===scene));
  if(item===crush&&source){
    const feet=psychicProfile(actor,melee).range;
    if(tokenDistanceFeet(source,target)>feet+.001){khuzoeLog.warn("Psychic Crush · Scegli un bersaglio entro "+feet+" ft.");return null;}
  }
  return {item:item===crush?npcCopy(attackData(item,melee),actor):item,target};
}

export async function moveCrush(item,w,target,feet) {
  const source=doc(w.token), scene=target.parent;
  if(!source||scene!==globalThis.canvas?.scene||source.parent!==scene)return;
  const prompt="Psychic Crush · fino a "+feet+" ft · Esc per lasciare sul posto";
  globalThis.ui?.notifications?.info(prompt);
  const point=await pickPoint(item.actor,target.texture?.src,prompt,target.width);
  if(!point||scene!==globalThis.canvas?.scene)return;
  const {center}=tokenFootprint(scene,target);
  const x=Math.round(point.x-center.x),y=Math.round(point.y-center.y);
  const snap=target.getSnappedPosition?.({x,y})??{x,y};
  const offset=[snap.x-target.x,snap.y-target.y,0];
  if(!offset[0]&&!offset[1])return;
  const dst={parent:scene,width:1,height:1,x:snap.x,y:snap.y,elevation:target.elevation};
  const src={...dst,x:target.x,y:target.y};
  const end={x:snap.x+center.x,y:snap.y+center.y};
  if(tokenDistanceFeet(src,dst)>feet+.001 || target.object?.checkCollision?.(end,{type:"move",mode:"any"})){
    khuzoeLog.warn("Psychic Crush · Percorso bloccato o superiore a "+feet+" ft. Il bersaglio resta trattenuto.");return;
  }
  await forceMovement(target,{sourceToken:source,item:item.actor.items.get(item.id)??item,distance:feet,offset});
}
