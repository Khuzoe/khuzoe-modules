import {glyph,leftColumn,placeWidget} from "../../khuzoe-ui/scripts/ui.mjs";
import {ID, clamp, healthPaint, tr} from "./stats.mjs";
import {partyMembers} from "./party.mjs";
import {movementMode, partyToken, toggleFreeMovement} from "./party-tools.mjs";
import {columns,VitalFields} from "./vital-fields.mjs";
import {UserColumn} from "./user-column.mjs";
import {CombatDock} from "./combat-dock.mjs";
import {SceneDock} from "./scene-dock.mjs";
import {readoutAt} from "./bars.mjs";
import {EffectPanel} from "./effect-panel.mjs";

const el=(tag,cls,text)=>{
  const node=document.createElement(tag);
  if (cls) node.className=cls;
  if (text!==undefined) node.textContent=text;
  return node;
};
function button(text,label,action,{tooltip=true}={}) {
  const node=el("button",null,text);
  node.type="button"; node.setAttribute("aria-label",label);
  if (tooltip) node.dataset.tooltip=label;
  node.addEventListener("click",action);
  return node;
}
function image(src) {
  const img=el("img");
  img.src=src || "icons/svg/mystery-man.svg"; img.alt="";
  img.addEventListener("error",()=>{img.hidden=true;},{once:true});
  return img;
}

export const PANEL=Object.freeze({PARTY:1,EFFECTS:2,POINTER:4,ALL:7});

export class Panels {
  constructor() {
    this.root=el("div"); this.root.id="khuzoe-token-stats-ui";
    (document.querySelector("#interface") ?? document.body).append(this.root);
    this.controller=new AbortController();
    const {signal}=this.controller;
    this.effects=new EffectPanel(this.root,signal);
    this.party=el("section","kts-party");this.party.id=ID+"-party";
    this.party.setAttribute("aria-label",tr("party"));this.party.hidden=true;
    this.collapsed=!!game.settings.get(ID,"party")?.collapsed;
    this.editing=false;
    this.fold=button("",tr("minimize"),()=>{
      this.collapsed=!this.collapsed;
      this.refresh();
      game.settings.set(ID,"party",{collapsed:this.collapsed}).catch(e=>console.warn(ID,e));
    },{tooltip:false});
    this.fold.className="kts-fold";
    const header=el("header","kts-party-head");
    this.movement=button("",tr("freeMovement"),()=>this.changeMovement(),{tooltip:false});
    this.movement.className="kts-movement";
    this.movement.hidden=true;
    this.indicator=el("span","kts-indicator");
    this.indicator.setAttribute("aria-hidden","true");
    this.fold.append(glyph("users"),el("span",null,tr("party")),this.indicator);
    this.extend=button("",tr("showFields"),()=>{
      this.editing=!this.editing;
      this.refresh();
    },{tooltip:false});
    this.extend.className="kts-extend";
    this.extend.append(glyph("chevron-right"));
    this.titles=el("div","kts-vitals kts-titles");
    for (const key of columns) {
      const title=el("span",null,tr(key));
      title.dataset.tooltipText=tr(key+"Hint");
      this.titles.append(title);
    }
    header.append(el("span","kts-rule"),this.movement);
    if (game.user.isGM) {
      const award=button("XP",tr("awardXP"),async()=>{
        try {
          const {openPartyXP}=await import("./party-xp.mjs");
          await openPartyXP();
        } catch (error) {
          console.error(ID,error);
          ui.notifications.error(tr("xpOpenFailed"));
        }
      });
      award.className="kts-award";
      award.setAttribute("aria-haspopup","dialog");
      header.append(award);
    }
    header.append(this.fold,this.extend,this.titles);
    this.members=el("div","kts-members"); this.members.id="kts-party-members";
    this.fold.setAttribute("aria-controls",this.members.id);
    this.party.append(header,this.members);
    this.extend.setAttribute("aria-controls",this.members.id);
    this.readout=el("div","kts-readout");this.readout.setAttribute("role","tooltip");this.readout.hidden=true;
    this.root.append(this.readout);
    this.column=new UserColumn();
    this.combat=new CombatDock();
    this.scenes=new SceneDock(signal);
    this.dockParty();
    this.onResize=new ResizeObserver(()=>this.position());
    this.onResize.observe(this.party);
    this.onResize.observe(this.members);
    this.position();
    this.measureTooltip=new ResizeObserver(([entry])=>{
      const size=entry?.borderBoxSize?.[0];
      if (!size?.inlineSize) return;
      this.tooltipSize={width:size.inlineSize,height:size.blockSize};
      if (this.pointer) this.showReadout(this.pointer);
    });
    this.measureTooltip.observe(this.readout);
    for (const edge of document.querySelectorAll("#ui-right, #sidebar")) this.onResize.observe(edge);
    window.addEventListener("resize",()=>this.position(),{signal});
    document.addEventListener("keydown",event=>{
      if (event.key!=="Escape") return;
      if (this.scenes.close(true)) {
        event.preventDefault();event.stopPropagation();return;
      }
      if (!this.root.contains(document.activeElement) && !this.party.contains(document.activeElement) && !document.activeElement?.matches("body,canvas")) return;
      if (!this.party.contains(document.activeElement) && this.effects.escape()) {
        event.preventDefault();event.stopPropagation();return;
      }
      if (!this.editing) return;
      const active=Array.from(this.memberRows.values()).find(row=>row.fields?.node.contains(document.activeElement));
      if (!active?.fields.cancelDraft()) {
        this.editing=false;this.refresh();this.extend.focus({preventScroll:true});
      }
      event.preventDefault(); event.stopPropagation();
    },{capture:true,signal});
    this.root.addEventListener("keydown",e=>e.stopPropagation(),{signal});
    this.party.addEventListener("keydown",e=>e.stopPropagation(),{signal});
  }

  // Keep the widgets outside the parts Foundry replaces on AV redraws.
  dockParty() {
    const {cameras:dock,host}=leftColumn(document,this.root);
    this.column.mount(dock);
    const compact=this.column.list ? dock : null;
    this.scenes.mount(compact);
    placeWidget(host,"party",this.party);
    this.combat.mount(compact,this.party);
    if (this.editing) this.fitFields();
  }

  syncMovement(hasParty) {
    const mode=movementMode();
    const integrated=hasParty && game.modules?.get("monks-tokenbar")?.active
      && (!game.user.isGM || mode) && game.settings.get(ID,"replaceTokenBar");
    document.body.classList.toggle("kts-integrated-tokenbar",!!integrated);
    const button=this.movement;
    if (this.pendingMode && mode!==this.pendingMode) this.finishMovement();
    if (this.shownMode===mode) return;
    this.shownMode=mode;
    button.hidden=!mode;
    if (!mode) return;
    const free=mode==="free",combat=mode==="combat";
    button.dataset.mode=mode;
    button.setAttribute("aria-pressed",String(free));
    button.dataset.tooltip=tr(free?"movementFree":combat?"movementTurns":"movementLocked");
    button.replaceChildren(glyph(free?"person-running":combat?"hourglass-half":"lock"));
  }

  finishMovement() {
    clearTimeout(this.movementTimer);
    this.pendingMode=null;
    this.movement.disabled=false;
  }

  async changeMovement() {
    const mode=movementMode();
    if (!mode || this.pendingMode) return;
    this.pendingMode=mode;
    this.movement.disabled=true;
    // Monk 14.01 starts a setting change but does not return its Promise.
    // The setting hook clears the pending state, with a fallback on failure.
    this.movementTimer=setTimeout(()=>{
      this.finishMovement();
      this.syncMovement(!this.party.hidden);
      if (movementMode()===mode) ui.notifications.warn(tr("movementFailed"));
    },3500);
    try { await toggleFreeMovement(); }
    catch (error) {
      this.finishMovement();
      ui.notifications.warn(error.message);
    }
  }

  showReadout(event) {
    const hp=event && readoutAt(event);
    this.pointer=hp ? {clientX:event.clientX,clientY:event.clientY} : null;
    if (this.readout.hidden!==!hp) this.readout.hidden=!hp;
    if (!hp) return;
    const label=hp.name+" · "+hp.current+" / "+hp.max+" "+tr("current")+(hp.temp?" · +"+hp.temp+" "+tr("temp"):"");
    if (this.readout.textContent!==label) this.readout.textContent=label;
    const size=this.tooltipSize;
    if (!size) return; // First measurement arrives before paint.
    const x=clamp(event.clientX+12,4,innerWidth-size.width-4);
    const y=clamp(event.clientY-size.height-8,4,innerHeight-size.height-4);
    this.readout.style.left=x+"px";this.readout.style.top=y+"px";
  }
  position() {
    // The full right column reserves another chat-width for notifications.
    const sidebar=(document.querySelector("#sidebar") ?? document.querySelector("#ui-right"))?.getBoundingClientRect();
    const right=sidebar?.width ? Math.min(innerWidth*.48,Math.max(0,innerWidth-sidebar.left)) : 0;
    this.root.style.setProperty("--kts-side",(right+10)+"px");
    this.effects.position();
    this.scenes.position();
    if (this.editing) this.fitFields();
  }

  refresh(mapActive=!!globalThis.canvas?.ready,parts=PANEL.ALL) {
    if (parts&PANEL.EFFECTS) this.effects.refresh(mapActive);
    if (parts&PANEL.PARTY) this.refreshParty();
    if ((parts&PANEL.POINTER) && this.pointer) this.showReadout(mapActive ? this.pointer : null);
  }

  refreshParty() {
    const members=partyMembers();
    const hideFields=this.collapsed || !members.some(m=>m.editable);
    if (this.extend.hidden!==hideFields) this.extend.hidden=hideFields;
    if (hideFields) this.editing=false;
    if (this.party.hidden!==!members.length) this.party.hidden=!members.length;
    this.syncMovement(!!members.length);
    if (this.wasCollapsed!==this.collapsed) {
      this.wasCollapsed=this.collapsed;
      this.members.hidden=this.collapsed;
      this.indicator.textContent=this.collapsed?"+":"−";
      this.fold.setAttribute("aria-expanded",String(!this.collapsed));
      this.fold.setAttribute("aria-label",tr(this.collapsed?"expand":"minimize"));
    }
    if (this.editing!==this.wasEditing) {
      this.wasEditing=this.editing;
      this.party.toggleAttribute("data-editing",this.editing);
      this.extend.setAttribute("aria-expanded",String(this.editing));
      const label=tr(this.editing?"hideFields":"showFields");
      this.extend.setAttribute("aria-label",label);
      this.titles.hidden=!this.editing;
      if (this.editing) this.fitFields();
      else {
        this.party.removeAttribute("data-narrow");
        for (const entry of this.memberRows?.values() ?? []) {
          entry.fields?.node.remove();
          entry.fields=null;
        }
      }
    }
    if (!this.collapsed) this.syncMembers(members);
  }

  fitFields() {
    // The camera dock is unscaled, while the alternative left column uses
    // Foundry's UI scale. Stack controls only if the extension would be clipped.
    const box=this.party.getBoundingClientRect();
    const scale=box.width/this.party.offsetWidth || 1;
    this.party.toggleAttribute("data-narrow",innerWidth-box.right<204*scale);
    const gutter=this.members.offsetWidth-this.members.clientWidth;
    this.titles.style.marginRight=gutter+"px";
  }

  syncMembers(members) {
    const previous=this.memberRows ?? new Map(), next=new Map();
    let position=this.members.firstElementChild;
    for (const hp of members) {
      const entry=previous.get(hp.uuid) ?? {node:el("div","kts-member")};
      const last=entry.last;
      const changed=!last || last.name!==hp.name || last.img!==hp.img
        || last.perception!==hp.perception || last.investigation!==hp.investigation;
      if (changed) {
        const previousButton=entry.focus;
        const focused=previousButton===document.activeElement;
        entry.focus=this.memberButton(hp,entry);
        this.updateHealth(entry,hp,null);
        if (previousButton) previousButton.replaceWith(entry.focus);
        else entry.node.append(entry.focus);
        if (focused) entry.focus.focus({preventScroll:true});
      } else if (last.current!==hp.current || last.max!==hp.max || last.temp!==hp.temp) {
        this.updateHealth(entry,hp,last);
      }
      entry.last=hp;
      if (this.editing) {
        if (entry.fields?.actor!==hp.actor || entry.fields?.editable!==hp.editable) {
          entry.fields?.node.remove();
          entry.fields=new VitalFields(hp,()=>this.refresh());
          entry.node.append(entry.fields.node);
        } else entry.fields.sync(hp);
      }
      next.set(hp.uuid,entry);
      if (position!==entry.node) this.members.insertBefore(entry.node,position);
      position=entry.node.nextElementSibling;
    }
    for (const [uuid,entry] of previous) if (!next.has(uuid)) entry.node.remove();
    this.memberRows=next;
  }

  async centerMember(uuid) {
    const token=partyToken(uuid,this.lastToken);
    if (!token) return ui.notifications.info(tr("notVisible"));
    this.lastToken=token.document.uuid;
    const {x,y}=token.center;
    try { await canvas.animatePan({x,y,duration:350}); }
    catch (error) { ui.notifications.warn(error.message); }
  }

  memberButton(hp,entry) {
    const label=tr("focusNamed",{name:hp.name});
    const focus=button("",label,()=>this.centerMember(hp.uuid),{tooltip:false});
    focus.className="kts-focus";
    const portrait=el("span","kts-portrait"), img=image(hp.img);
    img.draggable=false;
    portrait.append(img);focus.append(portrait);
    const body=el("span","kts-body"), line=el("span","kts-line");
    const value=el("span","kts-number"), current=document.createTextNode(""), max=el("span","kts-max");
    value.append(current,max);
    line.append(el("span","kts-name",hp.name),value);
    const track=el("span","kts-track"), normal=el("span"), shield=el("span","kts-shield");
    track.append(normal,shield);
    const lower=el("span","kts-lower");
    lower.append(track);
    const description=[];
    for (const [key,symbol] of [["perception","eye"],["investigation","magnifying-glass"]]) {
      if (hp[key]==null) continue;
      const stat=el("span","kts-passive");
      stat.dataset.tooltip=tr(key);
      stat.append(glyph(symbol),String(hp[key]));
      lower.append(stat);
      description.push(tr(key)+" "+hp[key]);
    }
    entry.health={line,current,max,extra:el("span","kts-extra"),normal,shield,label,description};
    body.append(line,lower);focus.append(body);
    return focus;
  }

  // Damage and healing leave the portrait, focus, passive scores and any
  // in-progress edits intact. Temporary HP also changes the fill proportions.
  updateHealth(entry,hp,last) {
    const {line,current,max,extra,normal,shield,label,description}=entry.health;
    if (hp.current!==last?.current) current.data=String(hp.current);
    if (hp.max!==last?.max) max.textContent="/"+hp.max;
    if (hp.temp!==last?.temp) {
      if (hp.temp) {
        extra.textContent="+"+hp.temp;
        if (!extra.parentNode) line.append(extra);
      } else extra.remove();
    }
    const paint=healthPaint(hp), previous=entry.health.paint;
    if (paint.color!==previous?.color) normal.style.backgroundColor=paint.color;
    if (paint.life!==previous?.life) normal.style.width=100*paint.life+"%";
    if (paint.shield!==previous?.shield) shield.style.width=100*paint.shield+"%";
    entry.health.paint=paint;
    const points=hp.current+"/"+hp.max+(hp.temp?" +"+hp.temp:"");
    entry.focus.setAttribute("aria-label",[label,points,...description].join(", "));
  }

  destroy() {
    this.effects.destroy();
    this.controller.abort();this.onResize.disconnect();this.measureTooltip.disconnect();
    this.finishMovement();this.combat.mount(null);this.scenes.restore();this.column.destroy();
    document.body.classList.remove("kts-integrated-tokenbar");
    this.party.remove();this.root.remove();
  }
}
