// Native D&D5e use/configuration, Khuzoe reaction handlers and in-memory actors.
import assert from "node:assert/strict";
import {actor,scene,json,Item,input,log,effects,docs,systemMap} from "./native-flow-harness.mjs";
import {listen,combat} from "../scripts/runtime/combat-provider.mjs";
import {Flow} from "../scripts/runtime/combat-flow.mjs";
import {candidates,react,hitResponses} from "../scripts/runtime/combat-turn.mjs";
import {used,requestRoll} from "../scripts/runtime/combat-bridge.mjs";
import {predict,actionQueue} from "../scripts/runtime/combat-core.mjs";
import {counterSpell,absorb,reactionOptions,payReaction,reductions} from "../scripts/engine/reactions.mjs";
import {blockMagicMissile} from "../scripts/spells-2014.mjs";
import {finishExpandedSpell} from "../scripts/expanded-spells-2014.mjs";
import {registerTraits} from "../scripts/engine/traits.mjs";
import {runOperation} from "../scripts/engine/operations.mjs";
import {changeChaosDamage,bounceChaosBolt} from "../scripts/special-spells-2014.mjs";
import {weaponCantripAttack} from "../scripts/weapon-cantrips.mjs";

const scope="khuzoe-automations";
const data=file=>json("../packData/khuzoe-spells-2014/"+file+".json");
const shield=()=>data("Shield_KhzShieldSpell01");
const missiles=()=>data("Magic_Missile_362988d51417efdf");
const heat=()=>data("Heat_Metal_e891cc4a5cd3a0fa");
function reaction(id,level=1){
  const raw=shield();
  raw.name=raw._id=raw.system.identifier=id;
  raw.system.level=level;
  raw.flags={};raw.effects=[];
  const activity=raw.system.activities.KhzShieldCast001;
  activity.effects=[];activity.name=id;
  delete activity.midiProperties;
  return raw;
}
function member(name,...items){
  const a=actor(name);
  scene.tokens.set(a.id,a.token);
  a.system.spells={spell1:{level:1,value:2},spell2:{level:2,value:2},spell3:{level:3,value:1},pact:{level:4,value:1}};
  a.system.attributes.ac={value:13};
  a.system.attributes.spellcasting="int";
  a.unsetFlag=async (module,key)=>{delete a.flags[module][key];};
  for(const raw of items){
    const item=new Item(raw,{parent:a});
    a.items.set(item.id,item);
  }
  return a;
}
const first=a=>[...a.items.values()][0].system.activities.values().next().value;
const hp=(hp,amount,type="force")=>predict({before:hp,damageDetail:[{type,value:amount}]},hp,amount);
// Model the AC update that Foundry applies when a Shield effect is created.
const create=effects.createEffects;
effects.createEffects=async (a,data)=>{
  const added=await create(a,data);
  for(const effect of added)if(effect.flags?.cat?.identifier==="khuzoe-shield-active")
    a.system.attributes.ac.value+=5;
  return added;
};
game.user.isGM=true;
game.user.active=true;
game.users.set(game.user.id,game.user);
game.users.activeGM=game.user;
let chooseHit,counter,offers,tests=0;
const errors=[];
async function check(label,fn){
  scene.tokens=new Map();canvas.tokens=scene.tokens;
  game.combat={id:"test",round:1,turn:0,started:true};
  game.user.targets.clear();log.length=0;offers=[];
  chooseHit=counter=null;input.slot=input.attackTotal=null;
  tests++;
  try{
    await fn();
    console.log("OK",label);
  }catch(e){errors.push(label);console.error("FAIL",label,e.stack);}
}
Hooks.on(scope+".reactionOptions",req=>{
  offers.push(req);
  req.selected=chooseHit?.(req.options);
});
listen("midi-qol.prePreambleComplete",w=>counter?.(w));

await check("Shield uses the selected pact slot once, blocks repeated offers and resets next turn",async()=>{
  const a=member("defender",shield());
  chooseHit=opts=>opts.find(e=>e.slot==="pact");
  const call=()=>react(a,{total:17,tokenId:a.id});
  const outcomes=await Promise.all([call(),call()]);
  assert.deepEqual(outcomes.sort(),[false,true]);
  assert.equal(offers.length,1);
  assert.equal(a.system.spells.pact.value,0);
  assert.equal(a.system.spells.spell1.value,2);
  assert.equal(used(a,"reaction"),true);
  assert.equal(candidates(a).length,0);
  assert.deepEqual(log,[]);
  game.combat.combatant={actor:a};
  Hooks.callAll("combatTurnChange",game.combat);
  assert.equal(used(a,"reaction"),false);
  assert.deepEqual(candidates(a).map(x=>x.slot),["spell1","spell2","spell3"]);
});
await check("Declined or stale hit choices spend nothing",async()=>{
  const a=member("decline",shield());
  const call=()=>react(a,{total:15,tokenId:a.id});
  const before=structuredClone(a.system.spells);
  assert.equal(await call(),false);
  assert.deepEqual(a.system.spells,before);
  chooseHit=opts=>{a.system.spells.spell1.value=0;return opts[0];};
  assert.equal(await call(),false);
  assert.equal(used(a,"reaction"),false);
  assert.deepEqual(log,[]);
});
await check("No second Counterspell for reactivation, a bounce or a linked save",async()=>{
  const a=member("caster",heat()),mage=member("mage",reaction("counterspell",3));
  assert.equal(reactionOptions(mage,"counterspell",mage.token).length,2);
  const spell=first(a).item;
  const pulse=spell.system.activities.get(spell.flags[scope].activityIdentifiers.heatMetalPulse);
  delete pulse.midiProperties;
  let count=0;
  const choose=()=>{count++;};
  for(const [act,opts] of [[pulse,{}],[first(a),{khuzoeSpecial:{internal:"chaosBoltBounce"}}],
    [first(a),{khuzoeFollowUp:true}],[first(a),{khuzoeInternalActivity:true}]]){
    await counterSpell(new Flow(act,{midiOptions:{workflowOptions:opts}}),choose);
  }
  assert.equal(count,0);
  const w=new Flow(first(a));
  await counterSpell(w,choose);await counterSpell(w,choose);
  assert.equal(count,1);
});
await check("Countered Shield spends its reaction as well as both slots",async()=>{
  const a=member("defender",shield()),mage=member("opponent",reaction("counterspell",3));
  chooseHit=opts=>opts[0];
  counter=w=>counterSpell(w,(_question,opts)=>opts[0]);
  assert.equal(await react(a,{total:14,tokenId:a.id}),false);
  assert.deepEqual(log,[]);
  assert.equal(mage.system.spells.spell3.value,0);
  assert.equal(a.system.spells.spell1.value,1);
  assert.equal(used(mage,"reaction"),true);
  assert.equal(used(a,"reaction"),true);
  assert.equal(candidates(a).length,0);
  assert.equal(a.effects.size,0);
});
await check("A cancelled ordinary cast spends neither slot nor action",async()=>{
  const a=member("cancel",missiles());
  assert.equal(await first(a).use(),undefined);
  assert.equal(a.system.spells.spell1.value,2);
  assert.equal(used(a,"action"),false);
  assert.deepEqual(log,["slot:Magic Missile"]);
});
await check("An interrupted cast does not roll damage but still uses its action",async()=>{
  const a=member("attacker",missiles()),mage=member("mage",reaction("counterspell",3));
  counter=w=>counterSpell(w,(_question,opts)=>opts[0]);
  input.slot="spell2";
  const cast=await first(a).use();
  assert.equal(cast.khuzoeFlow.aborted,true);
  assert.equal(mage.system.spells.spell3.value,0);
  assert.equal(a.system.spells.spell2.value,1);
  assert.deepEqual(log,["slot:Magic Missile"]);
  assert.equal(used(a,"action"),true);
});
await check("Absorb Elements handles odd damage, mixed types and repeated hooks",async()=>{
  const a=member("absorber",reaction("absorb-elements"));
  const w={workflowOptions:{}},d=hp({value:20,max:20,temp:3},9,"fire");
  d.damageDetail.push({type:"cold",value:4});
  predict(d,d.before,13);
  let count=0;
  const hit=()=>absorb(a.token,{workflow:w,damageItem:d},(_q,opts)=>{
    count++;return opts.find(o=>o.slot==="spell2"&&o.element==="fire");
  });
  await hit();await hit();
  assert.equal(count,1);assert.deepEqual(log,[]);
  assert.equal(used(a,"reaction"),true);
  assert.equal(a.system.spells.spell2.value,1);
  assert.equal(d.newHP,15);assert.equal(d.newTempHP,0);
  assert.equal(a.effects.size,2);
  const strike=[...a.effects.values()].find(e=>e.flags[scope].expandedSpell.kind==="element-hit");
  assert.equal(strike.flags[scope].expandedSpell.level,2);
});
await check("Active Shield cancels all Magic Missile damage even beyond remaining HP",async()=>{
  for(const hpState of [{value:20,temp:0},{value:2,temp:1},{value:0,temp:0}]){
    const d=hp({...hpState,max:20},5);
    blockMagicMissile({workflow:{item:missiles()},ditem:d});
    assert.deepEqual([d.totalDamage,d.newHP,d.newTempHP],[0,hpState.value,hpState.temp]);
  }
  const d=hp({value:20,temp:0,max:20},5,"fire");
  blockMagicMissile({workflow:{item:heat()},ditem:d});
  assert.equal(d.newHP,15);
});
await check("A damage click queued twice is dropped if Shield turns the hit into a miss",async()=>{
  const queue=actionQueue(()=>{}),a=member("target"),w={phase:"checking",targets:new Set([a.token]),hitTargets:new Set([a.token])};
  let rolls=0;
  const roll=()=>{rolls++;return [1];};
  const click=queue.run(w,roll);
  assert.deepEqual(await queue.run(w,roll),[]);
  w.phase="damage";w.hitTargets.clear();
  await queue.release(w);
  assert.deepEqual(await click,[]);assert.equal(rolls,0);
});
await check("Absorb Elements follows D&D5e rounding per damage part and existing resistances",async()=>{
  const a=member("resistant");
  const element=(value,active={})=>({value,type:"fire",active});
  const amount=(damageDetail,ignore)=>reductions({damageDetail,calcDamageOptions:{ignore}},a).get("fire");
  assert.equal(amount([element(4.5)]),2); // 9 fire, successful save, then resistance: 4 -> 2
  assert.equal(amount([element(3),element(3)]),4);
  assert.equal(amount([element(10,{type:{vulnerability:true}})]),6);
  assert.equal(amount([element(4,{all:{resistance:true}})]),undefined);
  assert.equal(amount([element(4,{type:{resistance:true}})]),undefined);
  assert.equal(amount([element(8)],{resistance:new Set(["fire"])}),undefined);
  assert.equal(amount([element(8)],true),undefined);
});
await check("Reaction spell that cannot use a slot is not offered as a paid cast",async()=>{
  const a=member("innate",reaction("absorb-elements"));
  first(a).requiresSpellSlot=false;
  assert.equal(reactionOptions(a,"absorb-elements",a.token).length,0);
});
async function projectiles(raw,allocations){
  const a=member("attacker",raw);
  const w=new Flow(first(a));
  w.setTargets(allocations.map(([target])=>target.token));
  cat.utils.dialogUtils.selectTargetDialog=async()=>({result:allocations.map(([target,value])=>({document:target.token,value}))});
  await finishExpandedSpell({workflow:w});
  return w;
}
await check("Shield may stop multiple darts once, other recipients take their assigned damage",async()=>{
  const a=member("protected",shield()),b=member("other");
  chooseHit=opts=>opts[0];
  await projectiles(missiles(),[[a,1],[a,1],[b,1]]);
  assert.equal(offers.length,1);
  assert.equal(used(a,"reaction"),true);
  assert.equal(a.system.spells.spell1.value,1);
  assert.equal(a.system.attributes.hp.value,40);
  assert.equal(b.system.attributes.hp.value,32);
  assert.deepEqual(log,["damage"]);
});
await check("Declining Shield prompts once, even with multiple darts",async()=>{
  const a=member("decline",shield());
  await projectiles(missiles(),[[a,3]]);
  assert.equal(offers.length,1);
  assert.equal(used(a,"reaction"),false);
  assert.deepEqual(log,["damage","damage","damage"]);
});
for(const file of ["Scorching_Ray_9ac4bb9ab4c8782a","Eldritch_Blast_c6224e6f427eaa89"]){
  await check(file+" offers Shield on a real hit and skips damage after the AC change",async()=>{
    const a=member("protected",shield());
    chooseHit=opts=>opts[0];
    await projectiles(data(file),[[a,1]]);
    assert.equal(offers.length,1);
    assert.equal(a.system.attributes.ac.value,18);
    assert.deepEqual(log,["attack"]);
    assert.equal(a.system.attributes.hp.value,40);
  });
}
await check("Only one hit decision for linked tokens belonging to one defender",async()=>{
  const a=member("target",shield());
  await hitResponses({workflowOptions:{},attackTotal:17,hitTargets:new Set([a.token,{...a.token,id:"twin"}])});
  assert.equal(offers.length,1);
});
await check("No dead, incapacitated, unavailable or stale offers",async()=>{
  const a=member("stunned",shield(),reaction("counterspell",3));
  for(const s of ["unconscious","stunned","paralyzed","incapacitated","petrified","dead"]){
    a.statuses=new Set([s]);
    assert.equal(candidates(a).length,0,s);
    assert.equal(reactionOptions(a,"counterspell",a.token).length,0,s);
  }
  a.statuses.clear();
  first(a).canUse=false;
  assert.equal(candidates(a).length,0);
  first(a).canUse=true;
  const reserved=reactionOptions(a,"counterspell",a.token)[0];
  a.statuses.add("stunned");
  assert.equal(await payReaction(reserved,a.token),undefined);
  assert.equal(a.system.spells.spell3.value,1);
});
// Pass the cast through the installed D&D5e check builder. Only the d20
// result and the native roll-data lookups are deterministic substitutes.
function installedMethod(file,name){
  const text=systemMap.sourcesContent[systemMap.sources.indexOf(file)];
  const i=text.indexOf(name+"(");
  assert.ok(i>=0);
  const code=text.slice(i,text.indexOf("\n  }",i)+4);
  return Function("return ({"+code.replace(name,name.replace("static ","").replace("#",""))+"})")()[name.split(" ").at(-1).replace("#","")];
}
const checkD20=installedMethod("module/documents/actor/actor.mjs","async #rollD20Test");
const mergeConfigs=installedMethod("module/dice/basic-roll.mjs","static mergeConfigs");
String.prototype.capitalize??=function(){return this.at(0).toUpperCase()+this.slice(1);};
game.i18n.format=x=>x;
registerTraits(()=>true);
function mageWithChecks(name,improved,manualCheck=false){
  const raw=reaction("counterspell",3);
  if(manualCheck)raw.system.activities.KhzShieldCast001.roll={formula:"1d20 + @mod",prompt:false};
  const a=member(name,raw);
  if(improved)a.items.set("feat",{type:"feat",system:{identifier:"improved-abjuration",source:{rules:"2014"}}});
  a.system.attributes.prof=4;
  a.system.abilities={int:{checkProf:{hasProficiency:false},check:{roll:{}},mod:3,bonuses:{}}};
  a.addRollExhaustion=()=>{};a.getRollData=()=>({});a.getFlag=()=>false;
  const checks=[];
  CONFIG.Dice.D20Roll={mergeConfigs,ADV_MODE:{ADVANTAGE:1,DISADVANTAGE:-1},
    constructParts:()=>({parts:["3"],data:{}}),
    build(config,dialog){
      checks.push({parts:config.rolls[0].parts,target:config.target,configure:dialog.configure});
      return [{total:9+config.rolls[0].parts.reduce((sum,n)=>sum+Number(n),0)}];
    }};
  a.rollAbilityCheck=(...args)=>checkD20.call(a,"check",...args);
  return {a,checks};
}
for(const formula of [false,true])for(const improved of [false,true])await check("Counterspell DC 15, one roll, manual button "+formula+", proficiency when eligible "+improved,async()=>{
  const source=member("source",heat());
  const {a,checks}=mageWithChecks("mage",improved,formula);
  const w=new Flow(first(source));w.castData.castLevel=5;
  await counterSpell(w,(_q,opts)=>opts[0]);
  assert.deepEqual(checks,[{parts:improved?["4","3"]:["3"],target:15,configure:false}]);
  assert.equal(w.aborted,improved);
  assert.equal(used(a,"reaction"),true);
  assert.equal(a.system.spells.spell3.value,0);
  assert.deepEqual(log,[]);
});
await check("Dispel Magic on two effects with the same spell origin rolls only once",async()=>{
  const {a,checks}=mageWithChecks("mage",true),target=member("defended");
  const source={documentName:"Item",uuid:"Actor.target.Item.cast",type:"spell",system:{level:5}};
  docs.set(source.uuid,source);
  const added=await effects.createEffects(target,[{origin:source.uuid},{origin:source.uuid}]);
  const outcome=await runOperation({item:first(a).item,rule:{operation:"dispel"},level:3,
    cancelled:()=>false,targets:[target.token]},()=>{});
  assert.deepEqual(outcome?.errors??[],[]);
  assert.deepEqual(checks,[{parts:["4","3"],target:15,configure:undefined}]);
  assert.equal(added.some(e=>target.effects.has(e.id)),false);
});
await check("An existing Shield blocks new darts without a prompt or a second payment",async()=>{
  const a=member("protected",shield());
  chooseHit=opts=>opts[0];
  await projectiles(missiles(),[[a,3]]);
  await projectiles(missiles(),[[a,3]]);
  assert.equal(offers.length,1);
  assert.equal(a.system.spells.spell1.value,1);
  assert.equal(a.system.attributes.hp.value,40);
  assert.deepEqual(log,[]);
});
await check("A miss never prompts, and rays beating Shield still deal damage",async()=>{
  const a=member("target",shield());
  chooseHit=opts=>opts[0];
  const ray=data("Scorching_Ray_9ac4bb9ab4c8782a");
  input.attackTotal=12;
  await projectiles(ray,[[a,1]]);
  assert.equal(offers.length,0);
  assert.deepEqual(log,["attack"]);
  input.attackTotal=19;
  await projectiles(ray,[[a,2]]);
  assert.equal(offers.length,1);
  assert.deepEqual(log,["attack","attack","damage","attack","damage"]);
  assert.equal(a.system.attributes.hp.value,24);
});
await check("A save and Absorb Elements report the same whole damage to hooks and HP",async()=>{
  const a=member("resistant",reaction("absorb-elements"));
  const d=hp({value:20,max:20,temp:0},4.5,"fire");
  await absorb(a.token,{workflow:{workflowOptions:{}},damageItem:d},(_q,opts)=>opts[0]);
  assert.deepEqual([d.totalDamage,d.newHP,d.appliedDamage],[2,18,2]);
});
for(const hit of [false,true]){
const result=hit?"hit":"miss";
await check("Chaos Bolt bounce resolves a "+result+" after Shield without another slot",async()=>{
  input.attackTotal=hit?19:16;
  const a=member("caster",data("Chaos_Bolt_351730aa01698dee")),b=member("initial"),c=member("bounce",shield());
  const w=new Flow(first(a));
  w.setTargets([b.token]);w.hitTargets.add(b.token);
  w.setDamageRolls([{options:{},total:10,dice:[{faces:8,results:[{result:4},{result:4}]}]}]);
  chooseHit=opts=>opts[0];
  cat.utils.dialogUtils.selectTargetDialog=async()=>({result:c.token});
  await changeChaosDamage({workflow:w});await bounceChaosBolt(w);
  assert.equal(offers.length,1);
  assert.equal(a.system.spells.spell1.value,2);
  assert.equal(c.system.attributes.hp.value,hit?32:40);
  assert.deepEqual(log,hit?["attack","damage"]:["attack"]);
});
for(const id of ["booming-blade","green-flame-blade"]){
  await check(id+" makes one attack and resolves a "+result+" after Shield",async()=>{
    input.attackTotal=hit?19:16;
    const raw=data("Chaos_Bolt_351730aa01698dee");
    raw.type="weapon";raw.flags={};raw.name=raw.system.identifier="sword";
    const melee=Object.values(raw.system.activities)[0];
    melee.attack.type.value="melee";melee.consumption={spellSlot:false};melee.midiProperties={};
    raw.system.activities={[melee._id]:melee};
    const a=member("caster",raw),b=member("defender",shield());
    chooseHit=opts=>opts[0];
    await weaponCantripAttack({actor:a,targets:new Set([b.token])},{actor:a,system:{identifier:id}},{dice:1,damageType:"fire"});
    assert.equal(offers.length,1);
    assert.equal(b.system.attributes.hp.value,hit?32:40);
    assert.deepEqual(log,hit?["attack","damage"]:["attack"]);
  });
}
}
// Route through the real request and receiver. Only socketlib's transport
// is replaced. No Foundry session or network connection is involved.
const handlers=new Map(),requests=[];
let disconnect=false;
globalThis.socketlib={registerModule:()=>({
  register(name,fn){handlers.set(name,fn);},
  async executeAsUser(name,id,action,payload){
    requests.push({id,action,trigger:payload.trigger});
    if(disconnect)throw Error("transport unavailable");
    const sender=game.user;
    game.user=game.users.get(id);
    try{return await handlers.get(name).call({socketdata:{userId:sender.id}},action,structuredClone(payload));}
    finally{game.user=sender;}
  }
})};
Hooks.callAll("socketlib.ready");
function ownedDefender(){
  const a=member("defender",shield());
  game.users.set("owner",{id:"owner",active:true,isGM:false,character:a,targets:new Set()});
  a.documentName="Actor";
  a.testUserPermission=u=>u.id==="owner";
  requests.length=0;
  return a;
}
await check("GM sends one Shield request to the player owning the target",async()=>{
  const a=ownedDefender();
  chooseHit=opts=>{assert.equal(game.user.id,"owner");return opts[0];};
  await projectiles(missiles(),[[a,1],[a,2]]);
  // One interactive request. The owner's response must be accepted before spending Shield.
  assert.deepEqual(requests,[{id:"owner",action:"mfHit",trigger:"magic-missile"},
    {id:game.user.id,action:"mfClaim",trigger:undefined}]);
  assert.equal(a.system.spells.spell1.value,1);
  assert.equal(a.system.attributes.hp.value,40);
  assert.deepEqual(log,[]);
});
await check("A lost answer never retries payment or silently hits that target",async()=>{
  const a=ownedDefender(),b=member("other");
  const warnings=[],warn=console.warn,notices=[],notify=ui.notifications.warn;
  ui.notifications.warn=message=>notices.push(message);
  disconnect=true;console.warn=(...args)=>warnings.push(args);
  try{await projectiles(missiles(),[[a,1],[b,1],[a,1]]);}
  finally{disconnect=false;console.warn=warn;ui.notifications.warn=notify;}
  assert.equal(requests.length,1);
  assert.ok(warnings.length>0);
  assert.equal(notices.length,1);
  assert.match(notices[0],/Shield non confermato per defender/);
  assert.equal(a.system.attributes.hp.value,40);
  assert.equal(b.system.attributes.hp.value,32);
  assert.deepEqual(log,["damage"]);
});
await check("No remote request when the GM can see there is no Shield on the sheet",async()=>{
  const a=ownedDefender();
  a.items.clear();
  await projectiles(missiles(),[[a,2]]);
  assert.equal(requests.length,0);
  assert.deepEqual(log,["damage","damage"]);
});
await check("Shared ownership prefers the assigned player for reactions and saves, then another active owner",async()=>{
  const a=ownedDefender();
  const helper=game.users.get("owner"),assigned={id:"assigned",active:true,isGM:false,character:a,targets:new Set()};
  helper.character=null;
  game.users.set("assigned",assigned);
  let permitted=true;
  a.testUserPermission=u=>u===helper||permitted&&u===assigned;
  try{
    await projectiles(missiles(),[[a,1]]);
    assert.equal(requests[0]?.id,"assigned");
    const save=()=>requestRoll(a,"save","con",{dc:15,interactive:true});
    assert.equal((await save()).total,18);
    assert.equal(requests[1].id,"assigned");
    assigned.active=false;
    await save();
    assert.equal(requests[2].id,"owner");
    assigned.active=true;permitted=false;
    await save();
    assert.equal(requests[3].id,"owner");
    helper.active=false;
    assert.equal((await save()).total,18);
    assert.equal(requests.length,4);
    assert.deepEqual(log,["damage","save","save","save","save"]);
  }finally{game.users.delete("assigned");game.users.delete("owner");}
});
console.log("Passed",tests-errors.length,"of",tests);
assert.equal(combat().status().errors,0);
assert.deepEqual(errors,[]);
