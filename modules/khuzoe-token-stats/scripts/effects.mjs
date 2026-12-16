import {conditionIcon,effectCondition} from "./condition-icons.mjs";
import {ID, canEdit, tr} from "./stats.mjs";

// The token HUD mixes adverse states, beneficial states and bookkeeping markers.
// Classify by registered status ID so translated names and custom icon art still work.
const debuffs=new Set([
  "bleeding","blinded","burning","charmed","cursed","dead","deafened","dehydration","diseased",
  "exhaustion","falling","flanked","frightened","grappled","incapacitated","malnutrition",
  "paralyzed","petrified","poisoned","prone","restrained","silenced","sleeping","stunned",
  "suffocation","surprised","unconscious"
]);
const rotations=new Map();
export const iconCorners=new WeakMap();
let timer=0, draws=new WeakMap();

function statusCorner(effect) {
  const concentration=CONFIG.specialStatusEffects.CONCENTRATING ?? "concentrating";
  const matches=id=>effect.statuses?.has(id) || (effect.id && effect.id===CONFIG.statusEffects[id]?._id);
  if (matches(concentration) || (concentration!=="concentrating" && matches("concentrating"))) return "right";
  if (matches("reaction")) return "left";
}

function showFrame(cycle) {
  const {sprite,frames,index}=cycle, {texture,tint}=frames[index];
  const {width,height}=sprite;
  sprite.texture=texture;sprite.tint=tint;
  sprite.width=width;sprite.height=height;
}

function stopRotation(token) {
  rotations.delete(token);
  if (timer && !rotations.size) {clearInterval(timer);timer=0;}
}

function rotate(token,sprite,frames) {
  const previous=rotations.get(token);
  const lastId=previous?.frames[previous.index].id;
  const cycle={sprite,frames,index:Math.max(0,frames.findIndex(f=>f.id===lastId))};
  rotations.set(token,cycle);showFrame(cycle);
  if (!timer) timer=setInterval(()=>{
    for (const [owner,entry] of rotations) {
      if (entry.sprite.destroyed || entry.sprite.parent!==owner.effects) {stopRotation(owner);continue;}
      entry.index=(entry.index+1)%entry.frames.length;
      showFrame(entry);
    }
  },2000);
}

export function effectKey(effect) {
  const parent=effect.parent;
  return parent?.documentName==="Item" ? `i-${parent.id}-${effect.id}` : `a-${effect.id}`;
}

export function defaultIcon(effect) {
  const modes=CONST.ACTIVE_EFFECT_SHOW_ICON;
  return effect.showIcon===modes.ALWAYS || (effect.showIcon===modes.CONDITIONAL && effect.isTemporary);
}

export function iconChoices(token) {
  return token.document.getFlag(ID,"icons") ?? {};
}

export async function writeIcon(token, key, reset) {
  if (!canEdit(token) || !token.document.canUserModify(game.user,"update")) throw new Error(tr("permission"));
  const effect=token.actor.appliedEffects.find(e=>effectKey(e)===key);
  if (!effect) return;
  if (reset) await token.document.unsetFlag(ID,`icons.${key}`);
  else {
    const visible=iconChoices(token)[key] ?? defaultIcon(effect);
    await token.document.setFlag(ID,`icons.${key}`,!visible);
  }
}

async function applyMapChoices(token,pass) {
  const overrides=iconChoices(token), effects=token.actor?.appliedEffects ?? [];
  const container=token.effects, native=effects.filter(defaultIcon);
  const visible=effects.filter(e=>overrides[effectKey(e)] ?? defaultIcon(e));
  const conditions=new Map(), corners=new Map(), art=new Map();
  for (const effect of visible) {
    const id=effectCondition(effect,token.actor.type);
    if (id) art.set(effect,conditionIcon(id));
    const corner=statusCorner(effect);
    if (corner) {corners.set(effect,corner);continue;}
    if (debuffs.has(id) && !effect.flags.core?.overlay) conditions.set(effect,id);
  }
  if (!corners.size && !art.size && !effects.some(e=>typeof overrides[effectKey(e)]==="boolean")) {
    stopRotation(token);return;
  }
  const overlay=visible.findLast(e=>e.flags.core?.overlay && !corners.has(e)), keep=new Set(visible);
  const sprites=new Map();
  // Foundry v14 assigns each native sprite the index of its effect, even when two effects share an image.
  for (const sprite of [...container.children]) {
    if (sprite===container.bg || !(sprite instanceof PIXI.Sprite)) continue;
    const effect=native[sprite.zIndex];
    if (!effect || sprite.khuzoeReaction) continue;
    if (!keep.has(effect)) { container.removeChild(sprite); sprite.destroy(); }
    else sprites.set(effect,sprite);
  }
  if (art.size && globalThis.foundry?.canvas?.loadTexture) {
    await Promise.all([...art].map(async ([effect,src])=>{
      const sprite=sprites.get(effect);
      if (!sprite) return;
      const image=await foundry.canvas.loadTexture(src);
      if (image?.valid && !sprite.destroyed && draws.get(token)===pass) {
        sprite.texture=image;
        sprite.tint=0xffffff;
      }
    }));
    if (draws.get(token)!==pass || token.destroyed || container.destroyed) return;
  }
  const oldOverlay=container.overlay;
  container.overlay=null;
  const frames=new Map(), occupied=new Set();
  let slot;
  for (const [index,effect] of visible.entries()) {
    let sprite=sprites.get(effect);
    if (!sprite && (art.has(effect) || effect.img)) {
      sprite=await token._drawEffect(art.get(effect) ?? effect.img,art.has(effect)?null:effect.tint);
      if (draws.get(token)!==pass || token.destroyed || container.destroyed) {
        if (sprite && !sprite.destroyed) sprite.destroy();
        return;
      }
    }
    if (!sprite) continue;
    if (effect===overlay) { sprite.alpha=.8; container.overlay=sprite; }
    else if (sprite===oldOverlay) { sprite.alpha=1; sprite.anchor.set(0); }
    sprite.zIndex=index;
    const corner=corners.get(effect);
    if (corner) {
      if (occupied.has(corner)) {container.removeChild(sprite);sprite.destroy();continue;}
      occupied.add(corner);iconCorners.set(sprite,corner);
    }
    const id=conditions.get(effect);
    if (id) {
      if (!frames.has(id)) frames.set(id,{id,texture:sprite.texture,tint:sprite.tint});
      if (!slot) slot=sprite;
      else {container.removeChild(sprite);sprite.destroy();}
    }
  }
  if (frames.size>1) rotate(token,slot,[...frames.values()]);
  else stopRotation(token);
  container.sortChildren();
  token.renderFlags.set({refreshEffects:true});
}

export function installIconRendering() {
  Hooks.on("destroyToken",token=>{draws.delete(token);stopRotation(token);});
  Hooks.on("canvasTearDown",()=>{
    draws=new WeakMap();rotations.clear();clearInterval(timer);timer=0;
  });
  async function draw(wrapped,...args) {
    const pass={};draws.set(this,pass);
    const result=await wrapped(...args);
    if (draws.get(this)===pass && !this.destroyed && this.effects && !this.effects.destroyed) {
      try { await applyMapChoices(this,pass); }
      catch (error) { stopRotation(this);console.warn("Khuzoe Token Stats | Token icons",error); }
    }
    return result;
  }
  if (game.modules.get("lib-wrapper")?.active && globalThis.libWrapper) {
    libWrapper.register(ID,"CONFIG.Token.objectClass.prototype._drawEffects",draw,"WRAPPER");
  } else {
    const proto=CONFIG.Token.objectClass.prototype, previous=proto._drawEffects;
    proto._drawEffects=function(...args) { return draw.call(this,previous.bind(this),...args); };
  }
}
