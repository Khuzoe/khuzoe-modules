import test from "node:test";
import assert from "node:assert/strict";

globalThis.foundry={applications:{api:{ApplicationV2:class {}}}};
const {VitalFields}=await import("../scripts/vital-fields.mjs");
const {partyMembers}=await import("../scripts/party.mjs");

// Only the form state is needed for these tests. No browser or Foundry world.
globalThis.document={createElement:()=>({
  isConnected:true,dataset:{},attributes:new Set(),
  append(...nodes){for (const node of nodes) node.parentElement=this;},
  addEventListener(){},setAttribute(){},
  toggleAttribute(key,on){if (on) this.attributes.add(key);else this.attributes.delete(key);},
  hasAttribute(key){return this.attributes.has(key);}
})};

function setup() {
  const actors=new Map(),warnings=[];
  for (const id of ["a","b"]) {
    const hp={value:20,max:30,temp:0};
    actors.set(id,{
      name:id,type:"character",documentName:"Actor",system:{attributes:{hp}},
      _source:{system:{attributes:{hp}}},canUserModify:()=>true,testUserPermission:()=>true,
      async update(changes) {
        for (const [path,value] of Object.entries(changes)) hp[path.split(".").at(-1)]=value;
      }
    });
  }
  globalThis.game={actors,user:{isGM:true},i18n:{localize:key=>key},
    settings:{get:()=>["Actor.a","Actor.b"]}};
  globalThis.ui={notifications:{warn:message=>warnings.push(message)}};
  const refresh=()=>partyMembers().forEach((hp,i)=>rows[i].sync(hp));
  const rows=partyMembers().map(hp=>new VitalFields(hp,refresh));
  return {rows,refresh,warnings};
}

test("saving a row preserves other drafts and refreshes untouched values",async()=>{
  const {rows:[first,second]}=setup();
  first.fields.current.value="12";first.markChanges();
  second.fields.current.value="15";second.markChanges();
  second.actor.system.attributes.hp.temp=4;
  await first.submit();
  assert.equal(first.actor.system.attributes.hp.value,12);
  assert.equal(first.apply.disabled,true);
  assert.equal(second.actor.system.attributes.hp.value,20);
  assert.equal(second.fields.temp.value,"4");
  assert.deepEqual(second.edits(),{current:"15"});
  assert.ok(second.cancelDraft());
  assert.equal(second.fields.current.value,"20");
  assert.equal(second.apply.disabled,true);
});

test("losing edit rights before confirmation prevents an actor update",async()=>{
  const {rows:[row],warnings}=setup();
  row.fields.current.value="3";row.markChanges();
  row.actor.canUserModify=()=>false;
  await row.submit();
  assert.equal(row.actor.system.attributes.hp.value,20);
  assert.match(warnings[0],/KTS.permission/);
});

test("retrying a relative change does not replay a successful correction",async()=>{
  const {rows:[row],warnings}=setup();
  row.fields.current.value="+5";row.fields.temp.value="7";row.markChanges();
  row.actor.modifyTokenAttribute=async()=>{throw new Error("failed");};
  await row.submit();
  assert.match(warnings[0],/failed/);
  assert.equal(row.actor.system.attributes.hp.temp,7);
  assert.deepEqual(row.edits(),{current:"+5"});
  row.actor.system.attributes.hp.temp=2;
  row.actor.modifyTokenAttribute=async(_key,delta)=>{row.actor.system.attributes.hp.value+=delta;};
  await row.submit();
  assert.equal(row.actor.system.attributes.hp.temp,2);
  assert.equal(row.actor.system.attributes.hp.value,25);
  assert.deepEqual(row.edits(),{});
});
