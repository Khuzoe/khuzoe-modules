import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {isDeepStrictEqual as same} from 'node:util';
const base=fileURLToPath(new URL('../../',import.meta.url));
process.chdir(base);
const {ClassicLevel}=createRequire(base+'package.json')('classic-level');
const output=file=>new URL(file,import.meta.url);
const saveJSON=(name,data)=>{if(process.env.KHUZOE_REPORT_DIR)fs.writeFileSync(resolve(process.env.KHUZOE_REPORT_DIR,name),JSON.stringify(data,null,2))};
import {mkdtemp,cp,rm} from "node:fs/promises";
import {join,resolve,dirname,basename} from "node:path";
import {tmpdir} from 'node:os';

async function each(source,cb){
 const temp=await mkdtemp(join(tmpdir(),'khuzoe-aid-check-'));
 const base=join(temp,'local-copy');
 try {
 await cp(source,base,{recursive:true,filter:f=>basename(f)!=="LOCK"});
 const db=new ClassicLevel(base,{createIfMissing:false});
 try {await db.open();for await (const [k,v] of db.iterator()) await cb(k,v);}finally{await db.close()}
 } finally {if(dirname(temp)===resolve(tmpdir()) && basename(temp).startsWith('khuzoe-aid-check-')) await rm(temp,{recursive:true,force:true,maxRetries:3});}
}
import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8'),json=p=>JSON.parse(read(p));
const events=new Map(), ready=new Map(), defs=[],reg=[];
globalThis.Hooks={on(k,fn){events.set(k,[...events.get(k)??[],fn])},once(k,fn){ready.set(k,fn)}};
globalThis.game={modules:new Map([["khuzoe-automations",{active:true}]]),user:{id:"user",isGM:true},users:[]};
globalThis.ui={notifications:{error(){},warn(){},info(){}}};
globalThis.cat={api:{registerSourceName(){},registerAutomation(a){defs.push(a);return a},registerFnMacro(m){reg.push(m);return m}},utils:{}};
const main=await import('../../scripts/main.mjs');
const {engineApi,registerEngineSettings}=await import('../../scripts/engine/index.mjs');
export const legacy=process.argv.includes('--legacy');
const previous=game.settings;
game.settings={register(){},get:(_scope,key)=>key==="automationEngine"?!legacy:[]};
registerEngineSettings();
game.settings=previous;
ready.get('catReady')();
export {engineApi};
const files=fs.readdirSync('packData',{recursive:true}).filter(x=>x.endsWith('.json')).map(path=>({path:path.replaceAll('\\','/'),item:json('packData/'+path)}));
const all=defs.map((d,i)=>{const a=files.find(({item})=>item._id===d.uuid.split('.').at(-1));if(!a)throw Error(d.identifier);const {item,path}=a;
const macros=reg.filter(r=>r.identifier===d.identifier&&r.rules===d.rules);
const acts=Object.values(item.system.activities??{});return {...a,n:i+1,d,key:d.rules+':'+d.identifier,macros,acts}});
const at=n=>all[n-1];

const packs=new Map();
for(const pack of json('module.json').packs){
 const data=new Map();
 await each(pack.path,(k,v)=>{data.set(k,JSON.parse(v))});
 for(const [k,v] of data)if(/^!(actors|items)!/.test(k)){
   const r=structuredClone(v);r.effects=v.effects.map(id=>data.get('!items.effects!'+v._id+'.'+id));
   packs.set(v._id,r);
 }
}
function comparePack(item){
 const db=packs.get(item._id);
 if(!db)return ['assente'];
 const keys=['name','type','system','flags','effects','items','prototypeToken'];
 return keys.filter(k=>!same(item[k],db[k]));
}
export {comparePack,base,packs,all,files,reg,events,at,read,json,main,saveJSON,output};
