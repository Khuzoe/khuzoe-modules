// Run from the module with Node. Optional argument: the wiki's
// assets/js/shared/khuzoe-blocks/local-examples.mjs to replay the actual demo.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {installWikiPrograms} from "../scripts/runtime/wiki-program.mjs";
import {signal,activateCombat} from "../scripts/runtime/combat-provider.mjs";
import {scope,useRuntime} from "../scripts/runtime/provider.mjs";
import {documentUtils,actorUtils,effectUtils} from "../scripts/runtime/documents.mjs";
import {tokenUtils} from "../scripts/runtime/scene.mjs";
import {SDK,bindingCapabilities,sequenceAttack,validateBinding} from "../scripts/blocks/binding.mjs";
import {rules} from "../scripts/blocks/standard.mjs";

const hooks={},user={id:"gm",isGM:true,active:true},player={id:"p",active:true};
const users=new Map([[user.id,user],[player.id,player]]);
users.activeGM=user;
const encounter={id:"test",isActive:true,started:true,round:1,turn:0,current:{combatantId:"one"},combatants:new Map()};
globalThis.game={combat:encounter,user,users,modules:new Map()};
globalThis.Hooks={events:hooks,on:(key,fn)=>(hooks[key]??=[]).push({fn})};
globalThis.CONFIG={statusEffects:[{id:"prone"},{id:"stunned"}]};
globalThis.foundry={utils:{escapeHTML:String,deepClone:structuredClone}};
globalThis.ChatMessage={getSpeaker:()=>({})};
const rolls=[],hp=[],saves=[],choices=[],detailedSaves=[],attacks=[];
let nextSave=1,seq=0;
globalThis.Roll=class {
  constructor(formula){this.formula=formula;}
  async evaluate(){
    const m=/^(\d+)d(\d+)([+-]\d+)?$/.exec(this.formula);
    assert.ok(m,this.formula);
    this.total=Number(m[1])*4+Number(m[3]??0);
    rolls.push(this.formula);
    return this;
  }
  async toMessage(){}
};
const scene={id:"s",grid:{size:100,distance:5,measurePath:([a,b])=>({distance:Math.abs(a.x-b.x)/20})}};
function token(id,x){
  const actor={id,uuid:"Actor."+id,items:new Map(),effects:new Map(),isOwner:true,type:"npc",concentration:{effects:[]},
    system:{attributes:{spell:{dc:16,mod:3},concentration:{limit:1}}},statuses:new Set(),
    testUserPermission:()=>true,toggleStatusEffect(status){this.statuses.add(status);},
    createEmbeddedDocuments(type,datas){
      assert.equal(type,"ActiveEffect");
      return datas.map(data=>{
        const key=String(++seq),effect={...data,id:key,uuid:actor.uuid+".ActiveEffect."+key,parent:actor,
          setFlag(mod,name,value){(this.flags[mod]??={})[name]=value;},async delete(){actor.effects.delete(key);}};
        actor.effects.set(key,effect);
        return effect;
      });
    },
    async beginConcentrating(activity){
      assert.equal(activity.duration.concentration,true);
      assert.equal(activity.item.isEmbedded,true);
      const effect={id:String(++seq),origin:activity.item.uuid,uuid:"focus."+seq};
      this.concentration.effects.push(effect);
      return effect;
    },
    async endConcentration(effect){this.concentration.effects=this.concentration.effects.filter(e=>e!==effect&&e.id!==effect);}
  };
  return actor.token={id,x,y:0,parent:scene,uuid:"Scene.s.Token."+id,actor};
}
const source=token("self",0),a=token("a",200),b=token("b",400);
const actor=source.actor;
encounter.combatants.set("one",{token:source});
const dialogUtils={buttonDialog:async(_title,_text,buttons)=>buttons[choices.shift()]?.[1],numberDialog:async()=>choices.shift()};
const spells=[];
const workflowUtils={async syntheticActivityDataRoll(data,item,targets,options){
  spells.push({data,item,targets,options});
  return nextSave===null?null:{aborted:false};
}};
useRuntime({utils:{actorUtils,documentUtils,effectUtils,tokenUtils,dialogUtils,workflowUtils}});
activateCombat({
  async completeActivityUse(activity,usage,dialog){
    assert.equal(usage.consume,false);
    assert.equal(dialog.configure,false);
    assert.equal(usage.midiOptions.workflowOptions.khuzoeSequence,true);
    assert.equal(usage.midiOptions.workflowOptions.khuzoeInternalActivity,undefined);
    attacks.push([activity.id,[...usage.midiOptions.targetsToUse][0].id]);
    return {done:true,aborted:false,attackRoll:{},hitTargets:new Set()};
  },
  socket:()=>({async executeAsUser(op,id,{saveDetails:details}){
    detailedSaves.push(details);
    assert.equal(id,player.id);
    assert.equal(op,"rollAbilityV2");
    saves.push([details.actorUuid,details.rollAbilities[0],details.rollDC]);
    return nextSave===null?null:[{total:nextSave}];
  }}),
  async applyTokenDamage([part],value,targets){
    const [target]=targets;
    hp.push([target.id,part.type,value]);
    return [{actorUuid:target.actor.uuid,applied:true}];
  }
});
const options={isManaged:item=>!!item.managed};
installWikiPrograms(options);installWikiPrograms(options);
assert.equal(hooks[scope+".roll.RollComplete"].length,1);
assert.equal(hooks.combatTurnChange.length,1);

const ref=$ref=>({$ref}),step=(op,args,as)=>({op,args,...(as?{as}:{})});
function make(steps,type="utility",on="activity.use",children=[]){
  const id="item"+(++seq);
  const own=Array.isArray(steps)?{id:"test",on,steps}:steps;
  const program={version:1,sdk:SDK,entry:own.id,activity:type?"go":"",manifest:{version:1,rules:[own,...children]}};
  const item={id,actor,uuid:actor.uuid+".Item."+id,flags:{[scope]:{program}},name:"Prova",type:"feat",system:{activities:new Map()}};
  item.isEmbedded=true;
  if(type)item.system.activities.set("go",{id:"go",_id:"go",item,type,duration:{concentration:false},
    clone(update){return {...this,...update,prepareData(){},prepareFinalData(){}};}});
  actor.items.set(id,item);
  return item;
}
const invoke=async(item,overrides={},fail=false)=>{
  const activity=item.system.activities.get("go");
  const w={actor,token:source,item,activity,userId:"gm",targets:new Set([a]),hitTargets:new Set([a]),
    attackRoll:activity.type==="attack"?{}:undefined,id:"use"+(++seq),errors:[],...overrides};
  await signal("RollComplete",w);
  if(fail)assert.ok(w.errors.length);else assert.deepEqual(w.errors,[]);
  return w;
};
const demo=process.argv[2]?(await import(pathToFileURL(process.argv[2]))).localExamples[0].manifest.rules[0]:{
  id:"demo",on:"activity.use",steps:[
    step("range.check",{feet:10},"near"),step("guard",{test:ref("near")}),
    step("attack.roll",{mode:"melee",spell:false},"attack"),
    step("counter.streak",{family:"pugno",threshold:2,hit:ref("attack.hit")},"next"),
    step("guard",{test:ref("attack.hit")}),
    step("dice.roll",{count:{$calc:"if",args:[ref("attack.critical"),4,2]},sides:8},"n"),
    step("damage.apply",{amount:ref("n"),type:"bludgeoning"}),
    {...step("save.roll",{ability:"str",dc:21},"saved"),when:ref("attack.critical")},
    {...step("condition.apply",{status:"prone"}),when:{$calc:"eq",args:[ref("saved.success"),false]}},
    {...step("effect.apply",{seconds:60,changes:[["attacks","1d4"],["allSaves","1d4"]],concentration:true,recipients:{selection:"self",distinct:true}}),when:ref("next")}
  ]};
const fist=make(demo,"attack");
await invoke(fist,{targets:new Set([b]),hitTargets:new Set([b])});
await invoke(fist,{aborted:true});
await invoke(fist,{userId:"p"});
await invoke(fist,{workflowOptions:{khuzoeInternalActivity:true}});
await invoke(fist,{activity:{id:"other"}});
assert.equal(rolls.length,0);
const first=await invoke(fist);
await signal("RollComplete",first);
await invoke(fist,{id:first.id});
assert.deepEqual(rolls,["2d8"]);
await invoke(fist,{hitTargets:new Set()});
await invoke(fist);
assert.equal(actor.effects.size,0);
encounter.round++;
await invoke(fist);
assert.equal(actor.effects.size,0);
await invoke(fist,{isCritical:true});
assert.deepEqual(rolls,["2d8","2d8","2d8","4d8"]);
assert.deepEqual(hp.at(-1),["a","bludgeoning",16]);
assert.deepEqual(saves,[["Actor.a","str",21]]);
assert.ok(a.actor.statuses.has("prone"));
assert.equal(actor.effects.size,1);
assert.equal(fist.system.activities.get("go").duration.concentration,false);
const [effect]=actor.effects.values();
assert.equal(effect.system.changes.length,5);
assert.equal(effect.duration.value,60);
assert.equal(effect.flags.dnd5e.dependentOn,actor.concentration.effects[0].uuid);
assert.equal(a.actor.effects.size,0);
const other=make([step("effect.apply",{seconds:6,changes:[["ac",1]],concentration:true,recipients:{selection:"self"}})]);
const existing=actor.concentration.effects[0];
await invoke(other); // dismiss the prompt, do not end concentration
assert.deepEqual(actor.concentration.effects,[existing]);
assert.equal(actor.effects.size,1);
choices.push(0);
await invoke(other);
assert.equal(actor.concentration.effects.length,1);
assert.equal(actor.concentration.effects[0].origin,other.uuid);
assert.equal([...actor.effects.values()].at(-1).flags.dnd5e.dependentOn,actor.concentration.effects[0].uuid);

const before=hp.length;
const spell=id=>{
  const item=make(rules.find(r=>r.id==="standard.spell.2024."+id));
  item.type="spell";return item;
};
const many={targets:new Set([a,b]),castData:{castLevel:4,saveDC:17}};
nextSave=18;
await invoke(spell("fireball"),many);
assert.equal(hp.length,before);
assert.equal(spells.length,1);
const [area]=spells;
assert.equal(area.data.type,"save");
assert.deepEqual(area.data.save,{ability:["dex"],dc:{calculation:"",formula:"17"}});
assert.equal(area.data.damage.parts[0].custom.formula,"9d6");
assert.equal(area.data.damage.onSave,"half");
assert.deepEqual(area.targets.map(t=>t.id),["a","b"]);
assert.equal(area.options.spellSlot,false);
assert.equal(area.options.consumeResources,false);
assert.equal(area.options.dialog.configure,false);
assert.equal(area.options.options.workflowOptions.khuzoeInternalActivity,true);
await invoke(spell("cure-wounds"),{castData:{castLevel:1}});
assert.equal(rolls.at(-1),"2d8+3");
assert.deepEqual(hp.at(-1),["a","healing",11]);
const burst=make([step("target.each",{program:"target",input:{n:7}})],"utility","activity.use",
  [{id:"target",on:"effect.resolve",steps:[step("hp.temporary",{amount:ref("input.n")})]}]);
await invoke(burst,many);
assert.deepEqual(hp.slice(-2),[["a","temphp",7],["b","temphp",7]]);
const heal=make([step("choice.confirm",{},"accepted"),step("guard",{test:ref("accepted")}),
  step("choice.pick",{options:["healing","temphp"]},"selected"),step("number.request",{minimum:0,maximum:5,suggested:2},"amount"),
  step("hp.give",{self:true,type:ref("selected"),amount:ref("amount")})]);
choices.push(0,0,4);
await invoke(heal);
assert.deepEqual(hp.at(-1),["self","healing",4]);
const reactive=make([step("hp.give",{self:true,type:"temphp",amount:ref("input.damage")})],"attack","damage.applied");
await invoke(reactive,{damageList:[{applied:true,actorUuid:a.actor.uuid,hpDamage:5,tempDamage:3}]});
assert.deepEqual(hp.at(-1),["self","temphp",8]);
make([step("hp.heal",{amount:10,fast:ref("input.online")})],null,"turn.start");
make([step("hp.give",{amount:3,type:"temphp"})],null,"turn.end");
const prior={combatantId:"one",round:1,turn:0},now={combatantId:"one",round:2,turn:0};
for(let i=0;i<2;i++)await hooks.combatTurnChange[0].fn(encounter,prior,now);
assert.deepEqual(hp.slice(-2),[["self","temphp",3],["self","healing",10]]);
const count=hp.length;
await invoke(heal);
await invoke(reactive,{damageList:[{applied:false,actorUuid:a.actor.uuid,hpDamage:5,tempDamage:3}]});
assert.equal(hp.length,count);
const warnings=[],warn=console.warn;
try{
  console.warn=(...args)=>warnings.push(args);
  fist.managed=true;
  await invoke(fist,{},true);
  const unsafe=make([step("set",{value:"1d6+@mod"},"bad"),step("dice.roll",{formula:ref("bad")},"v"),step("hp.temporary",{amount:ref("v")})]);
  await invoke(unsafe,{},true);
  const edit=make([step("effect.apply",{changes:[["attacks","@abilities.str.mod"]],seconds:6})]);
  await invoke(edit,{},true);
  const auto=make([step("damage.apply",{amount:9,type:"cold"})],"attack","attack.hit");
  auto.system.activities.get("go").damage={parts:[{number:1}]};
  await invoke(auto,{},true);
  nextSave=null;
  await invoke(spell("fireball"),many,true);
  assert.ok(warnings.length>=5);
  assert.equal(hp.length,count);
  assert.equal(a.actor.effects.size,0);
}finally{console.warn=warn;}
console.log("Wiki · OK · Pugno, colpi e turni, TS, concentrazione, area, PF, scelte, duplicati e limiti.");

// Only data crosses the boundary. All examples below enter through the same
// listener as a completed roll, using actor-owned documents and local dialogs.
const valid=item=>validateBinding(item.flags[scope].program,item.system.activities,{item});
const rejects=(steps,re)=>assert.throws(()=>valid(make(steps)),re);
assert.ok(bindingCapabilities.events.includes("use"));
assert.deepEqual(bindingCapabilities.signatures["effect.apply"].length,31);
assert.ok(Object.isFrozen(bindingCapabilities.signatures["activity.use"]));
const marker=make([step("effect.apply",{label:"Segnalino",seconds:30})],"utility","use");
await invoke(marker);
assert.ok([...a.actor.effects.values()].some(e=>e.name==="Prova · Segnalino"&&e.system.changes.length===0));
await invoke(make([step("effect.add",{changes:[["ac",1]],seconds:30,expiry:["turnEnd"]})]));
assert.equal([...a.actor.effects.values()].at(-1).duration.expiry,"turnEnd");
rejects([step("effect.apply",{seconds:6,changes:[["ac",1]],expiry:["turnEnd","turnStart"]})],/scadenza/);
rejects([step("effect.apply",{seconds:6,changes:[["ac",1]],concentration:true,statuses:["prone"]})],/Variante/);
nextSave=18;
await invoke(make([step("save.setDC",{dc:17}),step("save.check",{ability:"wis",magic:true},"ok"),
  step("guard",{test:ref("ok")}),step("save.roll",{ability:"con",magic:false,disadvantage:true,dc:20},"res")]));
assert.deepEqual(saves.slice(-2),[["Actor.a","wis",17],["Actor.a","con",20]]);
assert.equal(detailedSaves.at(-1).disadvantage,true);
assert.equal(detailedSaves.at(-1).isMagicSave,false);
const doubleSave=make([step("save.check",{ability:"str",dc:15})],"save");
assert.throws(()=>valid(doubleSave),/tiro salvezza/);
const resourceSteps=[
  {...step("resource.pay",{amount:1,pool:"self"},"paid"),rollback:"resource.refund"},
  step("guard",{test:ref("paid")}),step("choice.confirm",{},"yes"),step("guard",{test:ref("yes")}),
  {...step("flow.commit",{},"committed"),commit:true},step("guard",{test:ref("committed")}),
  step("hp.give",{type:"temphp",amount:2,self:true})
];
let updates=0;
const stock=make(resourceSteps);
stock.system.uses={max:1,spent:0};
stock.update=async data=>{updates++;stock.system.uses.spent=data["system.uses.spent"];};
choices.push(1,0);
await invoke(stock);
assert.equal(stock.system.uses.spent,0);
assert.equal(updates,0);
await invoke(stock);
assert.equal(stock.system.uses.spent,1);
assert.equal(updates,1);
assert.deepEqual(hp.at(-1),["self","temphp",2]);
stock.system.activities.get("go").consumption={targets:[{type:"itemUses"}]};
assert.throws(()=>valid(stock),/costo nativo/);
stock.system.activities.get("go").consumption={targets:[]};
rejects([step("resource.spend",{amount:1}),step("resource.spend",{amount:1})],/Una sola spesa/);
rejects([step("resource.refund",{pool:"self",amount:1})],/rimborsata/);
rejects([step("resource.pay",{pool:"Actor.someoneElse",amount:1})],/questa capacità/);
rejects([step("resource.spend",{amount:0})],/Consumo/);
assert.ok(sequenceAttack({type:"feat"},{type:"attack"}));
assert.ok(sequenceAttack({type:"weapon"},{type:"attack",consumption:{targets:[],spellSlot:true}}));
assert.ok(!sequenceAttack({type:"feat",system:{uses:{max:"@prof"}}},{type:"attack"}));
assert.ok(!sequenceAttack({type:"feat"},{type:"attack",isRider:true}));
assert.ok(!sequenceAttack({type:"feat"},{type:"attack",activation:{type:"legendary"}}));
assert.ok(!sequenceAttack({type:"feat"},{type:"attack",consumption:{targets:[{}]}}));
assert.ok(!sequenceAttack({type:"spell"},{type:"attack"}));
assert.ok(!sequenceAttack({type:"weapon"},{type:"attack",midiProperties:{automationOnly:true}}));
globalThis.canvas={scene};
scene.tokens=new Map([source,a,b].map(t=>[t.id,t]));
game.user.targets=new Set([a]);
Hooks.off=()=>{};
let selected=b;
foundry.applications={api:{DialogV2:{wait:async({buttons})=>{
  if(!selected)return null;
  game.user.targets=new Set([selected]);
  return buttons[0].callback();
}}}};
const attackItem={actor,id:"bite",type:"feat",system:{activities:new Map()},isOwner:true};
const bite={id:"attack",type:"attack",item:attackItem,activation:{type:"action"}};
const claw={id:"claw",type:"attack",item:attackItem,activation:{type:"action"}};
attackItem.system.activities.set("attack",bite).set("claw",claw);
actor.items.set(attackItem.id,attackItem);
const select=id=>step("activity.select",{id});
const noCost={resources:false,spellSlot:false,action:false};
const pickTarget=step("target.choose",{multiple:false,allowEmpty:false,prompt:"Un bersaglio"},"chosen");
const sequence=make([select("bite:attack"),step("activity.use",{consume:noCost}),
  select("bite:claw"),pickTarget,step("guard",{test:ref("chosen")}),
  step("activity.use",{consume:false,targets:ref("chosen")})]);
const round=await invoke(sequence);
await signal("RollComplete",round);
assert.deepEqual(attacks,[["attack","a"],["claw","b"]]);
selected=null;
await invoke(sequence);
assert.deepEqual(attacks,[["attack","a"],["claw","b"],["attack","a"]]);
rejects([select("bite:attack"),step("activity.use",{consume:false})],/privo di costi/);
rejects([select("bite:attack"),step("activity.use",{consume:noCost}),step("damage.apply",{type:"fire",amount:2})],/senza danni/);
rejects([select("Actor.other.Item.arbitrary"),step("activity.use",{consume:noCost})],/attacco/);
rejects([step("token.push",{feet:999})],/troppo lungo/);
const attempt=console.warn;
try{
  console.warn=()=>{};
  const baseline=hp.length;
  await invoke(stock,{},true);
  assert.equal(updates,1);
  assert.equal(hp.length,baseline);
  bite.consumption={targets:[{type:"itemUses"}]};
  await invoke(sequence,{},true);
  bite.consumption={};
  await invoke(sequence,{workflowOptions:{khuzoeSequence:true}},true);
  assert.equal(attacks.length,3);
  let displaced=false;
  a.move=async()=>{displaced=true;};
  game.user.isGM=false;
  a.isOwner=false;
  await invoke(make([step("token.push",{feet:5})]),{},true);
  assert.equal(displaced,false);
  game.user.isGM=true;
}finally{console.warn=attempt;}
scene.dimensions={sceneWidth:1200,sceneHeight:800};
for(const t of scene.tokens.values())Object.assign(t,{width:1,height:1});
let reached=null;
a.move=async(p,o)=>{assert.equal(o.khuzoeForced,true);reached=p;return a;};
a.object={checkCollision:()=>true};
const push=make([step("movement.force",{feet:5,direction:"away"})]);
await invoke(push);
assert.equal(reached,null);
a.object.checkCollision=()=>false;
await invoke(push);
assert.deepEqual(reached,{x:300,y:0,action:"displace"});
Object.assign(actor.system.attributes,{hp:{value:12,max:20,temp:4}});
choices.push(0,1);
await invoke(make([
  step("choice.index",{label:"Seleziona",labels:["A","B","C"],indices:[2,1]},"index"),
  step("choice.key",{label:"Tipo",options:{healing:"Cura",temphp:"Temporanei"}},"type"),
  step("hp.current",{},"current"),
  step("hp.apply",{amount:{$calc:"add",args:[ref("input.missingHp"),ref("index")]},type:ref("type")})
]));
assert.deepEqual(hp.at(-1),["a","temphp",10]);
console.log("Wiki · OK · Sequenze, bersagli sulla mappa, annullamento, scadenze, scelte, TS, risorse e permessi.");
