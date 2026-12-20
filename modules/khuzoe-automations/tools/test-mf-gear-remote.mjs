import assert from "node:assert/strict";
import {actor,scene,json,Item} from "./native-flow-harness.mjs";
import {counterSpell,absorb,registerReactions} from "../scripts/engine/reactions.mjs";
import {predict} from "../scripts/runtime/combat-core.mjs";
import {used} from "../scripts/runtime/combat-bridge.mjs";
import {continueRoll,installOffers,receiveOffer,receiveControl} from "../scripts/mf-offer.mjs";
const gm=Object.assign(game.user,{active:true,isGM:true}),player={active:true,id:"defender",isGM:false,targets:new Set()};
game.users.set(gm.id,gm);game.users.set(player.id,player);game.users.activeGM=gm;
let settings,preference=true;
game.settings.register=(ns,key,opts)=>{if(key==="offerReactions")settings=opts;};
game.settings.get=(ns,key)=>key==="offerReactions"&&preference;
registerReactions(()=>true);
assert.equal(settings.default,true);
let answers=[],prompts=[],packets=[],intercept;
globalThis.document={body:{},documentElement:{clientWidth:1024,clientHeight:768},createElement:()=>({style:{},setAttribute(){},add(){},append(){}})};
globalThis.Option=class {};
foundry.applications={api:{DialogV2:class {
 constructor(options){
   this.options=options;
   this.element={style:{},querySelector:()=>({selectedIndex:player.character.items.has("absorb-elements")?1:0,style:{},after(){}})};
 }
 addEventListener(){}
 async render(){
   prompts.push(game.user.id);
   const answer=answers.shift();
   setTimeout(()=>{if(typeof answer==="function")answer();this.options.buttons[answer===false?0:1].callback();},2);
 }
 async close(){}
}}};
installOffers(async(user,action,packet)=>{
 const sender=game.user;
 packets.push(action);
 game.user=game.users.get(user);
 try{
   if(action==="mfClaim"||action==="mfClose")return receiveControl(action,packet,sender);
   await intercept?.(action,packet);
   return await receiveOffer(action,structuredClone(packet),player.character,sender);
 }finally{game.user=sender;}
});
const spell=id=>{
 const raw=json("../packData/khuzoe-spells-2014/Shield_KhzShieldSpell01.json");
 raw.name=raw._id=raw.system.identifier=id;
 raw.system.level=id==="counterspell"?3:1;
 raw.flags={};raw.effects=[];
 const activity=raw.system.activities.KhzShieldCast001;
 activity.effects=[];activity.name=id;
 if(id==="counterspell")activity.roll={formula:"1d20 + @mod",prompt:false};
 delete activity.midiProperties;
 return raw;
};
function newActor(id,disposition,spellId){
 const a=actor(id);
 a.documentName="Actor";
 a.token.disposition=disposition;
 a.system.spells={spell1:{level:1,value:2},spell3:{level:3,value:1}};
 if(spellId){
   const item=new Item(spell(spellId),{parent:a});a.items.set(item.id,item);
 }
 scene.tokens.set(id,a.token);
 return a;
}
function setup(spellId="absorb-elements"){
 game.user=gm;
 settings.onChange(true);packets=[];answers=[];prompts=[];intercept=null;
 game.combat={id:"test",round:1,turn:0,started:true};
 scene.tokens=new Map();canvas.tokens=scene.tokens;
 scene.grid={size:100,measurePath:()=>({distance:30})};
 const source=newActor("caster",-1,"heat-metal"),a=newActor("target",1,spellId);
 a.testUserPermission=u=>u.id===player.id;a.hasPlayerOwner=true;player.character=a;
 const hp={value:20,max:20,temp:3};
 const d=predict({before:hp,damageDetail:[{type:"fire",value:9},{type:"cold",value:4}]},hp,13);
 const w={actor:source,token:source.token,item:source.items.get("heat-metal"),castData:{castLevel:1},workflowOptions:{}};
 const hit=()=>absorb(a.token,{workflow:w,damageItem:d});
 return {a,source,d,w,hit};
}
{
 const {hit,d,a}=setup();
 await hit();await hit();
 assert.deepEqual(prompts,[player.id]);
 assert.deepEqual(packets,["mfAbsorb","mfClaim"]);
 assert.equal(a.system.spells.spell1.value,1);
 assert.equal(used(a,"reaction"),true);
 assert.equal(a.effects.size,2);
 assert.equal(d.newHP,15);
 assert.equal(d.newTempHP,0);
}
for(const mode of ["skip","decline","disabled","moved","lostSlot","immune","wrongOwner","malformed","changeDamage","replay","inactive"]){
 const {hit,w,d,a}=setup();
 if(mode==="skip")answers=[()=>continueRoll(w)];
 if(mode==="decline")answers=[false];
 if(mode==="disabled")settings.onChange(false);
 if(mode==="moved")answers=[()=>scene.tokens.delete(a.id)];
 if(mode==="lostSlot")answers=[()=>a.system.spells.spell1.value=0];
 if(mode==="immune")answers=[()=>a.system.traits={di:{value:new Set(["fire"])}}];
 if(mode==="wrongOwner")answers=[()=>a.testUserPermission=()=>false];
 if(mode==="changeDamage")answers=[()=>d.damageDetail[0].value=3];
 if(mode==="malformed")intercept=(_action,p)=>p.elements=["poison"];
 if(mode==="replay")intercept=(_action,p)=>receiveControl("mfClose",{id:p.id},gm);
 if(mode==="inactive")intercept=()=>settings.onChange(false);
 await hit();
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(used(a,"reaction"),false,mode);
 assert.equal(a.effects.size,0,mode);
 assert.equal(d.newHP,10,mode);
 assert.equal(a.system.spells.spell1.value,mode==="lostSlot"?0:2,mode);
 if(["disabled","malformed","replay","inactive"].includes(mode))assert.deepEqual(prompts,[],mode);
}
for(const decline of [true,false]){
 const {a,w}=setup("counterspell");
 newActor("other",1,"counterspell");
 answers=[decline?false:()=>continueRoll(w),true];
 await counterSpell(w);
 await new Promise(resolve=>setTimeout(resolve,8));
 assert.deepEqual(prompts,decline?[gm.id,player.id]:[gm.id]);
 assert.equal(!!w.aborted,decline);
 assert.equal(a.system.spells.spell3.value,decline?0:1);
}
console.log("Reazioni remote · preferenze, rifiuto, annullamento, pagamento, resistenza e controincantesimo OK");
