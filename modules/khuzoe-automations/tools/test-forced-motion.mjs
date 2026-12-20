// Real Khuzoe socket endpoints, scene movement and guards. Only Foundry and
// the socketlib transport are stand-ins. A client cannot update the NPC.
import assert from "node:assert/strict";
import {useRuntime} from "../scripts/runtime/provider.mjs";
import {activateCombat} from "../scripts/runtime/combat-provider.mjs";
import {installBridge,remote} from "../scripts/runtime/combat-bridge.mjs";
import {tokenUtils} from "../scripts/runtime/scene.mjs";
import {slideTokenFeet} from "../scripts/movement-compat.mjs";
import {forceMovement,receiveForcedMotion} from "../scripts/runtime/forced-motion.mjs";

const player={id:"player",active:true,isGM:false,viewedScene:"scene"};
const gm={id:"gm",active:true,isGM:true};
const other={id:"other",active:true,isGM:false};
const users=new Map([player,gm,other].map(u=>[u.id,u]));
users.activeGM=gm;
const scene={id:"scene",tokens:new Map(),grid:{size:100,distance:5,units:"ft",
  measurePath:([a,b])=>({distance:Math.hypot(a.x-b.x,a.y-b.y)*scene.grid.distance/100})},
  dimensions:{sceneX:0,sceneY:0,sceneWidth:1200,sceneHeight:800}};
const moves=[],requests=[],notices=[],handlers=new Map(),actors=new Map();
globalThis.game={users,user:player,actors,modules:new Map()};
globalThis.canvas={scene};
globalThis.ui={notifications:{warn:message=>notices.push(message)}};
globalThis.fromUuid=async id=>actors.get(id);
globalThis.Hooks={once(key,fn){if(key==="socketlib.ready")fn();},on(){}};
let inTransit,barrier=Infinity;
function token(id,x,owner){
  const actor={uuid:"Actor."+id,documentName:"Actor",items:new Map(),testUserPermission:u=>u===owner||u.isGM,
    get isOwner(){return this.testUserPermission(game.user);}};
  const t={id,x,y:200,width:1,height:1,elevation:0,level:"ground",actor,uuid:"Scene.scene.Token."+id,parent:scene,
    get isOwner(){return actor.isOwner;},
    object:{checkCollision:p=>p.x>barrier},
    update(){assert.fail("Direct update on a v14 token");},
    async move(p,options){
      assert.ok(this.isOwner);
      assert.equal(p.action,"displace");
      assert.deepEqual(options,{khuzoeForced:true});
      moves.push({id,user:game.user.id,x:p.x,y:p.y});
      t.x=p.x;t.y=p.y;t.elevation=p.elevation??t.elevation;
      return true;
    }};
  actors.set(actor.uuid,actor);scene.tokens.set(id,t);
  return t;
}
const source=token("bard",100,player),target=token("monster",200,gm);
player.character=source.actor;
other.character={testUserPermission:()=>true};
function give(id,type="feat"){
  const item={name:id,id,type,actor:source.actor,system:{identifier:id,activities:new Map([["KhzBladeMobl0001",{}]])}};
  source.actor.items.set(id,item);
  return item;
}
const blade=give("blade-flourish"),shove=give("shove"),lure=give("lightning-lure","spell");
async function deliver(sender,payload){
  const current=game.user;
  game.user=gm;
  try{return await handlers.get("khuzoeCombat").call({socketdata:{userId:sender.id}},"forcedMotion",payload);}
  finally{game.user=current;}
}
globalThis.socketlib={registerModule:()=>({
  register(name,fn){handlers.set(name,fn);},
  async executeAsUser(name,id,action,payload){
    assert.equal(name,"khuzoeCombat");assert.equal(id,gm.id);assert.equal(action,"forcedMotion");
    const data=structuredClone(payload);
    requests.push(data);
    inTransit?.();
    return deliver(game.user,data);
  }
})};
useRuntime({utils:{tokenUtils}});
activateCombat({socket:()=>remote});
installBridge();
const slide=(item,distance)=>slideTokenFeet(target,{sourceToken:source,item,distance,action:"catForce"});

assert.equal(await slide(blade,12),true);
assert.deepEqual(moves,[{id:"monster",user:"gm",x:440,y:200}]);
assert.equal(requests.length,1);
const request=requests[0];
assert.ok(!("x" in request||"ray" in request||"userId" in request||"destination" in request));
assert.equal(await deliver(player,request),"gmBlocked"); // stale after the first move
target.x=200;
assert.equal(await deliver(other,{...request,userId:player.id}),"gmBlocked");
for(const patch of [{feet:0},{feet:300},{feet:NaN},{feet:6.2},{itemId:"missing"},{sceneId:"elsewhere"},
   {sourceId:target.id},{targetId:source.id},{origin:[0,0,0,null]},{start:null},{itemId:give("sword","weapon").id},
   {itemId:shove.id,feet:10}]){
  assert.equal(await deliver(player,{...request,...patch}),"gmBlocked");
}
target.hidden=true;assert.equal(await deliver(player,request),"gmBlocked");target.hidden=false;
player.viewedScene="another";assert.equal(await deliver(player,request),"gmBlocked");player.viewedScene=scene.id;
target.level="upper";assert.equal(await deliver(player,request),"gmBlocked");target.level=source.level;
assert.equal(moves.length,1);
inTransit=()=>{target.x+=100;};
assert.equal(await slide(blade,10),false);
assert.equal(moves.length,1);
inTransit=null;
target.x=200;
assert.equal(await slide(shove,5),true);
assert.equal(target.x,300);
assert.equal(await slide(lure,10),true);
assert.equal(target.x,200); // stop adjacent, never pass through the caster
target.x=500;
assert.equal(await slide(give("thorn-whip","spell"),10),true);
assert.equal(target.x,300);
barrier=350;
assert.equal(await slide(blade,12),false);
assert.equal(target.x,300);
barrier=410;
assert.equal(await slide(blade,12),true);
assert.equal(target.x,360);
barrier=Infinity;
for(const [id,feet] of [["thunderwave",10],["thunderous-smite",10],["gust",5],["gust-of-wind",15],
  ["investiture-of-wind",15],["yolandes-regal-presence",10],["tactical-master",10],["brutal-strike",15],["improved-brutal-strike",15]]){
  target.x=200;
  assert.equal(await slide(give(id,id.includes("strike")||id==="tactical-master"?"feat":"spell"),feet),true,id);
  assert.equal(target.x,200+feet*20,id);
}
target.x=200;
scene.grid.units="m";scene.grid.distance=1.5;
assert.equal(await slide(blade,9),true);
assert.equal(target.x,383); // convert feet exactly once
const before=moves.length, sent=requests.length;
gm.active=false;
assert.equal(await slide(shove,5),false);
assert.match(notices.at(-1),/GM/);
assert.equal(moves.length,before);
gm.active=true;game.user=gm;
assert.equal(await slide(blade,16),true);
game.user=player;
const ally=token("ally",200,player);ally.y=500;
assert.equal(await slideTokenFeet(ally,{sourceToken:source,item:shove,distance:5}),true);
assert.equal(moves.at(-1).user,"player");
assert.equal(requests.length,sent);
assert.equal(moves.length,before+2);
// A free destination always needs a GM decision, even for an allowed spell.
// The headless GM has no dialog, so the real endpoint must decline.
scene.grid.units="ft";scene.grid.distance=5;target.x=200;
const warp=give("vortex-warp","spell");
assert.equal(await forceMovement(target,{sourceToken:source,item:warp,offset:[100,100,0]}),false);
assert.match(notices.at(-1),/confermato/);
const proposed=requests.at(-1);
game.user=gm;
const apply=(request,ask)=>receiveForcedMotion(target.actor,request,player,ask);
const unexpected=()=>assert.fail("Invalid proposal must not reach the GM dialog");
for(const patch of [{offset:[-5000,0,0]},{offset:[0,Infinity,0]},{offset:[300,100]},{feet:10},{itemId:blade.id}]){
  assert.equal(await apply({...proposed,...patch},unexpected),"gmBlocked");
}
assert.equal(await apply(proposed,()=>false),"declined");
assert.equal(await apply(proposed,()=>{target.x=210;return true;}),"gmBlocked");
target.x=200;
assert.equal(await apply(proposed,()=>{source.actor.items.delete(warp.id);return true;}),"gmBlocked");
source.actor.items.set(warp.id,warp);
assert.equal(moves.length,before+2);
assert.deepEqual(await apply(proposed,(title,body)=>{
  assert.equal(title,"vortex-warp");assert.match(body,/300, 300/);return true;
}),[300,300,0,"ground"]);
assert.equal(moves.length,before+3);
assert.equal(await apply(proposed,unexpected),"gmBlocked");
// Even if the target returns to the original square the bard cannot
// reuse a spent flourish on this turn.
target.x=200;target.y=200;
game.combat={id:"fight",round:3,turn:1,started:true,scene,combatants:[{tokenId:source.id}]};
assert.equal(await apply(request,unexpected),"gmBlocked");
blade.flags={"khuzoe-automations":{bladeFlourish:{flourishStamps:[
  {combatId:"fight",round:3,turn:1,tokenId:source.id}
]}}};
assert.deepEqual(await apply(request,unexpected),[440,200,0,"ground"]);
target.x=200;
assert.equal(await apply(request,unexpected),"gmBlocked");
assert.equal(moves.length,before+4);
console.log("Forced movement · player to GM, validated push/pull, blocked movement, stale requests, ownership and metric scenes OK");
