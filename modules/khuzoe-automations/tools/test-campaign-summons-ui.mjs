import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {readFile, mkdtemp, rm} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";

// Use a real DOM for the same forms, buttons, drag events and FormData used by the Item sheet.
async function exercise() {
  const check = (v, message) => { if (!v) throw Error(message); };
  try {
    const {configureSummon, planSummon} = await import("/scripts/summon-dialog.mjs");
    const {ACTIONS, MODULE} = await import("/scripts/summon-profiles.mjs");
    const {SummonPlacementPreview} = await import("/scripts/summon-placement.mjs");
    const {interceptSummon} = await import("/scripts/campaign-summons.mjs");
    const {manageSummons} = await import("/scripts/summon-commands.mjs");
    const a = {name:"Driade",uuid:"Actor.dryad",documentName:"Actor",visible:true};
    const b = {name:"Spirito",uuid:"Compendium.fey.test.Actor.spirit",documentName:"Actor",visible:true};
    const t = {uuid:"Scene.cast.Token.flame",documentName:"Token",texture:{src:"tokens/fire.webm"}};
    const models = new Map([a,b,t].map(x => [x.uuid,x]));
    window.canvas={tokens:{controlled:[{document:t}]}};
    let list = [], interact;
    window.fromUuid = async uuid => models.get(uuid);
    window.game = {user:{isGM:true},world:{id:"world"},actors:[a],settings:{get:()=>list,set:(_m,_k,v)=>{list=v;}}};
    window.ui = {notifications:{warn:message=>{throw Error(message);}}};
    window.foundry = {applications:{
      apps:{FilePicker:{implementation: class {constructor(o){this.options=o;} browse(){this.options.callback("tokens/custom-hand.webp");}}}},
      ux:{TextEditor:{implementation:{getDragEventData:e=>JSON.parse(e.dataTransfer.getData("text/plain"))}}},
      api:{DialogV2:{async wait(options) {
        const el = document.createElement("section"); el.innerHTML = "<form>" + options.content + "</form>"; document.body.append(el);
        const dialog = {element:el}; options.render(null,dialog);
        const action = await interact(el);
        const result = options.buttons.find(x=>x.action===action).callback(null,null,dialog);
        el.remove(); return result;
      }}}
    }};
    const item = {uuid:"Actor.caster.Item.spell",name:"Summon Fey",flags:{},isOwner:true,async setFlag(m,k,v){(this.flags[m]??={})[k]=v;}};
    interact = async el => {
      el.querySelector('[name="source"]').value=a.uuid;
      await el.querySelector("[data-add]").onclick();
      const dt=new DataTransfer(); dt.setData("text/plain",JSON.stringify({type:"Actor",uuid:b.uuid}));
      const target=el.querySelector("[data-links]");
      target.dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true}));
      await new Promise(resolve=>setTimeout(resolve,0));
      const options=target.querySelectorAll("select");
      check(options.length===2,"Modello del mondo e modello dal compendio");
      options[1].value="tricksy"; options[1].dispatchEvent(new Event("change"));
      return "ok";
    };
    await configureSummon(item,{key:"spirit"});
    let linked=item.flags[MODULE].summonConfig.actors;
    check(linked.length===2 && linked[1].mode==="tricksy" && list[0].actors.includes(b.uuid),"Associazione e autorizzazione del GM");
    interact=async el=>{el.querySelector("[data-links] button").click();return "cancel";};
    await configureSummon(item,{key:"spirit"});
    check(item.flags[MODULE].summonConfig.actors.length===2,"Annulla conserva la configurazione originale");
    interact=async el=>{el.querySelector("[data-links] button").click();return "ok";};
    await configureSummon(item,{key:"spirit"});
    linked=item.flags[MODULE].summonConfig.actors;
    check(linked.length===1 && linked[0].uuid===b.uuid,"Rimozione selettiva");
    interact=async el=>{
      check(!el.querySelector('[name="source"]'),"La Mano richiede soltanto un’immagine");
      el.querySelector("[data-token]").click();
      check(el.querySelector('[name="hand"]').value===t.texture.src,"Immagine dal token selezionato sulla scena");
      el.querySelector("[data-image]").click();
      check(el.querySelector("[data-preview] img").getAttribute("src")==="tokens/custom-hand.webp","Anteprima del token scelto");
      return "ok";
    };
    await configureSummon(item,{key:"hand"});
    check(item.flags[MODULE].summonConfig.images.hand==="tokens/custom-hand.webp","Salvataggio immagine sulla capacità");
    interact=async el=>{
      check(el.querySelectorAll("[data-image]").length===4,"Un’immagine per cannone");
      const dt=new DataTransfer(); dt.setData("text/plain",JSON.stringify({type:"Token",uuid:t.uuid}));
      el.querySelector('[data-slot="flame"]').dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true}));
      await new Promise(resolve=>setTimeout(resolve,0));
      check(el.querySelector('[data-preview="flame"] video').getAttribute("src")===t.texture.src,"Trascinamento del token animato");
      el.querySelector('[name="ballista"]').value="tokens/ballista.webp"; return "ok";
    };
    await configureSummon(item,{key:"cannon"});
    check(item.flags[MODULE].summonConfig.images.flame===t.texture.src && item.flags[MODULE].summonConfig.images.ballista==="tokens/ballista.webp","Immagini distinte");
    const scene = {id:"map", grid:{size:100, sizeX:100, sizeY:100}};
    Object.assign(canvas,{scene, controls:new PIXI.Container(), stage:{pivot:{x:0,y:0}}, dimensions:{distance:5}});
    const events = new Map();
    window.Hooks = {
      on(name, fn) { if (!events.has(name)) events.set(name,new Set()); events.get(name).add(fn); return fn; },
      off(name, fn) { events.get(name)?.delete(fn); },
      callAll(name, ...args) { for (const fn of events.get(name) ?? []) fn(...args); }
    };
    const images = [];
    foundry.canvas = {loadTexture: async src => { images.push(src); return PIXI.Texture.WHITE; }};
    foundry.utils = {randomID: () => "preview-test"};
    const owner = {uuid:"Actor.caster", isOwner:true, system:{spells:{}}, items:new Map(), getActiveTokens:()=>[]};
    for (const name of ["Fortified Position","Sistema Elettrico Ridondante"]) owner.items.set(name,{name});
    Object.assign(item,{id:"cannon", type:"feat", actor:owner, name:"T.R.O.I.A.", system:{identifier:"create-eldritch-cannon", uses:{spent:0,max:"2"}}});
    item.flags.cat = {automation:{source:MODULE}}; owner.items.set(item.id,item); game.actors = new Map([[owner.uuid,owner]]);
    interact = async el => {
      el.querySelector('[name="mode"]').value = "ballista";
      el.querySelector('[name="second"]').value = "flame";
      return "ok";
    };
    let points;
    window.cat = {utils:{crosshairUtils:{aimCrosshair: async options => {
      check(options.crosshairsConfig.size===1.25 && options.crosshairsConfig.resolution===4 && options.crosshairsConfig.shape==="rect","Mirino da mezza casella");
      return points.shift()();
    }}}};
    const firstPoint = () => ({x:125,y:175});
    function checkFirstMarker() {
      const marker=canvas.controls.children[0], outline=marker.children[0].geometry.graphicsData[0].shape;
      check(canvas.controls.children.length===1 && marker.x===100 && marker.y===150,"Prima torretta visibile durante il secondo mirino");
      check(outline.width===50 && outline.height===50 && marker.eventMode==="none","Sagoma fisica da 50 px su griglia da 100 px");
      check(marker.children.some(c=>c instanceof PIXI.Text && c.text==="1"),"Numero di piazzamento");
    }
    points = [firstPoint, () => { checkFirstMarker(); return {x:275,y:325}; }];
    const previews = new SummonPlacementPreview(scene,item.uuid,"cast-a");
    const plan = await planSummon(item,{key:"cannon"},8,previews);
    check(plan.placements.length===2 && canvas.controls.children.length===2 && images[0]==="tokens/ballista.webp","Entrambe le immagini al posto scelto");
    check(canvas.controls.children[1].children.some(c=>c instanceof PIXI.Sprite && !(c instanceof PIXI.Text)),"Illustrazione della torretta");
    const drawn = (index, request) => Hooks.callAll("drawToken",{document:{parent:scene},actor:{flags:{[MODULE]:{campaignSummon:{item:item.uuid,placement:{index,request}}}}}});
    drawn(0,"another-cast");
    check(canvas.controls.children.length===2,"Indipendenza tra lanci");
    drawn(1,"cast-a");
    previews.finish();
    checkFirstMarker();
    drawn(0,"cast-a");
    check(!canvas.controls.children.length && !events.get("drawToken").size,"Sostituzione individuale anche dopo la risposta del GM");

    let cancelled = false;
    points = [firstPoint, () => { checkFirstMarker(); cancelled=true; return {cancelled:true}; }];
    interceptSummon({id:ACTIONS.cast,item},{});
    for (let i=0;i<30 && (!cancelled || canvas.controls.children.length);i++) await new Promise(resolve=>setTimeout(resolve,5));
    check(cancelled && !canvas.controls.children.length && !events.get("drawToken").size && item.system.uses.spent===0,"Annullamento dalla scheda senza token o risorse spese");
    const reply = Promise.withResolvers(), warnings = [];
    let sent = false;
    game.user = {id:"player",isGM:false};
    game.users = new Map(); game.users.activeGM = {id:"gm",isGM:true};
    const {khuzoeLog} = await import("/scripts/diagnostics.mjs");
    khuzoeLog.warn = message => warnings.push(message);
    window.socketlib = {registerModule: () => ({register() {}, executeAsUser: () => {sent=true; return reply.promise;}})};
    points = [firstPoint,()=>({x:275,y:325})];
    interceptSummon({id:ACTIONS.cast,item},{});
    for (let i=0;i<30 && !sent;i++) await new Promise(resolve=>setTimeout(resolve,5));
    check(sent && canvas.controls.children.length===2,"Anteprime durante l’attesa del GM");
    reply.resolve({error:"Usi esauriti"});
    for (let i=0;i<30 && !warnings.length;i++) await new Promise(resolve=>setTimeout(resolve,5));
    check(warnings.includes("Usi esauriti") && !canvas.controls.children.length && !events.get("drawToken").size,"Pulizia dopo il rifiuto della risorsa");
    const turret = id => ({id,uuid:"Actor."+id,name:"Torretta",system:{attributes:{hp:{value:12}}},
      flags:{[MODULE]:{campaignSummon:{owner:owner.uuid,key:"cannon"}}}});
    const live=turret("live"), missing=turret("missing"), other=turret("other");
    for (const actor of [live,missing,other]) game.actors.set(actor.id,actor);
    scene.tokens=new Map([["active",{actorId:live.id}]]);
    game.scenes=new Map([[scene.id,scene],["elsewhere",{tokens:[{actorId:other.id}]}]]);
    interact=async el=>{
      const action=el.querySelector('[name="action"]'), choice=el.querySelector('[name="summon"]');
      const change=value=>{action.value=value;action.dispatchEvent(new Event("change"));};
      check(action.value==="command" && choice.options.length===1 && choice.value===live.uuid,"Comanda elenca le torrette in scena");
      change("dismiss");
      check([...choice.options].some(o=>o.value===missing.uuid && o.text.includes("senza token")),"Congeda include la torretta cancellata");
      check([...choice.options].some(o=>o.value===other.uuid && o.text.includes("altra scena")),"Congeda include un’altra scena");
      change("redeploy");
      check(choice.options.length===1 && choice.value===missing.uuid,"Ripiazza propone solo la torretta senza token");
      return "cancel";
    };
    await manageSummons(item,{key:"cannon"});
    let load;
    foundry.canvas.loadTexture=()=>new Promise(resolve=>{load=resolve;});
    const pending = new SummonPlacementPreview(scene,item.uuid,"cast-b");
    pending.add(0,firstPoint(),"slow.webp",{width:2,height:1});
    const marker=canvas.controls.children[0];
    check(marker.x===25 && marker.y===125,"Anteprima rettangolare centrata");
    Hooks.callAll("canvasTearDown");
    load(PIXI.Texture.WHITE); await Promise.resolve();
    check(marker.destroyed && !canvas.controls.children.length && !events.get("canvasTearDown").size,"Cambio scena durante il caricamento");
    document.documentElement.dataset.result="passed";
  } catch(e) { document.documentElement.dataset.result="failed"; document.body.append(e.stack); }
}

const pixi = ["../../../../","../../../../../"].map(base => new URL(base+"App/resources/app/node_modules/pixi.js/dist/pixi.min.js",import.meta.url)).find(existsSync);
assert.ok(pixi,"Serve PixiJS dell'installazione di Foundry.");
const server = createServer(async (req,res) => {
  const url = new URL(req.url,"http://127.0.0.1").pathname;
  if (url === "/") { res.setHeader("Content-Type","text/html; charset=utf-8"); res.end(`<!doctype html><body><script src="/pixi.js"></script><script type="module">(${exercise})()</script></body>`); return; }
  if (url === "/pixi.js") { res.setHeader("Content-Type","text/javascript"); res.end(await readFile(pixi)); return; }
  if (!/^\/scripts\/(?:[a-z\d-]+\/)*[a-z\d-]+\.mjs$/.test(url)) {res.writeHead(404).end();return;}
  try { const file=await readFile(new URL(".."+url,import.meta.url)); res.setHeader("Content-Type","text/javascript");res.end(file); }
  catch {res.writeHead(404).end();}
});
const profile = await mkdtemp(path.join(tmpdir(),"khuzoe-summons-ui-"));
try {
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const browser=spawn(process.env.KHUZOE_TEST_BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    ["--headless","--disable-gpu","--disable-background-networking","--no-first-run","--no-default-browser-check",
      "--user-data-dir="+profile,"--virtual-time-budget=7000","--dump-dom","http://127.0.0.1:"+server.address().port+"/"],{windowsHide:true});
  let html="",log="";
  browser.stdout.on("data",b=>{html+=b;});browser.stderr.on("data",b=>{log+=b;});
  const timeout=setTimeout(()=>browser.kill(),30000);
  try {
    const exit=await new Promise((resolve,reject)=>{browser.on("error",reject);browser.on("exit",resolve);});
    assert.equal(exit,0,log.slice(-900));assert.match(html,/<html[^>]+data-result="passed"/,html.slice(-1300));
    console.log("Interfaccia evocazioni: associazioni, anteprime, annullamento, cambio scena, Congeda e Ripiazza verificati in Edge.");
  } finally {clearTimeout(timeout);}
} finally {
  await new Promise(resolve=>server.close(resolve));
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
