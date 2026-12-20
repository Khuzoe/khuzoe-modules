// Native attack through the registered bard macros, D&D5e's rollDamage,
// the chat boundary and the Khuzoe HP pipeline. No connected world needed.
import assert from "node:assert/strict";
import {actor,scene,docs,json,Item,wrappers,systemMap} from "./native-flow-harness.mjs";
import {createRegistry} from "../scripts/runtime/registry.mjs";
import {bindEvents} from "../scripts/runtime/events.mjs";
import {Flow} from "../scripts/runtime/combat-flow.mjs";
import {combatUtils,tokenUtils} from "../scripts/runtime/scene.mjs";
import {useRuntime} from "../scripts/runtime/provider.mjs";

const scope="khuzoe-automations",reg=createRegistry();
// Foundry deepClone retains class instances, including the live Flow.
foundry.utils.deepClone=data=>data?.workflow instanceof Flow
  ? {...structuredClone({...data,workflow:undefined}),workflow:data.workflow} : structuredClone(data);
game.modules.set(scope,{active:true});
globalThis.document={createElement:()=>({get innerHTML(){return this.textContent;}})};
cat.api=reg.api;
Object.assign(cat.utils,{combatUtils,tokenUtils});
bindEvents(reg);
await import("../scripts/main.mjs");
Hooks.call("catReady");
const bard=actor("bard"),foe=actor("foe"),other=actor("other");
game.user.targets=new Set([foe.token]);
game.combat={id:"round",started:true,scene,combatants:[{tokenId:bard.id}],combatant:{tokenId:bard.id},round:1,turn:0};
scene.tokens=[bard.token,foe.token,other.token];
bard.items[Symbol.iterator]=bard.items.values;
bard.system.scale={bard:{inspiration:{formula:"1d10"}}};
function equip(raw) {
  const item=new Item(raw,{parent:bard});
  item.documentName="Item";
  item.effects=new Map((raw.effects??[]).map(e=>{
    const d={...structuredClone(e),id:e._id,toObject:()=>structuredClone(e)};
    d.update=async p=>{foundry.utils.mergeObject(d,p);return d;};
    return [d.id,d];
  }));
  item.update=async patch=>{foundry.utils.mergeObject(item,patch);return item;};
  docs.set(item.uuid,item);bard.items.set(item.id,item);return item;
}
const blade=equip(json("../packData/khuzoe-class-features-2014/Blade_Flourish_KhzBladeFlour001.json"));
const inspiration=equip({_id:"inspire",type:"feat",flags:{},system:{identifier:"bardic-inspiration",activities:{},uses:{spent:0,max:5}}});
const weapon=equip({_id:"sword",name:"Sword",type:"weapon",flags:{},system:{identifier:"longsword",activities:{
  swing:{_id:"swing",type:"attack",activation:{type:"action"},attack:{type:{classification:"weapon",value:"melee"}},
    damage:{parts:[{number:1,types:["slashing"]}]}}
}}});
weapon.setFlag=async()=>{};
const activity=weapon.system.activities.get("swing");
const source=systemMap.sourcesContent[systemMap.sources.findIndex(p=>p.endsWith("/base-activity.mjs"))];
const build=source.match(/^  getDamageConfig\(config=.*?\n  \}/ms)[0];
activity.getDamageConfig=Function("return ({"+build+"})")().getDamageConfig;
activity.getRollData=()=>({});
activity._processDamagePart=()=>({parts:["1d8","3"],data:{},options:{type:"slashing",types:["slashing"],properties:["mgc"]}});
const order=[],published=[],choices=[],pushes=[];
let cancel=false,extra=false,chosenType,held;
cat.utils.dialogUtils.buttonDialog=async title=>{order.push(title);return choices.shift();};
cat.utils.dialogUtils.confirm=async title=>{order.push(title);return choices.shift();};
cat.utils.dialogUtils.selectTargetDialog=async()=>({result:other.token});
cat.utils.tokenUtils={...tokenUtils,slideToken:async(t,opts)=>pushes.push([t.id,opts.distance])};
class FixedDamage {
  constructor(formula,data,options){this.formula=formula;this.options=options;}
  async evaluate(){this.total=this.formula==="1d6"?4:this.formula==="1d10"?(this.options.isCritical?11:7):8;return this;}
  static async build(cfg,dialog,message){
    Hooks.call("dnd5e.preRollDamageV2",cfg,dialog,message);
    order.push("damage");
    if(cancel)return [];
    if(held)await held;
    if(extra)cfg.rolls.push({parts:["1d8"],options:{type:"fire"}});
    const rolls=cfg.rolls.map(r=>new FixedDamage(r.parts.join(" + "),r.data,{...r.options,isCritical:cfg.isCritical}));
    if(chosenType)rolls[0].options.type=chosenType;
    Hooks.call("dnd5e.postDamageRollConfiguration",rolls,cfg,dialog,message);
    for(const r of rolls)await r.evaluate();
    published.push(rolls.map(r=>[r.formula,r.total,r.options.type]));
    return rolls;
  }
}
CONFIG.Dice.DamageRoll=FixedDamage;
foe.calculateDamage=other.calculateDamage=parts=>Object.assign(parts,{amount:parts.reduce((sum,p)=>sum+p.value,0),temp:0,tempMax:0});
foe.system.attributes.ac={value:12};
const hp=()=>foe.system.attributes.hp.value;
async function start({hit=true,auto=false,critical=false}={}){
  order.length=0;foe.system.attributes.hp.value=40;
  const w=new Flow(activity);
  w.phase="attack";w.autoDamage=auto;
  const fn=wrappers.get("CONFIG.DND5E.activityTypes.attack.documentClass.prototype.rollAttack");
  await fn.call(activity,async()=>[{total:hit?18:4,isCritical:critical,dice:[{faces:20,total:critical?20:11}],options:{}}],{workflow:w});
  assert.deepEqual(w.errors,[]);
  return w;
}
const damage=w=>activity.rollDamage({workflow:w},{configure:true},{create:true});
choices.push("defensive");
const first=await start();
await damage(first);
assert.deepEqual(order,["Blade Flourish","damage"]);
assert.deepEqual(published.at(-1),[["1d8 + 3",8,"slashing"],["1d10",7,"slashing"]]);
assert.equal(hp(),25);
assert.equal(first.damageTotal,15);
assert.equal(inspiration.system.uses.spent,1);
const changed=key=>[...bard.effects.values()].filter(e=>e.system.changes.some(c=>c.key===key));
assert.equal(changed("system.attributes.ac.bonus")[0]?.system.changes[0].value,"7");
assert.equal(changed("system.attributes.movement.walk").length,1);
assert.equal(blade.effects.get("KhzBladeDefnEf01").system.changes[0].value,"0");
assert.equal(changed("system.attributes.ac.bonus")[0].duration.expiry,"sourceStart");
assert.equal(changed("system.attributes.movement.walk")[0].duration.expiry,"sourceEnd");
assert.equal(changed("system.attributes.ac.bonus")[0].origin,blade.uuid);
assert.deepEqual(first.damageRolls[1].options.properties,["mgc"]);

// No second use on this turn, even on an auto-rolled hit.
await start({auto:true});
assert.deepEqual(order,["damage"]);
assert.equal(hp(),32);
assert.equal(inspiration.system.uses.spent,1);
assert.equal(changed("system.attributes.movement.walk").length,1);
game.combat.round++;
await start({hit:false,auto:true});
assert.deepEqual(order,[]);
assert.equal(hp(),40);
choices.push(false);
await start({auto:true});
assert.deepEqual(order,["Blade Flourish","damage"]);
assert.equal(inspiration.system.uses.spent,1);

// Cancel the damage dialog, retry on the same attack, and double-click.
const again=await start();
cancel=true;
choices.push("defensive");
await damage(again);
assert.equal(again.phase,"damage");
assert.equal(inspiration.system.uses.spent,1);
assert.equal(changed("system.attributes.ac.bonus").length,1);
assert.equal(hp(),40);
cancel=false;
choices.push("defensive");
let release;
held=new Promise(resolve=>{release=resolve;});
const posted=published.length;
const pending=damage(again);
assert.deepEqual(await damage(again),[]);
release();await pending;held=null;
assert.equal(published.length,posted+1);
assert.equal(inspiration.system.uses.spent,2);
assert.equal(hp(),25);

// A free Master's die, a changed weapon type, and an unrelated last roll.
game.combat.round++;
equip(json("../packData/khuzoe-class-features-2014/Masters_Flourish_KhzMasterFlour01.json"));
choices.push("mobile","free",true);
chosenType="piercing";extra=true;
await start({auto:true});
assert.deepEqual(order,["Blade Flourish","Master's Flourish","damage","Mobile Flourish"]);
assert.deepEqual(published.at(-1),[["1d8 + 3",8,"piercing"],["1d6",4,"piercing"],["1d8",8,"fire"]]);
assert.deepEqual(pushes,[[foe.id,9]]);
assert.equal(inspiration.system.uses.spent,2);
assert.equal(hp(),20);

// Closing the die picker does not spend Inspiration. Slashing uses the
// actual flourish roll once on each creature, including on a critical.
game.combat.round++;
choices.push("defensive",undefined);
extra=false;
await start({auto:true});
assert.equal(inspiration.system.uses.spent,2);
assert.equal(hp(),32);
choices.push("slashing","inspiration");
await start({auto:true,critical:true});
assert.equal(inspiration.system.uses.spent,3);
assert.deepEqual(order,["Blade Flourish","Master's Flourish","damage"]);
assert.equal(hp(),21);
assert.equal(other.system.attributes.hp.value,29);
game.combat.round++;
inspiration.system.uses.spent=5;
choices.push("defensive");
await start({auto:true});
assert.deepEqual(order,["Blade Flourish","damage"]);
assert.equal(hp(),28);
assert.equal(changed("system.attributes.ac.bonus").at(-1).system.changes[0].value,"4");
assert.equal(inspiration.system.uses.spent,5);
game.combat.round++;
bard.items.delete("KhzMasterFlour01");
await start({auto:true});
assert.deepEqual(order,["damage"]);
assert.equal(hp(),32);
inspiration.system.uses.spent=0;
activity.activation.type="bonus";
await start({auto:true});
assert.deepEqual(order,["damage"]);
assert.equal(hp(),32);
assert.equal(inspiration.system.uses.spent,0);
assert.equal(choices.length,0);
// Same attack in the Khuzoe-only runtime. Both the NPC's movement and HP
// must be committed by the GM. The player still pays for exactly one die.
useRuntime(cat);
const player=Object.assign(game.user,{active:true,isGM:false,character:bard,viewedScene:scene.id});
const gm={id:"gm",active:true,isGM:true};
game.users.set(gm.id,gm);game.users.set(player.id,player);game.users.activeGM=gm;
const handlers=new Map(),commands=[];
globalThis.socketlib={registerModule:()=>({
  register(name,fn){handlers.set(name,fn);},
  async executeAsUser(name,id,action,payload){
    const sender=game.user;
    game.user=game.users.get(id);
    if(name==="khuzoeCombat"&&["hp","forcedMotion"].includes(action))commands.push(action);
    try{return await handlers.get(name).call({socketdata:{userId:sender.id}},action,structuredClone(payload));}
    finally{game.user=sender;}
  }
})};
Hooks.callAll("socketlib.ready");
scene.grid={size:100,distance:5,units:"ft"};
scene.dimensions={sceneWidth:1200,sceneHeight:800};
scene.tokens=new Map([bard,foe].map((a,i)=>{
  a.documentName="Actor";
  a.testUserPermission=u=>a===bard||u.isGM;
  Object.defineProperty(a,"isOwner",{get(){return a.testUserPermission(game.user);}});
  Object.assign(a.token,{x:100+i*100,y:100,width:1,height:1,
    object:{document:a.token,id:a.token.id,actor:a,checkCollision:()=>false}});
  return [a.token.id,a.token];
}));
foe.token.move=async(p,opts)=>{
  assert.equal(game.user,gm);
  assert.equal(opts.khuzoeForced,true);
  assert.equal(p.action,"displace");
  foe.token.x=p.x;foe.token.y=p.y;
  return true;
};
activity.activation.type="action";
game.combat.round++;
choices.push("mobile",true);
const originalPosts=published.length;
await start({auto:true});
assert.deepEqual(order,["Blade Flourish","damage","Mobile Flourish"]);
assert.deepEqual(commands,["forcedMotion","hp"]);
assert.equal(foe.token.x,440);
assert.equal(foe.token.y,100);
assert.equal(hp(),25);
assert.equal(inspiration.system.uses.spent,1);
assert.equal(published.length,originalPosts+1);
assert.equal(game.user,player);
game.combat.round++;
foe.token.object.checkCollision=()=>true;
commands.length=0;
choices.push("mobile",true);
await start({auto:true});
assert.deepEqual(commands,["forcedMotion","hp"]);
assert.equal(foe.token.x,440);
assert.equal(hp(),25);
assert.equal(inspiration.system.uses.spent,2);
assert.equal(published.length,originalPosts+2);
console.log("Blade Flourish · native damage, chat, effects and cancellation OK");
