import {inventory,tr} from "./model.js";
import {byIcon,defaultName,kinds,normalize,palette,searchIcons,sections,titleOf} from "./catalog.js";
import {editable,InputError,saveDraft,writable} from "./creation.js";
import {iconPath,parseArt} from "./tint.js";
import {previewArt} from "./custom-art.js";
import {renderImage} from "./images.js";
import {esc,icon,ring,tip} from "./view.js";

const option=(id,label)=>`<option value="${esc(id)}">${esc(label)}</option>`;
const label=key=>esc(tr(key));
const presetNames=()=>palette.map(p=>`<button type="button" class="ki-dot" style="--dye:${p.hex}"
   data-color="${p.hex}" ${tip(titleOf(p))}>${icon("check")}</button>`).join("");

function fields(bags){
  const denominations=tr("Coins").split("|");
  return `<label class="ki-field">${label("ItemName")}
    <input name="itemName" required maxlength="100" autocomplete="off"></label>
    <div class="ki-type-count">
      <label class="ki-field">${label("ItemKind")}<select name="kind">
        ${Object.keys(kinds).map(key=>option(key,tr("Kind_"+key))).join("")}
      </select></label>
      <label class="ki-field">${label("Quantity")}<input name="qty" type="number" step="1" value="1" min="1" required></label>
    </div>
    <div class="ki-measures">
      <div class="ki-field"><label for="ki-weight">${label("UnitWeight")}</label><span>
        <input id="ki-weight" type="number" step="any" name="weight" value="0" min="0" required>
        <select name="units" aria-label="${label("UnitWeight")}"><option>lb</option><option>kg</option></select>
      </span></div>
      <div class="ki-field"><label for="ki-price">${label("UnitPrice")}</label><span>
        <input id="ki-price" type="number" step="any" name="price" value="0" min="0" required>
        <select name="currency" aria-label="${label("Currency")}">${["pp","gp","ep","sp","cp"].map((id,i)=>option(id,denominations[i])).join("")}</select>
      </span></div>
    </div>
    ${bags.length?`<label class="ki-field">${label("Destination")}<select name="destination">
      ${option("",tr("Source"))}${bags.map(b=>option(b.id,b.label)).join("")}
    </select></label>`:""}`;
}

export function editorMarkup(actor,bags,item){
  const preview=`<div class="ki-art">${ring}<img alt="" draggable="false">${item?icon("images"):""}</div>`;
  return `<header class="ki-head">
    <button type="button" class="ki-back" ${tip(tr("Back"))}>${icon("arrow-left")}</button>
    <div class="ki-person"><h2>${label(item?"ChangeArt":"Create")}</h2><span>${esc(actor.name)}</span></div>
  </header>
  <div class="ki-builder">
    <section class="ki-browser" aria-label="${label("IconLibrary")}">
      <div class="ki-library-tools">
        <label class="ki-find">${icon("magnifying-glass")}<input type="search" name="query" autocomplete="off"
           aria-label="${label("SearchIcons")}" placeholder="${label("SearchIcons")}"></label>
        <select name="section" aria-label="${label("IconLibrary")}">
          ${option("",tr("AllIcons"))}${sections.map(id=>option(id,tr(id))).join("")}
        </select>
      </div>
      <div class="ki-library" role="group" aria-label="${label("IconLibrary")}"></div>
    </section>
    <section class="ki-choice">
      ${item?`<h3>${esc(item.name)}</h3>
        <div class="ki-compare">
          <div><img class="ki-current-art" alt="" draggable="false"><span>${label("CurrentIcon")}</span></div>
          ${icon("arrow-right")}
          <div>${preview}<span>${label("Preview")}</span></div>
        </div>`:preview+fields(bags)}
      <div class="ki-tint-head"><span>${label("Color")}</span><output></output></div>
      <div class="ki-colors" role="group" aria-label="${label("Color")}">
        <button type="button" class="ki-dot ki-natural" data-color="" ${tip(tr("NaturalArt"))}>${icon("rotate-left")}</button>
        ${presetNames()}
        <label class="ki-mixer" data-tooltip-text="${label("CustomColor")}"><input name="hex" type="color" aria-label="${label("CustomColor")}"></label>
      </div>
      <p class="ki-hint">${label(item?"OnlyArt":"BasicItem")}</p>
      <p class="ki-error" role="alert"></p>
      <button class="ki-op ki-main ki-save" type="submit">${icon(item?"check":"plus")}${label(item?"SaveIcon":"Add")}</button>
    </section>
  </div>`;
}

export function showEditor(host,actor,bag,item,onExit){
  if(item?!editable(actor,item):!writable(actor))return null;
  const edit=item?{item,oldImage:item.img}:null;
  const existing=item&&parseArt(item.img);
  const bags=inventory(actor).bags;
  const form=document.createElement("form");
  form.className="ki-window ki-editor";
  form.innerHTML=editorMarkup(actor,bags,item);
  const get=selector=>form.querySelector(selector);
  const {query,section,itemName,kind,qty,destination,hex}=form.elements;
  const {weight,units,price,currency}=form.elements;
  if(!item){
    units.value=game.settings.get("dnd5e","metricWeightUnits")?"kg":"lb";
    currency.value="gp";
  }
  const list=get(".ki-library"),save=get(".ki-save"),hero=get(".ki-art img"),error=get(".ki-error");
  let id=item?existing?.id:"gem";
  let color=existing?.color??(item?"":palette[0].hex);
  let autoName=true,autoKind=true,busy=false,revision=0,frame;
  const original=host.firstElementChild;
  original.hidden=true;
  host.append(form);
  if(edit)renderImage(get(".ki-current-art"),edit.oldImage,false);
  if(destination&&bags.some(b=>b.id===bag))destination.value=bag;

  function library(){
    const choices=searchIcons(query.value,section.value);
    list.innerHTML=choices.map(entry=>{
      const text=titleOf(entry);
      return `<button type="button" data-choice="${entry.id}" aria-pressed="${entry.id===id}" aria-label="${esc(text)}">
        <img loading="lazy" draggable="false" alt="" src="${esc(foundry.utils.getRoute(iconPath(entry.id)))}">
        <span>${esc(text)}</span></button>`;
    }).join("")||`<span class="ki-empty">${label("NoIcons")}</span>`;
    list.scrollTop=0;
  }

  function adjustQuantity(){
    if(!qty)return;
    qty.disabled=kind.value==="bag";
    if(qty.disabled)qty.value="1";
  }

  function render(){
    cancelAnimationFrame(frame);
    frame=null;
    const stamp=++revision;
    const preset=palette.find(p=>p.hex===color);
    const custom=!!color&&!preset;
    const title=color?(preset?titleOf(preset):color.toUpperCase()):tr("NaturalArt");
    error.textContent="";
    save.disabled=!id||busy;
    if(id&&!item){
      if(autoName)itemName.value=defaultName(id,color);
      if(autoKind)kind.value=byIcon.get(id).kind;
      adjustQuantity();
    }
    if(edit)get(".ki-hint").textContent=tr(id?"OnlyArt":"PickIcon");
    get("output").textContent=id?title:"";
    hex.disabled=!id;
    hex.value=color||palette[0].hex;
    get(".ki-mixer").classList.toggle("selected",custom);
    for(const b of form.querySelectorAll("[data-color]")){
      b.disabled=!id;
      b.setAttribute("aria-pressed",String(!!id&&b.dataset.color===color));
    }
    form.style.setProperty("--aura",color||"#d9ac75");
    hero.hidden=!id;
    if(!id)return;
    hero.alt=titleOf(byIcon.get(id));
    previewArt(id,color).then(src=>{
      if(stamp===revision)hero.src=src;
    }).catch(()=>{
      if(stamp===revision){
        hero.src=foundry.utils.getRoute(iconPath(id));
        error.textContent=tr("PreviewFailed");
        save.disabled=true;
      }
    });
  }

  function exit(created){
    cancelAnimationFrame(frame);
    revision++;
    form.remove();
    original.hidden=false;
    onExit(created);
  }

  query.addEventListener("input",library);
  section.addEventListener("change",library);
  itemName?.addEventListener("input",()=>{autoName=!itemName.value.trim();});
  kind?.addEventListener("change",()=>{autoKind=false;adjustQuantity();});
  hex.addEventListener("input",()=>{
    if(busy)return;
    color=hex.value;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(render);
  });
  form.addEventListener("keydown",event=>{
    if(event.key==="Enter"&&event.target.tagName==="INPUT")event.preventDefault();
  });
  form.addEventListener("click",event=>{
    event.stopPropagation();
    const button=event.target.closest("button");
    if(!button||busy)return;
    if(button.classList.contains("ki-back"))return exit();
    if(button.dataset.choice){
      const choice=button.dataset.choice;
      if(choice!==id){
        id=choice;
        color=id==="gem"?palette[0].hex:"";
      }
      if(choice==="gem"){
        const search=normalize(query.value);
        const match=palette.find(p=>normalize(p.gemIt)===search||normalize(p.gemEn)===search);
        if(match)color=match.hex;
      }
      list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed","false");
      button.setAttribute("aria-pressed","true");
      render();
    }else if(button.dataset.color!==undefined){
      color=button.dataset.color;
      render();
    }
  });
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    event.stopPropagation();
    if(busy||save.disabled||!host.isConnected||!host.contains(form))return;
    if(frame!=null)render();
    busy=true;
    save.disabled=true;
    form.inert=true;
    const draft={id,color,name:itemName?.value,kind:kind?.value,qty:qty?.valueAsNumber,bag:destination?.value||""};
    if(!item)Object.assign(draft,{weight:weight.valueAsNumber,units:units.value,price:price.valueAsNumber,currency:currency.value});
    let result;
    try{
      result=await saveDraft(actor,draft,edit);
    }catch(e){
      if(!(e instanceof InputError))console.error("Khuzoe Inventory | Save",e);
      error.textContent=tr(e instanceof InputError?e.message:"NotSaved");
      busy=false;
      form.inert=false;
      save.disabled=false;
      return;
    }
    if(host.isConnected&&host.contains(form))exit(result);
  });

  library();
  render();
  if(item)list.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest"});
  return form;
}
