import {normalize} from "./standard.mjs";
import {recipients} from "./dispatch.mjs";
import {independent} from "./targets.mjs";
import {withDocumentLock} from "../operation-locks.mjs";

export const categories=Object.freeze(["Incantesimi","Classi","Sottoclassi","Opzioni","Talenti","Specie","Origini","Azioni","Regole","Oggetti","Ambiente","Mostri"]);

// Never parse the bestiary during a roll. Cache two recently opened books and
// share the in-flight download between windows. Failed loads can be retried.
export function createLibrary(load) {
  const cache=new Map();
  return category=>{
    if(!categories.includes(category))throw Error("Categoria non valida");
    if(cache.has(category)){
      const p=cache.get(category);cache.delete(category);cache.set(category,p);return p;
    }
    if(cache.size>=2)cache.delete(cache.keys().next().value);
    const promise=Promise.resolve().then(()=>load(category.toLowerCase()+".json")).then(rows=>
      rows.map(([name,edition,group,sources,variants,meta])=>({
        preferred:meta?.preferred??true,auto:meta?.auto??[],
        name,edition,group,sources,variants,search:normalize(name+" "+group+" "+sources.join(" ")),
        actions:variants.some(([ops])=>ops.length)
      }))
    ).catch(e=>{if(cache.get(category)===promise)cache.delete(category);throw e;});
    cache.set(category,promise);
    return promise;
  };
}

let preferences;
async function metadata(){
 if(!preferences)preferences=fetch(new URL("./book/preference.json",import.meta.url)).then(r=>{
    if(!r.ok)throw Error("Indice non disponibile");
    return r.json();
 }).then(data=>new Map(data.map(([c,n,e,g,p,refs,auto])=>[JSON.stringify([c.toLowerCase(),n,e,g]),{preferred:!!p,auto}]))).catch(err=>{preferences=null;throw err;});
 return preferences;
}
export const library=createLibrary(async file=>{
  const response=await fetch(new URL("./book/"+file,import.meta.url));
  if(!response.ok)throw Error("Catalogo non disponibile");
  const [values,index]=await Promise.all([response.json(),metadata()]);
  const cat=file.split(".")[0];
  return values.map(row=>[...row,index.get(JSON.stringify([cat,...row.slice(0,3)]))]);
});

export function matching(actor,name,edition,type) {
  const key=normalize(name);
  return Array.from(actor?.items?.values?.()??[]).filter(i=>
    (!type||i.type===type)&&(!i.system?.source?.rules||Number(i.system.source.rules)===edition)
    &&(normalize(i.system?.identifier)===key||normalize(i.name)===key));
}

import {plans,validAction,healingFormula} from "../blocks/manual.mjs";
export {validAction,healingFormula};

export function describe([kind,a,b,c]) {
  const label={
    attack:"Tiro per colpire",charges:"Usa una carica · riserva indicata",ac:"Bonus CA",save:"TS",
    damage:"Tira e applica",roll:"Tira",skill:"Prova",condition:"Applica condizione",trait:"Aggiungi tratto",
    ability:"Aumenta caratteristica fino a",check:"Prova di caratteristica magica",spell:"Lancia dalla scheda",
    healSpell:"Cura con slot"
  };
  if(kind==="healSpell")return label[kind]+" · "+a+"d"+b+" per incremento dal "+c+"° + modificatore";
  if(kind==="save")return "TS "+a.toUpperCase()+(b?" · CD "+b:" · CD selezionata");
  if(kind==="check")return label[kind];
  if(kind==="trait")return ({ci:"Immunità alla condizione",di:"Immunità",dr:"Resistenza",dv:"Vulnerabilità"})[a]+" · "+b;
  return [label[kind],a,b].filter(v=>v!=null).join(" · ");
}

// Standalone resolution, shared by the GM window and headless tests.
// Damage is rolled once per group. Only the system applies resistances and HP.
export async function resolveAction(op,context,host) {
  if(!validAction(op))throw Error("Azione sconosciuta");
  const {source,targets,dc,slot,mod,name,item,save,success}=context;
  const [kind,a,b]=op;
  const route=plans.runSync("manual.route",{action:op});
  if(route==="spell")return host.spell(a);
  if(route==="test")return host.test(source,kind,a);
  if(route==="charge")return host.charge(item);
  if(route==="roll")return host.roll(kind==="attack"?"1d20"+(a<0?"":"+")+a:a,name);
  const tokens=recipients(targets);
  if(!tokens.length)throw Error("Seleziona i bersagli sulla scena");
  const groupSave=kind==="save"?op:save;
  const difficulty=groupSave?.[2]??dc;
  if(groupSave && (!validAction(groupSave)||groupSave[0]!=="save"||!Number.isSafeInteger(difficulty)||difficulty<=0))throw Error("Indica una CD valida");
  const isHP=route==="health";
  const total=isHP?Math.max(0,Number(await host.roll(kind==="healSpell"?healingFormula(op,slot,mod):a,name))):0;
  if(!Number.isFinite(total))throw Error("Tiro non valido");
  const outcomes=[];
  const one=async (token,i)=>{
    try{
      outcomes[i]=await plans.run("manual.recipient",{action:op,ability:groupSave?.[1]??null,dc:difficulty??null,success:success??null,total},{
        "save.roll":async({ability,dc})=>{
          const result=await host.save(token,ability,dc);
          return result?{success:!!result.success}:null;
        },
        "health.apply":({amount,type})=>withDocumentLock(token.actor,"manual",()=>host.apply(token.actor,amount,type)),
        "effect.apply":()=>withDocumentLock(token.actor,"manual",()=>host.effect(token.actor,op,name))
      });
    } catch(error){outcomes[i]="errore";host.error(error);}
  };
  // Never open multiple overlapping saving throw dialogs for a single owner.
  if(groupSave)for(let i=0;i<tokens.length;i++)await one(tokens[i],i);
  else await independent(tokens,one);
  return outcomes;
}
