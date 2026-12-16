import {tr,clamp,healthBarIds,partyMemberUuid} from "./stats.mjs";
import {conditions,conditionIcon} from "./condition-icons.mjs";

const normalize=s=>String(s??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
const create=(tag,cls,label)=>{
  const el=document.createElement(tag);el.className=cls;
  if (label!=null) el.textContent=label;
  return el;
};
function button(cls,label,click) {
  const b=create("button",cls,label);b.type="button";
  if (click) b.addEventListener("click",click);
  return b;
}
const glyph=name=>{
  const icon=create("i","fa-solid fa-"+name);icon.setAttribute("aria-hidden","true");return icon;
};

export function positionPalette(anchor,width,height,w,h) {
  const right=anchor.right+12,left=anchor.left-width-12;
  const x=right+width<=w-10 || (left<10 && w-right>anchor.left) ? right : left;
  return {x:Math.round(clamp(x,10,Math.max(10,w-width-10))),
    y:Math.round(clamp(anchor.top+anchor.height/2-height*.36,10,Math.max(10,h-height-10)))};
}

export function acceptsStatus(row,tab,query) {
  return (tab==="All" || (tab==="Active" ? row.active : row.group===tab))
    && (!query || row.key.includes(normalize(query)));
}

let current;
export function installConditions() {
  // D&D5e and Monk decorate the native HTML synchronously. Read the actual
  // available controls only after those hooks have finished.
  Hooks.on("renderTokenHUD",(app,html,context)=>queueMicrotask(()=>{
    if (!html.isConnected || !app.object || app.element!==html) return;
    if (!game.user.isGM && !partyMemberUuid(app.object)) {
      for (const id of healthBarIds(app.object.document,{includeHPFields:true})) {
        html.querySelector(`.attribute input[name="${id}"]`)?.remove();
      }
    }
    mountConditions(app,html,context);
  }));
  Hooks.on("closeTokenHUD",app=>{if(current?.app===app)dispose()});
  Hooks.on("canvasTearDown",dispose);
}
function dispose(){current?.destroy();current=null}

export function mountConditions(app,html,context={}) {
  const trigger=html.querySelector('.control-icon[data-palette="effects"]');
  const panel=html.querySelector('.palette[data-palette="effects"]');
  const token=app.object;
  const reuse=current?.token===token && panel?.classList.contains("active") ? current.snapshot() : null;
  if(current?.panel===panel && current.token===token)return;
  dispose();
  if (!trigger || !panel || typeof panel.showPopover!=="function") return;
  const choices=context.statusEffects ?? {};
  const rows=Array.from(panel.querySelectorAll(".effect-control[data-status-id]"),control=>{
    const id=control.dataset.statusId, def=choices[id];
    const title=def?.title || control.dataset.tooltipText || control.getAttribute("title")
      || control.closest(".effect-container")?.querySelector(".effect-name")?.textContent || id;
    const active=control.classList.contains("active"),overlay=control.classList.contains("overlay");
    const src=control.getAttribute("src") || def?.src;
    return {control,id,title,active,overlay,src,key:normalize(title+" "+id),group:conditions.get(id)??"States"};
  }).filter(row=>row.src);
  if (!rows.length) return;
  const clear=panel.querySelector(".clear-all");
  const count=rows.filter(row=>row.active).length;
  rows.sort((a,b)=>a.title.localeCompare(b.title,game.i18n.lang));
  let tab=reuse?.tab ?? "All",query=reuse?.query ?? "",grid,search,empty,foot;
  let raf=0,panHook,panTimer,opened=false,focusKey=reuse?.focus,scroll=reuse?.scroll??0;
  let fullHeight=reuse?.fullHeight ?? 0;
  let tabs=[];
  const resize=()=>{
    if(raf||!opened)return;
    raf=requestAnimationFrame(()=>{
      raf=0;
      if(!opened || !trigger.isConnected)return;
      // Keep the search field and tabs still when filtering removes rows.
      fullHeight=Math.max(fullHeight,panel.offsetHeight);
      const pos=positionPalette(trigger.getBoundingClientRect(),panel.offsetWidth,fullHeight,innerWidth,innerHeight);
      panel.style.setProperty("--kts-x",pos.x+"px");
      panel.style.setProperty("--kts-y",pos.y+"px");
    });
  };
  function hide(){
    opened=false;clearTimeout(panTimer);cancelAnimationFrame(raf);raf=0;
    if(panHook!=null){Hooks.off("canvasPan",panHook);panHook=null}
    window.removeEventListener("resize",resize);
    if(panel.isConnected && panel.matches(":popover-open"))panel.hidePopover();
    trigger.setAttribute("aria-expanded","false");
  }
  function close(){app.togglePalette("effects",false)}
  function filter(){
    for(const t of tabs)t.setAttribute("aria-pressed",String(tab===t.dataset.group));
    let n=0;
    for(const row of rows){
      const show=acceptsStatus(row,tab,query);
      row.button.style.display=show?"":"none";
      if(show)n++;
    }
    empty.style.display=n?"none":"";
    empty.textContent=tr(tab==="Active" && !count?"noConditions":"emptyConditions");
    grid.scrollTop=0;resize();
  }
  function instructions(row) {
    const special=row?.id==="exhaustion";
    const main=special?tr("levelCondition")+" +1":row?.id==="concentrating"&&row.active?tr("endConcentration"):tr("toggleCondition");
    const alt=special?tr("levelCondition")+" −1":tr("overlayCondition");
    foot.replaceChildren(glyph("arrow-pointer"),document.createTextNode(main));
    if(!(row?.id==="concentrating"&&row.active))foot.append(glyph("computer-mouse"),document.createTextNode(alt));
  }
  function build(){
    const head=create("div","kts-ch");
    head.append(glyph("sparkles"),create("strong","",tr("conditions")));
    const box=create("label","kts-find");
    search=create("input","");search.type="search";search.autocomplete="off";search.spellcheck=false;
    search.placeholder=tr("searchConditions");search.value=query;search.setAttribute("aria-label",search.placeholder);
    search.addEventListener("input",()=>{query=search.value;filter()});
    search.addEventListener("change",e=>e.stopPropagation());
    box.append(glyph("magnifying-glass"),search);
    const x=button("kts-x",null,close);x.setAttribute("aria-label",tr("closeConditions"));x.append(glyph("xmark"));
    head.append(box,x);
    const groups=create("div","kts-categories");
    for(const id of ["All","Harm","Tactics","States","Active"]){
      if(!["All","Active"].includes(id)&&!rows.some(r=>r.group===id))continue;
      const t=button("",tr(`tab${id}`),()=>{tab=id;filter()});
      t.dataset.group=id;
      if(id==="Active")t.append(create("b","",String(count)));
      groups.append(t);tabs.push(t);
    }
    grid=create("div","kts-grid");
    const bottom=create("div","kts-cfoot");
    foot=create("div","kts-help");instructions();
    bottom.append(foot);
    if(clear){
      const reset=button("kts-reset",tr("clearConditions"),async()=>{
        if(!count || token!==app.object)return;
        const yes=await foundry.applications.api.DialogV2.confirm({
          window:{title:tr("clearConditions")},content:create("p","",tr("confirmConditions")),
          modal:true,rejectClose:false
        });
        if(yes && app.object===token && panel.isConnected && opened)clear.click();
      });
      reset.disabled=!count;bottom.append(reset);
    }
    for(const row of rows){
      // Delegate clicks through the original TokenHUD action handler. The
      // button itself must be the event target for D&D's capture listeners.
      const b=button("effect-control kts-choice");
      b.dataset.action="effect";b.dataset.statusId=row.id;
      b.classList.toggle("active",row.active);b.classList.toggle("overlay",row.overlay);
      b.setAttribute("aria-pressed",String(row.active));
      b.disabled=row.control.matches(":disabled,[aria-disabled=true]");
      const image=create("img","");image.draggable=false;image.alt="";
      const art=conditionIcon(row.id);
      if(art)image.addEventListener("error",()=>{image.src=row.src},{once:true});
      image.src=art||row.src;
      const mark=create("span","kts-medallion");
      mark.append(image);
      const level=row.id==="exhaustion" && token.actor?.system?.attributes?.exhaustion;
      if(level>0)mark.append(create("b","kts-tick",String(level)));
      else if(row.active){
        const tick=create("b","kts-tick");tick.append(glyph(row.overlay?"expand":"check"));mark.append(tick);
      }
      b.append(mark,create("span","kts-label",row.title));
      b.setAttribute("aria-label",row.title+(level?" "+level:"")+(row.overlay?" · "+tr("overlayCondition"):""));
      b.addEventListener("pointerenter",()=>instructions(row));
      b.addEventListener("focus",()=>instructions(row));
      row.button=b;grid.append(b);
    }
    grid.addEventListener("pointerleave",()=>instructions());
    empty=create("div","kts-empty");grid.append(empty);
    panel.replaceChildren(head,groups,grid,bottom);
    panel.addEventListener("wheel",e=>e.stopPropagation(),{passive:true});
    panel.addEventListener("keydown",key);
    filter();
  }
  function key(e){
    if(e.key==="Escape"){
      e.preventDefault();e.stopPropagation();
      if(query){query="";search.value="";filter();search.focus()}else close();
      return;
    }
    const shown=rows.map(r=>r.button).filter(b=>!b.disabled&&!b.style.display);
    if(e.target===search){
      e.stopPropagation();
      if(e.key==="Enter" || e.key==="ArrowDown"){
        e.preventDefault();
        if(e.key==="Enter" && shown.length===1)shown[0].click();else shown[0]?.focus();
      }
      return;
    }
    const index=shown.indexOf(e.target);
    if(index<0 || !e.key.startsWith("Arrow"))return;
    e.stopPropagation();e.preventDefault();
    const columns=getComputedStyle(grid).gridTemplateColumns.split(" ").length;
    const delta={ArrowDown:columns,ArrowUp:-columns,ArrowRight:1,ArrowLeft:-1}[e.key];
    shown[index+delta]?.focus();
  }
  function sync(){
    if(!panel.isConnected)return;
    if(!panel.classList.contains("active")){hide();return}
    if(opened)return;
    opened=true;
    if(!grid)build();
    panel.showPopover();
    trigger.setAttribute("aria-expanded","true");
    resize();
    window.addEventListener("resize",resize);
    panHook=Hooks.on("canvasPan",()=>{clearTimeout(panTimer);panTimer=setTimeout(resize,90)});
    if(scroll)grid.scrollTop=scroll;
    if(focusKey){
      const target=focusKey==="search"?search:rows.find(r=>r.id===focusKey)?.button;
      target?.focus({preventScroll:true});focusKey=null;
    }
  }
  panel.classList.remove("status-effects");
  panel.classList.add("kts-conditions");
  panel.style.removeProperty("grid-template-rows");panel.style.removeProperty("grid-auto-flow");
  panel.setAttribute("popover","manual");panel.setAttribute("role","group");
  panel.setAttribute("aria-label",tr("conditions"));panel.id="kts-token-conditions";
  trigger.setAttribute("aria-controls",panel.id);
  const observer=new MutationObserver(sync);
  observer.observe(panel,{attributes:true,attributeFilter:["class"]});
  current={app,panel,token,snapshot:()=>({tab,query,fullHeight,scroll:grid?.scrollTop,
    focus:document.activeElement===search?"search":document.activeElement?.dataset?.statusId}),
    destroy:()=>{observer.disconnect();hide();panel.removeEventListener("keydown",key)}};
  sync();
}
