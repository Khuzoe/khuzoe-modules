import {ID, tr} from "./stats.mjs";
import {displayedIcon} from "./condition-icons.mjs";
import {glyph as icon} from "../../khuzoe-ui/scripts/ui.mjs";
import {defaultIcon, iconChoices, writeIcon} from "./effects.mjs";
import {effectTarget, effectRows, effectPermissions, visibleEffects} from "./effect-model.mjs";

function element(tag,cls,text) {
  const node=document.createElement(tag);
  if (cls) node.className=cls;
  if (text) node.textContent=text;
  return node;
}
function button(cls,action) {
  const node=element("button",cls);
  node.type="button";
  node.addEventListener("click",action);
  return node;
}
function caption(node,label) {
  if (node.getAttribute("aria-label")!==label) node.setAttribute("aria-label",label);
}
function setText(node,text) {
  if (node.textContent!==text) node.textContent=text;
}

// Let Foundry resolve links and embedded condition descriptions, then render
// only plain text. An old asynchronous preview must never fill a newer card.
async function describe(effect,source) {
  const editor=foundry.applications.ux.TextEditor.implementation;
  const html=await editor.enrichHTML(game.i18n.localize(source),{relativeTo:effect,secrets:false,rolls:false});
  const template=document.createElement("template");
  template.innerHTML=html;
  const body=template.content;
  for (const hidden of body.querySelectorAll("script,style,section.secret:not(.revealed),[hidden]")) hidden.remove();
  for (const block of body.querySelectorAll("p,br,li,div,h1,h2,h3")) block.after(" ");
  return body.textContent.replace(/\s+/g," ").trim();
}

export class EffectPanel {
  constructor(root,signal) {
    this.root=root;
    this.nodes=new Map();
    this.list=element("section","kts-effects");
    this.list.id="kts-effects";
    this.list.hidden=true;
    this.main=element("div","kts-effect-group");
    this.extra=element("div","kts-effect-group");
    this.extra.id="kts-extra-effects";
    this.more=button("kts-effect-more",()=>{
      this.close();
      this.expanded=!this.expanded;
      this.refresh();
    });
    this.more.setAttribute("aria-controls",this.extra.id);
    this.count=element("span");
    this.more.append(this.count,icon("chevron-down"));
    this.list.append(this.main,this.more,this.extra);

    this.card=element("aside","kts-effect-card");
    this.card.id="kts-effect-card";
    this.card.hidden=true;
    this.title=element("strong");
    this.time=element("span","kts-effect-time");
    this.source=element("div","kts-effect-source");
    this.description=element("div","kts-effect-description");
    this.tools=element("div","kts-effect-tools");
    const header=element("div","kts-effect-heading");
    header.append(this.title,this.time);
    this.card.append(header,this.source,this.description,this.tools);
    root.append(this.list,this.card);
    this.observer=new ResizeObserver(()=>this.position());
    this.observer.observe(this.card);
    this.observer.observe(this.list);
    this.list.addEventListener("scroll",()=>this.position(),{passive:true});
    document.addEventListener("pointerdown",event=>{
      if (!this.list.contains(event.target) && !this.card.contains(event.target)) this.close();
    },{capture:true,signal});
    root.addEventListener("focusout",event=>{
      if (!root.contains(event.relatedTarget) && !this.pinned) this.close();
    },{signal});
  }

  refresh(mapActive=this.mapActive) {
    this.mapActive=mapActive;
    const target=mapActive ? effectTarget() : null;
    if (target?.actor!==this.target?.actor || target?.token!==this.target?.token) {
      this.close();
      this.expanded=false;
      this.list.scrollTop=0;
      for (const node of this.nodes.values()) node.remove();
      this.nodes.clear();
    }
    this.target=target;
    // Leave DFreds and its settings untouched during the transition.
    document.body.classList.toggle("kts-integrated-effects",!!(mapActive && game.modules.get("dfreds-effects-panel")?.active));
    if (!target) {
      this.rows=null;
      if (!this.list.hidden) this.list.hidden=true;
      return;
    }
    const prefs=new Map(game.settings.get(ID,"effectDisplay") ?? []);
    const {main,extra}=effectRows(target.actor,prefs);
    if (!extra.length) this.expanded=false;
    const rows=this.expanded ? main.concat(extra) : main;
    this.rows=new Map(rows.map(row=>[row.key,row]));
    if (!this.rows.has(this.current)) this.close();
    for (const [key,node] of this.nodes) {
      if (this.rows.has(key)) continue;
      node.remove();this.nodes.delete(key);
    }
    const empty=!main.length && !extra.length;
    if (this.list.hidden!==empty) this.list.hidden=empty;
    if (empty) return;
    caption(this.list,tr("effectsOf",{name:target.token?.name ?? target.actor.name}));
    if (this.main.hidden!==!main.length) this.main.hidden=!main.length;
    if (this.more.hidden!==!extra.length) this.more.hidden=!extra.length;
    if (this.more.getAttribute("aria-expanded")!==String(!!this.expanded)) {
      this.more.setAttribute("aria-expanded",String(!!this.expanded));
      const label=tr(this.expanded?"lessEffects":"moreEffects");
      caption(this.more,label);this.more.dataset.tooltipText=label;
      this.extra.hidden=!this.expanded;
    }
    setText(this.count,String(extra.length));
    this.renderGroup(this.main,main);
    if (this.expanded) this.renderGroup(this.extra,extra);
    if (this.current) this.showCard();
  }

  renderGroup(group,rows) {
    let next=group.firstElementChild;
    for (const row of rows) {
      const {key,effect,timer}=row;
      let node=this.nodes.get(key);
      if (!node) {
        node=this.createIcon(key);
        this.nodes.set(key,node);
      }
      if (node!==next) group.insertBefore(node,next);
      next=node.nextElementSibling;
      const src=displayedIcon(effect,this.target?.actor?.type);
      const state=JSON.stringify([effect.name,src,effect.disabled,!!effect.isTemporary,timer]);
      if (node.state===state) continue;
      node.state=state;
      const img=node.firstElementChild;
      if (img.getAttribute("src")!==src) img.src=src;
      node.classList.toggle("is-disabled",!!effect.disabled);
      node.classList.toggle("is-urgent",!!timer?.urgent);
      const time=timer?.text ?? "";
      caption(node,[effect.name,effect.disabled?tr("inactive"):time].filter(Boolean).join(" · "));
      const badge=node.querySelector(".kts-effect-badge");
      if (time) setText(badge,time);
      else badge.replaceChildren(icon(effect.disabled?"pause":effect.isTemporary?"clock":"infinity"));
      const remaining=node.querySelector(".kts-effect-remaining");
      remaining.hidden=timer?.fraction==null;
      if (!remaining.hidden) remaining.style.transform="scaleX("+timer.fraction+")";
    }
  }

  createIcon(key) {
    const node=button("kts-effect",event=>{
      if (event.detail>1) return;
      if (this.pinned && this.current===key) this.close();
      else this.open(key,true);
    });
    node.setAttribute("aria-controls",this.card.id);
    node.setAttribute("aria-expanded","false");
    const img=element("img");
    img.alt="";img.draggable=false;
    img.addEventListener("error",()=>{
      if (img.getAttribute("src")!=="icons/svg/aura.svg") img.src="icons/svg/aura.svg";
    });
    node.append(img,element("span","kts-effect-badge"),element("span","kts-effect-remaining"));
    node.addEventListener("pointerenter",event=>{
      if (!this.pinned && event.pointerType!=="touch") this.open(key,false);
    });
    node.addEventListener("pointerleave",()=>{
      if (!this.pinned && this.current===key) this.close();
    });
    node.addEventListener("focus",()=>{if (!this.pinned) this.open(key,false);});
    node.addEventListener("contextmenu",event=>{event.preventDefault();this.open(key,true);});
    node.addEventListener("dblclick",()=>this.act(key,"sheet"));
    return node;
  }

  open(key,pinned) {
    if (!this.rows?.has(key)) return;
    if (this.current!==key) this.close();
    this.current=key;
    this.pinned=pinned;
    this.nodes.get(key).setAttribute("aria-expanded","true");
    this.showCard();
  }

  close() {
    if (!this.current) return false;
    this.nodes.get(this.current)?.setAttribute("aria-expanded","false");
    this.current=null;this.pinned=false;this.card.hidden=true;
    this.preview=null;this.toolsKey=null;
    return true;
  }

  escape() {
    if (this.close()) return true;
    if (!this.expanded) return false;
    this.expanded=false;
    this.refresh();
    this.more.focus({preventScroll:true});
    return true;
  }

  showCard() {
    const row=this.rows.get(this.current), {effect}=row;
    const item=effect.parent?.documentName==="Item" ? effect.parent : null;
    const from=item?.name || (effect.origin ? effect.sourceName : "");
    const duration=effect.duration;
    const timed=Number.isFinite(duration?.remaining);
    setText(this.title,effect.name);
    setText(this.time,effect.disabled ? tr("inactive") : !effect.isTemporary ? tr("passive")
      : timed && duration.label ? duration.label : row.timer?.text || tr("temporary"));
    setText(this.source,from && from!==effect.name ? from : "");
    const source=effect.description || item?.system?.description?.value || "";
    if (effect!==this.preview?.effect || source!==this.preview?.source) {
      const preview=this.preview={effect,source};
      this.description.textContent="";
      this.description.scrollTop=0;
      if (source) describe(effect,source).then(text=>{
        if (this.preview===preview) this.description.textContent=text;
      }).catch(error=>console.debug(ID,"Effect description",error));
    }
    this.card.toggleAttribute("data-pinned",this.pinned);
    this.tools.hidden=!this.pinned;
    if (this.pinned) this.renderTools(row);
    this.card.hidden=false;
    this.position();
  }

  position() {
    const anchor=this.nodes.get(this.current);
    if (!anchor || this.card.hidden) return;
    const bounds=anchor.getBoundingClientRect(), list=this.list.getBoundingClientRect();
    if (list.height && (bounds.bottom<=list.top || bounds.top>=list.bottom)) {this.close();return;}
    const top=Math.max(8,Math.min(bounds.top,innerHeight-this.card.offsetHeight-8));
    this.card.style.top=top+"px";
  }

  renderTools(row) {
    const {effect,key}=row, {token}=this.target;
    const rights=effectPermissions(this.target,effect);
    const flags=rights.map ? iconChoices(token) : {};
    const visible=flags[key] ?? defaultIcon(effect);
    const signature=JSON.stringify([key,effect.name,effect.disabled,row.primary,rights,visible,flags[key]]);
    if (this.toolsKey===signature) return;
    this.toolsKey=signature;
    this.tools.replaceChildren();
    const add=(action,glyph,label)=>{
      const control=button("kts-effect-"+action,()=>this.act(key,action));
      const text=tr(label,{name:effect.name});
      caption(control,text);control.dataset.tooltipText=text;
      if (action==="pin") control.setAttribute("aria-pressed",String(row.primary));
      if (action==="map") control.setAttribute("aria-pressed",String(visible));
      control.append(icon(glyph));this.tools.append(control);
    };
    if (!effect.disabled) add("pin","thumbtack",row.primary?"foldEffect":"keepEffect");
    if (rights.map) {
      add("map",visible?"eye":"eye-slash",visible?"hideIcon":"showIcon");
      if (Object.hasOwn(flags,key)) add("reset","rotate-left","resetIcon");
    }
    add("sheet","file-lines","openEffect");
    if (rights.update) add("toggle",effect.disabled?"play":"pause",effect.disabled?"enableEffect":"disableEffect");
    if (rights.remove) add("remove","trash-can",rights.concentration?"endConcentration":"removeEffect");
  }

  async act(key,action) {
    const row=this.rows?.get(key);
    if (!row || this.busy) return;
    const {actor,token}=this.target, {effect}=row;
    const live=()=>{
      const now=effectTarget();
      return now?.actor===actor && now.token===token && visibleEffects(actor).includes(effect);
    };
    this.busy=true;
    try {
      if (!live()) return;
      const rights=effectPermissions(this.target,effect);
      if (action==="sheet") return await effect.sheet?.render({force:true});
      if (action==="pin") {
        const prefs=new Map(game.settings.get(ID,"effectDisplay"));
        if (row.primary===row.standard) prefs.set(row.preference,!row.primary);
        else prefs.delete(row.preference);
        await game.settings.set(ID,"effectDisplay",[...prefs].slice(-200));
      } else if (action==="map" || action==="reset") {
        if (rights.map) await writeIcon(token,key,action==="reset");
      } else if (action==="toggle" && rights.update) {
        await effect.update({disabled:!effect.disabled});
      } else if (action==="remove" && rights.remove) {
        const item=effect.parent?.documentName==="Item" ? effect.parent.name : null;
        const message=tr(item?"confirmItemEffect":"confirmEffect",{name:effect.name,actor:actor.name,item});
        const confirmed=await foundry.applications.api.DialogV2.confirm({
          window:{title:tr("removeEffectTitle")},content:element("div",null,message),modal:true,
          yes:{label:tr("remove")},no:{label:tr("cancel")},rejectClose:false
        });
        if (!confirmed || !live()) return;
        const current=effectPermissions({actor,token},effect);
        if (!current.remove) throw new Error(tr("permission"));
        if (current.concentration) await actor.endConcentration(effect);
        else await effect.delete();
      }
    } catch (error) {ui.notifications.warn(error.message);}
    finally {this.busy=false;this.refresh();}
  }

  destroy() {
    this.close();this.observer.disconnect();
    document.body.classList.remove("kts-integrated-effects");
  }
}
