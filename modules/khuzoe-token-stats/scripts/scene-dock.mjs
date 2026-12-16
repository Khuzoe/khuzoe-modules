import {glyph as icon,panelBounds,placeWidget,setIfChanged,setAttributeIfChanged} from "../../khuzoe-ui/scripts/ui.mjs";
import {ID,tr} from "./stats.mjs";
import {iconChoices,iconEditor,iconVisible} from "./scene-icons.mjs";

const el=(tag,cls)=>{
  const node=document.createElement(tag);
  if (cls) node.className=cls;
  return node;
};
export {panelBounds};

function section(name,appId,label) {
  const root=el("section","kts-dock-section");
  root.id=ID+"-"+name;
  const row=el("div","kts-dock-row");
  row.id=root.id+"-row";
  const action=el("button","kts-open-panel");
  action.type="button";
  action.setAttribute("aria-expanded","false");
  action.setAttribute("aria-label",label);
  action.setAttribute("aria-controls",name==="scenes" ? appId : ID+"-icon-editor");
  action.append(icon(name==="scenes" ? "chevron-right" : "gear"));
  row.append(action);
  root.append(el("span","kts-rule"),row);
  return {root,row,action,appId};
}

function addSettingsHeader({row},close) {
  const head=el("button","kts-dock-fold"),indicator=el("span");
  head.type="button";
  head.setAttribute("aria-controls",row.id);
  indicator.setAttribute("aria-hidden","true");
  head.append(icon("sliders"),"SETTINGS",indicator);
  row.before(head);
  const fold=collapsed=>{
    row.hidden=collapsed;
    head.setAttribute("aria-expanded",String(!collapsed));
    indicator.textContent=collapsed ? "+" : "−";
  };
  fold(!!game.settings.get(ID,"settingsCollapsed"));
  head.addEventListener("click",()=>{
    close();
    fold(!row.hidden);
    game.settings.set(ID,"settingsCollapsed",row.hidden).catch(error=>console.warn(ID,error));
  });
}

export class SceneDock {
  constructor(signal) {
    this.scenes=section("scenes","scene-navigation",tr("chooseScene"));
    this.settings=section("settings","scene-controls",tr("chooseIcons"));
    this.sections=[this.scenes,this.settings];
    addSettingsHeader(this.settings,()=>this.close());
    this.current=el("span","kts-scene-name");
    this.scenes.action.prepend(this.current);
    this.scenes.action.addEventListener("click",()=>{
      if (!this.scenes.canOpen) return;
      if (this.open===this.scenes) this.close();
      else this.show(this.scenes,"scenes",this.scenes.action);
    });
    // Keep the native GM menu available on the current scene's summary.
    this.scenes.action.addEventListener("contextmenu",event=>{
      const target=this.scenes.viewed;
      if (!target || !game.user.isGM) return;
      event.preventDefault();
      target.dispatchEvent(new window.MouseEvent("contextmenu",{
        bubbles:true,cancelable:true,button:2,view:window,clientX:event.clientX,clientY:event.clientY
      }));
    });
    this.scenes.row.addEventListener("click",event=>{
      if (event.target.closest("#scene-navigation .scene,#scene-navigation-previous")) this.close();
    },true);
    this.settings.action.addEventListener("click",()=>this.configure());

    // Capture the choice before Foundry changes the active layer. Do not
    // intercept its click. The new tools may arrive in a later partial render.
    this.settings.row.addEventListener("click",event=>{
      const button=event.target.closest("#scene-controls button.layer[data-control]");
      if (!button || button.disabled || button.closest("[data-kts-hidden]")) return;
      const name=button.dataset.control;
      const same=this.requested===name || (this.mode==="tools" && this.settings.active===name);
      this.close();
      if (same) return;
      this.requested=name;
      this.showRequested();
    },true);
    document.addEventListener("pointerdown",event=>{
      const part=this.open ?? (this.requested ? this.settings : null);
      if (part && !part.root.contains(event.target)) this.close();
    },{capture:true,signal});
  }

  showRequested() {
    const part=this.settings;
    if (!this.requested || this.requested!==part.active) return;
    this.requested=null;
    if (part.hasTools) this.show(part,"tools",part.layer);
  }

  configure() {
    const part=this.settings;
    if (this.editor) return this.close();
    this.close();
    const editor=iconEditor(part.node,element=>{
      if (this.editor===element) this.close(true);
      this.refreshTools();
    });
    editor.id=ID+"-icon-editor";
    this.editor=editor;
    part.row.append(editor);
    this.show(part,"editor",part.action);
  }

  show(part,mode,trigger) {
    if (this.open) this.close();
    this.open=part;
    this.mode=mode;
    this.trigger=trigger;
    this.position();
    part.root.dataset.open=mode;
    trigger.setAttribute("aria-expanded","true");
    if (part.panel && !this.editor) part.panel.scrollTop=0;
  }

  close(focus=false) {
    const pending=!!this.requested;
    this.requested=null;
    if (!this.open) return pending;
    this.open.root.removeAttribute("data-open");
    this.trigger.setAttribute("aria-expanded","false");
    if (focus) this.trigger.focus({preventScroll:true});
    this.editor?.remove();
    this.open=this.mode=this.trigger=this.editor=null;
    return true;
  }

  position() {
    if (!this.open) return;
    const {row,root}=this.open;
    const preferred=this.mode==="tools" ? 260 : 320;
    const downTo=this.open===this.scenes ? window.innerHeight : null;
    const {above=false,below=false,width,height}=panelBounds(row.getBoundingClientRect(),window.innerWidth,preferred,downTo);
    root.toggleAttribute("data-above",above);
    root.toggleAttribute("data-below",below);
    root.style.setProperty("--kts-panel-width",width+"px");
    root.style.setProperty("--kts-panel-height",height+"px");
  }

  refreshScene() {
    const part=this.scenes, nav=part.node;
    part.panel=nav;
    setIfChanged(part.root,"hidden",!nav?.querySelector(".scene[data-scene-id]") || nav.hidden);
    const viewed=part.viewed=nav?.querySelector("#scene-navigation-viewed .scene");
    // Monk can list the same scene under viewed, active and inactive. Keep
    // levels separate since several share the same scene ID.
    const seen=new Set(viewed ? [viewed.dataset.sceneId] : []);
    for (const scene of nav?.querySelectorAll(".scene[data-scene-id]:not([data-level-id])") ?? []) {
      scene.toggleAttribute("data-kts-hidden",seen.has(scene.dataset.sceneId));
      seen.add(scene.dataset.sceneId);
    }
    part.canOpen=!!nav?.querySelector('.scene[data-scene-id]:not([data-kts-hidden]),#scene-navigation-previous:not([data-tooltip="MonksSceneNavigation.NoPreviousScene"])');
    setAttributeIfChanged(part.action,"aria-disabled",!part.canOpen);
    if (!part.canOpen && this.open===part) this.close();
    const level=nav?.querySelector(".scene-level:is(.view,.active) .ellipsis");
    const title=viewed?.querySelector(".ellipsis")?.textContent;
    const name=title && level ? title+" · "+level.textContent : title;
    setIfChanged(this.current,"textContent",name || tr("chooseScene"));
    setAttributeIfChanged(part.action,"aria-label",name ? tr("chooseScene")+" · "+name : tr("chooseScene"));
  }

  refreshTools() {
    const part=this.settings, controls=part.node;
    setIfChanged(part.root,"hidden",!controls?.querySelector("button.layer") || controls.hidden);
    if (part.root.hidden) {
      if (this.open===part || this.requested) this.close();
      return;
    }
    const exceptions=iconChoices();
    const layers=Array.from(controls.querySelectorAll("button.layer[data-control]"));
    // The active control updates before aria-pressed on a partial render.
    const active=globalThis.ui?.controls?.control?.name;
    part.layer=layers.find(b=>b.dataset.control===active) ?? layers.find(b=>b.getAttribute("aria-pressed")==="true");
    part.active=part.layer?.dataset.control;
    for (const layer of layers) {
      layer.parentElement.toggleAttribute("data-kts-hidden",!iconVisible(exceptions,layer.dataset.control));
      setAttributeIfChanged(layer,"aria-expanded",this.mode==="tools" && layer===part.layer);
    }
    part.panel=controls.querySelector("#scene-controls-tools");
    part.hasTools=false;
    if (part.panel) {
      setAttributeIfChanged(part.panel,"data-kts-title",part.layer?.getAttribute("aria-label") ?? "SETTINGS");
      for (const button of part.panel.querySelectorAll("button.tool[data-tool]")) {
        const visible=iconVisible(exceptions,part.active,button.dataset.tool);
        button.parentElement.toggleAttribute("data-kts-hidden",!visible);
        part.hasTools ||= visible;
      }
    }
    if (this.mode==="tools") {
      if (!part.hasTools || !part.layer || part.layer.closest("[data-kts-hidden]")) this.close();
      else this.trigger=part.layer;
    }
    this.showRequested();
  }

  // Scenes sits above users. Settings stays at the bottom of the column.
  mount(dock) {
    if (!dock) {
      this.restore();
      return null;
    }
    for (const part of this.sections) {
      const node=document.getElementById(part.appId) ?? part.row.querySelector("#"+part.appId);
      part.node=node?.tagName==="TEMPLATE" ? null : node;
      if (!part.node) {
        part.root.remove();
        continue;
      }
      if (!part.row.contains(node)) {
        if (!part.home?.isConnected) {
          part.home=document.createComment(part.appId);
          node.before(part.home);
        }
        part.row.querySelector("#"+part.appId)?.remove();
        part.row.insertBefore(node,part.action);
      }
    }
    if (this.settings.node) placeWidget(dock,"settings",this.settings.root);
    if (this.scenes.node) placeWidget(dock,"scenes",this.scenes.root);
    this.refreshScene();
    this.refreshTools();
    if (this.open?.root.hidden) this.close();
    this.position();
  }

  restore() {
    this.close();
    const controls=this.settings.node;
    for (const part of this.sections) {
      const {node,home}=part;
      if (!node) home?.remove();
      else {
        for (const item of node.querySelectorAll("[data-kts-hidden]")) item.removeAttribute("data-kts-hidden");
        for (const layer of node.querySelectorAll("button.layer")) layer.removeAttribute("aria-expanded");
        if (part.panel) delete part.panel.dataset.ktsTitle;
        if (home?.isConnected) home.replaceWith(node);
        else document.getElementById(part===this.scenes ? "ui-left-column-2" : "ui-left-column-1")?.prepend(node);
      }
      part.root.remove();
      part.node=part.home=part.panel=null;
    }
    if (controls?.isConnected && globalThis.ui?.controls?.element===controls
        && controls.querySelector("#scene-controls-tools")?.clientHeight) ui.controls.setPosition();
  }
}
