import {ID,hitPoints,onMap,partyMemberUuid,tr} from "./stats.mjs";
import {isGroundItem} from "./party.mjs";

// A fixed palette per band. No exact HP, percentages, gradient or per-actor
// numbers in a label, tooltip, DOM attribute or shared document.
const colors={Healthy:"#88e4ad",Light:"#ccdf86",Wounded:"#ffce77",Severe:"#ff9964",
  Critical:"#ff6676",Down:"#e6c1da",Dead:"#c0b9bb"};
const labels=new Map(), markers=new Map();

export function healthStage(hp,dead=false) {
  if (!hp || hp.max<=0) return null;
  if (dead) return "Dead";
  if (hp.current<=0) return "Down";
  if (hp.current>=hp.max) return "Healthy";
  const ratio=hp.current/hp.max;
  return ratio<=.25 ? "Critical" : ratio<=.5 ? "Severe" : ratio<=.75 ? "Wounded" : "Light";
}

export function estimateFor(token,mode,member) {
  if (game.user.isGM || mode==="off" || !onMap(token) || !token.mesh?.texture?.valid) return null;
  if (member===undefined ? partyMemberUuid(token) : member) return null;
  const {actor,document:doc}=token;
  if (!["character","npc","vehicle"].includes(actor?.type) || isGroundItem(token)
      || doc.flags?.healthEstimate?.hideHealthEstimate || actor.flags?.healthEstimate?.hideHealthEstimate
      || doc.flags?.[ID]?.hideEstimate || token.isVisible===false) return null;
  if (mode==="hover" && !token.hover && !canvas.tokens?.highlightObjects) return null;
  return healthStage(hitPoints(actor),!!(actor.statuses?.has(CONFIG.specialStatusEffects?.DEFEATED ?? "dead")
    || actor.statuses?.has("dead") || token.combatant?.defeated || doc.flags?.healthEstimate?.dead));
}

function texture(stage) {
  if (labels.has(stage)) return labels.get(stage);
  const surface=document.createElement("canvas");
  surface.width=320;surface.height=64;
  const ctx=surface.getContext("2d");
  const text=tr(`estimate${stage}`);
  ctx.font="bold 44px sans-serif";
  const w=Math.min(314,Math.ceil(ctx.measureText(text).width)+54);
  const left=(320-w)/2;
  const fill=ctx.createLinearGradient(0,0,0,64);
  fill.addColorStop(0,"#241c25f2");fill.addColorStop(1,"#0a080ef5");
  ctx.beginPath();ctx.roundRect(left,2,w,60,21);ctx.fillStyle=fill;ctx.fill();
  ctx.strokeStyle="#d7b07091";ctx.lineWidth=2;ctx.stroke();
  ctx.fillStyle=colors[stage];ctx.textAlign="center";ctx.textBaseline="middle";
  ctx.fillText(text,160,35,w-34);
  const image=PIXI.Texture.from(surface);
  labels.set(stage,image);
  return image;
}

const maxScale=token=>Math.min(token.w/320,token.h/250);
export const estimateClearance=token=>markers.has(token) ? 64*maxScale(token) : 0;

function position(token,sprite,zoom) {
  const scale=Math.min(maxScale(token),(17/64)/zoom);
  sprite.scale.set(scale);
  sprite.position.set(token.w/2, token.h);
}

export function clearEstimate(token) {
  const sprite=markers.get(token);
  if (!sprite) return;
  markers.delete(token);
  if (!sprite.destroyed) sprite.destroy();
  if (!token.destroyed && token.effects?.bg) token.renderFlags.set({refreshEffects:true});
}

export function refreshEstimate(token,member) {
  const stage=estimateFor(token,game.settings.get(ID,"estimateDisplay"),member);
  if (!stage || !(token.w>0 && token.h>0)) return clearEstimate(token);
  let sprite=markers.get(token);
  if (!sprite || sprite.destroyed) {
    sprite=new PIXI.Sprite(texture(stage));
    sprite.name="khuzoe-health-estimate";
    sprite.eventMode="none";sprite.anchor.set(.5,1);
    markers.set(token,sprite);
    token.addChild(sprite);
    if (token.effects?.bg) token.renderFlags.set({refreshEffects:true});
  } else if (sprite.texture!==texture(stage)) sprite.texture=texture(stage);
  position(token,sprite,canvas.stage.scale.x);
}

export const estimateBottom=token=>markers.has(token) ? token.h-markers.get(token).height : token.h;
export function zoomEstimates(zoom,alignIcons) {
  for (const [token,sprite] of markers) {
    if (token.destroyed || sprite.destroyed) continue;
    position(token,sprite,zoom);
    if (token.effects?.children?.length>1) alignIcons(token,token.h-sprite.height);
  }
}
export function clearEstimates() {
  for (const token of markers.keys()) clearEstimate(token);
  for (const image of labels.values()) image.destroy(true);
  labels.clear();
}

// The optional Health Estimate module owns a separate 2D layer. Leave its
// settings, flags, documents and other tools intact during migration.
export function useKhuzoeEstimates() {
  const layer=globalThis.canvas?.interface?.healthEstimate;
  if (game.modules?.get("healthEstimate")?.active && layer) layer.renderable=false;
}
