import {ID, canEdit, clamp, healthPaint, hitPoints, saveVitals, tr} from "./stats.mjs";
import {partyMembers} from "./party.mjs";
import {readoutAt} from "./bars.mjs";
import {defaultIcon, effectKey, iconChoices, writeIcon} from "./effects.mjs";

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
function selected() {
  const list=globalThis.canvas?.ready ? canvas.tokens?.controlled ?? [] : [];
  return list.length===1 && canEdit(list[0]) ? list[0] : null;
}

export class Panels {
  constructor() {
    this.root=el("div"); this.root.id="khuzoe-token-stats-ui";
    (document.querySelector("#interface") ?? document.body).append(this.root);
    this.controller=new AbortController();
    const {signal}=this.controller;
    this.actions=el("div","kts-actions");
    this.launch=button(tr("buffs"),tr("buffs"),()=>{this.openBuffs=!this.openBuffs; this.refresh();});
    this.launch.setAttribute("aria-controls","kts-effects");
    this.effects=el("section","kts-panel kts-effects"); this.effects.id="kts-effects";
    this.actions.append(this.launch,this.effects);
    this.party=el("section","kts-panel kts-party"); this.party.setAttribute("aria-label",tr("party"));
    const header=el("header");
    this.handle=button("⠿  "+tr("party"),tr("moveParty"),()=>{},{tooltip:false}); this.handle.className="kts-grip";
    this.fold=button("−",tr("minimize"),()=>{this.prefs.collapsed=!this.prefs.collapsed;this.refresh();this.savePosition();},{tooltip:false});
    this.members=el("div","kts-members"); this.members.id="kts-party-members";
    this.fold.setAttribute("aria-controls",this.members.id);
    header.append(this.handle,this.fold); this.party.append(header,this.members);
    this.readout=el("div","kts-readout");this.readout.setAttribute("role","tooltip");this.readout.hidden=true;
    this.root.append(this.actions,this.party,this.readout);
    const saved=game.settings.get(ID,"party") ?? {};
    this.prefs={x:Number.isFinite(saved.x)?clamp(saved.x,0,1):null,y:Number.isFinite(saved.y)?clamp(saved.y,0,1):.19,collapsed:!!saved.collapsed};
    this.wireDrag();
    this.onResize=new ResizeObserver(()=>this.position());
    this.onResize.observe(this.party);
    const sidebar=document.querySelector("#ui-right");
    if (sidebar) this.onResize.observe(sidebar);
    window.addEventListener("resize",()=>this.position(),{signal});
    document.addEventListener("keydown",event=>{
      if (event.key!=="Escape" || (!this.editor && !this.openBuffs)) return;
      if (!this.root.contains(document.activeElement) && !document.activeElement?.matches("body,canvas")) return;
      if (this.editor) this.closeEditor(); else {this.openBuffs=false;this.refresh();this.launch.focus();}
      event.preventDefault(); event.stopPropagation();
    },{capture:true,signal});
    this.root.addEventListener("keydown",e=>e.stopPropagation(),{signal});
  }

  savePosition() { game.settings.set(ID,"party",{...this.prefs}).catch(e=>console.warn(ID,e)); }
  showReadout(event) {
    const hp=event && readoutAt(event);
    this.pointer=hp ? {clientX:event.clientX,clientY:event.clientY} : null;
    this.readout.hidden=!hp;
    if (!hp) return;
    this.readout.textContent=hp.name+" · "+hp.current+" / "+hp.max+" "+tr("current")+(hp.temp?" · +"+hp.temp+" "+tr("temp"):"");
    const x=clamp(event.clientX+12,4,innerWidth-this.readout.offsetWidth-4);
    const y=clamp(event.clientY-this.readout.offsetHeight-8,4,innerHeight-this.readout.offsetHeight-4);
    this.readout.style.left=x+"px";this.readout.style.top=y+"px";
  }
  limits() {
    return {x:Math.max(1,innerWidth-this.party.offsetWidth-16),y:Math.max(1,innerHeight-this.party.offsetHeight-16)};
  }
  position() {
    const sidebar=document.querySelector("#ui-right")?.getBoundingClientRect();
    const right=sidebar?.width ? Math.min(innerWidth*.48,Math.max(0,innerWidth-sidebar.left)) : 0;
    this.root.style.setProperty("--kts-side",(right+10)+"px");
    const range=this.limits();
    this.party.style.left=(8+(this.prefs.x===null?Math.min(96,range.x*.1):range.x*this.prefs.x))+"px";
    this.party.style.top=(8+range.y*this.prefs.y)+"px";
  }
  wireDrag() {
    const grip=this.handle;
    const move=(x,y)=>{const max=this.limits();this.prefs.x=clamp((x-8)/max.x,0,1);this.prefs.y=clamp((y-8)/max.y,0,1);this.position();};
    let drag;
    grip.addEventListener("pointerdown",e=>{
      if (e.button!==0 || !e.isPrimary) return;
      const box=this.party.getBoundingClientRect();
      drag={id:e.pointerId,x:e.clientX-box.left,y:e.clientY-box.top,old:{...this.prefs}};
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener("pointermove",e=>{if(drag?.id===e.pointerId)move(e.clientX-drag.x,e.clientY-drag.y);});
    grip.addEventListener("pointerup",e=>{if(drag?.id===e.pointerId){drag=null;this.savePosition();}});
    grip.addEventListener("lostpointercapture",()=>{if(drag){this.prefs=drag.old;drag=null;this.position();}});
    grip.addEventListener("keydown",e=>{
      const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      if (!Object.hasOwn(directions,e.key)) return;
      const [x,y]=directions[e.key], box=this.party.getBoundingClientRect(), step=e.shiftKey?32:8;
      move(box.left+x*step,box.top+y*step);e.preventDefault();this.savePosition();
    });
  }

  refresh(mapActive=!!globalThis.canvas?.ready) {
    const token=mapActive ? selected() : null;
    if (this.active!==token) {this.active=token; this.openBuffs=false; this.effectKey=null;}
    this.launch.hidden=!token;
    this.launch.setAttribute("aria-expanded",String(!!this.openBuffs && !!token));
    this.effects.hidden=!token || !this.openBuffs;
    if (token) {
      const effects=token.actor.appliedEffects;
      this.launch.textContent=tr("buffs")+" · "+effects.length;
      if (this.openBuffs) this.renderEffects(token,effects);
    }
    const members=partyMembers();
    if (this.editor && !members.some(m=>m.uuid===this.editor.uuid && m.editable)) this.closeEditor();
    this.party.hidden=!members.length;
    this.members.hidden=this.prefs.collapsed;
    this.fold.textContent=this.prefs.collapsed?"+":"−";
    this.fold.setAttribute("aria-expanded",String(!this.prefs.collapsed));
    this.fold.setAttribute("aria-label",tr(this.prefs.collapsed?"expand":"minimize"));
    if (!this.prefs.collapsed) {
      const key=JSON.stringify(members.map(m=>[m.uuid,m.name,m.img,m.current,m.max,m.temp,m.editable]));
      if (key!==this.partyKey) {
        this.partyKey=key;
        this.members.replaceChildren(...members.map(m=>this.member(m)));
      }
    }
    this.position();
    if (this.pointer) this.showReadout(mapActive ? this.pointer : null);
  }

  member(hp) {
    const row=hp.editable ? button("",tr("editNamed",{name:hp.name}),()=>this.openEditor(hp.uuid),{tooltip:false}) : el("div");
    row.className="kts-member";
    row.append(image(hp.img));
    const body=el("span","kts-body"), line=el("span","kts-line");
    line.append(el("span","kts-name",hp.name),el("span","kts-number",hp.current+"/"+hp.max));
    if (hp.temp) line.append(el("span","kts-extra","+"+hp.temp));
    const track=el("span","kts-track"), normal=el("span"), shield=el("span","kts-shield");
    const paint=healthPaint(hp); normal.style.backgroundColor=paint.color;
    normal.style.width=100*paint.life+"%";shield.style.width=100*paint.shield+"%";
    track.append(normal,shield);body.append(line,track);row.append(body);
    if (hp.editable) row.setAttribute("aria-label",tr("editNamed",{name:hp.name})+", "+hp.current+"/"+hp.max+" +"+hp.temp);
    return row;
  }

  renderEffects(token,effects) {
    const flags=iconChoices(token), writable=token.document.canUserModify(game.user,"update");
    const rows=effects.map(effect=>({
      key:effectKey(effect),name:effect.name,img:effect.img,base:defaultIcon(effect),
      removable:!!effect.canUserModify?.(game.user,"delete"),
      source:effect.parent?.documentName==="Item" ? effect.parent.name : effect.origin ? effect.sourceName : "",
      time:effect.isTemporary ? effect.duration?.label || tr("temporary") : tr("passive")
    }));
    const key=JSON.stringify([token.document.uuid,token.name,writable,flags,rows]);
    if (key===this.effectKey) return;
    this.effectKey=key;
    const title=el("header");title.append(el("strong",null,tr("buffsOf",{name:token.name})),el("small",null,tr("onMap")));
    const list=el("ul");
    for (const row of rows) {
      const show=flags[row.key] ?? row.base, item=el("li");
      item.append(image(row.img));
      const body=el("span","kts-body");body.append(el("strong",null,row.name),el("small",null,[row.source,row.time].filter(Boolean).join(" · ")));
      const action=button("",tr(show?"hideIcon":"showIcon",{name:row.name}),()=>this.toggleIcon(token,row.key,false,action));
      action.append(el("i",show?"fa-solid fa-eye":"fa-solid fa-eye-slash"));
      action.setAttribute("aria-pressed",String(show));action.disabled=!writable;
      item.append(body,action);
      if (Object.hasOwn(flags,row.key)) {
        const reset=button("↶",tr("resetIcon",{name:row.name}),()=>this.toggleIcon(token,row.key,true,reset));
        reset.disabled=!writable;item.append(reset);
      }
      const remove=button("×",tr("removeEffect",{name:row.name}),()=>this.removeEffect(token,row.key,remove));
      remove.className="kts-remove-effect";remove.disabled=!row.removable;
      item.append(remove);
      list.append(item);
    }
    this.effects.replaceChildren(title,rows.length?list:el("p",null,tr("noEffects")));
  }
  async toggleIcon(token,key,reset,button) {
    button.disabled=true;
    try { await writeIcon(token,key,reset); }
    catch(e) { ui.notifications.warn(e.message); }
    finally { this.effectKey=null;this.refresh(); }
  }

  async removeEffect(token,key,button) {
    if (this.removalPending) return;
    this.removalPending=true;button.disabled=true;
    try {
      const find=()=>token.actor?.appliedEffects.find(e=>effectKey(e)===key);
      const effect=find();
      if (!effect || !canEdit(token) || !effect.canUserModify(game.user,"delete")) return;
      const item=effect.parent?.documentName==="Item" ? effect.parent.name : null;
      const message=tr(item?"confirmItemEffect":"confirmEffect",{name:effect.name,actor:token.actor.name,item});
      const confirmed=await foundry.applications.api.DialogV2.confirm({
        window:{title:tr("removeEffectTitle")},content:el("div",null,message),modal:true,
        yes:{label:tr("remove")},no:{label:tr("cancel")}
      });
      if (!confirmed || selected()!==token) return;
      const current=find();
      if (current!==effect) return;
      if (!canEdit(token) || !current.canUserModify(game.user,"delete")) throw new Error(tr("permission"));
      if (current.statuses?.has(CONFIG.specialStatusEffects.CONCENTRATING) && token.actor.concentration.effects.has(current)) {
        await token.actor.endConcentration(current);
      } else await current.delete();
    } catch (error) {ui.notifications.warn(error.message);}
    finally {this.removalPending=false;this.effectKey=null;this.refresh();}
  }

  closeEditor() { this.editor?.form.remove(); this.editor=null; }
  openEditor(uuid) {
    const getMember=()=>partyMembers().find(m=>m.uuid===uuid && m.editable);
    const member=getMember();
    if (!member) return;
    this.closeEditor();
    const hp=member, form=el("form","kts-panel kts-editor");
    const state=this.editor={uuid,form,fields:{},original:{},saving:false};
    const head=el("header");head.append(el("strong",null,member.name),button("×",tr("close"),()=>this.closeEditor()));
    form.append(head);
    const line=el("div","kts-fields");
    for (const name of ["current","max","temp"]) {
      const label=el("label",null,tr(name)), input=el("input");
      input.type="text";input.autocomplete="off";input.spellcheck=false;input.name=name;
      input.value=state.original[name]=String(hp[name]);state.fields[name]=input;
      input.addEventListener("focus",()=>{input.select();modeLabel.hidden=name!=="max" && mode.value==="effective";hint.textContent=tr(name==="current"?"currentHint":name==="temp"?"tempHint":"maxHint");});
      label.append(input);line.append(label);
    }
    const apply=el("button",null,tr("apply")); apply.type="submit";line.append(apply);
    const modeLabel=el("label","kts-mode",tr("maxMode")), mode=el("select");
    const maxModes=member.actor.type==="character" ? ["effective","base","auto"] : ["effective","base"];
    for (const k of maxModes) {const opt=el("option",null,tr(k));opt.value=k;mode.append(opt);}
    modeLabel.append(mode);modeLabel.hidden=true;
    mode.addEventListener("change",()=>{
      const current=getMember();
      if (!current) {this.closeEditor();return;}
      state.fields.max.readOnly=mode.value==="auto";
      state.original.max=String(mode.value==="base" ? current.actor._source.system.attributes.hp.max ?? current.actor.system.attributes.hp.max : current.max);
      state.fields.max.value=state.original.max;
      if (mode.value!=="auto") state.fields.max.focus();
    });
    const hint=el("small",null,tr("currentHint")),error=el("small","kts-error");error.setAttribute("role","alert");
    form.append(line,modeLabel,hint,error);this.root.append(form);
    form.addEventListener("submit",async e=>{
      e.preventDefault();if(state.saving)return;
      const edits={};
      for (const [k,v] of Object.entries(state.fields)) if (!v.readOnly && v.value.trim()!==state.original[k]) edits[k]=v.value;
      if (mode.value==="base" && !Object.hasOwn(edits,"max")) edits.max=state.fields.max.value;
      state.saving=true;apply.disabled=true;error.textContent="";
      try {
        const current=getMember();
        if (!current) throw new Error(tr("permission"));
        await saveVitals(current.actor,edits,mode.value,()=>{
          // A retry after a refused native damage operation must not reapply a relative maximum or a shield correction.
          const updated=hitPoints(getMember()?.actor ?? current.actor);
          mode.value="effective";state.fields.max.readOnly=false;
          for (const k of ["max","temp"]) state.fields[k].value=state.original[k]=String(updated[k]);
        });
        if (this.editor===state) this.closeEditor();
      } catch(ex) { error.textContent=ex.message; }
      finally { state.saving=false;apply.disabled=false;this.refresh(); }
    });
    state.fields.current.focus();
  }

  destroy() { this.controller.abort();this.onResize.disconnect();this.closeEditor();this.root.remove(); }
}
