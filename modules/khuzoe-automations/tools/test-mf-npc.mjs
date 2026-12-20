import assert from "node:assert/strict";
import {scope} from "../scripts/runtime/provider.mjs";
import {afterNpcRoll,bendable,bendAction,bentDamage,innateData,receiveNpc} from "../scripts/mf-npc.mjs";
import {spiritPosition} from "../scripts/mf-npc-spirit.mjs";
import {nanissHealing} from "../scripts/mf-npc-healing.mjs";
import {attackData,telekineticData,psychicDc} from "../scripts/mf-npc-attacks.mjs";
import {finishPsychicCrush,NPC_IDS,registerHomebrewNpcs} from "../scripts/homebrew-npcs.mjs";

const gm={id:"gm",isGM:true,active:true};
const users=new Map([[gm.id,gm]]);users.activeGM=gm;
const scene={id:"scene",tokens:new Map(),grid:{size:100,units:"ft",measurePath:([a,b])=>({distance:Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))/20})},
  dimensions:{sceneX:0,sceneY:0,sceneWidth:2400,sceneHeight:1800}};
const combat={id:"battle",started:true,round:1,turn:1,combatant:{tokenId:"el"}};
globalThis.game={user:gm,users,combat};
globalThis.canvas={scene,dimensions:{distance:5},stage:{pivot:{x:0,y:0}}};
const effects=[],saves=[],prone=[];
globalThis.cat={utils:{
  actorUtils:{applyConditions:(a,c)=>prone.push([a.id,c])},
  effectUtils:{createEffects:(a,[data])=>effects.push([a.id,data])},
  crosshairUtils:{aimCrosshair:async()=>({cancelled:true})},
  dialogUtils:{selectDocumentDialog:async(_t,_c,list)=>list[0]}
}};
const actor=id=>({id,uuid:"Actor."+id,type:"npc",items:new Map(),effects:[],flags:{},isOwner:true,
  system:{attributes:{prof:4,hp:{value:60}},abilities:{cha:{mod:5}},traits:{size:"med"}},
  testUserPermission:u=>!!u.isGM,async update(p){this.flags[scope]={npcHits:p["flags."+scope+".npcHits"]};},
  async rollSavingThrow(c,d){saves.push([id,c.ability,d.target]);return [{total:11}];}
});
function tok(id,x){
  const t={id,uuid:"Scene.scene.Token."+id,actor:actor(id),width:1,height:1,parent:scene,x,y:100,elevation:0};
  scene.tokens.set(id,t); return t;
}
const el=tok("el",0),a=tok("a",100),b=tok("b",200),giant=tok("big",300);
giant.actor.system.traits.size="grg";
function gear(holder,id,type="weapon"){
  const i={id,name:id,uuid:holder.actor.uuid+".Item."+id,actor:holder.actor,type,system:{identifier:id,activities:{act:{_id:"act",type:"attack"}}},flags:{},
    toObject(){return structuredClone({_id:id,name:id,type,system:this.system,flags:this.flags});},
    async setFlag(key,what,value){this.flags[key]={[what]:value};},async unsetFlag(key,what){delete this.flags[key][what];}};
  holder.actor.items.set(id,i);return i;
}
const melee=gear(el,NPC_IDS.psychicMelee),ranged=gear(el,NPC_IDS.psychicRanged),crush=gear(el,"psychic-crush");
const snapshot=crush.toObject(),act=attackData(crush,true).system.activities.act;
assert.equal(act.attack.type.value,"melee");assert.equal(act.attack.bonus,"9");
assert.equal(act.damage.includeBase,false);assert.equal(act.damage.parts[0].bonus,"5");assert.equal(act.damage.parts[0].number,4);
assert.deepEqual(act.damage.parts[0].types,["force"]);assert.deepEqual(crush.toObject(),snapshot);
assert.equal(psychicDc(crush),17);
const macros=[];
registerHomebrewNpcs({registerFnMacro:m=>macros.push(m),registerAutomation:()=>{}});
const strike=macros.find(m=>m.identifier===NPC_IDS.psychicMelee).roll[0].macro;
const hit=(t,id,item=crush)=>({item,workflow:{id,token:el,item,hitTargets:new Set(t?[t]:[])}});
await finishPsychicCrush(hit(a,"first"));
await finishPsychicCrush(hit(a,"first"));
await finishPsychicCrush(hit(null,"miss"));
await finishPsychicCrush(hit(b,"second"));
await strike(hit(a,"strike",melee));
assert.equal(saves.length,0);
await finishPsychicCrush(hit(a,"third"));
await finishPsychicCrush(hit(a,"fourth"));
assert.deepEqual(saves,[["a","str",17]]);
assert.equal(effects[0][1].duration.expiry,"sourceStart");assert.deepEqual(effects[0][1].statuses,["restrained"]);
await strike(hit(a,"ranged",ranged));assert.deepEqual(saves.at(-1),["a","int",16]);
assert.deepEqual(effects[1][1].statuses,["stunned"]);
combat.turn++;
await finishPsychicCrush(hit(a,"reset"));
await finishPsychicCrush(hit(giant,"big1"));await finishPsychicCrush(hit(giant,"big2"));
combat.combatant.tokenId="other";
await finishPsychicCrush(hit(a,"offturn"));
assert.equal(saves.length,2);
assert.ok(Object.keys(el.actor.flags[scope].npcHits).every(k=>!k.includes(".")));
const innate=gear(el,"suggestion","spell");
innate.system.uses={max:"3"};innate.system.activities.act.save={dc:{formula:"17"}};
const casting=gear(el,"spellcasting-psionics","feat");
casting.system.description={value:"@UUID[.suggestion]"};
const cast=innateData(innate,"act").system.activities.act;
assert.equal(cast.save.dc.formula,"16");assert.equal(cast.consumption.spellSlot,false);
assert.equal(cast.consumption.targets[0].type,"itemUses");
casting.system.description.value="";assert.equal(innateData(innate,"act"),undefined);
const tele=gear(el,"telekinetic-crush","spell"),teledata=telekineticData(tele);
const save=Object.values(teledata.system.activities)[0];
assert.deepEqual(save.save.ability,["str"]);assert.equal(save.damage.onSave,"half");
assert.equal(save.damage.parts[0].number,5);assert.equal(save.damage.parts[0].scaling.number,1);
await afterNpcRoll({item:teledata,targets:new Set([a,b]),failedSaves:new Set([b])});
assert.deepEqual(prone,[["b",["prone"]]]);
const bend=gear(el,"bend-the-spoon","feat"),sword=gear(a,"sword"),axe=gear(a,"axe");
assert.equal(bendAction({activation:{type:"bonus"}}),"bonus");
assert.equal(bendAction({activation:{type:"action"},item:{system:{activation:{type:"bonus"}}}}),"action");
assert.equal(bendAction({}),"action");
axe.system.properties=new Set(["mgc"]);assert.equal(bendable(axe),false);
const p={action:"bend",sourceId:el.id,actorUuid:el.actor.uuid,sceneId:scene.id,itemId:bend.id,targetId:a.id};
assert.equal(await receiveNpc(el.actor,p,{active:true}),"gmBlocked");
assert.equal(await receiveNpc(el.actor,{...p,action:"spirit"},gm),"gmBlocked");
a.x=700;assert.equal(await receiveNpc(el.actor,p,gm),"gmBlocked");a.x=100;
assert.equal(await receiveNpc(el.actor,p,gm),true);
assert.deepEqual(saves.at(-1),["a","wis",16]);assert.equal(bendable(sword),false);
const opts={item:sword,multiplier:.5};bentDamage(a.actor,[],opts);assert.equal(opts.multiplier,.25);
const clean={item:axe,multiplier:1};bentDamage(a.actor,[],clean);assert.equal(clean.multiplier,1);
const mend=gear(el,"mending","spell");
assert.equal(await receiveNpc(el.actor,{...p,action:"mending",itemId:mend.id},gm),true);
assert.equal(bendable(sword),true);
assert.equal(spiritPosition(el,{width:1,height:1},{x:150,y:150}),undefined);
assert.equal(spiritPosition(el,{width:1,height:1},{x:750,y:150}),undefined);
assert.deepEqual(spiritPosition(el,{width:1,height:1},{x:650,y:150}),{x:600,y:100});
const buff={flags:{cat:{identifier:"khuzoe-naniss-maximized-healing"}}};
a.actor.effects.push(buff);
const parts=[{type:"healing",value:6},{type:"healing",value:5},{type:"force",value:4}];
const rolls=[{dice:[{}],formula:"1d8+3"},{dice:[],formula:"5"},{dice:[{}],formula:"1d8"}];
globalThis.Roll=class {constructor(formula){assert.equal(formula,"1d8+3");}async evaluate(opts){assert.equal(opts.maximize,true);return {total:11};}};
assert.equal(await nanissHealing(b.actor,parts,rolls),parts);
assert.deepEqual((await nanissHealing(a.actor,parts,rolls)).map(p=>p.value),[11,5,4]);
assert.equal(parts[0].value,6);buff.disabled=true;
assert.equal(await nanissHealing(a.actor,parts,rolls),parts);
console.log("Mago Folle NPC · multiattack, soglie, immunità di taglia, incantesimi, GM, armi, evocazione e cure OK");
