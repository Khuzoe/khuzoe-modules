import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {dialogUtils, registerChoices} from "../scripts/runtime/choices.mjs";
import {markedTargets, pickSceneTargets} from "../scripts/runtime/scene-targets.mjs";

const scene = {id: "local", tokens: new Map()};
const user = {id: "me", isGM: false, active: true};
const remote = {id: "other", isGM: false, active: true};
globalThis.game = {user, users: new Map([[user.id, user], [remote.id, remote]])};
globalThis.canvas = {scene};
const events = new Map();
globalThis.Hooks = {
  on(k,fn) { assert.ok(!events.has(k)); events.set(k,fn); return fn; },
  off(k,fn) { assert.equal(events.get(k),fn); events.delete(k); },
  callAll(k,...args) { events.get(k)?.(...args); }
};
const source = await readFile(new URL("../../../../App/resources/app/client/canvas/placeables/tokens/targets.mjs",import.meta.url),"utf8");
const UserTargets = Function("Hooks","return "+source.slice(source.indexOf("class UserTargets extends Set")))(Hooks);
user.targets = new UserTargets(user);
remote.targets = new UserTargets(remote);
function token(id, extra={}) {
  const d = {id, actor: {}, object: {visible:true}, name:"secret-"+id, parent:scene, ...extra};
  scene.tokens.set(id,d);
  return {id,document:d};
}
const a=token("a"),b=token("b"),c=token("c"),hidden=token("h",{hidden:true}),fog=token("f",{object:{visible:false}});
const stale={...a,document:{...a.document}};
let interact, opens=0;
globalThis.foundry={utils:{escapeHTML:s=>s.replaceAll("<","&lt;")},applications:{api:{DialogV2:{
  async wait(cfg) {
    opens++;
    assert.equal(cfg.modal,false);
    assert.doesNotMatch(cfg.content, /secret-|<select|checkbox|<option/);
    const label={},button={};
    const app={element:{querySelector:s=>s.includes("button")?button:label},close(){this.closed=true;}};
    cfg.render({},app);
    return interact({cfg,app,button,label,submit:cfg.buttons[0].callback});
  }
}}}};
const ballista={title:"Ballista",sceneId:scene.id,max:1};
for(const t of [a,hidden,fog,stale]) user.targets.add(t);
assert.deepEqual(markedTargets(scene),["a"]);
assert.deepEqual(await pickSceneTargets(ballista,true),["a"]);
assert.equal(opens,0);
user.targets.clear();
interact=({button,label,submit})=>{
  assert.equal(button.disabled,true);
  user.targets.add(b);
  assert.equal(button.disabled,false);
  assert.equal(label.textContent,"1 bersaglio valido");
  user.targets.add(c);
  assert.equal(button.disabled,true);
  user.targets.delete(c);
  return submit();
};
assert.deepEqual(await pickSceneTargets(ballista,true),["b"]);
assert.equal(events.size,0);
user.targets.add(c);
assert.deepEqual(await pickSceneTargets({...ballista,max:10},true),["b","c"]);
const select=(docs,opts)=>dialogUtils.selectTargetDialog("Reazione","Scegli sulla mappa",docs,opts);
interact=({submit,button})=>{
  assert.equal(button.disabled,true);
  user.targets.add(a);
  assert.equal(button.disabled,false);
  return submit();
};
assert.equal((await select([a.document,hidden.document])).result,a.document);
interact=({submit})=>submit();
assert.deepEqual((await select([a.document,b.document,c.document],{type:"multiple",maxAmount:2})),null);
assert.deepEqual((await select([a.document,b.document],{type:"multiple",maxAmount:2})).result,[b.document,a.document]);
assert.deepEqual(user.targets.ids,["b","c","a"]);
interact=({cfg})=>cfg.buttons[1].callback();
assert.equal(await select([a.document]),null);
user.targets.clear();
interact=({submit})=>submit();
assert.deepEqual(await select([a.document],{type:"multiple",allowEmpty:true}),{result:[]});
assert.equal(await select([a.document],{type:"multiple"}),null);
interact=({app})=>{Hooks.callAll("canvasTearDown");assert.ok(app.closed);return ["a"];};
assert.equal(await select([a.document]),null);
assert.equal(events.size,0);
assert.equal(await pickSceneTargets({...ballista,sceneId:"elsewhere"}),null);
let endpoint, reply;
const socket={register(name,fn){assert.equal(name,"khuzoeChoice");endpoint=fn;},
  async executeAsUser(name,id,payload) {
    assert.equal(id,remote.id);
    assert.ok(!JSON.stringify(payload).includes("secret-"));
    game.user=remote;
    try{return reply??await endpoint(structuredClone(payload));}finally{game.user=user;}
  }};
globalThis.socketlib={registerModule:()=>socket};
registerChoices();
remote.targets.add(a);
interact=({submit})=>submit();
const request=()=>select([a.document,b.document],{userId:remote.id});
assert.equal((await request()).result,a.document);
for(reply of [["c"],["b","a"],["a","a"],{id:"a"},["missing"]])assert.equal(await request(),null);
reply=null;
interact=({submit})=>{const ids=submit();scene.tokens.delete("a");return ids;};
assert.equal(await request(),null);
assert.equal(events.size,0);
const amount={type:"selectAmount",maxAmount:3};
assert.deepEqual((await select([b.document],amount)).result,[{document:b.document,value:3}]);
foundry.applications.api.DialogV2.wait=async()=>[2,1];
assert.deepEqual((await select([b.document,c.document],amount)).result,[{document:b.document,value:2},{document:c.document,value:1}]);
console.log("Scene targeting · preselection, changes, max, permissions, remote, cancellation, projectiles OK");
