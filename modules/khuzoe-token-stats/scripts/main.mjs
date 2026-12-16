import {motionOnly} from "../../khuzoe-ui/scripts/ui.mjs";
import {installMapPan} from "./map-pan.mjs";
import {useKhuzoeEstimates} from "./health-estimate.mjs";
import {installConditions} from "./condition-panel.mjs";
import {decorateCombatEffects} from "./condition-icons.mjs";
import {ID,onMap,partyMemberUuid,partySubject} from "./stats.mjs";
import {clearBars, positionEffectIcons, refreshBar, removeBar, scheduleZoom} from "./bars.mjs";
import {installIconRendering} from "./effects.mjs";
import {Panels,PANEL} from "./panels.mjs";
import {registerPerformance} from "./user-column.mjs";
import {clearPartyForms,forgetPartyForm,queuePartySnapshot,registerParty,trackPartyForm} from "./party.mjs";

let panels, listeners, uiFrame=0, pending=0, lastZoom;
let visible=new WeakMap();
const supported=()=>game.system.id==="dnd5e";
function refreshPanels(parts=PANEL.ALL) {
  if (!panels) return;
  pending|=parts;
  if (uiFrame) return;
  uiFrame=requestAnimationFrame(()=>{
    const work=pending;
    uiFrame=0;pending=0;
    panels?.refresh(!!listeners && !!globalThis.canvas?.ready,work);
  });
}
function refreshPointer() {
  if (panels?.pointer) refreshPanels(PANEL.POINTER);
}
function refreshEffects() {
  refreshPanels(PANEL.EFFECTS);
}
function refreshScene() {
  if (!supported()) return;
  if (globalThis.canvas?.ready && listeners) refreshBar();
  refreshPanels();
}
function refreshIdentity(token) {
  if (trackPartyForm(token)) refreshPanels(PANEL.PARTY);
  refreshBar(token);
}
function refreshRoster() {
  if (globalThis.canvas?.ready && listeners) {
    for (const token of canvas.tokens.placeables) refreshIdentity(token);
  }
  refreshPanels();
}
function refreshSharedHP() {
  // The GM always uses live actor HP. Only linked party bars on other
  // clients can depend on the shared numbers published by the GM.
  if (!game.user.isGM && globalThis.canvas?.ready && listeners) {
    for (const token of canvas.tokens.placeables) if (partyMemberUuid(token)) refreshBar(token);
  }
  refreshPanels(PANEL.PARTY|PANEL.POINTER);
}
function refreshVitals() {
  if (!supported()) return;
  queuePartySnapshot();
  refreshScene();
}
// Actor, item, effect and delta updates frequently arrive together. Resolve
// just their active tokens and let the existing dirty Set coalesce the draws.
function refreshSubject(document) {
  if (!supported()) return;
  let subject=document;
  while (subject && !["Actor","Token"].includes(subject.documentName)) subject=subject.parent;
  if (!subject) return refreshVitals();
  const member=partySubject(subject);
  if (member) queuePartySnapshot();
  if (globalThis.canvas?.ready && listeners) {
    if (subject.documentName==="Token" || subject.isToken) {
      const doc=subject.documentName==="Token" ? subject : subject.token;
      if (doc?.parent===canvas.scene && doc.object) refreshIdentity(doc.object);
    } else if (typeof subject.getActiveTokens==="function") {
      for (const token of subject.getActiveTokens(false)) refreshIdentity(token);
    } else refreshBar();
  }
  // Conditions can depend on another actor. Only the roster and HP snapshot
  // are scoped to party subjects; effect availability stays live.
  refreshPanels(PANEL.EFFECTS|PANEL.POINTER|(member ? PANEL.PARTY : 0));
}
let detachMapPan;
function configureMapPan(enabled=game.settings.get(ID,"smoothMapPan")) {
  detachMapPan?.();
  detachMapPan=undefined;
  if (enabled && listeners && globalThis.canvas?.ready) detachMapPan=installMapPan(canvas);
  return !!detachMapPan;
}
function teardown() {
  configureMapPan(false);
  clearPartyForms();
  visible=new WeakMap();
  listeners?.abort();listeners=null;clearBars();
  lastZoom=undefined;panels?.showReadout(null);refreshPanels();
}
function start() {
  if (!supported()) return;
  panels ??= new Panels();
  refreshPanels();
  if (!globalThis.canvas?.ready || listeners) return;
  listeners=new AbortController();
  configureMapPan();
  lastZoom=canvas.stage?.scale.x;
  const options={passive:true,signal:listeners.signal}, view=canvas.app.view;
  let hoverFrame=0,point;
  const cancelHover=()=>{
    if (hoverFrame) cancelAnimationFrame(hoverFrame);
    hoverFrame=0;point=null;
    panels.showReadout(null);
  };
  listeners.signal.addEventListener("abort",cancelHover,{once:true});
  view.addEventListener("pointermove",e=>{
    if (e.buttons || e.pointerType==="touch") return cancelHover();
    point=e;
    if (!hoverFrame) hoverFrame=requestAnimationFrame(()=>{
      hoverFrame=0;
      panels.showReadout(point);
      point=null;
    });
  },options);
  for (const event of ["pointerdown","pointerleave","pointercancel"]) {
    view.addEventListener(event,cancelHover,options);
  }
  refreshRoster();
}

Hooks.once("init",()=>{
  game.settings.register(ID,"party",{scope:"client",config:false,type:Object,default:{}});
  game.settings.register(ID,"settingsCollapsed",{scope:"client",config:false,type:Boolean,default:false});
  game.settings.register(ID,"sceneIcons",{
    scope:"user",config:false,type:Array,default:[],onChange:()=>panels?.scenes.refreshTools()
  });
  game.settings.register(ID,"effectDisplay",{scope:"client",config:false,type:Array,default:[],onChange:refreshEffects});
  if (supported()) {
    registerPerformance();
    registerParty(refreshSharedHP,refreshRoster);
    game.settings.register(ID,"estimateDisplay",{
      name:"KTS.estimateDisplay",hint:"KTS.estimateDisplayHint",scope:"client",config:true,
      type:String,choices:{always:"KTS.always",hover:"KTS.estimateHover",off:"KTS.estimateOff"},
      default:"always",onChange:refreshRoster
    });
    game.settings.register(ID,"smoothMapPan",{
      name:"KTS.smoothMapPan",hint:"KTS.smoothMapPanHint",scope:"client",config:true,
      type:Boolean,default:true,onChange:enabled=>configureMapPan(enabled)
    });
    for (const key of ["hideAVControls","compactPlayers","replaceTokenBar"]) {
      game.settings.register(ID,key,{
        name:"KTS."+key,hint:"KTS."+key+"Hint",scope:"client",config:true,type:Boolean,default:true,
        onChange:()=>{panels?.dockParty();refreshPanels();}
      });
    }
  }
});
Hooks.once("setup",()=>{
  if (!supported()) return;
  installIconRendering();
  installConditions();
});
Hooks.once("ready",()=>{start();if (supported()) queuePartySnapshot();});
Hooks.on("canvasReady",start);
Hooks.on("canvasReady",()=>{if(supported())queueMicrotask(useKhuzoeEstimates);});
Hooks.on("canvasTearDown",teardown);
Hooks.on("drawToken",token=>{
  if (!supported() || token.isPreview) return;
  visible.set(token,onMap(token));
  refreshIdentity(token);
  refreshPanels(PANEL.EFFECTS|PANEL.POINTER);
});
Hooks.on("destroyToken",token=>{
  visible.delete(token);
  if (forgetPartyForm(token)) refreshPanels(PANEL.PARTY);
  removeBar(token,false);
  refreshPanels(PANEL.EFFECTS|PANEL.POINTER);
});
Hooks.on("refreshToken",(token,flags)=>{
  if (!supported() || token.isPreview) return;
  if (flags.refreshEffects) positionEffectIcons(token);
  // Foundry 14 schedules refreshVisibility for each token at sightRefresh.
  // Compare after the native refresh, keeping native bars and HP privacy
  // synchronized even when a token reappears after a long time in fog.
  let changed=false;
  if (flags.refreshVisibility || flags.refreshState) {
    const next=onMap(token);
    changed=visible.get(token)!==next;
    if (changed) {
      visible.set(token,next);
      if (token.controlled || panels?.effects.target?.token===token || canvas.tokens?.controlled?.includes(token)) refreshEffects();
    }
  }
  if (changed) refreshIdentity(token);
  else if (flags.refreshState || flags.refreshSize || flags.refreshBars
      || flags.refreshMesh || flags.refreshRotation) refreshBar(token);
  if (changed || flags.refreshPosition) refreshPointer();
});
Hooks.on("updateToken",(doc,changes)=>{
  if (!supported()) return;
  if (motionOnly(changes)) return refreshPointer();
  const member=partySubject(doc);
  if (member && ["actorId","actorLink","delta","name","texture","flags"].some(key=>key in changes)) queuePartySnapshot();
  if (globalThis.canvas?.ready && doc.parent===canvas.scene) {
    if (doc.object) refreshIdentity(doc.object);
    if (changes.flags?.[ID] || Object.hasOwn(changes.flags ?? {},"-="+ID)) doc.object?.renderFlags.set({redrawEffects:true});
  }
  refreshPanels(PANEL.EFFECTS|PANEL.POINTER|(member ? PANEL.PARTY : 0));
});
for (const name of ["controlToken","hoverToken"]) Hooks.on(name,token=>{
  if (!supported() || !token || token.isPreview) return;
  refreshBar(token);
  if (name==="controlToken") refreshEffects();
});
for (const name of ["activateTokenLayer","deactivateTokenLayer"]) Hooks.on(name,refreshScene);
for (const name of ["updateActor","createActorDelta","updateActorDelta","deleteActorDelta",
  "createActiveEffect","updateActiveEffect","deleteActiveEffect","createItem","updateItem","deleteItem"]) Hooks.on(name,refreshSubject);
for (const name of ["createToken","deleteToken","createActor","deleteActor","createScene","updateScene","deleteScene","userConnected"]) Hooks.on(name,refreshVitals);
for (const name of ["createCombat","updateCombat","deleteCombat","createCombatant","updateCombatant","deleteCombatant"]) {
  Hooks.on(name,refreshEffects);
}
for (const name of ["createCombatant","updateCombatant","deleteCombatant"]) {
  Hooks.on(name,(combatant,changes={})=>{
    if (!supported() || !listeners || game.user.isGM || (name==="updateCombatant" && !("defeated" in changes))) return;
    const token=combatant?.token?.object;
    if (token && token.document.parent===canvas.scene) refreshBar(token);
  });
}
// Turn transitions can expire passive bonuses and change movement mode.
Hooks.on("combatTurn",()=>refreshPanels());
Hooks.on("updateUser",(user,changes)=>{
  if (!supported()) return;
  if ("role" in changes || "permissions" in changes) {
    if (user.id===game.user.id) refreshRoster();
    return refreshVitals();
  }
  if ("character" in changes || "active" in changes || changes.flags?.[ID] || Object.hasOwn(changes.flags ?? {},"-="+ID)) refreshVitals();
});
Hooks.on("updateWorldTime",()=>{if (supported()) {queuePartySnapshot();refreshPanels();}});
Hooks.on("collapseSidebar",()=>requestAnimationFrame(()=>panels?.position()));
for (const hook of ["renderCameraViews","closeCameraViews","renderPlayers"]) {
  Hooks.on(hook,()=>panels?.dockParty());
}
for (const hook of ["renderSceneNavigation","renderSceneControls","closeSceneNavigation","closeSceneControls"]) {
  Hooks.on(hook,()=>panels?.scenes.mount(panels.column.list?.parentElement));
}
for (const hook of ["userConnected","updateUser","createUser","deleteUser"]) {
  Hooks.on(hook,()=>panels?.column.refreshUsers());
}
Hooks.on("renderCombatTracker",(_app,html)=>{
  if (supported()) decorateCombatEffects(html);
  panels?.combat.sync();
});
Hooks.on("closeCombatTracker",app=>panels?.combat.closed(app));
for (const hook of ["createSetting","updateSetting","deleteSetting"]) {
  Hooks.on(hook,setting=>{if (setting.key==="monks-tokenbar.movement") refreshPanels(PANEL.PARTY);});
}
Hooks.on("canvasPan",(_canvas,position)=>{
  if (!supported() || !globalThis.canvas?.ready || position.scale===lastZoom) return;
  lastZoom=position.scale;scheduleZoom();refreshPointer();
});
