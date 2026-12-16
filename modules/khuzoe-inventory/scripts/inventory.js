import {allowed,capability,filters,ID,inventory,inView,owns,pages,pref,quantity,togglePin,tr,useItem} from "./model.js";
import {adjust,counters} from "./creation.js";
import {paint} from "./view.js";
import {showEditor} from "./editor.js";
import {attachTransfers,deleteItem} from "./transfer.js";

export function report(error) {
  console.error("Khuzoe Inventory |",error);
  ui.notifications.error(tr("Error"));
}

export class InventoryWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS={
    id:ID,tag:"section",position:{width:750,height:"auto"},
    window:{title:"Khuzoe Inventory",icon:"fa-solid fa-bag-shopping",resizable:true}
  };

  constructor(actor){
    super();
    this.actor=actor;
    this.page="items";
    this.query="";
    this.cat="all";
    this.bag="";
    this.selected=null;
    this.generation=0;
    this.busy=false;
  }

  async _renderHTML(){
    this.editor=null;
    const host=this.host=document.createElement("div");
    host.className="ki-stage";
    attachTransfers(this,host,report);
    host.addEventListener("input",event=>{
      if(!event.target.matches(".ki-query"))return;
      this.query=event.target.value;
      this.selected=null;
      void this.refresh(false).catch(report);
    });
    host.addEventListener("click",event=>{
      event.stopPropagation();
      void this.click(event).catch(report);
    });
    host.addEventListener("contextmenu",event=>{
      const button=event.target.closest("[data-item],[data-bag]");
      if(!button)return;
      event.preventDefault();
      const item=this.actor.items.get(button.dataset.item||button.dataset.bag);
      if(owns(this.actor,item))item.sheet.render({force:true});
    });
    await this.refresh(false);
    return host;
  }

  _replaceHTML(result,content){content.replaceChildren(result);}

  _onClose(options) {
    this.generation++;
    this.host=null;
    this.editor=null;
    super._onClose(options);
  }

  queue(){
    if(!this.host||this.frame)return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=null;
      void this.refresh().catch(report);
    });
  }

  async refresh(scroll=true) {
    const {host,actor}=this;
    if(!host)return;
    if(!allowed(actor)){
      host.replaceChildren();
      return this.close();
    }
    // Live document updates must not reset a partially completed form.
    if(this.editor)return;
    const rev=++this.generation;
    const model=inventory(actor,this.page);
    if(this.bag&&!model.bags.some(b=>b.id===this.bag))this.bag="";
    if(!filters(model).includes(this.cat))this.cat="all";
    const pool=inView(model,this.cat,this.bag,this.query);
    // Losing the last unit must not silently arm the next item's Use button.
    const current=this.selected===null?pool[0]:pool.find(r=>r.id===this.selected);
    this.selected=current?.id??"";
    const status=await capability(current?.item);
    if(this.generation!==rev||this.host!==host||!allowed(actor))return;
    if(current&&!owns(actor,current.item))return;
    if(this.undo&&(!owns(actor,this.undo.item)||quantity(this.undo.item)!==this.undo.quantity))this.undo=null;
    this.current=current;
    this.counts=counters(current?.item);
    paint(host,{actor,current,status,model,pool,scroll,cat:this.cat,bag:this.bag,query:this.query,counts:this.counts,
      names:pref("names"),mode:pref("mode"),busy:this.busy,undo:this.page==="items"&&this.undo});
    if(this.reveal){
      this.reveal=false;
      const target=current?host.querySelector('.ki-stock [aria-pressed="true"]'):host.querySelector('.ki-bags [aria-pressed="true"]');
      target?.scrollIntoView({block:"nearest"});
    }
  }

  startEditor(item){
    if(this.editor)return;
    const host=this.host;
    this.generation++;
    this.editor=showEditor(host,this.actor,this.bag,item,saved=>{
      if(host!==this.host)return;
      this.editor=null;
      if(saved&&!item){
        this.undo=null;
        this.query="";
        this.page="items";
        this.cat="all";
        const container=saved.type==="container";
        this.bag=container?saved.id:saved.system.container||"";
        this.selected=container?null:saved.id;
        this.reveal=true;
        ui.notifications.info(tr("Added"));
      }
      this.queue();
    });
  }

  async click(event){
    const button=event.target.closest("button");
    const {actor,host,current}=this;
    if(!button || button.disabled || !host?.contains(button) || !allowed(actor) || this.busy)return;
    const {cat,bag,item,style,page,do:action}=button.dataset;
    if(pages.includes(page)){
      this.page=page;
      this.query="";
      this.cat="all";
      this.bag="";
      this.selected=null;
      return this.refresh(false);
    }
    if(action==="delete"||action==="deleteBag"){
      const container=action==="deleteBag",target=container?actor.items.get(this.bag):current?.item;
      const valid=()=>host===this.host&&host.isConnected&&(container?this.bag===target?.id:this.selected===target?.id);
      this.busy=true;
      try{
        if(await deleteItem(actor,target,valid)){
          if(container)this.bag="";
          this.selected="";
          if(this.undo?.item===target)this.undo=null;
        }
      }finally{this.busy=false;this.queue();}
      return;
    }
    if(action==="create")return this.startEditor();
    if(action==="bagArt"){
      const container=actor.items.get(this.bag);
      if(container?.type==="container")return this.startEditor(container);
      return this.queue();
    }
    if(action==="changeArt"&&current?.id===this.selected)return this.startEditor(current.item);
    if(cat || bag || action==="clear"){
      if(action==="clear"){this.cat="all";this.bag="";this.query="";}
      else if(cat)this.cat=cat;
      else this.bag=bag===this.bag?"":bag;
      this.selected=null;
      return this.refresh(false);
    }
    if(item){this.selected=item;return this.refresh();}
    if(style && ["adapted","original"].includes(style))return game.settings.set(ID,"mode",style);
    if(action==="names")return game.settings.set(ID,"names",!pref("names"));
    const doc=action==="undo"?this.undo?.item:current?.item;
    if(!owns(actor,doc))return this.queue();
    if(action==="sheet")return doc.sheet.render({force:true});
    const valid=()=>this.host===host && host.isConnected && owns(actor,doc)
      && (action==="undo" || (this.selected===doc.id && this.current?.item===doc));
    if(!valid())return;
    this.busy=true;
    try{
      if(action==="adjust"){
        const row=this.counts[Number(button.dataset.counter)];
        const step=Number(button.dataset.step);
        if(!await adjust(actor,doc,row,step))return ui.notifications.warn(tr("Changed"));
        if(row.key==="quantity"){
          this.undo=null;
          if(row.value+step===0)this.cat="depleted";
          else if(this.cat==="depleted")this.cat="all";
          this.reveal=true;
        }
      }else if(action==="undo"){
        const n=this.undo.quantity;
        this.undo=null;
        if(quantity(doc)!==n)return ui.notifications.warn(tr("Changed"));
        await doc.update({"system.quantity":n+1});
        this.cat="all";
        this.selected=doc.id;
      }else if(action==="pin"){
        await togglePin(actor,doc);
      }else if(quantity(doc)!==current.qty || doc.system.equipped!==undefined && doc.system.equipped!==current.equipped){
        ui.notifications.warn(tr("Changed"));
      }else if(action==="equip" && typeof doc.system.equipped==="boolean" && doc.type!=="consumable"){
        await doc.update({"system.equipped":!current.equipped});
      }else if(action==="use"){
        this.undo=null;
        this.undo=await useItem(actor,doc,current.qty,event,valid);
      }
    }finally{
      this.busy=false;
      this.queue();
    }
  }
}
