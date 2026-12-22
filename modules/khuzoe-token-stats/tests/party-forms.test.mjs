import test from "node:test";
import assert from "node:assert/strict";
globalThis.foundry={applications:{api:{ApplicationV2:class{}}}};
const {mapVitals,partyMembers,trackPartyForm,clearPartyForms,forgetPartyForm,registerParty}=await import("../scripts/party.mjs");
const {cachePartyMembers,partyMemberUuid,partySubject}=await import("../scripts/stats.mjs");
const {estimateFor}=await import("../scripts/health-estimate.mjs");
const {partyToken}=await import("../scripts/party-tools.mjs");
const {xpMembers}=await import("../scripts/party-xp.mjs");

function setup() {
  const scene={},defs={};
  const actor=(id,name,value,max)=>({id,uuid:"Actor."+id,documentName:"Actor",type:"character",
    name,img:"actor.webp",flags:{},system:{attributes:{hp:{value,max,temp:0}}},
    testUserPermission:()=>false,canUserModify:()=>false});
  const base=actor("druid","Ga'Run",80,80),form=actor("form","Spirito del Polpo",49,52);
  const roster=[base.uuid];
  const saved=[{uuid:base.uuid,name:base.name,current:80,max:80,temp:0,owners:[]}];
  const t={actor:form,visible:true,renderable:true,mesh:{texture:{valid:true}},
    document:{documentName:"Token",uuid:"Scene.s.Token.t",actor:form,actorId:form.id,actorLink:true,
      parent:scene,name:form.name,flags:{},texture:{src:"form.webp"}}};
  globalThis.canvas={scene,ready:true,tokens:{placeables:[t]}};
  globalThis.CONFIG={specialStatusEffects:{DEFEATED:"dead"}};
  globalThis.game={user:{isGM:false},actors:new Map([[base.id,base],[form.id,form]]),
    settings:{register:(_id,k,def)=>defs[k]=def,registerMenu(){},
      get:(_id,k)=>k==="partyRoster"?roster:saved}};
  registerParty(()=>{},()=>{});
  defs.partyVitals.onChange();
  clearPartyForms();cachePartyMembers(roster);
  return {base,form,t,saved,roster};
}

test("wild shape uses the form's current HP even for a player with only the original shared snapshot",()=>{
  const {base,form,t,saved,roster}=setup();
  form.flags.dnd5e={isPolymorphed:true,originalActor:base.id};
  form.flags["khuzoe-automations"]={wildShape:{active:true,originalActorUuid:base.uuid,originalActorId:base.id}};
  assert.equal(partyMemberUuid(t),base.uuid);
  assert.equal(partySubject(form),true);
  assert.equal(partySubject(t.document),true);
  assert.equal(estimateFor(t,"always"),null);
  assert.equal(partyToken(base.uuid),t);
  assert.equal(trackPartyForm(t),true);
  assert.equal(trackPartyForm(t),false);
  for(const [current,temp] of [[49,0],[32,5],[0,0]]) {
    Object.assign(form.system.attributes.hp,{value:current,temp});
    const rows=partyMembers();
    assert.equal(rows.length,1);
    assert.equal(rows[0].actor,form);
    assert.equal(rows[0].editable,false);
    for(const hp of [rows[0],mapVitals(t)])assert.deepEqual([hp.uuid,hp.current,hp.max,hp.temp],[base.uuid,current,52,temp]);
  }
  assert.deepEqual(roster,[base.uuid]);
  assert.equal(saved[0].current,80);
  form.canUserModify=()=>true;
  assert.equal(partyMembers()[0].editable,true);
  game.user.isGM=true;
  assert.equal(mapVitals(t).max,52);
});

test("the XP panel keeps the original character when party HP follows a transformed token",()=>{
  const {base,form,t}=setup();
  game.user.isGM=true;
  for (const actor of [base,form]) {
    actor.system.details={xp:{value:actor===base ? 3000 : 25}};
    actor.canUserModify=()=>true;
  }
  form.flags.dnd5e={isPolymorphed:true,originalActor:base.id};
  trackPartyForm(t);
  assert.equal(partyMembers()[0].actor,form);
  const members=xpMembers();
  assert.equal(members.size,1);
  assert.equal(members.get(base.uuid).actor,base);
  assert.equal(members.get(base.uuid).xp,3000);
});

test("native and Khuzoe form references work independently without a caster, name, or creature match",()=>{
  const {base,form,t}=setup();
  for(const [flags,docFlags] of [
    [{dnd5e:{isPolymorphed:true,originalActor:base.id}},{}],
    [{},{dnd5e:{isPolymorphed:true,originalActor:base.id}}],
    [{"khuzoe-automations":{wildShape:{active:true,originalActorId:base.id}}},{}],
    [{"khuzoe-automations":{shapechange:{originalActorUuid:base.uuid,targetUuid:t.document.uuid,casterActorUuid:"Actor.other"}}},{}]
  ]){
    form.flags=flags;t.document.flags=docFlags;
    assert.equal(partyMemberUuid(t),base.uuid);
    assert.equal(estimateFor(t,"always"),null);
    assert.equal(mapVitals(t).current,49);
  }
  form.name=base.name;
  for(const flags of [
    {dnd5e:{originalActor:base.id}},
    {"khuzoe-automations":{wildShape:{active:false,originalActorUuid:base.uuid}}},
    {"khuzoe-automations":{shapechange:{originalActorUuid:"Actor.other",casterActorUuid:base.uuid}}},
    {"khuzoe-automations":{wildShape:{active:true,sourceUuid:base.uuid,originalActorId:"other"}}},
    {"khuzoe-automations":{shapechange:{originalActorUuid:base.uuid,targetUuid:"Scene.s.Token.other"}}},
    {"khuzoe-automations":{shapechange:{originalActorUuid:"Scene.s.Token.other.Actor.druid"}},dnd5e:{isPolymorphed:true,originalActor:base.id}}
  ]){
    form.flags=flags;
    assert.equal(partyMemberUuid(t),null);
    assert.equal(mapVitals(t),null);
    assert.equal(estimateFor(t,"always"),"Light");
  }
});

test("reversion, roster changes, hiding and teardown never leave a stale party form",()=>{
  const {base,form,t}=setup();
  form.flags.dnd5e={isPolymorphed:true,originalActor:base.id};
  trackPartyForm(t);
  t.document.hidden=true;
  assert.equal(mapVitals(t),null);
  assert.equal(estimateFor(t,"always"),null);
  assert.ok(trackPartyForm(t));
  assert.equal(partyMembers()[0].actor,base);
  t.document.hidden=false;
  trackPartyForm(t);
  cachePartyMembers([]);
  assert.ok(trackPartyForm(t));
  assert.equal(mapVitals(t),null);
  assert.equal(estimateFor(t,"always"),"Light");
  cachePartyMembers([base.uuid]);
  trackPartyForm(t);
  assert.ok(forgetPartyForm(t));
  assert.equal(partyMembers()[0].actor,base);
  trackPartyForm(t);
  clearPartyForms();
  assert.equal(partyMembers()[0].actor,base);
  trackPartyForm(t);
  t.actor=base;Object.assign(t.document,{actor:base,actorId:base.id,name:base.name});
  assert.ok(trackPartyForm(t));
  assert.equal(partyMembers()[0].actor,base);
  assert.equal(mapVitals(t).current,80);
  assert.equal(estimateFor(t,"always"),null);
});

test("unlinked copies remain private unless their exact token UUID is on the party roster",()=>{
  const {base,form,t}=setup();
  form.flags.dnd5e={isPolymorphed:true,originalActor:base.id};
  t.document.actorLink=false;
  assert.equal(partyMemberUuid(t),null);
  assert.equal(mapVitals(t),null);
  assert.equal(estimateFor(t,"always"),"Light");
  cachePartyMembers([t.document.uuid]);
  assert.equal(partyMemberUuid(t),t.document.uuid);
  assert.equal(estimateFor(t,"always"),null);
  assert.equal(mapVitals(t).max,52);
});
