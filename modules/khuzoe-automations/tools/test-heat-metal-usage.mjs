import assert from "node:assert/strict";
import {readdirSync} from "node:fs";
import {caster, target, scene, json, Item, wrappers, input, log, rolls} from "./native-flow-harness.mjs";
import {combat, listen} from "../scripts/runtime/combat-provider.mjs";
import {prepareSpecialUse, finishSpecialSpell} from "../scripts/special-spells-2014.mjs";
import {finishExpandedSpell} from "../scripts/expanded-spells-2014.mjs";
import {crosshairUtils} from "../scripts/runtime/scene.mjs";
import {runSyntheticActivity} from "../scripts/activity-compat.mjs";
import {spellPatch} from "../scripts/engine/spell-sheet.mjs";
const source = json("../packData/khuzoe-spells-2014/Heat_Metal_e891cc4a5cd3a0fa.json");

// Inspect the configuration passed to D&D5e before any resources are spent.
// Identify follow-ups independently from the runtime list, including items
// without Midi properties. A charge or a template can still need a dialog.
canvas.stage={};
scene.grid={units:"ft",measurePath:()=>({distance:5})};
scene.tokens=new Map([[caster.id,caster.token]]);
Object.assign(caster.token,{x:0,y:0,getCenterPoint:()=>({x:0,y:0}),getSnappedPosition:p=>p});
crosshairUtils.aimCrosshair=async()=>({x:5,y:0});
const covered=new Set();
let secondary=0,casts=0;
for(const year of [2014,2024]){
  const dir="../packData/khuzoe-spells-"+year+"/";
  for(const name of readdirSync(new URL(dir,import.meta.url)).filter(n=>n.endsWith(".json"))){
    const raw=json(dir+name);
    if(raw.type!=="spell"||!raw.system.level)continue;
    const entries=Object.values(raw.system.activities);
    const followUps=entries.filter(a=>a.flags?.cat?.hidden&&a.consumption?.spellSlot===false);
    if(!followUps.length)continue;
    const internal=new Set(followUps.filter(a=>a.midiProperties?.automationOnly).map(a=>a._id));
    for(const a of entries)delete a.midiProperties;
    const item=new Item(raw,{parent:caster});
    for(const data of entries){
      const extra=followUps.includes(data);
      if(!extra&&!data.consumption?.spellSlot)continue;
      const a=item.system.activities.get(data._id);
      const use=wrappers.get("CONFIG.DND5E.activityTypes."+data.type+".documentClass.prototype.use");
      const label=year+" "+item.name+" "+a.name;
      const opts=internal.has(a.id)?{consume:{action:false,spellSlot:false,resources:false},
        midiOptions:{workflowOptions:{khuzoeInternalActivity:true}}}:{};
      let config,configured;
      await use.call(a,(usage,dialog)=>{
        config=a._prepareUsageConfig(usage);
        configured=dialog.configure!==false&&a._requiresConfigurationDialog(config);
      },opts);
      assert.ok(config,label);
      if(extra){
        assert.equal(config.consume.spellSlot,false,label);
        assert.equal(config.scaling,false,label);
        if(data.consumption.targets.length){
          assert.deepEqual(config.consume.resources,[0],label);
          assert.equal(configured,true,label);
        }else if(!config.create.measuredTemplate)assert.equal(configured,false,label);
        covered.add(raw.system.identifier);
        secondary++;
      }else{
        assert.equal(configured,true,label);
        assert.equal(config.consume.spellSlot,true,label);
        assert.notEqual(config.scaling,false,label);
        casts++;
      }
    }
  }
}
assert.ok(secondary>=40&&casts>=30);
assert.equal(combat().status().errors,0);
console.log("Slot configuration:",covered.size,"spells,",casts,"casts,",secondary,"secondary activities");
// Ordinary generated save-only actions have no CAT automation or activity map.
const custom={name:"Test",type:"spell",flags:{},system:{identifier:"test",level:2,activities:{}}};
const patch=spellPatch(custom,{level:2,time:["action",1],save:"dex"});
const check=patch["system.activities.KhzSpellSave0001"];
custom.system.activities[check._id]=check;
const saveOnly=new Item(custom,{parent:caster}).system.activities.get(check._id);
await saveOnly.use({scaling:0});
assert.deepEqual(log,["save"]);
log.length=0;
// Flame Blade must keep the original attack's scaling even after the slot
// has been spent, including when damage is rolled later from the chat card.
const blade=new Item(json("../packData/khuzoe-spells-2014/Flame_Blade_69507233ae5b67c9.json"),{parent:caster});
const strike=[...blade.system.activities.values()].find(a=>a.type==="attack");
caster.effects.set("blade",{origin:blade.uuid,flags:{"khuzoe-automations":{expandedSpell:{identifier:"flame-blade",castLevel:4}}}});
caster.system.spells={spell4:{level:4,value:0},spell5:{level:5,value:1}};
let setup;
await wrappers.get("CONFIG.DND5E.activityTypes.attack.documentClass.prototype.use").call(strike,usage=>{setup=strike._prepareUsageConfig(usage);});
assert.equal(setup.spell.slot,"spell4");
assert.equal(strike._requiresConfigurationDialog(setup),false);
await strike._prepareUsageScaling(setup,{},blade);
assert.equal(blade.flags.dnd5e.scaling,2);
// A distinct unlinked cast with no cost can still have a real level choice.
delete blade.flags.cat;
await wrappers.get("CONFIG.DND5E.activityTypes.attack.documentClass.prototype.use").call(strike,usage=>{setup=strike._prepareUsageConfig(usage);});
assert.equal(strike._requiresConfigurationDialog(setup),true);
listen("midi-qol.preTargetingV2", ({workflow:w,usage,dialog})=>prepareSpecialUse({workflow:w,activity:w.activity,config:usage,dialog}));
listen("midi-qol.premades.postRollFinished", w=>finishSpecialSpell({workflow:w}));
for(const [chosen,level] of [["spell2",2],["spell4",4],["pact",4]]) {
  input.slot=chosen;
  caster.concentration.effects.clear();caster.effects.clear();target.effects.clear();
  target.system.attributes.hp.value=40;
  caster.system.spells={spell2:{value:2,level:2},spell4:{value:1,level:4},pact:{value:1,level:4},spell5:{value:1,level:5}};
  const expected=structuredClone(caster.system.spells);
  expected[chosen].value--;
  const raw=structuredClone(source);
  if(chosen==="pact"){
    raw.system.source.rules="2024";
    raw.flags["khuzoe-automations"].editionFallback="2014";
    for (const a of Object.values(raw.system.activities)) delete a.midiProperties;
    delete caster.system.spells.spell4;
    delete expected.spell4;
  }
  const spell=new Item(raw,{parent:caster});
  const use=key=>spell.system.activities.get(spell.flags["khuzoe-automations"].activityIdentifiers[key]).use();
  log.length=rolls.length=0;input.decision="hold";
  await use("heatMetal");
  assert.deepEqual(log,["slot:Heat Metal","concentration","damage","choice","save"]);
  assert.equal(target.effects.size,1);
  input.decision="drop";
  const pulse=await use("heatMetalPulse");
  assert.deepEqual(log.slice(5),["damage","choice"]);
  assert.equal(target.effects.size,0);
  assert.equal(target.system.attributes.hp.value,24);
  assert.deepEqual(caster.system.spells,expected);
  assert.equal(pulse.khuzoeFlow.spellLevel,level,"Keep the cast level even when the last slot of that level was spent");
  assert.deepEqual(rolls,Array(2).fill([level,true,{width:400,left:null,top:null}]));
  assert.equal(combat().status().errors,0);
  assert.equal(combat().status().open,0);
  console.log("Heat Metal",chosen,log.join(" > "),rolls.map(x=>x[0]+"d8").join(", "));
}
// Cancellation must leave the previous concentration and slots untouched.
input.slot=null;
log.length=0;
const before=structuredClone(caster.system.spells);
const previousConcentration=caster.concentration.effects.get("concentration");
const original=new Item(structuredClone(source),{parent:caster});
const first=original.system.activities.get(source.flags["khuzoe-automations"].activityIdentifiers.heatMetal);
assert.equal(await first.use(),undefined);
assert.deepEqual(log,["slot:Heat Metal"]);
assert.equal(caster.concentration.effects.get("concentration"),previousConcentration);
assert.deepEqual(caster.system.spells,before);
// Ordinary internal spells without a special-spell handler use the stored
// level, with no cast dialog, and still allow an interactive damage roll.
for(const [path,level] of [
  ["2014/Armor_of_Agathys_KhzAgathysAuto01",2],
  ["2024/Armor_of_Agathys_KhzAgathys24Au01",4],
  ["2014/Hail_of_Thorns_d89dead8ecf258c0",4],
  ["2014/Lightning_Arrow_dfb338512741a83b",5],
  ["2014/Wall_of_Fire_KhzWallFire14001",5],
  ["2014/Wall_of_Fire_KhzWallFire14001",6]
]){
  const spell=new Item(json("../packData/khuzoe-spells-"+path+".json"),{parent:caster});
  const rider=[...spell.system.activities.values()].find(a=>a.flags?.cat?.hidden);
  log.length=0;
  const result=await runSyntheticActivity(rider,[target.token],{atLevel:level});
  assert.deepEqual(result.errors,[]);
  assert.deepEqual(log,rider.save?["save","damage"]:["damage"],path);
  assert.equal(result.item.flags.dnd5e.scaling,level-spell.system.level,path);
  assert.equal(result.spellLevel,level,path);
  assert.deepEqual(caster.system.spells,before);
  console.log(path,log.join(" > "),"level",level);
}
// Multi-projectile spell: one slot choice for the cast, one distribution,
// one damage roll for each projectile, and no recursion into a new spell.
listen("midi-qol.premades.postRollFinished", w=>finishExpandedSpell({workflow:w}));
cat.utils.dialogUtils.selectTargetDialog=async (name,prompt,targets,options)=>{
  log.push("allocate:"+options.maxAmount);
  return {result:[{document:target.token,value:options.maxAmount}]};
};
input.slot="spell2";
target.system.attributes.hp.value=40;
const missile=new Item(json("../packData/khuzoe-spells-2014/Magic_Missile_362988d51417efdf.json"),{parent:caster});
log.length=0;
const result=await [...missile.system.activities.values()].find(a=>a.consumption.spellSlot).use();
assert.deepEqual(log,["slot:Magic Missile","allocate:4","damage","damage","damage","damage"]);
assert.deepEqual(result.khuzoeFlow.errors,[]);
assert.equal(target.system.attributes.hp.value,8);
before.spell2.value--;
assert.deepEqual(caster.system.spells,before);
console.log("Magic Missile",log.join(" > "));
assert.equal(combat().status().errors,0);
