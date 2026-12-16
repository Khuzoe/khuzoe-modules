import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { classify,paperMask,renderImage } from "../scripts/images.js";
import {
  allowed,category,inventory,inView,capability,quantity,useItem,togglePin,getPins,itemName,itemImage
} from "../scripts/model.js";

const prefs={pins:{}};

test("raw paper is hidden until analyzed and a cached mask is installed before src",async t=>{
  const previous={location:globalThis.location,document:globalThis.document,foundry:globalThis.foundry,ImageData:globalThis.ImageData};
  t.after(()=>Object.assign(globalThis,previous));
  globalThis.location=new URL("https://foundry.example/game");
  globalThis.foundry={utils:{getRoute:p=>"/"+p}};
  const data=new Uint8ClampedArray(16*16*4).fill(255);
  for(let y=4;y<12;y++)for(let x=4;x<12;x++)data.fill(10,4*(16*y+x),4*(16*y+x)+3);
  const ctx={drawImage(){},getImageData(){return {data}},putImageData(){}};
  globalThis.document={createElement:()=>({getContext:()=>ctx,toDataURL:()=>"data:image/png;base64,test"})};
  globalThis.ImageData=class {};
  function thumb(){
    const classes=new Set(),styles=new Map(),attrs=new Set();
    return {classes,styles,attrs,naturalWidth:16,naturalHeight:16,
      closest:()=>({classList:classes}),style:{setProperty:(k,v)=>styles.set(k,v)},
      setAttribute:k=>attrs.add(k),removeAttribute:k=>attrs.delete(k),
      set src(v){this.maskBeforeSrc=styles.has("--ki-matte");this.url=v;}};
  }
  const a=thumb(),b=thumb(),original=thumb(),broken=thumb();
  renderImage(a,"paper.webp",true);
  assert.ok(a.attrs.has("data-pending"));
  await a.onload();
  assert.ok(a.classes.has("ki-paper"));
  assert.ok(!a.attrs.has("data-pending"));
  renderImage(b,"paper.webp",true);
  assert.ok(b.maskBeforeSrc);
  assert.ok(!b.attrs.has("data-pending"));
  renderImage(original,"paper.webp",false);
  assert.equal(original.url,b.url);
  assert.equal(original.maskBeforeSrc,false);
  assert.equal(original.classes.size,0);
  renderImage(broken,"missing.webp",true);
  broken.onerror();
  assert.ok(!broken.attrs.has("data-pending"));
  assert.equal(broken.url,"/icons/svg/item-bag.svg");
});
globalThis.game={system:{id:"dnd5e"},world:{id:"world"},user:{id:"p",isGM:false},
  i18n:{lang:"it",localize:k=>k},modules:new Map(),settings:{get:(m,k)=>prefs[k],set:async(m,k,v)=>{prefs[k]=v}}};
globalThis.ui={notifications:{warn(){}}};
function fixture(){
  const items=[];
  items.get=id=>items.find(it=>it.id===id);
  const a={uuid:"Actor.A",type:"character",items,isOwner:true};
  const add=(id,type,props={})=>{
    const i={actor:a,id,name:id,type,isOwner:true,system:{quantity:1,activities:new Map(),...props},
      update:async changes=>{i.system.quantity=changes["system.quantity"];return i;}};
    items.push(i);return i;
  };
  return {a,add};
}

test("all module paths exist, locales match and the default image preference is adapted",async()=>{
  const read=p=>JSON.parse(readFileSync(new URL("../"+p,import.meta.url)));
  const manifest=read("module.json");
  assert.equal(manifest.id,"khuzoe-inventory");
  assert.equal(manifest.version,read("package.json").version);
  for(const p of [...manifest.styles,...manifest.esmodules,...manifest.languages.map(l=>l.path),"assets/bag.svg"])
    assert.ok(existsSync(new URL("../"+p,import.meta.url)),p);
  const it=read("lang/it.json").KHI,en=read("lang/en.json").KHI;
  assert.deepEqual(Object.keys(it).sort(),Object.keys(en).sort());
  assert.equal(new Set(Object.values(it)).has(""),false);
  globalThis.foundry={applications:{api:{ApplicationV2:class{}}}};
  const events=new Map(),settings=new Map(),keys=new Map();
  globalThis.Hooks={on:(k,f)=>events.set(k,f),once:(k,f)=>events.set(k,f)};
  game.modules.set(manifest.id,{active:true});
  game.settings.register=(m,k,s)=>settings.set(k,s);
  game.keybindings={register:(m,k,s)=>keys.set(k,s)};
  await import("../scripts/main.js");
  events.get("init")();
  assert.equal(settings.get("mode").default,"adapted");
  assert.equal(settings.get("mode").scope,"client");
  assert.deepEqual(Object.keys(settings.get("mode").choices),["adapted","original"]);
  assert.equal(keys.get("toggle").editable[0].key,"KeyI");
  assert.equal(keys.get("toggle").onDown({event:{target:{closest:()=>true}}}),false);
  const entries=[];
  events.get("getHeaderControlsActorSheetV2")({actor:fixture().a},entries);
  assert.equal(entries.length,1);
});

test("only physical inventory, with native categories and no unarmed strike",()=>{
  const {a,add}=fixture();
  add("Spell","spell");add("Age","feat");add("Empty","consumable",{quantity:0});
  add("Unarmed Strike","weapon",{identifier:"unarmed-strike"});
  add("Gauntlets","weapon");add("Scale","equipment",{type:{value:"medium"}});
  add("Shield","equipment",{type:{value:"shield"}});add("Ring","equipment",{type:{value:"ring"}});
  add("Potion","consumable");add("Tools","tool");add("Treasure","loot");
  assert.deepEqual(inventory(a).rows.map(r=>r.kind),["weapon","armor","armor","gear","consumable","tool","loot"]);
  assert.equal(category(add("Bite","weapon",{type:{value:"natural"}})),null);
});

test("nested bags, duplicate names, orphaned items and corrupt cycles stay navigable",()=>{
  const {a,add}=fixture();
  const x=add("x","container"),y=add("y","container",{container:"x"});
  x.name=y.name="Backpack";
  add("Book","loot",{container:"x"});add("book2","loot",{container:"y"}).name="Book";
  add("Oil","consumable",{container:"y",quantity:10});
  add("Orphan","loot",{container:"absent"});
  let m=inventory(a);
  assert.deepEqual(m.bags.map(r=>[r.label,r.count]),[["Backpack 1",3],["Backpack 2",2]]);
  assert.equal(m.rows.filter(r=>r.duplicate).length,2);
  assert.equal(inView(m,"all","x").length,3);
  assert.equal(inView(m,"consumable","x")[0].location,"Backpack 1 › Backpack 2");
  assert.equal(inView(m,"loot","y").length,1);
  assert.equal(inView(m,"all","").length,4);
  x.system.container=y.id;
  assert.ok(inventory(a).rows.every(r=>r.parents.length<=2));
});

test("unidentified items expose only public name and artwork to players",async()=>{
  const {a,add}=fixture();
  const item=add("Secret","equipment",{identified:false,unidentified:{name:"Ring"}});
  item.img="Secret.webp";
  assert.equal(itemName(item),"Ring");assert.notEqual(itemImage(item),item.img);
  assert.equal((await capability(item)).active,false);
  assert.equal(inventory(a).rows[0].unknown,true);
  a.isOwner=false;assert.equal(allowed(a),false);
  game.user.isGM=true;assert.equal(allowed(a),true);assert.equal(itemName(item),"Secret");
  game.user.isGM=false;
});

test("one-use stacks check ownership, live quantity, identity and cancellation",async()=>{
  const {a,add}=fixture();
  const oil=add("Oil","consumable",{quantity:2});
  const use=(n=2,valid=true)=>useItem(a,oil,n,{},()=>valid);
  await use(1);await use(2,false);assert.equal(quantity(oil),2);
  a.isOwner=false;await use();a.isOwner=true;
  const undo=await use();assert.equal(undo.quantity,1);
  await use();assert.equal(quantity(oil),1);
  a.items.splice(0,1);await use(1);assert.equal(quantity(oil),1);
});

test("charged resources and native activities never pay a second unit",async()=>{
  const {a,add}=fixture();
  const charged=add("Wand","consumable",{uses:{max:3,value:1}});
  assert.equal((await capability(charged)).plain,false);
  const p=add("Potion","consumable",{quantity:3,activities:new Map([["act",{canUse:true}]])});
  p.use=async()=>{p.system.quantity--};
  assert.equal(await useItem(a,p,3,{},()=>true),undefined);
  assert.equal(quantity(p),2);
  p.system.activities.get("act").canUse=false;
  await useItem(a,p,2,{},()=>true);assert.equal(quantity(p),2);
});

test("inventory priorities are personal, actor-specific and reversible",async()=>{
  const {a,add}=fixture();
  game.khuzoeMonsterHud={inventory:{}};
  const p=add("Potion","consumable");
  await togglePin(a,p);assert.deepEqual(getPins(a),[p.id]);
  game.user.id="another";assert.deepEqual(getPins(a),[]);game.user.id="p";
  a.uuid="Scene.A.Token.B.Actor.A";assert.deepEqual(getPins(a),[]);a.uuid="Actor.A";
  await togglePin(a,p);assert.deepEqual(getPins(a),[]);
  assert.equal(a.flags,undefined);delete game.khuzoeMonsterHud;
});

test("image classification respects white artwork on transparency and preserves the source",()=>{
  const w=30,p=new Uint8ClampedArray(w*w*4);p.fill(255);
  for(let y=8;y<22;y++)for(let x=8;x<22;x++)p[4*(y*w+x)+1]=0;
  const original=p.slice();
  assert.equal(classify(p,w,w),"paper");
  const mask=paperMask(p,w,w);
  assert.equal(mask[3],0);assert.equal(mask[4*(w*16+12)+3],255);
  assert.deepEqual(original,p);
  p.fill(255);assert.equal(paperMask(p,w,w),null);
  for(let y=0;y<w;y++)for(let x=0;x<w;x++)if(x<=4||y<=4||x>=w-4||y>=w-4)p[4*(w*y+x)+3]=0;
  assert.equal(classify(p,w,w),"symbol");
  for(let j=0;j<p.length;j+=4)p[j]=15;
  assert.equal(classify(p,w,w),"alpha");
  for(let j=3;j<p.length;j+=4)p[j]=255;
  assert.equal(classify(p,w,w),"solid");
});
