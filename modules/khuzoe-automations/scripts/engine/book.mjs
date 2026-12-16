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

const dice=/^(?:\d{1,3}d(?:4|6|8|10|12|20|100)|\d{1,4})(?:[+\-](?:\d{1,3}d(?:4|6|8|10|12|20|100)|\d{1,4}))*$/;
const ability=/^(?:str|dex|con|int|wis|cha)$/;
const cond=/^(?:blinded|charmed|deafened|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)$/;
const damage=/^(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder|healing|temphp)$/;

export function validAction(op) {
  if (!Array.isArray(op))return false;
  const [kind,a,b,c]=op;
  const safeNumber=n=>Number.isSafeInteger(n)&&n>=-100&&n<=10000;
  switch(kind) {
    case "attack":case "charges":case "ac":return safeNumber(a);
    case "save":return ability.test(a)&&(b===undefined||safeNumber(b));
    case "damage":return dice.test(a)&&damage.test(b);
    case "roll":return dice.test(a);
    case "skill":return /^(acr|ani|arc|ath|dec|his|ins|itm|inv|med|nat|prc|prf|per|rel|slt|ste|sur)$/.test(a);
    case "condition":return cond.test(a);
    case "trait":return ["di","dr","dv"].includes(a)?damage.test(b):a==="ci"&&cond.test(b);
    case "ability":return ability.test(a)&&safeNumber(b);
    case "check":return a==="spell";
    case "spell":return typeof a==="string"&&a.length<70&&normalize(a)!=="";
    case "healSpell":return [1,2].includes(a)&&[4,8].includes(b)&&[1,3].includes(c);
    default:return false;
  }
}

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

export function healingFormula([,dice,faces,base],slot,mod){
  const n=dice*(1+Math.max(0,slot-base));
  if(!Number.isInteger(slot)||slot<1||slot>9||!Number.isInteger(mod)||Math.abs(mod)>100)throw Error("Controlla slot e modificatore");
  return n+"d"+faces+(mod<0?"":"+")+mod;
}

// Standalone resolution, shared by the GM window and headless tests.
// Damage is rolled once per group. Only the system applies resistances and HP.
export async function resolveAction(op,context,host) {
  if(!validAction(op))throw Error("Azione sconosciuta");
  const {source,targets,dc,slot,mod,name,item,save,success}=context;
  const [kind,a,b]=op;
  if(kind==="spell")return host.spell(a);
  if(kind==="skill"||kind==="check")return host.test(source,kind,a);
  if(kind==="charges")return host.charge(item);
  if(kind==="attack"||kind==="roll")return host.roll(kind==="attack"?"1d20"+(a<0?"":"+")+a:a,name);
  const tokens=recipients(targets);
  if(!tokens.length)throw Error("Seleziona i bersagli sulla scena");
  const groupSave=kind==="save"?op:save;
  const difficulty=groupSave?.[2]??dc;
  if(groupSave && (!validAction(groupSave)||groupSave[0]!=="save"||!Number.isSafeInteger(difficulty)||difficulty<=0))throw Error("Indica una CD valida");
  const isHP=kind==="damage"||kind==="healSpell";
  const type=kind==="healSpell"?"healing":b;
  const total=isHP?Math.max(0,Number(await host.roll(kind==="healSpell"?healingFormula(op,slot,mod):a,name))):0;
  if(!Number.isFinite(total))throw Error("Tiro non valido");
  const outcomes=[];
  const one=async (token,i)=>{
    try{
      const result=groupSave?await host.save(token,groupSave[1],difficulty):undefined;
      if(groupSave && !result){outcomes[i]="annullato";return;}
      if(kind==="save"){outcomes[i]=result.success?"superato":"fallito";return;}
      if(result?.success && (!isHP||success!=="half")){outcomes[i]="evitato";return;}
      const amount=result?.success?Math.floor(total/2):total;
      await withDocumentLock(token.actor,"manual",async()=>{
        if(isHP) {
          if(amount>0)await host.apply(token.actor,amount,type);
          outcomes[i]="risolto";
        } else {
          await host.effect(token.actor,op,name);
          outcomes[i]="applicato";
        }
      });
    } catch(error){outcomes[i]="errore";host.error(error);}
  };
  // Never open multiple overlapping saving throw dialogs for a single owner.
  if(groupSave)for(let i=0;i<tokens.length;i++)await one(tokens[i],i);
  else await independent(tokens,one);
  return outcomes;
}
