import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {readFile, mkdtemp, rm} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import path from "node:path";

// Use a real DOM for the same forms, buttons, drag events and FormData used by the Item sheet.
async function exercise() {
  const check = (v, message) => { if (!v) throw Error(message); };
  try {
    const {configureSummon} = await import("/scripts/summon-dialog.mjs");
    const {MODULE} = await import("/scripts/summon-profiles.mjs");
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
    document.documentElement.dataset.result="passed";
  } catch(e) { document.documentElement.dataset.result="failed"; document.body.append(e.stack); }
}

const server = createServer(async (req,res) => {
  const url = new URL(req.url,"http://127.0.0.1").pathname;
  if (url === "/") { res.setHeader("Content-Type","text/html; charset=utf-8"); res.end(`<!doctype html><body><script type="module">(${exercise})()</script></body>`); return; }
  if (!/^\/scripts\/[a-z\d-]+\.mjs$/.test(url)) {res.writeHead(404).end();return;}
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
    console.log("Interfaccia evocazioni: selezione dal mondo, trascinamento da compendio, temperamenti, annullamento e immagini per variante verificati in Edge.");
  } finally {clearTimeout(timeout);}
} finally {
  await new Promise(resolve=>server.close(resolve));
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
