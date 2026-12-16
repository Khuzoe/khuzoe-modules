import {hitPoints, saveVitals, tr} from "./stats.mjs";
import {partyMembers} from "./party.mjs";

export const columns=["current","max","temp"];

function fieldValue(hp,key,mode) {
  if (key==="max" && mode==="base") {
    return String(hp.actor._source.system.attributes.hp.max ?? hp.actor.system.attributes.hp.max ?? 0);
  }
  if (key==="max" && mode==="auto") return "Auto";
  return String(hp[key]);
}

// Keep a draft per actor. Live updates can refresh untouched fields without
// replacing the focused input or overwriting another party member's draft.
export class VitalFields {
  constructor(hp,refresh) {
    this.uuid=hp.uuid;
    this.actor=hp.actor;
    this.editable=hp.editable;
    this.refresh=refresh;
    this.fields={};
    this.original={};
    this.node=document.createElement(hp.editable?"form":"div");
    this.node.className="kts-vitals";
    for (const key of columns) {
      const field=document.createElement(hp.editable?"input":"span");
      this.fields[key]=field;
      if (!hp.editable) {this.node.append(field);continue;}
      field.type="text";field.name=key;field.autocomplete="off";field.spellcheck=false;
      field.dataset.tooltipText=tr(key+"Hint");
      field.addEventListener("focus",()=>field.select());
      if (key==="max") this.addMaxMode(field);
      else this.node.append(field);
    }
    if (hp.editable) {
      const apply=this.apply=document.createElement("button");
      apply.type="submit";apply.className="kts-apply";
      apply.dataset.tooltipText=tr("apply");
      const icon=document.createElement("i");
      icon.className="fa-solid fa-check";icon.setAttribute("aria-hidden","true");
      apply.append(icon);this.node.append(apply);
      this.node.addEventListener("input",()=>this.markChanges());
      this.node.addEventListener("submit",event=>{
        event.preventDefault();event.stopPropagation();
        void this.submit();
      });
    }
    this.sync(hp,true);
  }

  addMaxMode(input) {
    const wrap=document.createElement("span"), select=this.mode=document.createElement("select");
    wrap.className="kts-max-field";
    const options=this.actor.type==="character" ? ["effective","base","auto"] : ["effective","base"];
    for (const key of options) {
      const option=document.createElement("option");
      option.value=key;option.textContent=tr(key);
      select.append(option);
    }
    select.addEventListener("change",()=>{
      const hp=this.live();
      if (!hp) {this.refresh();return;}
      input.readOnly=select.value==="auto";
      input.value=this.original.max=fieldValue(hp,"max",select.value);
      this.markChanges();
      if (!input.readOnly) input.focus({preventScroll:true});
    });
    wrap.append(input,select);
    this.node.append(wrap);
  }

  live() {
    return partyMembers().find(hp=>hp.uuid===this.uuid && hp.editable && hp.actor===this.actor);
  }

  sync(hp,reset=false) {
    if (this.saving && !reset) return;
    if (this.name!==hp.name) {
      this.name=hp.name;
      for (const key of columns) this.fields[key].setAttribute("aria-label",hp.name+" · "+tr(key));
      this.mode?.setAttribute("aria-label",hp.name+" · "+tr("maxMode"));
      this.apply?.setAttribute("aria-label",tr("apply")+" · "+hp.name);
    }
    if (reset && this.mode) {
      this.mode.value="effective";
      this.fields.max.readOnly=false;
    }
    for (const key of columns) {
      const field=this.fields[key], value=fieldValue(hp,key,this.mode?.value);
      if (!this.editable) {
        if (field.textContent!==value) field.textContent=value;
      } else if (reset || (field.value===this.original[key] && this.original[key]!==value)) {
        field.value=this.original[key]=value;
      }
    }
    // Refreshing unchanged inputs and their baselines together cannot make
    // a draft dirty. Only resets and actual user edits need to update the UI.
    if (reset && this.editable) this.markChanges();
  }

  edits() {
    const edits={};
    for (const key of columns) {
      const field=this.fields[key];
      if (!field.readOnly && field.value.trim()!==this.original[key]) edits[key]=field.value;
    }
    return edits;
  }

  markChanges() {
    const edits=this.edits();
    const dirty=Object.keys(edits).length>0 || this.mode.value==="auto";
    this.node.toggleAttribute("data-dirty",dirty);
    const disabled=!dirty || !!this.saving;
    if (this.apply.disabled!==disabled) this.apply.disabled=disabled;
    const hint=tr(this.mode.value);
    if (this.mode.dataset.tooltipText!==hint) this.mode.dataset.tooltipText=hint;
    this.mode.parentElement.toggleAttribute("data-alt",this.mode.value!=="effective");
  }

  cancelDraft() {
    if (!this.editable || this.saving || (!this.node.hasAttribute("data-dirty") && this.mode.value==="effective")) return false;
    const hp=this.live();
    if (hp) this.sync(hp,true);
    return true;
  }

  async submit() {
    if (this.saving || !this.editable || !this.node.isConnected) return;
    const edits=this.edits(), mode=this.mode.value;
    if (!Object.keys(edits).length && mode!=="auto") return;
    this.saving=true;this.apply.disabled=true;this.node.inert=true;
    try {
      const hp=this.live();
      if (!hp) throw new Error(tr("permission"));
      await saveVitals(hp.actor,edits,mode,()=>{
        // A later relative HP change may fail after the other corrections
        // succeeded. Retrying must not apply those corrections twice.
        const updated=hitPoints(hp.actor);
        this.mode.value="effective";this.fields.max.readOnly=false;
        for (const key of ["max","temp"]) this.fields[key].value=this.original[key]=String(updated[key]);
      });
      const latest=this.live();
      if (latest) this.sync(latest,true);
    } catch (error) {
      ui.notifications.warn(this.name+" · "+error.message);
    } finally {
      this.saving=false;this.node.inert=false;
      this.markChanges();
      this.refresh();
    }
  }
}
