import assert from "node:assert/strict";
import {AsyncLocalStorage} from "node:async_hooks";
import {installBridge} from "../scripts/runtime/combat-bridge.mjs";
import {reactionOwner} from "../scripts/runtime/reaction-owner.mjs";
import {useRuntime} from "../scripts/runtime/provider.mjs";
import {activateCombat} from "../scripts/runtime/combat-provider.mjs";
import {flashOfGenius} from "../scripts/mf-gear-defense.mjs";
import {receiveOffer,continueRoll} from "../scripts/mf-offer.mjs";
const local=new AsyncLocalStorage(),gm={id:"gm",active:true,isGM:true},roller={id:"roller",active:true},owner={id:"owner",active:true};
const users=new Map([roller,owner,gm].map(u=>[u.id,u]));users.activeGM=gm;
const scene={id:"scene",tokens:new Map(),grid:{size:100,distance:5,units:"ft",measurePath:()=>({distance:20})}};
const docs=new Map();
globalThis.canvas={scene};globalThis.game={users,get user(){return local.getStore()??roller;}};
globalThis.fromUuid=async key=>docs.get(key);
const routes=new Map(),network=[];
globalThis.socketlib={registerModule:()=>({
 register:(name,fn)=>routes.set(name,fn),
 async executeAsUser(name,id,...params){
  const sender=game.user.id;
  network.push([name,id,params[0]?.actorUuid??params[0]]);
  return local.run(users.get(id),()=>routes.get(name).call({socketdata:{userId:sender}},...structuredClone(params)));
 }
})};
globalThis.Hooks={once(key,fn){if(key==="socketlib.ready")fn();},on(){}};
installBridge(()=>{},()=>{});
let used=false;
activateCombat({source:"khuzoe",hasUsedReaction:()=>used,canSee:()=>true,setReactionUsed:async a=>{assert.equal(a,art);used=true;},removeReactionUsed:async()=>{used=false;}});
useRuntime({utils:{actorUtils:{hasUsedReaction:()=>used},rollUtils:{addToRoll:async(roll,bonus)=>({...roll,total:roll.total+Number(bonus)})}}});
function spawn(id,ownership){
 const a={id,name:id,uuid:"Actor."+id,documentName:"Actor",items:new Map(),type:"character",ownership,
  testUserPermission(u){return (this.ownership[u.id]??this.ownership.default??0)>=3;},
  get isOwner(){return game.user.isGM||this.testUserPermission(game.user);},
  system:{attributes:{hp:{value:12}},abilities:{int:{mod:4}}},statuses:new Set(),getRollData(){return {}}};
 a.token={actor:a,parent:scene,uuid:"Token."+id,disposition:1,id,name:id};
 scene.tokens.set(id,a.token);docs.set(a.uuid,a);return a;
}
const art=spawn("Artificer",{owner:3,roller:3}),target=spawn("Target",{roller:3});
roller.character=target;owner.character=art;
const it={actor:art,id:"feat",uuid:art.uuid+".Item.1",name:"Flash of Genius",type:"feat",system:{uses:{max:4,spent:0}},
 async update(data){assert.equal(game.user,gm);this.system.uses.spent=data["system.uses.spent"];return this;}};
art.items.set(it.id,it);docs.set(it.uuid,it);
let dialogs=[],answer=true,progress=[],closed=0;
function element(type){
 return {style:{},setAttribute(){},add(){},append(node){if(type==="div"&&node?.type==="button")progress.push(node.textContent);},after(){},addEventListener(){},remove(){},childElementCount:0};
}
globalThis.document={body:element('body'),documentElement:{clientHeight:800,clientWidth:1200},createElement:element,getElementById:()=>null};
globalThis.Option=class {};
globalThis.foundry={utils:{randomID:()=>crypto.randomUUID()},applications:{api:{DialogV2:class {
 constructor(options){this.options=options;this.element={style:{},querySelector:()=>({...element(),selectedIndex:0})};}
 addEventListener(){}
 async render(){
   dialogs.push(game.user.id);
   if(answer==="wait")return;
   setTimeout(()=>{if(answer==="change")owner.active=false;this.options.buttons[answer===false?0:1].callback();},2);
 }
 async close(){closed++;}
}}}};
const test=(to=target,w={},kind="save")=>flashOfGenius({token:to.token,actor:to,workflow:w,config:{target:14}},kind,{total:11});
const reset=()=>{used=false;dialogs=[];network.length=0;it.system.uses.spent=0;answer=true;};
for(const from of [roller,gm,owner]){
 reset();const result=await local.run(from,()=>test(from===owner?art:target));
 assert.deepEqual(dialogs,["owner"]);assert.equal(result?.total,15);assert.equal(it.system.uses.spent,1);assert(used);
 assert.equal(network.filter(x=>x[2]==="mfOffer").length,Number(from!==owner));
}
reset();answer=false;assert.equal(await test(target,{},"skill"),undefined);assert.deepEqual(dialogs,["owner"]);assert.equal(it.system.uses.spent,0);assert(!used);
reset();answer="change";assert.equal(await test(target,{},"check"),undefined);assert.equal(it.system.uses.spent,0);assert(!used);
reset();assert.equal(await test(),undefined);assert.equal(dialogs.length,0);owner.active=true;
reset();owner.character=null;assert.equal(reactionOwner(art),null);assert.equal(await test(),undefined);assert.equal(dialogs.length,0);
art.ownership={default:3,owner:3};assert.equal(reactionOwner(art),"owner");
owner.character={id:"original"};art.token.actorId="original";art.ownership={roller:3,owner:3};assert.equal(reactionOwner(art),"owner");
owner.character=art;assert.equal(reactionOwner(spawn("npc",{})),gm.id);
assert.equal(await receiveOffer("mfOffer",{id:"misroute",options:["invalid"]},art,gm),null);assert.equal(dialogs.length,0);
reset();answer="wait";const w={phase:"checking"};
const pending=test(target,w);await new Promise(r=>setTimeout(r,325));
assert.deepEqual(dialogs,["owner"]);assert.deepEqual(progress,["Prosegui ›"]);
continueRoll(w);assert.equal(await pending,undefined);
assert.equal(it.system.uses.spent,0);assert(!used);assert.equal(closed,1);
assert.deepEqual(network.filter(x=>x[0]==="khuzoeCombat").map(x=>x.slice(1)),[["owner","mfOffer"],["owner","mfClose"]]);
console.log("Flash of Genius · GM, due giocatori, consenso, rifiuto, passaggio, scadenza, PG condiviso e trasformato, recapito e consumo OK");
