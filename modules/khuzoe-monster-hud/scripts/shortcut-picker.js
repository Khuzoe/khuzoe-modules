import {actionList,hasTiming,timings} from "./bar-model.js";
import {findMatchingOption,isMultiattackOption} from "./action-service.js";
import {MAX_QUICK_ACTIONS} from "./constants.js";

const tr=k=>game.i18n.localize("KHMH.Config."+k);
const bar=k=>game.i18n.localize("KHMH.Bar."+k);
const esc=s=>foundry.utils.escapeHTML(String(s??"")).replaceAll('"',"&quot;").replaceAll("'","&#39;");
const icon=i=>`<i class="fa-solid fa-${i}" aria-hidden="true"></i>`;
const fold=s=>String(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const group=o=>["weapon","feat","spell"].includes(o.itemType)?o.itemType:"other";
const id=o=>o.item.id;
const art=o=>`<img draggable="false" alt="" src="${esc(o.img)}">`;
const tip=s=>`aria-label="${esc(s)}" data-tooltip-text="${esc(s)}"`;

export class ShortcutPicker {
  static async create(actor,draft){
    const data=await actionList(actor,{...draft,quick:[],autoQuick:true});
    return new ShortcutPicker(actor,draft,data);
  }

  constructor(actor,draft,data){
    this.actor=actor;
    this.hasBook=!!data.spells.length;
    this.limit=MAX_QUICK_ACTIONS-Number(this.hasBook);
    this.pins=data.pinned.map(id);
    this.originalPins=[...this.pins];
    this.entries=new Map([...data.offered,...data.pinned].map(o=>[id(o),o]));
    this.autoIds=data.quick.map(id).filter(k=>!this.pins.includes(k));
    this.auto=draft.autoQuick&&!draft.quick.length;
    this.missing=[];
    const selected=new Set();
    for(const ref of draft.quick){
      const o=findMatchingOption(data.offered,ref);
      if(o)selected.add(id(o));
      else this.missing.push(ref);
    }
    this.options=[...this.entries.values()].filter(o=>!isMultiattackOption(o)||selected.has(id(o)))
      .sort((a,b)=>a.label.localeCompare(b.label,game.i18n.lang,{numeric:true}));
    this.manual=this.auto?[...this.autoIds]:[...selected];
    this.kind="all";this.query="";this.timing="";this.only=false;
  }

  get selected(){return [...new Set([...this.pins,...this.manual])];}
  get removedPins(){return this.originalPins.filter(k=>!this.pins.includes(k));}

  selection(){
    return {quick:this.auto?[]:[...this.manual.map(k=>this.entries.get(k).ref),...this.missing],autoQuick:this.auto};
  }

  reset(auto){
    this.auto=auto;
    this.pins=auto?[...this.originalPins]:[];
    this.manual=auto?[...this.autoIds]:[];
    this.missing=[];
  }

  toggle(key){
    const o=this.entries.get(key);
    if(!o)return;
    if(this.selected.includes(key)){
      this.pins=this.pins.filter(k=>k!==key);
      this.manual=this.manual.filter(k=>k!==key);
    }else{
      if(this.selected.length>=this.limit||o.itemType==="consumable")return;
      this.manual.push(key);
    }
    this.auto=false;
  }

  move(key,position){
    const free=this.manual.filter(k=>!this.pins.includes(k));
    const from=free.indexOf(key),to=position-this.pins.length;
    if(from<0||to<0||to>=free.length||from===to)return;
    free.splice(from,1);free.splice(to,0,key);
    this.manual=[...this.manual.filter(k=>this.pins.includes(k)),...free];
    this.auto=false;
  }

  results(){
    const terms=fold(this.query).split(/\s+/),selected=this.selected;
    return this.options.filter(o=>{
      if((this.only||o.itemType==="consumable")&&!selected.includes(id(o)))return false;
      if(this.kind!=="all"&&group(o)!==this.kind)return false;
      return hasTiming(o,this.timing)&&terms.every(t=>fold(o.label).includes(t));
    });
  }

  mount(root){
    if(!root)return;
    this.root=root;
    const kinds=["all",...["weapon","feat","spell","other"].filter(k=>this.options.some(o=>group(o)===k))];
    root.innerHTML=`<header><img src="${esc(this.actor.img||"icons/svg/mystery-man.svg")}" alt="">
       <div><h2>${esc(this.actor.name)}</h2><span class="kp-summary"></span></div>
       <button type="button" data-op="reset">${icon("wand-magic-sparkles")}${esc(tr("Suggest"))}</button>
       <button type="button" data-op="clear">${icon("eraser")}${esc(tr("Clear"))}</button></header>
       <div class="kp-slots"></div><div class="kp-hint"></div>
       <div class="kp-tools"><label>${icon("magnifying-glass")}<input type="search" autocomplete="off" placeholder="${esc(tr("Search"))}"
         aria-label="${esc(tr("Search"))}" value="${esc(this.query)}"></label>
         <select aria-label="${esc(bar("timing"))}">${["",...timings].map(t=>`<option value="${t}">${esc(bar(t||"allTiming"))}</option>`).join("")}</select>
         <button type="button" data-op="only">${icon("check-double")}${esc(tr("Only"))}</button></div>
       <nav>${kinds.map(k=>`<button type="button" data-op="kind" data-kind="${k}">${esc(tr("Type_"+k))}</button>`).join("")}<small></small></nav>
       <section class="kp-cards"></section>`;
    const search=root.querySelector("input"),select=root.querySelector("select");
    select.value=this.timing;
    search.oninput=()=>{this.query=search.value;this.render(true);};
    search.onkeydown=e=>{if(e.key==="Enter")e.preventDefault();};
    select.onchange=()=>{this.timing=select.value;this.render(true);};
    root.onclick=e=>{
      const btn=e.target.closest("[data-op]");
      if(!btn||btn.disabled)return;
      const {op,key,kind,index}=btn.dataset;
      if(op==="reset"||op==="clear")this.reset(op==="reset");
      if(op==="kind")this.kind=kind;
      if(op==="only")this.only=!this.only;
      if(op==="toggle")this.toggle(key);
      if(op==="missing")this.missing.splice(Number(index),1);
      if(op==="left"||op==="right")this.move(key,this.selected.indexOf(key)+(op==="right"?1:-1));
      this.render(op==="kind"||op==="only");
    };
    let dragged=null;
    root.ondragstart=e=>{
      const slot=e.target.closest('[data-slot][draggable="true"]');
      if(!slot)return;
      dragged=slot.dataset.slot;
      e.dataTransfer.effectAllowed="move";
      e.dataTransfer.setData("text/plain",dragged);
    };
    root.ondragover=e=>{
      const slot=e.target.closest('[data-slot][draggable="true"]');
      if(!dragged||!slot)return;
      e.preventDefault();e.dataTransfer.dropEffect="move";
      slot.classList.add("kp-target");
    };
    root.ondragleave=e=>e.target.closest("[data-slot]")?.classList.remove("kp-target");
    root.ondragend=()=>{dragged=null;root.querySelectorAll(".kp-target").forEach(s=>s.classList.remove("kp-target"));};
    root.ondrop=e=>{
      e.preventDefault();e.stopPropagation();
      const slot=e.target.closest("[data-slot]");
      if(slot&&dragged)this.move(dragged,this.selected.indexOf(slot.dataset.slot));
      dragged=null;this.render();
    };
    this.render(true);
  }

  render(reset=false){
    const selected=this.selected,full=selected.length>=this.limit;
    const find=s=>this.root.querySelector(s);
    find(".kp-summary").textContent=`${tr(this.auto?"Auto":"Manual")} · ${selected.length} / ${this.limit} ${tr("Shortcuts")}`;
    find("[data-op=reset]").setAttribute("aria-pressed",this.auto);
    find("[data-op=only]").setAttribute("aria-pressed",this.only);
    this.root.querySelectorAll("[data-kind]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.kind===this.kind));
    const slots=Array.from({length:MAX_QUICK_ACTIONS},(_,i)=>{
      const num=`<b>${(i+1)%10}</b>`;
      if(i===this.limit&&this.hasBook)return `<div class="kp-book" ${tip(bar("book"))}>${num}${icon("book-open")}<span>${esc(bar("book"))}</span></div>`;
      const key=selected[i],o=this.entries.get(key);
      if(!o)return `<div class="kp-empty">${num}${icon("plus")}</div>`;
      const pinned=this.pins.includes(key);
      const control=(op,glyph,title,disabled=false)=>`<button type="button" data-op="${op}" data-key="${esc(key)}"
        ${tip(tr(title)+" · "+o.label)} ${disabled?"disabled":""}>${icon(glyph)}</button>`;
      return `<div data-slot="${esc(key)}" draggable="${!pinned}" data-tooltip-text="${esc(o.label)}">
        ${num}${art(o)}${pinned?icon("thumbtack"):""}<span>${esc(o.label)}</span>
        <div>${pinned?"":control("left","angle-left","Left",i<=this.pins.length)}
        ${control("toggle","xmark",pinned?"Unpin":"Remove")}
        ${pinned?"":control("right","angle-right","Right",i>=selected.length-1)}</div></div>`;
    });
    find(".kp-slots").innerHTML=slots.join("");
    find(".kp-hint").innerHTML=esc(tr(full?"Full":"Arrange"))+(this.pins.length?" "+esc(tr("PinNote")):"")
      + (selected.length>this.limit?" "+esc(tr("Overflow")):"")
      +this.missing.map((r,i)=>`<button type="button" data-op="missing" data-index="${i}" ${tip(tr("Remove"))}>${esc(r.itemName||r.itemId)} · ${esc(bar("Unavailable"))} ${icon("xmark")}</button>`).join("");
    const list=this.results(),cards=find(".kp-cards"),top=cards.scrollTop;
    find("nav small").textContent=String(list.length);
    cards.innerHTML=list.map(o=>{
      const key=id(o),pos=selected.indexOf(key),on=pos>=0;
      const detail=[tr("Type_"+group(o)),o.itemType==="spell"?Number(o.item.system.level||0)+"°":"",
        ...[...new Set(o.activationTypes??[o.activationType])].map(t=>timings.includes(t)?bar(t):o.subtitle)].filter(Boolean).join(" · ");
      return `<button type="button" data-op="toggle" data-key="${esc(key)}" aria-pressed="${on}" ${!on&&full?"disabled":""}>
        ${art(o)}<span><strong>${esc(o.label)}</strong><small>${esc(detail)}</small></span><b>${on?(pos>=this.limit?icon("ellipsis"):(pos+1)%10):icon("plus")}</b></button>`;
    }).join("")||`<p>${esc(tr("NoMatch"))}</p>`;
    cards.scrollTop=reset?0:top;
    game.khuzoeInventory?.applyColors?.(this.root);
  }
}
