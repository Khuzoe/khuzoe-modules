import assert from "node:assert/strict";
import {scope} from "../scripts/runtime/provider.mjs";
import {receiveCounter,registerReactions} from "../scripts/engine/reactions.mjs";
import {applyWings,aegisReduction} from "../scripts/mf-gear-defense.mjs";
import {activateCombat} from "../scripts/runtime/combat-provider.mjs";
import {modifyDamageBy} from "../scripts/runtime/combat-damage.mjs";
import {predict} from "../scripts/runtime/combat-core.mjs";
import {gearSave,halfCover,prepareGear,modifyGearRoll,includesDivineSmite} from "../scripts/mf-gear-passive.mjs";
import {grantExtraTurns} from "../scripts/mf-gear-turns.mjs";
import {spent,spend,fracture,resetGear} from "../scripts/mf-gear-resources.mjs";
import {quickChoices,recoverableSlots,receiveGear,afterBubble,interceptMfGear} from "../scripts/mf-gear.mjs";
const scene={id:"test",grid:{size:100,measurePath:([a,b])=>({distance:Math.hypot(a.x-b.x,a.y-b.y)/20})},tokens:new Map()};
globalThis.canvas={scene};
globalThis.game={user:{id:"gm",isGM:true,active:true},time:{worldTime:0}};
globalThis.ChatMessage={getSpeaker:()=>({})};
globalThis.foundry={utils:{escapeHTML:s=>s}};
const a={isOwner:true,uuid:"Actor.1",items:new Map(),system:{attributes:{attunement:{max:6},hp:{value:22},exhaustion:0},
  details:{level:20},traits:{di:{value:new Set()},dr:{value:new Set()}},spells:{spell1:{max:4,value:4},spell2:{max:3,value:1},spell3:{max:3,value:1}}},
  effects:[],flags:{[scope]:{gear:{}}},testUserPermission:()=>false,async setFlag(_,k,v){this.flags[scope].gear[k.slice(5)]=v;return this;},
  async update(u){this.patch=u;return this;},async createEmbeddedDocuments(_,list){this.effects.push(...list);return list;}};
const add=(name,system={},type="feat")=>{
 const i={actor:a,name,uuid:"Item."+name,id:name,type,system};a.items.set(name,i);return i;
};
const dress=()=>({attunement:"required",attuned:true,equipped:true});
add("Boon della Sintonia Rapida");add("Magic Item Master");
const wings=add("Spallacci Angelici",dress()),shield=add("Astral Aegis",dress()),wind=add("Lama del Vento",dress(),"weapon");
await assert.doesNotReject(async()=>assert.equal(await interceptMfGear({item:wind,id:"attack"}),undefined));
prepareGear(a);prepareGear(a);
assert.equal(a.system.attributes.attunement.max,7);assert.equal(a.system.traits.di.value.has("radiant"),true);
assert.equal(a.system.traits.dr.value.size,4);
for(let n=0;n<4;n++)add("wear "+n,dress());
const replacement=add("Focus",{attuned:false,attunement:"required"});
add("Curse",{attuned:false,attunement:"required",cursed:true});
assert.equal(quickChoices(a).allowed,false);assert.deepEqual(quickChoices(a).add,[replacement]);
shield.system.attuned=false;assert.equal(quickChoices(a).allowed,true);
assert.deepEqual(recoverableSlots(a,{system:{uses:{value:5}}}),[2]);
assert.deepEqual(recoverableSlots(a,{system:{uses:{value:6}}}),[2,3]);
add("Boon of Magic Resistance");assert.equal(gearSave({item:{type:"spell"}},a),true);
assert.equal(gearSave({item:{type:"weapon"}},a),false);
const sword=add("Greatsword of Destruction",dress(),"weapon");
const damage={subject:{item:sword},workflow:{isCritical:true},rolls:[{parts:["2d6"],options:{type:"slashing"}}]};
modifyGearRoll("damage",damage);modifyGearRoll("damage",damage);
assert.deepEqual(damage.rolls.map(r=>r.parts[0]),["2d6","3d10","17"]);
modifyGearRoll("damage",{...damage});assert.equal(damage.rolls.length,3);
{
 const radiant={number:1,denomination:8,types:new Set(["radiant"]),bonus:"",custom:{enabled:false}};
 const subject={type:"attack",item:sword,damage:{includeBase:true,parts:[radiant],critical:{bonus:"17"}}};
 const rolls=[{parts:["2d6"],options:{type:"slashing",critical:{bonusDamage:"17"}}},
  {parts:["3d10"],options:{type:"force"}},{parts:["1d8"],options:{type:"radiant"}}];
 modifyGearRoll("damage",{subject,rolls,isCritical:true});
 assert.equal(rolls.length,3);
 assert.ok(includesDivineSmite(subject,rolls));
 assert.ok(includesDivineSmite({...subject,item:wind},rolls));
 assert.equal(includesDivineSmite({...subject,item:{...sword,name:"Other blade"}},rolls),false);
 assert.equal(includesDivineSmite(subject,rolls.slice(0,2)),false);
 radiant.bonus="2";
 assert.equal(includesDivineSmite(subject,rolls),false);
}
add("Frattura Arcana");for(const id of ["counterspell","dispel-magic"])add(id,{activities:[{type:"utility"}],identifier:id,level:3},"spell");
assert.ok(fracture(a,"counterspell"));await spend(a,"counterspell");assert.equal(fracture(a,"counterspell"),undefined);
assert.ok(fracture(a,"dispel-magic"));game.time.worldTime=86400;assert.ok(fracture(a,"counterspell"));
{
 const {mainReaction}=await import("../scripts/runtime/variants.mjs");
 const spell=fracture(a,"counterspell").item;
 const utility=spell.system.activities[0];
 spell.system.source={rules:"2014"};
 utility.consumption={spellSlot:true};
 utility.roll={formula:"1d20 + @mod",prompt:false};
 const selected=ok=>{
  assert.equal(fracture(a,"counterspell")?.activity,ok?utility:undefined);
  assert.equal(mainReaction(spell,"counterspell"),ok?utility:undefined);
 };
 selected(true);
 for(const [object,k,v] of [[utility.roll,"prompt",true],[utility.roll,"formula","1d20 + @mod + 2"],
   [spell.system.source,"rules","2024"],[utility,"type","save"],[utility,"effects",[{}]],
   [utility.consumption,"targets",[{type:"itemUses"}]],[spell,"flags",{itemacro:{macro:{command:"custom"}}}]]){
  const saved=object[k];object[k]=v;selected(false);object[k]=saved;
 }
 selected(true);
 utility.canUse=false;
 assert.equal(mainReaction(spell,"counterspell"),undefined);
 assert.equal(fracture(a,"counterspell")?.activity,utility);
}
const t={id:"s",actor:a,x:0,disposition:1,parent:scene};scene.tokens.set(t.id,t);
const turret={id:"b",actor:{flags:{[scope]:{campaignSummon:{owner:a.uuid,key:"cannon"}}},system:{attributes:{hp:{value:32}}}},parent:scene,x:200,disposition:1};
scene.tokens.set(turret.id,turret);add("Fortified Position");globalThis.fromUuidSync=()=>a;
assert.equal(halfCover(t),2);turret.x=300;assert.equal(halfCover(t),0);turret.x=200;
turret.actor.system.attributes.hp.value=0;assert.equal(halfCover(t),0);
const p={actorUuid:a.uuid,action:"wings",token:t.id,sceneId:scene.id,oldHP:22};
assert.equal(await receiveGear(a,p,{active:true}),false);
assert.equal(await receiveGear(a,{...p,oldHP:20},game.user),false);
assert.equal(await receiveGear(a,p,game.user),true);
assert.equal(await receiveGear(a,p,game.user),false);assert.equal(spent(a,"wings"),true);
assert.equal(a.effects.length,1);await resetGear(a,true);assert.ok(Object.keys(a.patch).some(k=>k.endsWith("-=wings")));
const orig={id:"old",initiative:12,actor:a,tokenId:"s"}, other={initiative:9,id:"o"};
const combat=game.combat={id:"c",scene,started:true,turn:0,round:2,turns:[orig,other],combatant:orig,
  combatants:new Map([[orig.id,orig]]),async createEmbeddedDocuments(_,entries){this.created=entries;entries[0].id="extra";this.combatants.set("extra",entries[0]);return entries;},
  async deleteEmbeddedDocuments(_,ids){for(const id of ids)this.combatants.delete(id);}};
const item=add("Bolla del Tempo");
const rollback=await grantExtraTurns(a,[t],{source:item,reason:"bubble"});
assert.ok(combat.created[0].initiative<12&&combat.created[0].initiative>9);
await rollback();assert.equal(combat.combatants.has("extra"),false);
assert.equal(await receiveGear(a,{...p,action:"bubble"},game.user),true);
assert.equal(await receiveGear(a,{...p,action:"bubble"},game.user),false);
globalThis.Roll=class {async evaluate(){return this;} async toMessage(){} get total(){return 19;}};
a.patch=null;
const extra={...combat.created[0],actor:a};
await afterBubble(combat,extra);await afterBubble(combat,extra);
assert.equal(a.patch,null);assert.equal(a.effects.length,2);
globalThis.Roll=class extends Roll {get total(){return 20;}};
await afterBubble(combat,{...extra});
assert.equal(a.patch["system.attributes.exhaustion"],1);
const sender={isGM:true,active:true};
const source={id:"source",parent:scene,disposition:-1,x:500,actor:{items:new Map([["heat",{type:"spell",name:"Heat Metal",system:{level:2}}]])}};
scene.tokens.set(source.id,source);
game.user={active:true,id:"elric",isGM:false};
game.settings={register:()=>{},get:()=>true};
registerReactions(()=>true);
let payments=0,questions=0,claims=0;
const packet={sceneId:scene.id,token:t.id,source:source.id,item:"heat",level:3,chain:[],claim:async()=>++claims>0};
const choose=async ({entries})=>{questions++;return entries.find(e=>e.free);};
const pay=async e=>{assert.equal(e.free,true);payments++;return true;};
assert.deepEqual(await receiveCounter(a,{...packet,claim:async()=>false},sender,choose,pay),{pass:true});
assert.equal(payments,0);
assert.deepEqual(await receiveCounter(a,{...packet,signal:AbortSignal.abort()},sender,choose,pay),{pass:true});
source.x=1300;
assert.deepEqual(await receiveCounter(a,packet,sender,choose,pay),{pass:true});
source.x=500;
const aborter=new AbortController();
await receiveCounter(a,{...packet,signal:aborter.signal},sender,async data=>{aborter.abort();return data.entries[0];},pay);
assert.equal(payments,0);assert.equal(claims,0);
assert.deepEqual(await receiveCounter(a,packet,sender,choose,pay),{countered:true});
assert.equal(questions,2);assert.equal(payments,1);assert.equal(claims,1);
game.settings.get=()=>false;
registerReactions(()=>true);
assert.deepEqual(await receiveCounter(a,packet,sender,choose,pay),{pass:true});
assert.equal(payments,1);
activateCombat({source:"khuzoe",modifyDamageBy});
for(const level of [2,3]){
  const hp={value:50,max:80,temp:0};
  const d=predict({before:hp,damageDetail:[{type:"fire",value:27}]},hp,27);
  aegisReduction(d,level);
  assert.equal(d.hpDamage,level===2?7:0);
}
for(const value of [8,30,65]){
  const hp={value,max:80,effectiveMax:80,temp:7};
  const d=predict({before:hp,damageDetail:[{type:"fire",value:92}]},hp,92);
  assert.ok(applyWings(d,a));
  assert.equal(d.newHP,30);
  assert.equal(d.newTempHP,0);
  assert.equal(d.tempDamage,7);
  assert.equal(applyWings(d,a),false);
}
console.log("Mago Folle · Elric e Archimede · soglie, pagamenti, turno extra, difese, controincantesimo remoto e GM OK");
