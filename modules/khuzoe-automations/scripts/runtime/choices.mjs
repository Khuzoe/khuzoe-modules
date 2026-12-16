import {escape,values,scope} from "./provider.mjs";
let socket;
// The remote endpoint displays plain text only. It accepts neither callbacks nor
// document updates and returns indices or numbers, never executable values.
function show({title,text,labels,fields}){
 if(typeof title!=="string"||typeof text!=="string"||text.length>8192)return null;
 const choices=Array.isArray(labels)?labels:[],inputs=Array.isArray(fields)?fields:[];
 if([...choices,...inputs].some(x=>typeof x?.label!=="string"))return null;
 const buttons=choices.map(({label},i)=>({label:escape(label),action:"khuzoe-choice-"+i,callback:()=>i}));
 const body=inputs.map(({label,min,max,value,check},i)=>'<label style="display:flex;align-items:center;gap:12px;padding:4px">'+
    '<span style="flex:1">'+escape(label)+'</span><input style="width:7em" name="p'+i+'" type="'+(check?'checkbox':'number')+
    '" min="'+Number(min??0)+'" max="'+Number(max??99999)+'" value="'+Number(value??0)+'" step="1"></label>').join("");
 if(inputs.length)buttons.push({action:"ok",label:"Applica",callback:(_event,_button,d)=>inputs.map(({check},i)=>{
   const el=d.element.querySelector('[name="p'+i+'"]');return check?el.checked:el.valueAsNumber;
 })});
 buttons.push({action:"skip",label:"Salta",callback:()=>null});
 return foundry.applications.api.DialogV2.wait({window:{title:escape(title)},content:"<p>"+escape(text)+"</p>"+body,
    buttons,rejectClose:false,classes:["khuzoe-choice"]});
}
export function registerChoices(){
 if(!socket&&globalThis.socketlib){socket=socketlib.registerModule(scope);socket.register("khuzoeChoice",show);}
}
async function request(title,content,options,extra){
 const text=String(content??"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
 const user=options?.userId;
 const data={title:String(title),text,...extra};
 if(user&&user!==game.user.id&&game.users?.get?.(user)?.active&&socket)
   return socket.executeAsUser("khuzoeChoice",user,data);
 return show(data);
}
async function buttonDialog(title,text,choices,opts){
 if(!choices?.length)return;
 const i=await request(title,text,opts,{labels:choices.map(([label])=>({label:String(label)}))});
 return Number.isInteger(i)?choices[i]?.[1]:undefined;
}
const confirm=async(t,c,o)=>!!await buttonDialog(t,c,[["Conferma",true]],o);
async function selectAmounts(title,text,fields,opts={}){
 const limits=fields.map(f=>({label:f.label,min:f.options?.minAmount??0,max:f.options?.maxAmount??9999,value:f.options?.value??0}));
 const vals=await request(title,text,opts,{fields:limits});
 if(!Array.isArray(vals)||vals.length!==fields.length||vals.some((v,i)=>!Number.isInteger(v)||v<limits[i].min||v>limits[i].max))return;
 return Object.fromEntries(fields.map((f,i)=>[f.name,vals[i]]));
}
async function quantities(title,text,docs,limit,opts){
 const data=await selectAmounts(title,text,docs.map((d,i)=>({name:i,label:d.name,options:{maxAmount:limit(d)}})),opts);
 return data&&docs.flatMap((document,i)=>data[i]?[{document,amount:data[i]}]:[]);
}
const selectDocumentDialog=(t,c,list,o)=>buttonDialog(t,c,list.map(d=>[d.name,d]),o);
export const dialogUtils={buttonDialog,confirm,selectDocumentDialog,selectAmounts,
 confirmUseItem:(item,opts)=>confirm(item.name,opts?.content??"Usare "+item.name+"?",opts),
 async selectTargetDialog(t,c,docs,o={}){
   if(o.type==="selectAmount")return {result:await quantities(t,c,docs,()=>o.maxAmount,o)??[]};
   if(o.type==="multiple"){
     const selected=await request(t,c,o,{fields:docs.map(d=>({label:d.name,check:true}))});
     return {result:docs.filter((_,i)=>selected?.[i]===true)};
   }
   const result=await selectDocumentDialog(t,c,docs,o);
   return result?{result}:null;
 },
 async numberDialog(t,c,field,o){
   const opts=field.options??{};
   const v=await request(t,c,o,{fields:[{label:field.label,...opts}]});
   return Number.isFinite(v?.[0])?v[0]:undefined;
 },
 selectHitDie(a,t,c,o){
   const available=d=>Math.min(o.max,(d.system.hd?.max??d.system.levels)-(d.system.hd?.spent??0));
   return quantities(t,c,values(a.items).filter(x=>x.type==="class"&&available(x)>0),available,o);
 },
 selectSpellSlot(a,t,c,o={}){
   const choices=[];
   for(const [k,s] of Object.entries(a.system.spells??{})){
     const n=k==="pact"?s.level:Number(k.slice(5));
     if(s.value>0&&n>=(o.minLevel??1)&&n<=(o.maxLevel??9))
        choices.push([(k==="pact"?"Patto ":"Slot ")+n+"° · "+s.value,k==="pact"?k:n]);
   }
   return buttonDialog(t,c,choices,o);
 }};
