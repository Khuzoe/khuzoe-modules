import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

globalThis.foundry={applications:{api:{ApplicationV2:class{}}}};
const {xpMembers,xpPlan,grantXP,openPartyXP}=await import("../scripts/party-xp.mjs");
const {newLevels,xpAdvancement}=await import("../scripts/xp-chat.mjs");
const read=file=>readFileSync(new URL("../"+file,import.meta.url),"utf8");
const it=JSON.parse(read("lang/it.json")).KTS;

function setup() {
  const writes=[],messages=[],roster=[],actors=new Map(),tokens=new Map();
  const character=(id,xp)=>({id,uuid:"Actor."+id,name:id,type:"character",system:{details:{xp:{value:xp}}},
    canUserModify:()=>true});
  const a=character("a",120), b=character("b",400), npc=character("dragon",25000);
  npc.type="npc";
  for (const actor of [a,npc,b]) {
    roster.push(actor.uuid);
    actors.set(actor.id,actor);
  }
  globalThis.game={user:{isGM:true,name:"GM"},settings:{get:()=>roster},actors,scenes:new Map([["s",{tokens}]]),
    i18n:{lang:"it",format:(key,data)=>it[key.slice(4)].replace(/\{(\w+)\}/g,(_,k)=>data[k])}};
  globalThis.CONST={CHAT_MESSAGE_STYLES:{OTHER:0}};
  foundry.applications.handlebars={async getTemplate(path){
    assert.equal(path,"modules/khuzoe-token-stats/templates/xp-chat.hbs");
    return data=>data;
  }};
  globalThis.CONFIG={DND5E:{maxLevel:5,CHARACTER_EXP_LEVELS:[0,300,900,2700,6500]},
    ChatMessage:{documentClass:{async create(data){messages.push(data);return data;}}},
    Actor:{documentClass:{async updateDocuments(changes) {
    writes.push(changes);
    return changes.map(change=>{
      const actor=actors.get(change._id);
      actor.system.details.xp.value=change["system.details.xp.value"];
      return actor;
    });
  }}}};
  const plan=(amount=15,each=false)=>xpPlan([...xpMembers().values()],amount,each);
  return {a,b,npc,roster,tokens,character,writes,messages,plan};
}

test("the XP tool uses each eligible roster character once, even off scene",async()=>{
  const {a,b,npc,roster,tokens,writes,plan}=setup();
  tokens.set("linked",{actor:a,name:"Alias"});
  roster.push(a.uuid,"Actor.absent","Scene.s.Token.linked");
  assert.deepEqual([...xpMembers().keys()],[a.uuid,b.uuid]);
  const award=plan();
  assert.equal(award.remainder,1);
  assert.deepEqual([...award.awards.values()].map(row=>row.delta),[8,7]);
  assert.deepEqual(await grantXP(award),{updated:2,expected:2});
  assert.deepEqual(writes,[[{_id:"a","system.details.xp.value":128},{_id:"b","system.details.xp.value":407}]]);
  assert.equal(npc.system.details.xp.value,25000);
});

test("per character, subset and small split previews match the actual XP updates",async()=>{
  const {a,b,plan,writes}=setup();
  const each=plan(100,true);
  assert.equal(each.total,200);
  assert.deepEqual([...each.awards.values()].map(row=>row.next),[220,500]);
  await grantXP(each);
  await grantXP(xpPlan([xpMembers().get(b.uuid)],19,false));
  assert.deepEqual(writes[1],[{_id:"b","system.details.xp.value":519}]);
  await grantXP(plan(1));
  assert.deepEqual(writes[2],[{_id:a.id,"system.details.xp.value":221}]);
});

test("invalid or unsafe amounts and an empty selection cannot generate awards",()=>{
  const {plan}=setup();
  for (const amount of [0,-5,0.5,NaN,Infinity,"100",Number.MAX_SAFE_INTEGER+1]) assert.equal(plan(amount),null);
  assert.equal(plan(Number.MAX_SAFE_INTEGER,true),null);
  assert.equal(xpPlan([],1,false),null);
  assert.equal(xpPlan([xpMembers().get("Actor.a")],Number.MAX_SAFE_INTEGER,false),null);
});

test("a stale preview, lost permission, roster removal or non-GM cannot write any XP",async()=>{
  for (const change of [
    ({b})=>b.system.details.xp.value++,
    ({b})=>b.canUserModify=()=>false,
    ({roster})=>roster.pop(),
    ()=>game.user.isGM=false
  ]) {
    const data=setup(),award=data.plan();
    change(data);
    assert.equal(await grantXP(award),null);
    assert.equal(data.writes.length,0);
  }
  assert.equal(xpMembers().size,0);
  assert.equal(await openPartyXP(),undefined);
});

test("independent tokens receive XP through their own actor without changing the base actor",async()=>{
  const {a,character,roster,tokens,writes,plan}=setup();
  const token=character(a.id,25);
  token.isToken=true;
  token.uuid="Scene.s.Token.t.Actor.a";
  token.update=async data=>{token.system.details.xp.value=data["system.details.xp.value"];return token;};
  tokens.set("t",{actor:token,name:"Independent"});
  roster.splice(0,1,"Scene.s.Token.t");
  assert.equal(xpMembers().get(token.uuid).name,"Independent");
  assert.deepEqual(await grantXP(plan(30,true)),{updated:2,expected:2});
  assert.equal(token.system.details.xp.value,55);
  assert.equal(a.system.details.xp.value,120);
  assert.equal(writes[0].length,1);
  token.update=async()=>undefined;
  assert.deepEqual(await grantXP(plan(10,true)),{updated:1,expected:2});
});

test("one public card reports confirmed shares, new levels and no individual XP balances",async()=>{
  const {a,b,plan,messages}=setup();
  a.system.details.level=1;
  b.system.details.level=2;
  await grantXP(plan(1501));
  assert.equal(messages.length,1);
  const [{content,speaker,style}]=messages;
  assert.deepEqual(speaker,{alias:"GM"});
  assert.equal(style,CONST.CHAT_MESSAGE_STYLES.OTHER);
  assert.equal(content.total,"1.501");
  assert.deepEqual(content.members.map(m=>[m.name,m.gain,m.level]),[
    ["a","751","Livello 2 disponibile"],["b","750","Livello 3 disponibile"]
  ]);
  assert.deepEqual(content.members.map(m=>m.progress),[
    {target:3,percent:95,label:"Verso il livello 3"},
    {target:4,percent:13,label:"Verso il livello 4"}
  ]);
  assert.ok(content.members.every(m=>!("xp" in m) && !("next" in m)));
  assert.equal(a.system.details.level,1);
  assert.equal(b.system.details.level,2);
  await grantXP(plan(1));
  assert.equal(messages[1].content.members.length,1);
  assert.equal(messages[1].content.members[0].level,null);
  assert.deepEqual(messages[1].content.members[0].progress,{target:3,percent:95,label:"Verso il livello 3"});
});

test("level boundaries use prepared values, system progression, pending advances and the level cap",async()=>{
  const {a,plan,messages}=setup();
  const member={actor:a,level:1,xp:120,threshold:300};
  assert.equal(newLevels(member,299),null);
  assert.deepEqual(newLevels(member,300),{first:2,last:2});
  assert.equal(newLevels({...member,xp:300},899),null);
  assert.deepEqual(newLevels({...member,xp:300},2700),{first:3,last:4});
  assert.equal(newLevels({...member,level:5,threshold:Infinity},100000),null);
  assert.equal(newLevels({...member,level:3,threshold:2700},2600),null);
  assert.deepEqual(newLevels({...member,threshold:260},260),{first:2,last:2});
  a.getLevelExp=level=>[0,300,800,2300,6000][level];
  await grantXP(plan(680,true));
  assert.equal(messages[0].content.members[0].level,"Livelli 2–3 disponibili");
  assert.deepEqual(newLevels(member,100000),{first:2,last:5});
});

test("the progress bar measures the current XP band including overflow and pending levels",()=>{
  const {a}=setup();
  const member={actor:a,level:1,xp:120,minimum:0,threshold:300};
  const bar=next=>xpAdvancement(member,next).progress;
  assert.deepEqual(bar(150),{target:2,percent:50});
  assert.deepEqual(bar(299),{target:2,percent:99});
  assert.deepEqual(bar(300),{target:3,percent:0});
  assert.deepEqual(bar(600),{target:3,percent:50});
  assert.deepEqual(bar(1800),{target:4,percent:50});
  assert.deepEqual(xpAdvancement({...member,xp:1000},1800),{levels:null,progress:bar(1800)});
  assert.deepEqual(bar(6500),{target:null,percent:100});
  assert.deepEqual(xpAdvancement({...member,level:5,threshold:Infinity},8000).progress,bar(6500));
});

test("prepared XP bounds take priority and missing or inconsistent bands omit the bar",()=>{
  const {a}=setup();
  const member={actor:a,level:2,xp:250,minimum:200,threshold:600};
  assert.deepEqual(xpAdvancement(member,300).progress,{target:3,percent:25});
  assert.deepEqual(xpAdvancement({...member,minimum:350},300).progress,{target:3,percent:0});
  assert.equal(xpAdvancement({...member,threshold:Infinity},300).progress,null);
  assert.equal(xpAdvancement({...member,minimum:700},300).progress,null);
});

test("no card on stale or failed awards, partial awards show only the saved amount",async()=>{
  const {a,b,messages,plan}=setup();
  const stale=plan();
  a.system.details.xp.value++;
  await grantXP(stale);
  CONFIG.Actor.documentClass.updateDocuments=async()=>[];
  await grantXP(plan());
  assert.equal(messages.length,0);
  CONFIG.Actor.documentClass.updateDocuments=async changes=>{
    b.system.details.xp.value=changes[1]["system.details.xp.value"];
    return [b];
  };
  await grantXP(plan(15));
  assert.equal(messages.length,1);
  assert.equal(messages[0].content.total,"7");
  assert.deepEqual(messages[0].content.members.map(m=>m.name),["b"]);
});

test("chat errors never retry or invalidate completed updates",async t=>{
  const {a,plan,writes}=setup();
  t.mock.method(console,"warn",()=>{});
  CONFIG.ChatMessage.documentClass.create=async()=>{throw new Error("offline");};
  assert.deepEqual(await grantXP(plan()),{updated:2,expected:2,chatFailed:true});
  assert.equal(writes.length,1);
  assert.equal(a.system.details.xp.value,128);
});

test("XP labels, template and styles ship for both languages",()=>{
  const manifest=JSON.parse(read("module.json"));
  assert.ok(manifest.styles.includes("styles/token-stats.css"));
  assert.match(read("styles/token-stats.css"),/^@import url\("\.\/party-xp\.css"\);/m);
  assert.match(read("styles/party-xp.css"),/dialog#khuzoe-token-stats-xp/);
  assert.match(read("templates/party-xp.hbs"),/<img [^>]*width="35" height="35"/);
  assert.match(read("templates/xp-chat.hbs"),/<progress [^>]*value="{{progress.percent}}" max="100"/);
  const source=read("templates/party-xp.hbs")+read("scripts/party-xp.mjs")+read("templates/xp-chat.hbs")+read("scripts/xp-chat.mjs");
  for (const {path} of manifest.languages) {
    const dictionary=JSON.parse(read(path)).KTS;
    for (const [,key] of source.matchAll(/(?:KTS\.|tr\(")(\w+)/g)) assert.ok(dictionary[key],key);
    for (const key of ["xpLevel","xpLevels"]) assert.ok(dictionary[key],key);
  }
});
