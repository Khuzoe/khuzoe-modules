import {ID} from "./stats.mjs";
import {clearBars, positionEffectIcons, refreshBar, removeBar} from "./bars.mjs";
import {installIconRendering} from "./effects.mjs";
import {Panels} from "./panels.mjs";
import {queuePartySnapshot, registerParty} from "./party.mjs";

let panels, listeners, uiFrame=0, lastZoom;
const supported=()=>game.system.id==="dnd5e";
function refreshPanels() {
  if (!panels || uiFrame) return;
  uiFrame=requestAnimationFrame(()=>{uiFrame=0;panels?.refresh(!!listeners && !!globalThis.canvas?.ready);});
}
function refreshScene() {
  if (!supported()) return;
  if (globalThis.canvas?.ready && listeners) refreshBar();
  refreshPanels();
}
function refreshRoster() {
  if (globalThis.canvas?.ready && listeners) {
    for (const token of canvas.tokens.placeables) refreshBar(token);
  }
  refreshPanels();
}
function refreshVitals() {
  if (!supported()) return;
  queuePartySnapshot();
  refreshScene();
}
function teardown() {
  listeners?.abort();listeners=null;clearBars();
  lastZoom=undefined;panels?.showReadout(null);refreshPanels();
}
function start() {
  if (!supported()) return;
  panels ??= new Panels();
  refreshPanels();
  if (!globalThis.canvas?.ready || listeners) return;
  listeners=new AbortController();
  const options={passive:true,signal:listeners.signal}, view=canvas.app.view;
  view.addEventListener("pointermove",e=>{
    panels.showReadout(!e.buttons && e.pointerType!=="touch" ? e : null);
  },options);
  for (const event of ["pointerdown","pointerleave","pointercancel"]) {
    view.addEventListener(event,()=>panels.showReadout(null),options);
  }
  refreshRoster();
}

Hooks.once("init",()=>{
  game.settings.register(ID,"party",{scope:"client",config:false,type:Object,default:{}});
  if (supported()) registerParty(refreshPanels,refreshRoster);
});
Hooks.once("setup",()=>{if(supported())installIconRendering();});
Hooks.once("ready",()=>{start();if (supported()) queuePartySnapshot();});
Hooks.on("canvasReady",start);
Hooks.on("canvasTearDown",teardown);
Hooks.on("drawToken",token=>{if(supported()&&!token.isPreview){refreshBar(token);refreshPanels();}});
Hooks.on("destroyToken",token=>{removeBar(token,false);refreshPanels();});
Hooks.on("refreshToken",(token,flags)=>{
  if (!supported() || token.isPreview) return;
  if (flags.refreshEffects) positionEffectIcons(token);
  if (flags.refreshVisibility || flags.refreshState || flags.refreshSize || flags.refreshBars
      || flags.refreshMesh || flags.refreshRotation) refreshBar(token);
  if (flags.refreshVisibility || flags.refreshState) refreshPanels();
});
Hooks.on("updateToken",(doc,changes)=>{
  if (!supported()) return;
  if (["actorId","actorLink","delta","name","texture","flags"].some(key=>key in changes)) queuePartySnapshot();
  if (globalThis.canvas?.ready && doc.parent===canvas.scene) {
    if (doc.object) refreshBar(doc.object);
    if (changes.flags?.[ID] || Object.hasOwn(changes.flags ?? {},"-="+ID)) doc.object?.renderFlags.set({redrawEffects:true});
    refreshScene();
  } else refreshPanels();
});
for (const name of ["controlToken","hoverToken","sightRefresh","activateTokenLayer","deactivateTokenLayer"]) Hooks.on(name,refreshScene);
for (const name of ["createToken","deleteToken","createActor","updateActor","deleteActor","createActorDelta","updateActorDelta",
  "deleteActorDelta","createActiveEffect","updateActiveEffect","deleteActiveEffect","createItem","updateItem","deleteItem",
  "createScene","updateScene","deleteScene","userConnected","createCombat","updateCombat","deleteCombat",
  "createCombatant","updateCombatant","deleteCombatant"]) Hooks.on(name,refreshVitals);
Hooks.on("updateUser",(user,changes)=>{
  if (supported() && user.id===game.user.id && "role" in changes) refreshRoster();
  refreshVitals();
});
Hooks.on("updateWorldTime",()=>{if (supported()) {queuePartySnapshot();refreshPanels();}});
for (const name of ["combatTurn","collapseSidebar"]) Hooks.on(name,refreshPanels);
Hooks.on("canvasPan",(_canvas,position)=>{
  if (!supported() || !globalThis.canvas?.ready || position.scale===lastZoom) return;
  lastZoom=position.scale;refreshBar();
});
