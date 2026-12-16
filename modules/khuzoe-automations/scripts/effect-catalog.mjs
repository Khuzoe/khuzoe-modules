// Shared by the sheet and regression tests. No game state is read while searching.
export const ns="khuzoe-automations";
export const prefix="flags."+ns+".";
export const legacy="flags.midi-qol.";
export const eventLabels={
 damage:"Quando subisce danni",zero:"Quando arriva a 0 PF",attack:"Dopo un attacco",hit:"Quando colpisce",
 attacked:"Quando viene attaccato",struck:"Quando viene colpito",spell:"Dopo un incantesimo",
 save:"Dopo un tiro salvezza",check:"Dopo una prova",skill:"Dopo una prova di abilità",initiative:"Dopo l’iniziativa",
 start:"Inizio turno del bersaglio",end:"Fine turno del bersaglio",sourceStart:"Inizio turno della fonte",
 sourceEnd:"Fine turno della fonte",shortRest:"Riposo breve o lungo",longRest:"Riposo lungo",combatEnd:"Fine combattimento"
};
export const operations={add:"Aggiungi",subtract:"Sottrai",multiply:"Moltiplica",override:"Imposta",upgrade:"Almeno",downgrade:"Al massimo",custom:"Personalizzato"};
export const damageTypes={acid:"Acido",bludgeoning:"Contundente",cold:"Freddo",fire:"Fuoco",force:"Forza",lightning:"Fulmine",necrotic:"Necrotico",piercing:"Perforante",poison:"Veleno",psychic:"Psichico",radiant:"Radioso",slashing:"Tagliente",thunder:"Tuono"};
const abilities={str:"Forza",dex:"Destrezza",con:"Costituzione",int:"Intelligenza",wis:"Saggezza",cha:"Carisma"};
const skills={acr:"Acrobazia",ani:"Addestrare Animali",arc:"Arcano",ath:"Atletica",dec:"Inganno",his:"Storia",ins:"Intuizione",itm:"Intimidire",inv:"Indagare",med:"Medicina",nat:"Natura",prc:"Percezione",prf:"Intrattenere",per:"Persuasione",rel:"Religione",slt:"Rapidità di mano",ste:"Furtività",sur:"Sopravvivenza"};
const attacks={mwak:"Arma in mischia",rwak:"Arma a distanza",msak:"Incantesimo in mischia",rsak:"Incantesimo a distanza"};
const clean=s=>String(s??"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
export const categories={
 combat:["Combattimento","shield-halved"],roll:["Tiri e bonus","dice-d20"],edge:["Vantaggi","angles-up"],
 stats:["Caratteristiche","hand-fist"],skills:["Abilità","feather-pointed"],speed:["Movimento","person-running"],
 traits:["Resistenze","shield-heart"],light:["Luce e token","sun"],tick:["Turni","rotate"]
};
export function buildCatalog(){
 const rows=[],index=new Map();
 function add(group,name,key,value="1",type="add",kind="number",tags=""){
   const alias=key.startsWith(prefix)?legacy+key.slice(prefix.length):"";
   const row={group,name,key,value,type,kind,alias,words:clean([name,tags,categories[group][0],key,alias].join(" ")),title:clean(name)};
   rows.push(row);index.set(key,row);if(alias)index.set(alias,row);
 }
 const ac="system.attributes.";
 add("combat","Classe Armatura",ac+"ac.bonus","2","add","number","ca ac difesa armor class");
 add("roll","Tutti i tiri salvezza","system.bonuses.abilities.save","1d4","add","formula","ts bless");
 add("combat","PF massimi",ac+"hp.tempmax","5","add","number","punti ferita hp massimo");
 add("speed","Camminare",ac+"movement.walk","10","add","number","velocità piedi");
 add("traits","Resistenza ai danni","system.traits.dr.value","fire","add","trait","riduzione "+Object.values(damageTypes).join(" "));
 add("roll","Tutte le prove","system.bonuses.abilities.check","1d4","add","formula","caratteristica guida guidance");
 add("roll","Iniziativa",ac+"init.bonus","2","add","formula","initiative");
 add("roll","CD incantesimi","system.bonuses.spell.dc","1","add","number","difficoltà dc magia");
 for(const [id,title] of Object.entries(attacks)){
   add("combat",title+" · colpire","system.bonuses."+id+".attack","1","add","formula","attacco bonus tiro");
   add("combat",title+" · danni","system.bonuses."+id+".damage","1d6","add","formula","danno bonus");
 }
 for(const [id,label] of Object.entries({fly:"Volo",climb:"Scalata",swim:"Nuoto",burrow:"Scavare"}))
   add("speed",label,ac+"movement."+id,"30","upgrade","number","velocità piedi");
 for(const [id,label] of Object.entries({di:"Immunità ai danni",dv:"Vulnerabilità ai danni"}))
   add("traits",label,"system.traits."+id+".value","fire","add","trait",Object.values(damageTypes).join(" "));
 for(const [id,label] of Object.entries({bright:"Luce intensa",dim:"Luce fioca"}))add("light",label,"token.light."+id,id==="dim"?"40":"20","upgrade","number","illuminazione raggio ATL");
 add("light","Opacità del token","token.alpha","0.5","override","number","trasparenza ATL");
 for(const [id,label] of Object.entries(abilities)){
   add("stats",label+" · punteggio","system.abilities."+id+".value","2");
   add("roll",label+" · tiro salvezza","system.abilities."+id+".bonuses.save","1d4","add","formula","ts");
   add("roll",label+" · prova","system.abilities."+id+".bonuses.check","1d4","add","formula");
 }
 for(const [id,label] of Object.entries(skills))add("skills",label,"system.skills."+id+".bonuses.check","1d4","add","formula","prova");
 for(const [mode,label] of [["advantage","Vantaggio"],["disadvantage","Svantaggio"]]){
   const flag=(name,path,extra="")=>add("edge",label+" · "+name,prefix+path,"1","override","flag",extra);
   add("edge",label+" agli attacchi",prefix+mode+".attack.all","1","override","flag","colpire");
   flag("tiri salvezza",mode+".ability.save.all","ts");
   flag("prove",mode+".ability.check.all");
   flag("concentrazione",mode+".concentration");
   flag("tiri contro la morte",mode+".deathSave");
   flag("attacchi ricevuti","grants."+mode+".attack.all","contro il bersaglio");
   for(const [id,title] of Object.entries(attacks)){
     flag(title.toLowerCase(),mode+".attack."+id);
     flag("contro · "+title.toLowerCase(),"grants."+mode+".attack."+id);
   }
   for(const [id,title] of Object.entries(abilities)){
     flag("TS "+title,mode+".ability.save."+id,"tiro salvezza");
     flag("prova di "+title,mode+".ability.check."+id);
   }
   for(const [id,title] of Object.entries(skills))flag(title,mode+".skill."+id,"abilità");
 }
 add("tick","Danno periodico",prefix+"OverTime","turn=start,damageRoll=1d6,damageType=fire","custom","tick","inizio fine turno ricorrente");
 function search(text="",group=""){
   const q=clean(text),terms=q.split(" ");
   const filtered=rows.filter(row=>(!group||row.group===group)&&terms.every(word=>word==="vantaggio"||word==="advantage"?(" "+row.words+" ").includes(" "+word+" "):row.words.includes(word)));
   if(!q)return filtered;
   const rank=r=>r.key===text||r.alias===text?0:r.title===q?1:(" "+r.words+" ").includes(" "+q+" ")?2:r.title.startsWith(q)?3:r.title.includes(q)?4:5;
   return filtered.sort((a,b)=>rank(a)-rank(b));
 }
 return {rows,index,search};
}
export function parseTick(text){
 const fields=String(text).split(",").map(s=>s.trim().split("="));
 if(fields.length!==3||fields.some(x=>x.length!==2))return;
 const {turn,damageRoll,damageType}=Object.fromEntries(fields);
 if(["start","end"].includes(turn)&&Object.hasOwn(damageTypes,damageType)&&periodicRoll(damageRoll))return {turn,damageRoll,damageType};
}
export function periodicRoll(value){
 return /^(?:\d{1,4}|(?:[1-9]\d?|100)d(?:4|6|8|10|12|20)(?:[+-]\d{1,3})?)$/.test(String(value??"").replace(/\s+/g,""));
}
// A nonstandard mode remains in the native form unless the owner explicitly
// chooses the suggested mode. Never normalize legacy effects while rendering.
export function editorMode(row,change){
 const kind=row?.kind??"external", type=change.type;
 const options=kind==="trait"?{add:"Conferisci",subtract:"Rimuovi"}:
   kind==="flag"?{override:""}:kind==="tick"?{custom:""}:
   kind==="formula"?{add:"Aggiungi",override:"Imposta"}:
   kind==="number"?{add:"Aggiungi",subtract:"Sottrai",multiply:"Moltiplica",override:"Imposta",upgrade:"Almeno",downgrade:"Al massimo"}:null;
 const manual=!!options&&!Object.hasOwn(options,type);
 return {kind,options,manual};
}
export function flagValue(current,enabled){
 return ["true","false"].includes(String(current))?String(!!enabled):enabled?"1":"0";
}
export function hint(row,change){
 const v=String(change.value??"").trim(),k=change.key;
 if(!k)return "Inserisci una chiave o sceglila dal catalogo.";
 if(!row)return k.startsWith(legacy)?"Tag Midi fuori catalogo. Il salvataggio non ne garantisce l’esecuzione.":"Chiave esterna. Khuzoe la conserva ma non ne verifica l’effetto.";
 if(!v)return "Manca un valore.";
 switch(row.kind){
 case "flag":
   if(!["1","0","true","false"].includes(v))return "Valore personalizzato. L’interruttore accetta 1 o 0, true o false.";
   break;
 case "tick":
   if(!parseTick(v))return "Sintassi avanzata. Verifica turno, danno e tipo prima dell’uso.";
   return "Il GM gestisce il danno durante il combattimento.";
 case "trait":
   if(!Object.hasOwn(damageTypes,v))return "Tipo di danno esterno al catalogo.";
   break;
 case "number":
   if(!Number.isFinite(Number(v)))return "Questo campo normalmente richiede un numero.";
   if(k==="token.alpha"&&(Number(v)<0||Number(v)>1))return "Opacità tra 0 e 1.";
   break;
 case "formula":
   if(!/^[+\-]?(?:\d+(?:d\d+)?|@[a-z0-9_.]+)(?:[+\-](?:\d+(?:d\d+)?|@[a-z0-9_.]+))*$/i.test(v.replace(/\s+/g,"")))return "Formula avanzata. La valutazione è affidata a D&D5e.";
 }
 return "";
}
export function describe(row,change){
 const v=String(change.value??"").trim(),label=row?.name??change.key;
 if(editorMode(row,change).manual)return label+" (modalità manuale)";
 if(row?.kind==="flag")return label+(/^(0|false)$/.test(v)?" disattivato":/^(1|true)$/.test(v)?"":" ("+v+")");
 if(row?.kind==="trait")return (change.type==="subtract"?"Rimuovi ":"")+label+" · "+(Object.hasOwn(damageTypes,v)?damageTypes[v]:v);
 if(row?.kind==="tick"){
   const tick=parseTick(v);
   if(tick)return tick.damageRoll+" · "+damageTypes[tick.damageType]+" a "+(tick.turn==="start"?"inizio":"fine")+" turno";
 }
 const value=v;
 const op={add:"+",subtract:"−",multiply:"×",override:"=",upgrade:"≥",downgrade:"≤"}[change.type]??"·";
 return label+" "+(op==="+"&&/^[+-]/.test(value)?"":op)+value;
}
