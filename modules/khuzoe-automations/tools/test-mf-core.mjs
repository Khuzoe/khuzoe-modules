import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {lightningDice,armLightning,songBonuses,vaRest,validReplacement,afterDamage,vaDamage} from "../scripts/mf-va.mjs";
import {validSwap,swap,receiveSwap} from "../scripts/mf-swap.mjs";
import {continueRoll,readyForDamage,installOffers,windowFor,receiveControl,receiveOffer,advanceCast} from "../scripts/mf-offer.mjs";
const scope="khuzoe-automations",gm={isGM:true,active:true,id:"G"},player={active:true,id:"P"};
globalThis.game={combat:{id:"C",started:true,round:1,turn:0},user:gm,users:new Map([["G",gm],["P",player]])};
globalThis.foundry={utils:{randomID:()=>randomUUID()}};
const a={uuid:"Actor.A",isOwner:true,system:{attributes:{prof:6},abilities:{int:{mod:5}}},flags:{[scope]:{}},items:new Map(),
 testUserPermission:()=>true,async setFlag(s,k,v){this.flags[s][k]=v;}};
function feat(name,n=0){
 const item={type:"feat",id:name,name,actor:a,system:{uses:{spent:n,value:0}},update:async data=>item.system.uses.spent=data["system.uses.spent"]};
 a.items.set(name,item);return item;
}
feat("Colpo Fulmineo");feat("Passo Impossibile");feat("Bladesong Suprema");
const song=feat("Bladesong",6),boon=feat("Boon del Cambio di Scena",5);
assert.deepEqual([0,9,10,19,25,60,110,200,-10,NaN,Infinity].map(n=>lightningDice(a,n)),[0,0,1,1,2,6,11,11,0,0,0]);
assert.equal(songBonuses(a).length,3);
a.effects=[{flags:{cat:{identifier:"bladesong-active"}}}];
a.system.spells={spell2:{level:2},spell3:{level:3}};
const spell={actor:a,item:{type:"spell",system:{level:1}},workflowOptions:{mfReplace:true}};
assert.equal(validReplacement(spell,{spell:{slot:"spell2"}}),true);
assert.equal(validReplacement(spell,{spell:{slot:"spell3"}}),false);
assert.equal(validReplacement(spell,{scaling:2}),false);
a.effects=[];
assert.equal(validReplacement(spell,{spell:{slot:"spell2"}}),false);
assert.equal(validReplacement({...spell,workflowOptions:{}},{spell:{slot:"spell3"}}),true);
await vaRest(a,{type:"short"});assert.equal(song.system.uses.spent,5);assert.equal(boon.system.uses.spent,4);
await vaRest(a,{longRest:true});assert.equal(boon.system.uses.spent,0);
function blow(change={},choose=async()=>3){
 let h;
 const w={actor:a,hitTargets:new Set([{}]),activity:{type:"attack"},actionType:"mwak",defaultDamageType:"piercing",
  wrapDamageRoll(k,fn){assert.equal(k,"mfLightning");h=fn;},...change};
 armLightning(w,choose);return h;
}
for(const x of [{hitTargets:new Set()},{attackMode:"thrown"},{actionType:"rwak"},{aborted:true}])assert.equal(blow(x),undefined);
const original=[{parts:["2d6"]}],c={rolls:original},wrap=blow();
await wrap(c,async()=>[]);assert.equal(c.rolls,original);assert.equal(typeof blow(),"function");
const run=async()=>c.rolls.map(r=>({...r,total:3}));
let r=await wrap(c,run);assert.deepEqual(r[1].parts,["3d6"]);assert.equal(r[1].options.type,"piercing");
assert.equal(blow(),undefined);assert.equal(c.rolls,original);
game.combat.turn++;
await blow({},async()=>0)(c,run);assert.equal(typeof blow(),"function");
await blow({},async()=>-1)(c,run);assert.equal(blow(),undefined);
game.combat.turn++;
const parallel=await Promise.all([blow()(c,run),blow()(c,run)]);
assert.deepEqual(parallel.map(x=>x.length),[2,1]);
let sent=[],prompt=false;
installOffers(async(user,action,p)=>{sent.push({user,action,p});return true;});
let ctx,done;
const w={phase:"checking"};
for(const [type,method] of [["attack","rollAttack"],["damage","rollDamage"]]){
 const cast={phase:"start",activity:{type},itemCardId:"chat"};
 const decision=windowFor(cast,"G","Counterspell",()=>new Promise(()=>{}));
 assert(advanceCast(cast,method));assert.equal(await decision,null);
 assert.equal(cast.mfNext,method);
 assert.equal(await windowFor(cast,"G","Counterspell",async()=>true),null);
 readyForDamage(cast);assert.equal(await windowFor(cast,"G","Scudo",async()=>true),true);
}
const offer=()=>windowFor(w,"P","Scudo",o=>{ctx=o;return new Promise(f=>{done=f;});});
const first=offer();
assert.equal(receiveControl("mfClaim",{id:ctx.id},gm),false);
continueRoll(w);assert.equal(await first,null);
assert.equal(ctx.signal.aborted,true);assert.equal(sent[0].action,"mfClose");
assert.equal(receiveControl("mfClaim",{id:ctx.id},player),false);done(true);
assert.equal(await offer(),null);
readyForDamage(w);const second=offer();
assert.equal(receiveControl("mfClaim",{id:ctx.id},player),true);
assert.equal(receiveControl("mfClaim",{id:ctx.id},player),false);
continueRoll(w);assert.equal(ctx.signal.aborted,false);done(true);assert.equal(await second,true);
const late={id:"alreadyClosed"};receiveControl("mfClose",late,gm);
assert.equal(await receiveOffer("mfHit",late,{isOwner:true},gm,async()=>{prompt=true;}),null);assert.equal(prompt,false);
const packet={id:"ongoing"};let internal;
const pending=receiveOffer("mfHit",packet,{isOwner:true},gm,async(_a,p)=>{internal=p;return new Promise(r=>p.signal.addEventListener("abort",()=>r(false)));});
receiveControl("mfClose",packet,player);assert.equal(internal.signal.aborted,false);
receiveControl("mfClose",packet,gm);assert.equal(await pending,false);assert.equal(await internal.claim(),false);
const scene={id:"sc",tokens:new Map(),grid:{size:100,distance:5,measurePath:([a,b])=>({distance:Math.hypot(a.x-b.x,a.y-b.y)/20})},
 dimensions:{sceneX:0,sceneY:0,sceneWidth:2000,sceneHeight:2000},
 async updateEmbeddedDocuments(type,list){assert.equal(type,"Token");for(const {_id,x,y,elevation} of list)Object.assign(scene.tokens.get(_id),{x,y,elevation});}};
globalThis.canvas={scene};
const token=(id,x,actor)=>{const t={id,uuid:"Token."+id,actor,x,y:0,width:1,height:1,parent:scene,disposition:1};scene.tokens.set(id,t);return t;};
const s=token("s",0,a),t=token("t",200,{uuid:"Actor.B"}),appeal=feat("Appeal to the Fervent");
assert(!validSwap(s,t,appeal));t.x=100;assert(validSwap(s,t,appeal));
t.disposition=-1;assert(!validSwap(s,t,appeal));assert(validSwap(s,t,boon));t.disposition=1;
token("obstruction",100,{uuid:"Actor.D"});assert(!validSwap(s,t,appeal));scene.tokens.delete("obstruction");
const args={sceneId:"sc",actorUuid:a.uuid,itemId:appeal.id,sourceId:"s",targetId:"t",start:[0,0,0],end:[100,0,0]};
assert.equal(await receiveSwap(a,args,player,async()=>false),"declined");
assert.equal(await receiveSwap(a,args,player,async()=>{t.x=300;return true;}),"gmBlocked");
t.x=100;
const undo=await swap(s,t,{item:appeal});
assert.equal(s.x,100);assert.equal(t.x,0);assert(await undo());assert.equal(s.x,0);assert.equal(t.x,100);
assert.equal(await undo(),false);
const ring=feat("Anelli del Vincolo Vitale",0);
ring.type="equipment";ring.system.equipped=ring.system.attuned=true;
t.disposition=-1;
const d={hpDamage:7,tempDamage:5,appliedDamage:12,totalDamage:12,damageDetail:[{type:"force",value:12}],tokenUuid:s.uuid};
const incoming={actor:t.actor,token:t,damageList:[d]};
globalThis.fromUuidSync=uuid=>uuid===s.uuid?s:undefined;
await vaDamage(incoming,s,d);assert.equal(d.mfRing,true);
await afterDamage(incoming);assert.equal(ring.system.uses.spent,0);
d.applied=true;
await afterDamage(incoming);await afterDamage(incoming);
assert.equal(ring.system.uses.spent,7);
await vaRest(a,{longRest:true});assert.equal(ring.system.uses.spent,0);
console.log("OK Mago Folle: movimento, riposi, concorrenza, chiusure remote, scambi e ripristino.");
