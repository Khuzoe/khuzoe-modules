import test from "node:test";
import assert from "node:assert/strict";
import {itemData,counters,adjust,InputError} from "../scripts/creation.js";
import {filters,inView,inventory} from "../scripts/model.js";
import {inventoryOwner,accepts,moveItem,deleteItem} from "../scripts/transfer.js";
globalThis.game={user:{id:"p",isGM:false},i18n:{lang:"it",localize:k=>k},actors:new Map()};
globalThis.ui={notifications:{warn(){}}};
globalThis.foundry={utils:{escapeHTML:s=>s},applications:{api:{DialogV2:{}}}};

function setup(){
  const items=[];
  items.get=id=>items.find(i=>i.id===id);
  const a={id:"base",name:"Druido",type:"character",items,isOwner:true};
  game.actors.set(a.id,a);
  const add=(id,type,extra={})=>{
    const i={id,name:id,actor:a,type,isOwner:true,system:{quantity:1,activities:new Map(),...extra},
      async update(changes){
        const [key]=Object.keys(changes);
        const parts=key.split("."),prop=parts.pop();
        const obj=parts.reduce((o,k)=>o instanceof Map?o.get(k):o[k],this);
        obj[prop]=changes[key];
        return this;
      }};
    items.push(i);return i;
  };
  return {a,add};
}

test("Creation stores per-unit cost and weight and validates both dimensions",()=>{
  const {a}=setup();
  const data={id:"gem",kind:"gem",name:"Rubino",color:"",qty:4,price:8.5,currency:"sp",weight:.15,units:"kg"};
  const s=itemData(a,data).system;
  assert.equal(s.quantity,4);
  assert.deepEqual(s.weight,{value:.15,units:"kg"});
  assert.deepEqual(s.price,{value:8.5,denomination:"sp"});
  for(const bad of [{weight:-1},{price:NaN},{currency:"abc"},{units:"g"}])
    assert.throws(()=>itemData(a,{...data,...bad}),InputError);
});

test("Inventory, spells, features, search and depleted stacks remain separate",()=>{
  const {a,add}=setup();
  const bag=add("Zaino","container");
  add("Caffè caldo","loot",{container:bag.id});
  add("Nascosto","loot",{identified:false,unidentified:{name:"Mistero"}});
  add("Torch","consumable",{quantity:0});
  add("Nebbia","spell",{level:1});
  add("Luce","spell",{level:0});
  add("Vista","feat");add("Volo","feat",{activities:new Map([["a",{activation:{type:"bonus"}}]])});
  const m=inventory(a);
  assert.equal(inView(m,"loot",bag.id,"CALDO caffe")[0].name,"Caffè caldo");
  assert.equal(inView(m,"all","","nascosto").length,0);
  assert.equal(inView(m,"depleted","")[0].name,"Torch");
  assert.deepEqual(filters(inventory(a,"spell")),["all","lv0","lv1"]);
  assert.equal(inView(inventory(a,"feat"),"active","")[0].name,"Volo");
  assert.equal(inView(inventory(a,"feat"),"passive","")[0].name,"Vista");
});

test("Quantity and item and activity charges use live bounds, identity and permissions",async()=>{
  const {a,add}=setup();
  const act={id:"a",name:"Volo",uses:{max:2,spent:0}};
  const i=add("Bacchetta","equipment",{uses:{max:4,spent:4},activities:new Map([["a",act]])});
  const [qty,uses,activity]=counters(i);
  assert.ok(await adjust(a,i,qty,-1));
  assert.equal(i.system.quantity,0);
  assert.equal(await adjust(a,i,qty,-1),false);
  assert.equal(await adjust(a,i,uses,-1),false);
  assert.ok(await adjust(a,i,uses,1));
  assert.equal(i.system.uses.spent,3);
  assert.equal(await adjust(a,i,activity,1),false);
  assert.ok(await adjust(a,i,activity,-1));
  assert.equal(act.uses.spent,1);
  a.isOwner=false;
  assert.equal(await adjust(a,i,counters(i)[2],1),false);
});

test("Moving one document cannot create containment cycles or apply a stale move",async()=>{
  const {a,add}=setup();
  const bag=add("bag","container"),sub=add("sub","container",{container:bag.id});
  const other=add("other","container"),i=add("item","loot");
  assert.equal(accepts(a,bag,sub.id),false);
  assert.equal(accepts(a,bag,bag.id),false);
  assert.equal(accepts(a,bag,i.id),false);
  assert.ok(await moveItem(a,i,"",bag.id));
  assert.equal(await moveItem(a,i,"",other.id),false);
  assert.ok(await moveItem(a,i,bag.id,other.id));
  assert.ok(await moveItem(a,i,other.id,""));
  assert.equal(i.system.container,null);
  assert.equal(a.items.length,4);
  a.isOwner=false;assert.equal(accepts(a,i,bag.id),false);
});

test("Deletion requires a fresh confirmation and an empty container",async()=>{
  const {a,add}=setup();
  const bag=add("bag","container"),i=add("item","loot",{container:bag.id});
  let deleted=0;
  i.delete=bag.delete=async()=>++deleted;
  const remove=doc=>deleteItem(a,doc,()=>true);
  foundry.applications.api.DialogV2.confirm=async()=>false;
  assert.equal(await remove(i),false);
  foundry.applications.api.DialogV2.confirm=async()=>{i.system.quantity++;return true;};
  assert.equal(await remove(i),false);
  foundry.applications.api.DialogV2.confirm=async()=>true;
  assert.equal(await remove(bag),false);
  assert.ok(await remove(i));
  assert.equal(deleted,1);
});

test("Transformations resolve the original owner, never the beast template or the caster",()=>{
  const {a}=setup();
  const form={id:"form",isOwner:true,type:"npc",flags:{"khuzoe-automations":{wildShape:{active:true,originalActorId:a.id,sourceUuid:"Actor.beast"}}}};
  game.actors.set(form.id,form);
  assert.equal(inventoryOwner(form),a);
  form.flags={"khuzoe-automations":{shapechange:{originalActorUuid:"Actor.base",casterActorUuid:"Actor.other"}}};
  assert.equal(inventoryOwner(form),a);
  form.flags={dnd5e:{isPolymorphed:true,originalActor:a.id}};
  assert.equal(inventoryOwner(form),a);
  a.isOwner=false;
  assert.equal(inventoryOwner(form),null);
  a.isOwner=true;
  a.flags={dnd5e:{isPolymorphed:true,originalActor:form.id}};
  assert.equal(inventoryOwner(form),null);
});
