import {id,settings,sizes,choices,edit,info,rollFormula} from "./rolls.mjs";

const names={4:"four",6:"six",8:"eight",10:"ten",12:"twelve",20:"twenty",100:"hundred"};
// Original inset wireframes, 40 × 40 view box.
const glyphs={
  four:["M20 2 38 35H2Z","M2 35 12 28H28L38 35M20 2V11"],
  six:["M20 2 36 10V30L20 38 4 30V10Z","M4 10 20 15 36 10M20 31V38"],
  eight:["M20 1 36 14 33 29 20 39 7 29 4 14Z","M4 14 20 10 36 14M7 29H33M20 1V10M20 29V39"],
  ten:["M20 1 35 12 37 26 20 39 3 26 5 12Z","M5 12 20 8 35 12 M3 26 20 33 37 26"],
  twelve:["M20 1 32 5 39 18 34 31 20 39 6 31 1 18 8 5Z","M20 7 33 16 28 31H12L7 16Z M20 1V7M1 18 7 16M39 18 33 16 M12 31 6 31 M28 31 34 31"],
  twenty:["M20 1 37 10V30L20 39 3 30V10Z","M20 5 34 29H6Z M3 10 20 5 37 10 M20 39 6 29 3 10M20 39 34 29 37 10"],
  hundred:["M20 2 37 14 36 28 20 38 4 28 3 14Z","M3 14 20 9 37 14M4 28 20 33 36 28"]
};
function dieButton(n){
  const [outside,inside]=glyphs[names[n]];
  return '<button type="button" class="kzd-die" data-sides="'+n+'" aria-label="Aggiungi d'+n+'" title="d'+n+' · Clic per aggiungere, clic destro per togliere">'+
   '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="'+outside+'"/><path d="'+inside+'"/><text x="20" y="'+(n===4?25:n===6?24:21)+'">'+(n===100?"%":n)+'</text></svg><b hidden></b></button>';
}
const choose=(v,t)=>'<option value="'+v+'">'+t+'</option>';
const icon=(key,name,title)=>'<button type="button" data-cmd="'+key+'" title="'+title+'" aria-label="'+title+'"><i class="fa-solid fa-'+name+'" aria-hidden="true"></i></button>';

export function makeTray(openSettings){
  const root=document.createElement("section");
  root.className="kzd-tray";root.setAttribute("aria-label","Khuzoe Dice");
  root.innerHTML=`
    <div class="kzd-top"><button type="button" data-cmd="collapse" aria-expanded="true"><i class="fa-solid fa-chevron-down"></i> Dadi</button>
    <div class="kzd-spacer"></div><select aria-label="Visibilità del tiro" title="Visibilità del tiro" class="kzd-mode">
      ${choose("","Come in chat")}${Object.entries(choices).map(([v,t])=>choose(v,t)).join("")}
    </select>${icon("settings","sliders","Personalizza i dadi")}</div>
    <div class="kzd-body">
    <div class="kzd-dice">${sizes.map(dieButton).join("")}</div>
    <div class="kzd-mod"><button type="button" data-cmd="kh" aria-pressed="false" title="Vantaggio · 2d20, tieni il più alto">Vantaggio</button>
    <button type="button" data-cmd="kl" aria-pressed="false" title="Svantaggio · 2d20, tieni il più basso">Svantaggio</button>
    ${icon("minus","minus","Modificatore −1")}${icon("plus","plus","Modificatore +1")}</div>
    <div class="kzd-pins" hidden></div>
    <div class="kzd-entry"><input type="text" class="kzd-formula" autocomplete="off" spellcheck="false" placeholder="1d20 + 4" aria-label="Formula" title="Formula di Foundry, anche con statistiche della scheda">
    ${icon("pin","star","Salva la formula tra i preferiti")}${icon("reset","rotate-left","Azzera la formula")}
    <button type="button" data-cmd="roll" class="kzd-primary">Tira</button></div>
    <div class="kzd-note" role="status" hidden></div></div>`;
  const input=root.querySelector("input"),mode=root.querySelector("select"),pins=root.querySelector(".kzd-pins"),note=root.querySelector(".kzd-note");
  const button=cmd=>root.querySelector('[data-cmd="'+cmd+'"]');
  const notify=msg=>{note.hidden=!msg;note.textContent=msg};
  const getPins=()=>game.settings.get(id,"pins")??[];
  let running=false;
  function refresh(){
    const val=input.value.trim(),p=info(val);
    for(const die of root.querySelectorAll(".kzd-die")){
      const n=p?.dice.get(+die.dataset.sides)??0,b=die.querySelector("b");
      b.textContent=n;b.hidden=!n;die.classList.toggle("used",n>0);
    }
    for(const key of ["kh","kl"])button(key).setAttribute("aria-pressed",String(p?.adv===key));
    const on=getPins().includes(val);
    const star=button("pin");
    star.setAttribute("aria-pressed",String(on));
    star.title=on?"Rimuovi dai preferiti":"Salva la formula tra i preferiti";
    star.setAttribute("aria-label",star.title);
    star.disabled=!val;
    button("reset").disabled=!val;
    button("roll").disabled=!val||running;
  }
  function showPins(){
    pins.replaceChildren();
    for(const formula of getPins()){
      const el=document.createElement("button");
      el.type="button";el.textContent=formula;el.title=formula;el.dataset.cmd="load";
      pins.append(el);
    }
    pins.hidden=!pins.childElementCount;
    refresh();
  }
  function change(op,value){
    try{input.value=edit(input.value,op,value);notify("");refresh()}
    catch(e){notify(e.message)}
  }
  async function send(){
    if(running||!input.value.trim())return;
    running=true;notify("");refresh();
    try{await rollFormula(input.value,mode.value)}
    catch(e){notify(e.message||"Controlla la formula.")}
    finally{running=false;refresh()}
  }
  input.addEventListener("input",()=>{refresh();notify("")});
  root.addEventListener("keydown",event=>{
    if(event.key!=="Escape")event.stopPropagation();
    if(event.key==="Enter"&&event.target===input){
      event.preventDefault();
      if(!event.repeat&&!event.isComposing)void send();
    }
    if(["Delete","Backspace","-"].includes(event.key)&&event.target.dataset.sides){
      event.preventDefault();change("less",+event.target.dataset.sides);
    }
  });
  root.addEventListener("contextmenu",event=>{
    const die=event.target.closest("[data-sides]");
    if(die){event.preventDefault();event.stopPropagation();change("less",+die.dataset.sides)}
  });
  root.addEventListener("click",async event=>{
    event.stopPropagation();
    const el=event.target.closest("button");if(!el)return;
    const cmd=el.dataset.cmd;
    notify("");
    if(el.dataset.sides)return change(event.shiftKey?"less":"more",+el.dataset.sides);
    switch(cmd){
      case "collapse":{
        const body=root.querySelector(".kzd-body");
        body.hidden=!body.hidden;el.setAttribute("aria-expanded",String(!body.hidden));break;
      }
      case "settings":openSettings();break;
      case "load":input.value=el.textContent;refresh();break;
      case "pin":{
        const list=getPins(),formula=input.value.trim();
        if(!formula)break;
        const active=list.includes(formula);
        if(!active&&list.length>=8){notify("Otto preferiti salvati. Seleziona una formula e premi la stella per rimuoverla.");break}
        try{await game.settings.set(id,"pins",active?list.filter(x=>x!==formula):[...list,formula]);showPins()}
        catch{notify("Salvataggio dei preferiti non riuscito.")}
        break;
      }
      case "kh":case "kl":change("adv",cmd);break;
      case "minus":case "plus":change("bonus",cmd==="plus"?1:-1);break;
      case "reset":input.value="";refresh();break;
      case "roll":await send();break;
    }
  });
  root.addEventListener("change",e=>e.stopPropagation());
  root.updatePins=showPins;
  root.updateMode=()=>{
    const current=game.settings.get("core","messageMode");
    mode.options[0].textContent="Chat · "+(choices[current]??(current==="ic"?"Pubblico":current));
  };
  root.updateMode();showPins();
  return root;
}

export function trays(openSettings){
  // Foundry moves its one native editor between the sidebar, the pop-out
  // and notifications. Keep the same tray, draft and audience throughout.
  let tray;
  function refresh(input){
    const target=input??document.getElementById("chat-message");
    const form=target?.closest("form.chat-form");
    if(!form || !settings().showTray || game.modules.get("dice-calculator")?.active){
      tray?.remove();
      return;
    }
    tray??=makeTray(openSettings);
    if(form.lastElementChild!==tray)form.append(tray);
    tray.updateMode();
    tray.updatePins();
  }
  Hooks.on("renderChatLog",(_app,root)=>refresh(root?.querySelector("form.chat-form .chat-input")));
  // Let all handlers finish placing the shared editor before attaching the
  // tray, regardless of the initialization order of Dice and HUD.
  const afterOpen=event=>queueMicrotask(()=>refresh(event.target));
  Hooks.on("renderChatInput",(_app,parts)=>{
    const input=parts?.["#chat-message"];
    if(input?.matches("prose-mirror.inactive"))input.addEventListener("open",afterOpen,{once:true});
    else queueMicrotask(()=>refresh(input));
  });
  Hooks.on("updateSetting",s=>{
    if(s.key==="core.messageMode")for(const tray of document.querySelectorAll(".kzd-tray"))tray.updateMode();
  });
  return ()=>refresh();
}
