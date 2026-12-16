import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {catalog,kinds,byIcon,defaultName,sections,palette,searchIcons} from "../scripts/catalog.js";
import {ICON_ROOT,iconPath,tint,parseArt} from "../scripts/tint.js";
import {saveDraft,InputError,itemData,editable} from "../scripts/creation.js";
import {editorMarkup} from "../scripts/editor.js";

const read=path=>readFileSync(new URL("../"+path,import.meta.url));
const languages=["it","en"].map(lang=>JSON.parse(read("lang/"+lang+".json")).KHI);
globalThis.game={user:{id:"p",isGM:false},i18n:{lang:"it",localize:key=>languages[0][key.slice(4)]??key}};
globalThis.foundry={utils:{escapeHTML:s=>s.replaceAll("&","&amp;").replaceAll("<","&lt;")}};

function fixture(){
  const items=[];
  items.get=id=>items.find(d=>d.id===id);
  const a={name:"Player",isOwner:true,type:"character",items,
    async createEmbeddedDocuments(type,rows,options){
      assert.equal(type,"Item");assert.equal(rows.length,1);assert.equal(options.renderSheet,false);
      const item={actor:a,id:String(items.length+1),isOwner:true,...rows[0]};
      items.push(item);return [item];
    }};
  return a;
}
const diamond={id:"gem",color:"#40bfff",qty:1,name:"Diamante",kind:"gem"};
const ruby={...diamond,name:"Rubino",color:"#e51337"};

test("every card and tint points to packaged WebP artwork with matching identifiers",()=>{
  assert.equal(byIcon.size,81);
  assert.equal(byIcon.size,catalog.length);
  assert.equal(sections.reduce((sum,k)=>sum+searchIcons("",k).length,0),catalog.length);
  const files=new Set();
  for(const entry of catalog){
    assert.ok(kinds[entry.kind]&&entry.it&&entry.en);
    for(const dict of languages)assert.ok(dict["Kind_"+entry.kind]);
    for(const hex of ["",...palette.map(p=>p.hex)]){
      const path=iconPath(entry.id,hex);
      assert.ok(path.startsWith(ICON_ROOT));
      const data=read(path.slice("modules/khuzoe-inventory/".length));
      assert.equal(data.toString("ascii",8,12),"WEBP");
      const art=parseArt(path);
      assert.equal(art.id,entry.id);
      assert.equal(iconPath(art.id,art.color),path);
      files.add(path);
    }
  }
  assert.equal(files.size,566);
});

test("search, gem suggestions and bilingual names",()=>{
  for(const [text,id] of [["DiAMante","gem"],["ruby","gem"],["razione","rations"],["fogli","paper"],["paper","paper"],["BOTTIGLIA","bottle"]])
    assert.ok(searchIcons(text).some(x=>x.id===id));
  assert.equal(defaultName("gem",ruby.color),"Rubino");
  assert.equal(defaultName("gem",diamond.color,"en"),"Diamond");
  assert.equal(defaultName("gem","#ff002b"),"Gemma");
  assert.equal(defaultName("paper",ruby.color),"Fogli di carta");
  assert.deepEqual(searchIcons("rubino","Writing"),[]);
});

test("custom colors keep the exact hex, transparency and original, rejecting malformed paths",()=>{
  const path=iconPath("gem","#FF002B");
  assert.equal(path,ICON_ROOT+"gem-red.webp?khicolor=ff002b");
  assert.deepEqual(parseArt("/game/"+path),{id:"gem",color:"#ff002b",custom:true});
  assert.equal(parseArt(ICON_ROOT+"gem.webp?khicolor=unsafe"),null);
  assert.equal(parseArt(ICON_ROOT+"../../other.webp"),null);
  assert.throws(()=>iconPath("foo","#fff"));
  const pixels=new Uint8ClampedArray([40,150,219,251,0,9,47,0,255,255,255,255]);
  const blue=tint(pixels,diamond.color,"gem");
  const red=tint(pixels,ruby.color,"gem");
  assert.deepEqual(pixels,blue);
  assert.ok(red[0]>red[2]);assert.equal(red[3],251);
  assert.deepEqual(red.slice(4),blue.slice(4));
});

test("presets create distinct embedded items with an optional owned container and quantity",async()=>{
  const a=fixture();
  const bag=await saveDraft(a,{id:"backpack",color:"",kind:"bag",qty:1,name:"Zaino"});
  const one=await saveDraft(a,diamond);
  const two=await saveDraft(a,{...ruby,qty:3,bag:bag.id});
  assert.equal(one.type,"loot");assert.notEqual(one.img,two.img);
  assert.deepEqual(two.system,{quantity:3,type:{value:"gem"},container:bag.id});
  assert.equal(two.actor,a);
  assert.equal(itemData(a,{...diamond,id:"rations",kind:"food"}).type,"consumable");
  assert.equal(itemData(a,{...diamond,id:"lute",kind:"music"}).type,"tool");
  assert.equal(itemData(a,{...diamond,id:"paper",kind:"gear"}).type,"loot");
  assert.equal(a.items.length,3);
  assert.ok(!two.effects&&!two.system.activities);
});

test("invalid inputs, missing container and permission changes do not create items",async()=>{
  const a=fixture();
  for(const invalid of [{qty:0},{qty:Infinity},{qty:1.5},{qty:2,kind:"bag"},{id:"../bad"},{color:"red"},{kind:"__proto__"},{name:"  "},{bag:"gone"}])
    await assert.rejects(saveDraft(a,{...ruby,...invalid}),InputError);
  a.isOwner=false;
  await assert.rejects(saveDraft(a,ruby),/Denied/);
  assert.equal(a.items.length,0);
  a.isOwner=true;
  a.createEmbeddedDocuments=async()=>[];
  await assert.rejects(saveDraft(a,ruby),/NotSaved/);
});

test("edits change only img and never overwrite a stale, hidden, or deleted item",async()=>{
  const a=fixture(),item=await saveDraft(a,diamond),edit={item,oldImage:item.img};
  let updates=0;
  item.update=async changes=>{updates++;assert.deepEqual(Object.keys(changes),["img"]);Object.assign(item,changes);return item;};
  await saveDraft(a,ruby,edit);
  assert.equal(item.img,iconPath("gem",ruby.color));
  assert.equal(item.name,"Diamante");
  await assert.rejects(saveDraft(a,diamond,edit),/ImageChanged/);
  item.system.identified=false;
  assert.equal(editable(a,item),false);
  await assert.rejects(saveDraft(a,diamond,edit),/Denied/);
  item.system.identified=true;
  a.items.pop();
  await assert.rejects(saveDraft(a,diamond,edit),/Denied/);
  assert.equal(updates,1);
});

test("an imported item can use a catalog icon without replacing the document or its data",async()=>{
  const a=fixture();
  const data={name:"Sigillo",type:"loot",system:{quantity:3,activities:{read:{type:"utility"}}},
    effects:[{name:"Aura"}],flags:{source:{id:"imported"}}};
  const item={...structuredClone(data),actor:a,id:"original",isOwner:true,img:"icons/commodities/treasure/seal.webp",
    async update(changes){
      assert.deepEqual(changes,{img:iconPath("gem",ruby.color)});
      Object.assign(this,changes);
      return this;
    }};
  a.items.push(item);
  assert.equal(parseArt(item.img),null);
  const saved=await saveDraft(a,ruby,{item,oldImage:item.img});
  assert.equal(saved,item);
  assert.equal(a.items.length,1);
  assert.equal(a.items.get("original"),saved);
  assert.equal(saved.img,iconPath("gem",ruby.color));
  for(const key of Object.keys(data))assert.deepEqual(saved[key],data[key]);
});

test("editor labels are localized and names are escaped",()=>{
  const a=fixture();
  a.name="<unsafe>";
  const create=editorMarkup(a,[{id:"a",label:"<b>"}]);
  const edit=editorMarkup(a,[],{name:"<unsafe>"});
  assert.doesNotMatch(create+edit,/<unsafe>|<b>|KHI\./);
  assert.match(create,/name="destination"/);
  assert.doesNotMatch(create,/ki-compare/);
  assert.match(edit,/ki-current-art/);
  assert.match(edit,/Attuale/);
  assert.match(edit,/Anteprima/);
  for(const dict of languages)for(const key of ["ChangeIcon","CurrentIcon","Preview"])assert.ok(dict[key]);
  assert.doesNotMatch(edit,/name="(itemName|qty|kind)"/);
});
