import {compose} from "./compose.mjs";
const norm=name=>String(name??"").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g,"");
const key=(edition,type,id)=>[edition,type,norm(id)].join("/");
const freeze=v=>{
 if(v&&typeof v==="object"&&!Object.isFrozen(v)){
   Object.freeze(v);for(const x of Object.values(v))freeze(x);
 }
 return v;
};
// The host owns authentication, resolving document IDs and committing state.
// A query never accepts uploaded code, serialized actors or a host method name.
export function createClient({manifest,directory},options){
 if(!directory||directory.version!==manifest?.version||!Array.isArray(directory.rows))throw TypeError("Catalogo incompatibile");
 const engine=compose(manifest,options);
 const index=new Map(),rows=freeze(structuredClone(directory.rows));
 const insert=(id,row)=>{
   const k=key(row.edition,row.type,id);
   if(!index.has(k))index.set(k,[]);
   if(!index.get(k).includes(row))index.get(k).push(row);
 };
 for(const row of rows){
   insert(row.identifier,row);
   for(const alias of row.aliases??[])insert(alias,row);
   for(const id of row.programs)engine.describe(id);
   if(row.entry&&!row.programs.includes(row.entry))throw Error("Ingresso assente · "+row.entry);
   if(row.definition&&row.entry)for(const id of ["policy.eligible","policy.finish"])engine.describe(id);
 }
 const find=query=>{
   const {identifier,type,source,group,subclass,edition}=query;
   if(type!=="campaign"&&![2014,2024].includes(Number(edition))||!type||!norm(identifier))throw TypeError("Indica tipo, edizione e identificativo");
   const candidates=year=>(index.get(key(year,type,identifier))??[]).filter(row=>
     (!source||row.source===source)&&(!group||row.group===group)&&(!subclass||row.subclass===subclass)&&
     (!query.class||row.class===query.class));
   if(type==="campaign")return candidates(null);
   const matches=candidates(Number(edition));
   if(!matches.length&&Number(edition)===2024&&query.fallback!==false)return candidates(2014);
   return matches;
 };
 function select(query){
   const matches=find(query);
   if(matches.length>1)throw Error("Più profili compatibili, specifica la fonte · "+matches.map(r=>r.source).join(", "));
   const row=matches[0];
   if(!row)return null;
   const ids=new Set(row.programs);
   const events=on=>row.roots.filter(id=>engine.describe(id).on===on);
   const policy=(name,facts)=>{
     if(!row.definition||!row.entry)throw Error("Profilo a eventi o delegato · "+row.source);
     return engine.evaluate("policy."+name,{...facts,definition:row.definition});
   };
   const inspect=facts=>policy("eligible",{selectedRule:true,...facts});
   const finish=facts=>policy("finish",facts);
   const plan=facts=>{
     if(!inspect(facts))return null;
     const next=finish(facts);
     return next?Object.freeze({...next,entry:row.entry}):null;
   };
   function run(id,facts,ports,settings){
     if(!ids.has(id))throw Error("Programma estraneo al profilo · "+id);
     return engine.run(id,facts,ports,settings);
   }
   function runSync(id,facts,ports,settings){
     if(!ids.has(id))throw Error("Programma estraneo al profilo · "+id);
     return engine.runSync(id,facts,ports,settings);
   }
   function emit(event,facts,ports,settings){
     const choices=events(event);
     if(choices.length!==1)throw Error("Serve un solo programma per "+event+" · "+choices.join(", "));
     return run(choices[0],facts,ports,settings);
   }
   return Object.freeze({row,fallback:row.edition!=null&&Number(query.edition)!==row.edition,events,inspect,finish,plan,run,runSync,emit});
 }
 return Object.freeze({find,select,describe:engine.describe,run:engine.run,runSync:engine.runSync,evaluate:engine.evaluate});
}
