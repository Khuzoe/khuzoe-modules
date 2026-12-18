// Exercise the native Khuzoe use wrapper and the installed system's actual
// dialog/consumption decisions with in-memory actors and deterministic rolls.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {installCombat} from "../scripts/runtime/combat-flow.mjs";
import {workflowUtils} from "../scripts/runtime/midi.mjs";
import {actorUtils, syntheticItem} from "../scripts/runtime/documents.mjs";

const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const map = json("../../../systems/dnd5e/dnd5e-compiled.mjs.map");
const mixin = map.sourcesContent[map.sources.indexOf("module/documents/activity/mixin.mjs")];
function method(name) {
  const start = mixin.search(new RegExp("^    (async )?" + name + "\\(", "m"));
  assert.ok(start >= 0, name);
  return Function("return ({" + mixin.slice(start, mixin.indexOf("\n    }", start)+6) + "})")()[name];
}
const native = Object.fromEntries(["use", "_prepareUsageConfig", "_prepareUsageScaling",
  "_requiresConfigurationDialog", "_prepareUsageUpdates", "rollDamage"].map(name => [name, method(name)]));
const wrappers = new Map(), events = {}, docs = new Map(), log = [], rolls = [];
let serial = 0;
const input = {};
const id = () => String(++serial);
function setProperty(obj, path, value) {
  const parts = path.split("."), last = parts.pop();
  for (const k of parts) obj = obj[k] ??= {};
  obj[last] = value;
}
function mergeObject(base, patch) {
  for (const [k,v] of Object.entries(patch)) {
    if (k.includes(".")) setProperty(base,k,v);
    else if (v?.constructor===Object && base[k]?.constructor===Object) mergeObject(base[k],v);
    else base[k]=v;
  }
  return base;
}
globalThis.foundry = {utils: {randomID:id, deepClone:structuredClone, setProperty, mergeObject, escapeHTML:String,
  getType:v=>v?.constructor?.name,isEmpty:v=>!Object.keys(v).length}};
globalThis.Hooks = {
  events, on(k,fn){ (events[k]??=[]).push({fn}); }, once(k,fn){ this.on(k,fn); },
  call(k,...args){ return (events[k]??[]).every(({fn})=>fn(...args)!==false); }, callAll(k,...args){ for(const {fn} of events[k]??[])fn(...args); }
};
globalThis.libWrapper = {register(scope,path,fn){ wrappers.set(path,fn); }};
globalThis.window = {innerWidth:2560};
globalThis.game = {system:{id:"dnd5e"}, user:{id:"player",targets:new Set()}, users:new Map(), modules:new Map(),
  i18n:{lang:"it"}, messages:new Map(), settings:{register(){}, get(){ return false; }}};
globalThis.ChatMessage = {getSpeaker:()=>({}),create:async()=>({})};
globalThis.ui = {notifications:{warn:console.warn, error:console.error, info(){}}};
globalThis.fromUuidSync = uuid => docs.get(uuid);
globalThis.fromUuid = async uuid => docs.get(uuid);
const scene = {id:"test"};
globalThis.canvas = {scene};
function actor(name) {
  const a = {name, uuid:"Actor."+name, id:name, isOwner:true, effects:new Map(), items:new Map(),statuses:new Set(),
    system:{attributes:{hp:{value:40,max:40,temp:0,tempmax:0},concentration:{limit:1},spell:{dc:16}}},
    concentration:{effects:Object.assign(new Map(),{find(fn){return [...this.values()].find(fn);},first(){return this.values().next().value;}})},
    calculateDamage(parts){return Object.assign(parts,{amount:8,temp:0,tempMax:0});},
    async update(patch){mergeObject(this,patch);return this;},
    async rollSavingThrow(){log.push("save");return [{total:18}];},
    async beginConcentrating(){log.push("concentration");const e={id:id(),uuid:"concentration",flags:{dnd5e:{}},statuses:new Set(["concentrating"])};
      docs.set(e.uuid,e);this.concentration.effects.set(e.uuid,e);return e;}};
  a.token = {actor:a,uuid:"Token."+name,id:name,parent:scene,name};
  docs.set(a.uuid,a);docs.set(a.token.uuid,a.token);
  return a;
}
const caster = actor("caster"), target = actor("target");
game.user.targets.add(target.token);
const effects = {
  getConcentrationEffect:a=>a.concentration.effects.values().next().value,
  async createEffects(a, data){return data.map(d=>{
    const uuid="Effect."+id();
    const e={...d,uuid,id:uuid,parent:a,isOwner:true,update:async patch=>mergeObject(e,patch)};
    docs.set(uuid,e);a.effects.set(uuid,e);return e;
  });}
};
globalThis.cat = {utils:{actorUtils,itemUtils:{syntheticItem},workflowUtils,effectUtils:effects,
  documentUtils:{makeDependent:async()=>{},update:(d,p)=>d.update(p),deleteDocument:async d=>{docs.delete(d.uuid);d.parent.effects.delete(d.id);}},
  dialogUtils:{buttonDialog:async()=>{log.push("choice");return input.decision;}}}};
const chooseSlot = {create(a,c){log.push("slot:"+a.name);if(!input.slot)throw Error("cancel");c.spell.slot=input.slot;}};
class Item {
  constructor(raw,{parent}) {
    this.raw=raw;this.actor=parent;this.id=raw._id;this.uuid=parent.uuid+".Item."+this.id;
    this.flags=raw.flags;this.name=raw.name;this.isOwner=this.isEmbedded=true;this.type=raw.type;
    this.system={...raw.system,method:"spell",activities:new Map()};
    for (const [key,data] of Object.entries(raw.system.activities)) {
      const wrapper=method=>wrappers.get("CONFIG.DND5E.activityTypes."+data.type+".documentClass.prototype."+method);
      this.system.activities.set(key,{...native,...structuredClone(data),actor:parent,id:key,item:this,
        metadata:{usage:{dialog:chooseSlot}},isSpell:this.type==="spell",requiresSpellSlot:this.type==="spell",canScale:true,canUse:true,
        requiresConcentration:data.duration?.concentration,getLinkedActivity(){},toObject:()=>structuredClone(data),
        applicableEffects:(raw.effects??[]).filter(e=>data.effects?.some(l=>l._id===e._id))
          .map(e=>({...e,id:e._id,toObject:()=>structuredClone(e)})),
        async consume(config){const update=await this._prepareUsageUpdates(config);assert.ok(update);
          mergeObject(parent,update.actor);return update;},
        _finalizeMessageConfig(){},async _createUsageMessage(){},async _finalizeUsage(){},getDamageConfig(){return {};},
        createConsumedFlag(){},_triggerSubsequentActions(){},
        use(...args){return wrapper("use").call(this,native.use.bind(this),...args);},
        rollAttack(...args){return wrapper("rollAttack").call(this,async()=>{
          log.push("attack");return [{total:input.attackTotal??16,options:{},dice:[{faces:20,total:11}]}];
        },...args);},
        rollDamage(...args){return wrapper("rollDamage").call(this,native.rollDamage.bind(this),...args);}
      });
    }
  }
  getFlag(ns,key){return this.flags?.[ns]?.[key];}
  updateSource(patch){mergeObject(this,patch);}
  clone(){return new Item(this.toObject(),{parent:this.actor});}
  toObject(){return structuredClone(this.raw);}
  prepareData(){}
  prepareFinalAttributes(){}
}
class Activity {use(){} rollDamage(){} rollAttack(){}}
globalThis.CONFIG = {Item:{documentClass:Item},DND5E:{abilities:{con:{},dex:{}},activityActivationTypes:{},spellcasting:{spell:{getSpellSlotKey:l=>"spell"+l}},
  activityTypes:Object.fromEntries(["utility","damage","save","attack","heal"].map(type=>[type,{documentClass:Activity}]))},
  Dice:{DamageRoll:{build(config,dialog){
    log.push("damage");rolls.push([config.subject.damage.parts[0].number,dialog.configure,dialog.options.position]);
    return [{total:8,options:{}}];
  }}}};
installCombat();
Hooks.call("setup");

export {actor, caster, target, effects, scene, docs, json, Item, wrappers, input, log, rolls, map as systemMap};
