import {scope} from "./provider.mjs";

// A spent reaction is a turn marker, not a document on the actor. Foundry
// rebuilds the token's effects on actor/delta updates, even with render:false.
const icon = "modules/" + scope + "/assets/reaction-spent.svg";
const timers = new Map();
const combatId = () => game.combat?.started ? game.combat.id : null;

function clearTimer(token) {
  if (!timers.has(token)) return;
  clearTimeout(timers.get(token));
  timers.delete(token);
}

function redraw(token) {
  if (!token.destroyed && token.effects && !token.effects.destroyed)
    token.renderFlags.set({redrawEffects:true});
}

function hasReactionEffect(effect) {
  return effect.statuses?.has?.("reaction") ||
    (effect.id && effect.id === CONFIG.statusEffects?.reaction?._id);
}

export function installReactionIcon(readReaction) {
  let combat = combatId();
  // Switching or ending an encounter can invalidate a mark without an
  // actor update. Ordinary turns only redraw the actor whose mark changed.
  function changedCombat() {
    const current = combatId();
    if (current === combat) return;
    combat = current;
    if (!globalThis.canvas?.ready) return;
    for (const token of canvas.tokens.placeables) {
      if (token.actor?.flags?.[scope]?.turnUse?.reaction?.combat) redraw(token);
    }
  }
  for (const event of ["createCombat","updateCombat","deleteCombat","renderCombatTracker"]) Hooks.on(event,changedCombat);
  Hooks.on("canvasReady",()=>{ combat = combatId(); });
  Hooks.on("destroyToken",clearTimer);
  Hooks.on("canvasTearDown",()=>{
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  });

  async function draw(wrapped,...args) {
    const result = await wrapped(...args);
    try {
      clearTimer(this);
      if (this.destroyed || this.isPreview || !this.effects || this.effects.destroyed) return result;
      const mark = readReaction(this.actor);
      if (!mark || this.actor.appliedEffects?.some(hasReactionEffect)) return result;
      const sprite = await this._drawEffect(icon);
      if (!sprite) return result;
      if (this.destroyed || this.effects?.destroyed || !readReaction(this.actor)) {
        if (!sprite.destroyed) sprite.destroy();
        return result;
      }
      // Never reuse an ActiveEffect index. Token Stats can wrap either side
      // of this method and must not confuse this sprite with a real effect.
      sprite.zIndex = Number.MAX_SAFE_INTEGER;
      sprite.khuzoeReaction = true;
      this.renderFlags.set({refreshEffects:true});
      if (!mark.combat) {
        const timer = setTimeout(()=>{
          timers.delete(this);
          redraw(this);
        }, Math.max(1,mark.until-Date.now()));
        timers.set(this,timer);
      }
    } catch (error) {
      console.warn("Khuzoe | Icona della reazione",error);
    }
    return result;
  }
  libWrapper.register(scope,"CONFIG.Token.objectClass.prototype._drawEffects",draw,"WRAPPER");
}
