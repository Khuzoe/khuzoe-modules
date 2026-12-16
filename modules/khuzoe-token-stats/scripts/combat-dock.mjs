import {placeWidget,setIfChanged,setAttributeIfChanged} from "../../khuzoe-ui/scripts/ui.mjs";
import {ID} from "./stats.mjs";

// The sidebar owns one popout. Dock that window intact so Foundry and system
// extensions keep control of initiative, visibility, actions and context menus.
export class CombatDock {
  constructor() {
    this.slot=document.createElement("section");
    this.slot.id=ID+"-combat";
    // Keep the divider outside Foundry's scrolling tracker when the fold
    // moves into the encounter controls.
    this.rule=document.createElement("span");
    this.rule.className="kts-rule";
    this.rule.hidden=true;
    this.fold=document.createElement("button");
    this.fold.type="button";
    this.fold.className="kts-fold";
    this.fold.hidden=true;
    const icon=document.createElement("i");
    icon.className="fa-solid fa-swords";
    icon.setAttribute("aria-hidden","true");
    this.indicator=document.createElement("span");
    this.indicator.className="kts-indicator";
    this.indicator.setAttribute("aria-hidden","true");
    this.label=document.createElement("span");
    this.fold.append(icon,this.label,this.indicator);
    this.fold.addEventListener("click",()=>{
      this.collapsed=!this.collapsed;
      this.sync();
    });
    this.slot.append(this.rule,this.fold);
  }

  mount(dock,party) {
    if (!dock) {
      this.release();
      this.slot.remove();
      return;
    }
    placeWidget(dock,"combat",this.slot,party);
    this.sync();
  }

  // Keep the native GM actions on the same line as the fold button. Foundry
  // can replace the encounter header on every turn, even when minimized.
  placeFold(element) {
    const row=element?.querySelector(".encounter-controls");
    const host=row ?? this.slot;
    if (this.fold.parentElement===host) return;
    const focused=document.activeElement===this.fold;
    host.prepend(this.fold);
    if (focused) this.fold.focus({preventScroll:true});
  }

  sync() {
    if (!this.slot.isConnected) return;
    const tracker=globalThis.ui?.combat;
    const id=tracker?.viewed?.id;
    if (this.encounter!==id) {
      this.encounter=id;
      this.collapsed=false;
    }
    setIfChanged(this.rule,"hidden",!id);
    setIfChanged(this.fold,"hidden",!id);
    if (!id) {
      this.release();
      return;
    }
    const round=tracker.viewed.round;
    const label=round ? game.i18n.format("COMBAT.Round",{round}) : game.i18n.localize("COMBAT.NotStarted");
    setIfChanged(this.label,"textContent",label);
    setAttributeIfChanged(this.fold,"aria-expanded",!this.collapsed);
    setIfChanged(this.indicator,"textContent",this.collapsed ? "+" : "−");
    const app=tracker.popout;
    // Foundry redraws the main tab and its popout concurrently. Wait for
    // the existing window's own render hook instead of requesting it twice.
    const states=app?.constructor.RENDER_STATES;
    if (this.collapsed) this.placeFold();
    if (states && (app.state===states.RENDERING || app.state===states.CLOSING)) return;
    if (app?.rendered) {
      if (app.element.ownerDocument!==document) return;
      if (app.element.parentElement!==this.slot) this.slot.append(app.element);
      if (!this.collapsed) this.placeFold(app.element);
      if (app.minimized && !this.collapsed) app.maximize({animate:false});
    } else if (!this.pending && !this.collapsed) {
      this.placeFold();
      this.open(tracker);
    }
  }

  async open(tracker) {
    this.pending=true;
    try {
      const app=await tracker.renderPopout();
      this.owned=app;
      if (!this.slot.isConnected || !tracker.viewed) this.release();
      else if (app.rendered) this.sync();
    } catch (error) {
      this.collapsed=true;
      this.sync();
      console.warn(ID,"Combat tracker",error);
    } finally { this.pending=false; }
  }

  closed(app) {
    if (!app.isPopout) return;
    if (this.owned===app) this.owned=null;
    if (this.encounter && this.slot.isConnected) {
      this.collapsed=true;
      this.sync();
    }
  }

  release() {
    // Close only a window we opened. Leave a pre-existing window available
    // when the user changes AV layout or disables the compact column.
    this.placeFold();
    const app=this.owned;
    this.owned=null;
    const element=this.slot.querySelector("#combat-popout");
    if (element && app?.element!==element) document.body.append(element);
    if (app?.element?.ownerDocument===document && (app.rendered || element===app.element)) {
      app.close({animate:false}).catch(error=>console.warn(ID,error));
    }
  }
}
