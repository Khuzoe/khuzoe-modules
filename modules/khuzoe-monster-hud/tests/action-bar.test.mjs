import assert from "node:assert/strict";
import test from "node:test";
import {actionList,consumeOne,inspectItem,inventoryItems,modifier,runStandard,simpleStack} from "../scripts/bar-model.js";
import {actionPanel, barFooter, legendaryControls, sheetButton, standardPanel, inventoryPanel} from "../scripts/bar-view.js";

function fixture() {
  const items = [];
  items.get = id => items.find(entry => entry.id === id);
  const actor = {type:"character",isOwner:true,items,effects:[],system:{
    abilities:{str:{mod:2,save:{value:5}}},skills:{prc:{total:4}},
    favorites:[],spells:{spell2:{value:0,max:2,level:2},spell3:{value:1,max:1,level:3}}
  }};
  function add(id,type="feat",extra={}) {
    const activity = {id:id+"Act",name:id,canUse:true,activation:{type:"action"},requiresSpellSlot:type==="spell"};
    const item = {id,name:id,actor,type,system:{identifier:id,quantity:1,level:2,activities:new Map([[activity.id,activity]]), ...extra}};
    items.push(item);
    return item;
  }
  return {actor,add};
}

const config = {quick:[],groups:[],autoQuick:true};

test("inventory pins precede suggestions, preserve manual shortcuts and skip depleted stacks",async t=>{
  const {actor,add}=fixture();
  const previous=game.khuzoeInventory;
  t.after(()=>{game.khuzoeInventory=previous;});
  const potion=add("Oil","consumable",{quantity:3,activities:new Map()});
  add("Tool","tool");
  add("Item","equipment");
  add("Spell","spell");
  const saved={...config,quick:[{itemId:"Item"}]};
  game.khuzoeInventory={getPins:a=>a===actor?["Oil","Tool","Item","Spell","missing"]:[]};
  const view=await actionList(actor,saved);
  assert.deepEqual(view.quick.map(o=>o.item.id),["Oil","Tool","Item"]);
  assert.ok(simpleStack(view.quick[0]));
  assert.deepEqual(view.more,[]);
  assert.deepEqual(saved.quick,[{itemId:"Item"}]);
  potion.system.quantity=0;
  assert.deepEqual((await actionList(actor,saved)).quick.map(o=>o.item.id),["Tool","Item"]);
  delete game.khuzoeInventory;
  assert.deepEqual((await actionList(actor,saved)).quick.map(o=>o.item.id),["Item"]);
});

test("the optional Khuzoe sheet shortcut leaves the portrait and number keys alone",t=>{
  const prior=foundry.utils, api=game.khuzoeCharacterSheet;
  t.after(()=>{foundry.utils=prior;game.khuzoeCharacterSheet=api;});
  foundry.utils={...prior,escapeHTML:s=>s};
  const {actor}=fixture();
  delete game.khuzoeCharacterSheet;
  assert.equal(sheetButton(actor),"");
  game.khuzoeCharacterSheet={canOpen:subject=>subject===actor};
  assert.equal(sheetButton({type:"vehicle"}),"");
  const button=sheetButton(actor);
  assert.match(button,/data-action="khuzoeSheet"/);
  assert.match(button,/aria-label="KCS.OpenSheet"/);
  assert.match(button,/data-tooltip-text="KCS.OpenSheet"/);
  assert.doesNotMatch(button,/data-shortcut|data-action="sheet"/);
});

test("tab and token names remain accessible without repeated hover labels",t=>{
  const prior=foundry.utils;
  t.after(()=>{foundry.utils=prior;});
  foundry.utils={...prior,escapeHTML:s=>s};
  const footer=barFooter({token:{name:"NPC"},portrait:"",view:"macros",hasMore:true,reveal:true});
  const names=footer.match(/<button[^>]+data-action="(?:view|sheet)"[^>]*>/g);
  assert.equal(names.length,5);
  for(const button of names) {
    assert.match(button,/aria-label="[^"]+"/);
    assert.doesNotMatch(button,/data-tooltip|title=/);
  }
  assert.match(footer,/data-action="more" data-tooltip-text=/);
  assert.match(footer,/data-action="config"\s+data-tooltip="KHMH\.HUD\.Configure"[^>]*><i class="fa-solid fa-gear"/);
  assert.match(footer,/data-view="macros"[^>]+aria-pressed="true"/);
});

test("imported passive traits stay off the dock, overflow, and shortcut editor even when saved",async()=>{
  const {actor,add}=fixture();
  const ids=["Age","Speed","Darkvision","Dwarven Combat Training","Tratto di prova"];
  for (const id of ids) {
    const item=add(id);
    Object.assign(item.system.activities.get(id+"Act"),{
      type:"utility",activation:{type:"",override:false},roll:{formula:""},effects:[],consumption:{targets:[]}
    });
  }
  const spell=add("spell","spell");
  spell.name="Darkvision";
  add("real");
  actor.system.favorites=[{type:"item",id:".Item.Speed"}];
  const saved={...config,quick:[{itemId:"Age"}]};
  actor.getFlag=()=>saved;
  const data=await actionList(actor,saved);
  assert.deepEqual(data.quick.map(x=>x.item.id),["real"]);
  assert.deepEqual(data.more,[]);
  assert.equal(data.spells[0].spells[0].item,spell);
  const {MonsterHudConfig}=await import("../scripts/config-app.js");
  const editor=new MonsterHudConfig({actor});
  assert.deepEqual(editor.actionOptions.map(x=>x.item.id),["real","spell"]);
});

test("a passive NPC rider does not become an action and a genuine action survives a blank utility",async()=>{
  const {actor,add}=fixture();
  actor.type="npc";
  const regen=add("regeneration");
  Object.assign(regen.system.activities.get("regenerationAct"),{type:"heal",activation:{type:""}});
  const mixed=add("mixed");
  const active=mixed.system.activities.get("mixedAct");
  const blank={id:"blank",type:"utility",activation:{type:""},canUse:true};
  mixed.system.activities=new Map([[blank.id,blank],[active.id,active]]);
  const data=await actionList(actor,config);
  assert.deepEqual(data.quick.map(x=>x.item.id),["mixed"]);
  assert.equal(data.quick[0].activity,active);
  assert.deepEqual(data.more,[]);
});

test("inherited activations, tool checks and actions granted by an effect stay usable",async()=>{
  const {actor,add}=fixture();
  const item=add("inherited","feat",{activation:{type:"bonus"}});
  const a=item.system.activities.get("inheritedAct");
  Object.assign(a,{activation:{type:"",override:false},type:"utility"});
  const tool=add("tools","tool");
  Object.assign(tool.system.activities.get("toolsAct"),{activation:{type:""},type:"check"});
  const data=await actionList(actor,config);
  assert.deepEqual(data.quick.map(o=>o.item.id),["inherited","tools"]);
  assert.equal(data.quick[0].activationType,"bonus");
  a.activation.override=true;
  const api={actionChoices:async()=>[{activity:a,followUp:true}]};
  assert.equal((await inspectItem(item,api)).granted[0].activity,a);
  assert.deepEqual((await actionList(actor,config)).quick.map(o=>o.item.id),["tools"]);
});

test("the dock keeps individual actions available without a Multiattack panel",async()=>{
  const {actor,add}=fixture();
  add("Multiattack");
  add("Fist");
  add("Claw");
  actor.system.favorites=[{type:"item",id:".Item.Multiattack",sort:1}];
  const groups=[{id:"g",entries:[{ref:{itemId:"Fist"},limit:2}]}];
  const automatic=await actionList(actor,{...config,groups});
  assert.deepEqual(automatic.quick.map(x=>x.label),["Claw","Fist"]);
  assert.deepEqual(automatic.more,[]);
  const pinned=await actionList(actor,{...config,groups,quick:[{itemId:"Claw"}]});
  assert.deepEqual(pinned.quick.map(x=>x.label),["Claw"]);
  assert.deepEqual(pinned.more.map(x=>x.label),["Fist"]);
  const panel=actionPanel({actor,data:pinned,menu:"",renderAction:x=>x.label});
  assert.ok(panel.includes("Claw"));
  assert.doesNotMatch(panel,/Multiattack|khmh-multiattack|khmh-meta/);
});

test("a grouped attack keeps a key even with a full spellbook and an inactive saved shortcut",async()=>{
  const {actor,add}=fixture();
  actor.type="npc";
  add("Regeneration","feat",{activities:new Map()});
  add("Fist","weapon",{equipped:true});
  for(let i=1;i<=13;i++) add("spell"+i,"spell");
  const groups=[{entries:[{ref:{itemId:"Fist"},limit:2}]}];
  const data=await actionList(actor,{...config,quick:[{itemId:"Regeneration"}],groups});
  assert.deepEqual(data.quick.map(x=>x.label),["Fist"]);
  assert.equal(data.spells.flatMap(level=>level.spells).length,13);
  assert.deepEqual(data.more,[]);
});

test("group actions appear once, ignoring passive entries and favorite spells",async()=>{
  const {actor,add}=fixture();
  add("Bite","weapon");
  add("Claw","weapon");
  add("Trait").system.activities.get("TraitAct").activation.type="passive";
  for(let i=1;i<=9;i++) add("spell"+i,"spell");
  const groups=[{entries:["Trait","Bite","Claw"].map(itemId=>({ref:{itemId}}))},{entries:[{ref:{itemId:"Bite"}}]}];
  const auto=await actionList(actor,{...config,groups});
  assert.deepEqual(auto.quick.map(x=>x.label),["Bite","Claw"]);
  assert.deepEqual(auto.more,[]);
  actor.system.favorites=Array.from({length:9},(_,sort)=>({type:"item",id:".Item.spell"+(sort+1),sort}));
  actor.system.favorites.push({type:"item",id:".Item.Claw",sort:10});
  const chosen=await actionList(actor,{...config,groups});
  assert.deepEqual(chosen.quick.map(x=>x.label),["Claw","Bite"]);
  assert.deepEqual(chosen.more,[]);
});

test("the docked shortcut editor keeps existing floating HUD settings through a save",async t=>{
  const {actor,add}=fixture();
  add("Fist");
  actor.getFlag=()=>({groups:[{id:"g",name:"Multiattack",entries:[{ref:{itemId:"Fist"},limit:2}]}]});
  const previous=game.settings;
  t.after(()=>{game.settings=previous;});
  let docked=true;
  game.settings={get:()=>docked};
  const {MonsterHudConfig}=await import("../scripts/config-app.js");
  const editor=new MonsterHudConfig({actor});
  const context=await editor._prepareContext();
  assert.equal(context.showGroups,false);
  assert.deepEqual(context.groups,[]);
  const groups=structuredClone(editor.draft.groups);
  editor._capture({querySelectorAll:()=>[],querySelector:()=>({checked:true})});
  assert.deepEqual(editor.draft.groups,groups);
  docked=false;
  const floating=await new MonsterHudConfig({actor})._prepareContext();
  assert.equal(floating.showGroups,true);
  assert.equal(floating.groups[0].actions[0].limit,2);
});

test("spell slots appear on the book and its tooltip, with overflow accessible from the footer",async t=>{
  const prior=foundry.utils;
  t.after(()=>{foundry.utils=prior;});
  foundry.utils={...prior,escapeHTML:s=>s};
  const {actor,add}=fixture();
  add("spell","spell");
  add("Fist");
  const data=await actionList(actor,{...config,quick:[{itemId:"spell"}]});
  const panel=menu=>actionPanel({actor,data,menu,renderAction:x=>x.label});
  assert.doesNotMatch(panel(""),/khmh-meta/);
  assert.match(panel(""),/data-shortcut="0".*data-tooltip-text="[^"]*2° 0\/2 · 3° 1\/1/);
  assert.match(panel("spells"),/khmh-slots.*2° 0\/2 · 3° 1\/1/);
  assert.match(panel("more"),/Fist/);
  assert.match(barFooter({token:{name:"NPC"},view:"actions",hasMore:true}),/data-action="more"/);
});

test("legendary counters are separate from the panel, with resistance only for a usable save",t=>{
  const prior=foundry.utils;
  t.after(()=>{foundry.utils=prior;});
  foundry.utils={...prior,escapeHTML:s=>s};
  const actions={key:"legact",value:2,max:3};
  const resist={key:"legres",value:1,max:3};
  const save={id:"failed"};
  assert.equal(legendaryControls([],save),"");
  const html=legendaryControls([actions,resist],save);
  assert.doesNotMatch(html,/khmh-meta|khmh-pip|data-shortcut/);
  assert.equal(html.match(/data-action="adjustResource"/g).length,2);
  assert.match(html,/<span>LA<\/span>2\/3/);
  assert.match(html,/<span>LR<\/span>1\/3/);
  assert.match(html,/data-action="resistSave" data-message-id="failed"/);
  assert.doesNotMatch(legendaryControls([actions],save),/resistSave/);
  assert.doesNotMatch(legendaryControls([resist],null),/resistSave/);
  assert.doesNotMatch(legendaryControls([{...resist,value:0}],save),/resistSave/);
});

test("a caster with only spells gets the book on 0 until a shortcut is selected",async t=>{
  const prior=foundry.utils;
  t.after(()=>{foundry.utils=prior;});
  foundry.utils={...prior,escapeHTML:s=>s};
  const {actor,add}=fixture();
  add("light","spell",{level:0});
  add("misty","spell");
  actor.system.favorites=[{type:"item",id:".Item.light"}];
  const data=await actionList(actor,config);
  assert.deepEqual(data.quick,[]);
  assert.deepEqual(data.more,[]);
  const panel=menu=>actionPanel({actor,data,menu,renderAction:x=>x.label});
  assert.match(panel(""),/data-command="book"\s+data-shortcut="0"/);
  assert.doesNotMatch(panel(""),/light|misty|emptyActions/);
  assert.match(panel("spells"),/light.*misty/s);
  const pinned=await actionList(actor,{...config,quick:[{itemId:"light"},{itemId:"misty"}]});
  assert.deepEqual(pinned.quick.map(x=>x.label),["light","misty"]);
  assert.deepEqual(pinned.spells,data.spells);
});

test("favorites, saved quick entries and the book use distinct sources",async()=>{
  const {actor,add} = fixture();
  add("main");
  add("dodge");
  add("potion","consumable");
  add("spell","spell");
  add("unknown","spell",{canPrepare:true,prepared:0});
  add("other","spell");
  add("helper").system.activities.get("helperAct").midiProperties = {automationOnly:true};
  actor.system.favorites = [{id:".Item.spell.Activity.spellAct",type:"activity",sort:1}];
  const automatic = await actionList(actor,config);
  assert.deepEqual(automatic.quick.map(x=>x.item.id),["main"]);
  assert.deepEqual(automatic.spells[0].spells.map(x=>x.label),["spell","other"]);
  const pinned = await actionList(actor,{...config,quick:[{itemId:"other"}]});
  assert.deepEqual(pinned.quick.map(x=>x.item.id),["other"]);
  assert.deepEqual(pinned.more.map(x=>x.item.id),["main"]);
});

test("legacy inventory pins do not hide suggestions or put consumables on the action keys",async()=>{
  const {actor,add}=fixture();
  add("potion","consumable");
  add("main");
  const list=await actionList(actor,{...config,quick:[{itemId:"potion"}]});
  assert.deepEqual(list.quick.map(x=>x.item.id),["main"]);
  const {MonsterHudConfig}=await import("../scripts/config-app.js");
  actor.getFlag=()=>({});
  add("passive","feat",{activities:new Map()});
  const editor=new MonsterHudConfig({actor});
  assert.deepEqual(editor.actionOptions.map(x=>x.item.id),["main"]);
});

test("a single player choice never opens a picker containing a technical helper",async()=>{
  const {add}=fixture();
  const item=add("main");
  item.system.activities.set("helper",{id:"helper",canUse:true,midiProperties:{automationOnly:true}});
  assert.equal((await inspectItem(item)).activity,item.system.activities.get("mainAct"));
  item.system.activities.set("other",{id:"other",canUse:true});
  assert.equal((await inspectItem(item)).activity,null);
});

test("normal spells respect upcasting, a separately granted action works without slots",async()=>{
  const {actor,add} = fixture();
  const item = add("heat","spell");
  const cast = item.system.activities.get("heatAct");
  const pulse = {id:"pulse",name:"Pulse",canUse:true,flags:{cat:{hidden:true}}};
  item.system.activities.set(pulse.id,pulse);
  assert.equal((await inspectItem(item)).blocked,"");
  actor.system.spells.spell3.value = 0;
  const api = {actionChoices: async()=>[{activity:cast},{activity:pulse,followUp:true}]};
  const automatic = await actionList(actor,config,api);
  assert.deepEqual(automatic.quick,[]);
  assert.equal(automatic.granted[0].activity,pulse);
  assert.equal(automatic.spells[0].spells[0].blocked,"NoSlot");
  const list = await actionList(actor,{...config,quick:[{itemId:"heat"}]},api);
  assert.equal(list.quick[0].blocked,"NoSlot");
  assert.equal(list.granted[0].activity,pulse);
  assert.equal(list.quick[0].activity,cast);
  assert.equal((await actionList(actor,config)).granted.length,0);
  assert.equal((await actionList(actor,config,{actionChoices:async()=>[]})).quick.length,0);
});

test("duplicate feature and equipped item share one suggestion without losing either source",async()=>{
  const {actor,add}=fixture();
  const a=add("classCopy","feat",{identifier:"same"});
  const b=add("equippedCopy","weapon",{identifier:"same",equipped:true});
  a.name=b.name="Same name";
  const list=await actionList(actor,config);
  assert.deepEqual(list.quick.map(x=>x.item.id),[b.id]);
  assert.deepEqual(list.more.map(x=>x.item.id),[a.id]);
  const both=await actionList(actor,{...config,quick:[{itemId:a.id},{itemId:b.id}]});
  assert.deepEqual(both.quick.map(x=>x.item.id),[a.id,b.id]);
});

test("inventory retains duplicates and excludes zero stock, with no second payment for a native activity",async()=>{
  const {actor,add} = fixture();
  const first = add("a","consumable",{quantity:5});
  const second = add("b","consumable",{quantity:1,activities:new Map()});
  second.name = first.name;
  add("spent","consumable",{quantity:0});
  add("equipment","equipment");
  assert.deepEqual(inventoryItems(actor),[first,second]);
  assert.equal(await consumeOne(first,5),false);
  assert.equal(simpleStack(await inspectItem(first)),false);
  assert.equal(simpleStack(await inspectItem(second)),true);
});

test("a plain stack can consume exactly one unit, never a stale quantity or another owner's item",async()=>{
  const {actor,add} = fixture();
  const food = add("food","consumable",{quantity:24,activities:new Map(),uses:{max:"1",autoDestroy:true,spent:0}});
  food.update = async patch => {food.system.quantity = patch["system.quantity"];return food};
  assert.ok(simpleStack(await inspectItem(food)));
  assert.equal(await consumeOne(food,24),true);
  assert.equal(food.system.quantity,23);
  assert.equal(await consumeOne(food,24),false);
  actor.isOwner = false;
  assert.equal(await consumeOne(food,23),false);
  actor.isOwner = true;
  food.system.uses.max=4;
  assert.equal(await consumeOne(food,23),false);
});

test("checks and saves distinguish a static bonus from a proficiency die",()=>{
  const ability={mod:1,checkBonus:2,checkProf:{flat:3,term:"3"},save:{value:7}};
  assert.equal(modifier(ability,false),6);
  assert.equal(modifier(ability,true),7);
  ability.checkProf.term="1d6";
  assert.equal(modifier(ability,false),3);
});

test("standard actions prefer an embedded feature and call the native D&D5e roll methods",async()=>{
  const {actor,add} = fixture();
  const dodge = add("dodge");
  const event={shiftKey:true};
  dodge.use = input => input.event;
  actor.rollInitiativeDialog = input => input.event;
  actor.rollSkill = input => input.skill;
  assert.equal(await runStandard({actor},"dodge",event),event);
  assert.equal(await runStandard({actor},"initiative",event),event);
  assert.equal(await runStandard({actor},"hide",event),"ste");
  assert.equal(await runStandard({actor},"search",event),"prc");
});

test("six checks, six saves, ten shortcuts and inventory beyond the first row",t=>{
  const prior = {utils:foundry.utils,abilities:CONFIG.DND5E.abilities};
  t.after(()=>{foundry.utils=prior.utils;CONFIG.DND5E.abilities=prior.abilities;});
  foundry.utils={...prior.utils,escapeHTML:s=>s.replaceAll("<","&lt;")};
  CONFIG.DND5E.abilities={};
  const {actor,add}=fixture();
  const standard=standardPanel(actor,"");
  for(const name of ["check","save"])assert.equal(standard.split(`data-action="${name}"`).length-1,6);
  assert.equal(standard.split("data-shortcut=").length-1,10);
  for(let i=0;i<19;i++)add("<name"+i,"consumable");
  const html=inventoryPanel(inventoryItems(actor));
  assert.equal(html.split('data-action="pick"').length-1,19);
  assert.equal(html.split("data-shortcut=").length-1,10);
  assert.ok(!html.includes("<name"));
});
