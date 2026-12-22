import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildModel, CATEGORY_FLAG, ID, makeMatcher, normalize, pages, readCategories } from "../scripts/model.mjs";
import { CategoryDraft } from "../scripts/categories.mjs";
import { changeHp, changeEffect, itemAction } from "../scripts/actions.mjs";
import { SheetView } from "../scripts/view.mjs";
import { ItemList } from "../scripts/item-list.mjs";
import { resourceUpdate, sameSlots } from "../scripts/updates.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const manifest = JSON.parse(read("module.json"));
const dictionary = lang => JSON.parse(read(manifest.languages.find(entry=>entry.lang===lang).path)).KCS;
const italian = dictionary("it");
const text = key => key.split(".").reduce((o,k) => o?.[k], italian);

test("manifest, files, localizations and template keys agree", () => {
  assert.equal(manifest.id, ID);
  assert.equal(manifest.version, JSON.parse(read("package.json")).version);
  assert.equal(manifest.relationships.systems[0].id, "dnd5e");
  for (const path of [...manifest.styles,...manifest.esmodules]) assert.ok(read(path).length);
  assert.deepEqual(dictionary("en"), italian);
  const template = read("templates/sheet.hbs") + read("templates/pane.hbs") + read("templates/categories.hbs");
  for (const [,key] of template.matchAll(/KCS\.([\w.]+)/g)) assert.ok(text(key), key);
  for (const [k] of pages) assert.ok(text("Page." + k));
  assert.doesNotMatch(template, /<button(?! type="button")/);
  for (const [field] of template.matchAll(/<input[^>]+>/g)) {
    if (/data-(?:amount|quantity|new|rename)|type="search"/.test(field)) assert.doesNotMatch(field, / name=/);
  }
  assert.doesNotMatch(template, /kcs-score-line[^]*?<img[^>]*src="{{icon}}"/);
  assert.match(template, /name="system\.abilities\.{{key}}\.value"/);
  assert.doesNotMatch(template, /KCS\.Hint|kcs-origin/);
  assert.doesNotMatch(template, /kcs-quick|KCS\.Quick/);
  assert.match(read("templates/pane.hbs"), /#each profile/);
  assert.deepEqual(pages.map(([key])=>italian.Page[key]),
    ["Panoramica","Azioni","Inventario","Grimorio","Capacità","Effetti","Generale"]);
  for (const key of ["Class","Classes","Race","Background","Biography"]) assert.ok(italian[key]);
});

test("a running Foundry server with the old English language path gets the full Italian sheet", () => {
  // A client reload may still resolve the path from the previous module manifest.
  const legacy = JSON.parse(read("lang/en.json")).KCS;
  assert.deepEqual(legacy.Physical, italian.Physical);
  assert.deepEqual(legacy, italian);
});

test("character and NPC sheets keep their native classes, permissions and both integrated modes", async () => {
  let init, getControls;
  const registrations = new Map();
  class Native {
    static MODES = {PLAY:1,EDIT:2};
    static PARTS = { header:{}, details:{}, spells:{}, inventory:{}, warnings:{}, tabs:{} };
    constructor(options) { this.actor = options.document; }
    _configureRenderParts() {
      return this.actor.limited ? {header:{},biography:{}} : {...this.constructor.PARTS};
    }
    _prepareSubmitData(event,form,formData,updates) { return {...formData.object,...updates}; }
    render() { return this; }
  }
  class Monster extends Native {}
  globalThis.Hooks = {
    once: (key, fn) => { if (key === "init") init = fn; },
    on: (key,fn) => { if (key === "getHeaderControlsActorSheetV2") getControls = fn; }
  };
  globalThis.foundry = { applications:{ apps:{ DocumentSheetConfig:{ registerSheet: (...args) => registrations.set(args[3].types[0],args) } } } };
  globalThis.Actor = class Actor {};
  globalThis.game = { system:{id:"other"}, dnd5e:{applications:{actor:{CharacterActorSheet:Native,NPCActorSheet:Monster}}} };
  await import("../scripts/main.mjs");
  init();
  assert.equal(registrations.size,0);
  game.system.id = "dnd5e";
  init();
  const [Doc, name, Sheet, options] = registrations.get("character");
  const [, , NPC, npcOptions] = registrations.get("npc");
  const api = game.khuzoeCharacterSheet;
  assert.equal(api.canOpen(null),false);
  assert.equal(api.canOpen({type:"vehicle",isOwner:true}),false);
  assert.equal(api.canOpen({type:"npc",limited:true,isOwner:true}),false);
  assert.equal(await api.open({type:"character",testUserPermission:()=>false}),undefined);
  assert.ok(NPC.prototype instanceof Monster);
  assert.equal(npcOptions.makeDefault,true);
  const npcControls = [];
  const monster = {type:"npc",isOwner:true,apps:{}};
  getControls({actor:monster,isVisible:true}, npcControls);
  const fromBar = api.open(monster);
  const npc = await npcControls[0].onClick();
  assert.equal(await fromBar,npc,"two clicks before the first render share one window");
  assert.ok(npc instanceof NPC);
  monster.apps.khuzoe = npc;
  npc.isVisible = true;
  const nativeNPC = [];
  getControls(npc,nativeNPC);
  assert.equal(nativeNPC[0].label,"KCS.OpenNative");
  assert.equal((await nativeNPC[0].onClick()).constructor,Monster);
  assert.deepEqual(Object.keys(npc._configureRenderParts({mode:Native.MODES.EDIT})),["warnings","tabs","khuzoe"]);
  assert.equal(Doc, Actor);
  assert.equal(name, ID);
  assert.ok(Sheet.prototype instanceof Native);
  assert.deepEqual(options.types, ["character"]);
  assert.equal(options.makeDefault, true);
  assert.deepEqual(Object.keys(Sheet.PARTS), [...Object.keys(Native.PARTS),"khuzoe"]);
  assert.ok(read(Sheet.PARTS.khuzoe.template.split(ID + "/")[1]));
  for (const template of Sheet.PARTS.khuzoe.templates) assert.ok(read(template.split(ID + "/")[1]));
  const controls = [], actor = {type:"character",apps:{},testUserPermission:(_,level)=>level==="OBSERVER"};
  getControls({actor:{type:"npc",limited:true}}, controls);
  getControls({actor:{type:"group"}}, controls);
  getControls({actor:{type:"character",limited:true}}, controls);
  assert.equal(controls.length, 0);
  getControls({actor,isVisible:true}, controls);
  assert.equal(controls[0].label,"KCS.OpenSheet");
  const instance = await controls[0].onClick();
  assert.ok(instance instanceof Sheet);
  assert.equal(instance.actor, actor);
  instance.isEditMode = true;
  const form = {querySelector:()=>({dataset:{edit:"img"},getAttribute:()=>"new.webp"})};
  const formData = {object:{name:"Ada",img:"new.webp","system.abilities.int.value":13}};
  const change = name => ({type:"change",target:{name,closest:()=>true}});
  assert.deepEqual(instance._prepareSubmitData(change("name"),form,formData),{name:"Ada"});
  assert.deepEqual(instance._prepareSubmitData(change("system.abilities.int.value"),form,formData),
    {"system.abilities.int.value":13});
  assert.deepEqual(instance._prepareSubmitData({type:"submit",target:form},form,formData),{img:"new.webp"});
  const update = {"system.resources.legact.spent":2};
  npc.isEditMode = true;
  assert.deepEqual(npc._prepareSubmitData({type:"submit"},form,formData,update),update);
  instance.isEditMode = false;
  const parts = options => Object.keys(instance._configureRenderParts(options));
  assert.deepEqual(parts({}), ["warnings","tabs","khuzoe"]);
  assert.deepEqual(parts({mode:Native.MODES.EDIT}), ["warnings","tabs","khuzoe"]);
  assert.deepEqual(parts({renderContext:"createItem"}), ["warnings","tabs","khuzoe"]);
  assert.deepEqual(parts({renderContext:"createItem",mode:Native.MODES.PLAY}), ["warnings","tabs","khuzoe"]);
  actor.limited = true;
  assert.deepEqual(parts({}), ["header","biography"]);
  assert.equal(await controls[0].onClick(),undefined);
  actor.limited = false;
  actor.apps.open = instance;
  assert.equal(await controls[0].onClick(), instance);
  let front = 0;
  Object.assign(instance, {
    rendered:true, minimized:true,
    bringToFront() { front++; },
    maximize() { this.minimized = false; },
    render() { assert.fail("focusing an open sheet should not reset its active tab"); }
  });
  assert.equal(await api.open(actor),instance);
  assert.equal(front,1);
  assert.equal(instance.minimized,false);
  const standard = {type:"character",apps:{},isOwner:true,_getSheetClass:()=>Sheet};
  standard.sheet = new Sheet({document:standard});
  assert.equal(await api.open(standard),standard.sheet);
  const reverse = [];
  getControls(instance, reverse);
  assert.equal(reverse.length,1);
  assert.equal(reverse[0].label,"KCS.OpenNative");
  instance.isVisible = true;
  let closed = 0;
  instance.close = () => { closed++; instance.rendered = false; };
  const native = await reverse[0].onClick();
  assert.equal(native.constructor,Native);
  assert.equal(closed,0,"keep the old sheet until the new one has rendered");
  actor.apps.native = Object.assign(native,{rendered:true,bringToFront() { front++; }});
  assert.equal(await reverse[0].onClick(),native);
  assert.equal(closed,1);
  assert.equal(front,2);
  actor.limited = true;
  assert.equal(await reverse[0].onClick(),undefined);
});

const config = {
  activityActivationTypes: { action:{label:"Azione"}, reaction:{label:"Reazione"} },
  abilities:{int:{label:"Intelligenza"}}, movementUnits:{m:{abbreviation:"m",conversion:10/3},ft:{conversion:1}},
  spellcasting:{spell:{prepares:true}}, spellPreparationStates:{always:{value:2}},
  spellSchools:{}, restTypes:{short:{label:"Riposo breve"}}
};

function fixture() {
  const item = (id, type, extra={}) => ({
    id, type, name:"nome " + id, img:id + ".webp", isOwner:true,
    system:{activities:new Map([["a",{activation:{type:"action"}}]]),...extra}
  });
  const spells = [0,1,2].map(n => item("s" + n,"spell",{level:1,method:"spell",prepared:n}));
  const inventory = [
    item("sword","weapon",{equipped:true}),
    item("bag","container",{activities:new Map()}),
    item("shield","equipment",{equipped:false}),
    item("empty","consumable",{quantity:0}),
    item("secret","weapon",{identified:false,unidentified:{name:"Oggetto misterioso"}})
  ];
  const features = [
    item("trait","feat",{activities:new Map([["trait",{type:"utility"}]])}),
    item("auto","feat",{activities:new Map([["auto",{activation:{type:"action"},isRider:true}]])})
  ];
  const actor = {
    name:"Ada", type:"character", isOwner:true, classes:{}, items:new Map([...inventory,...spells,...features].map(i=>[i.id,i])),
    system:{
      abilities:{int:{value:18,mod:4,save:{value:8},proficient:1}},
      details:{level:10}, attributes:{ac:{value:16},init:{total:0},movement:{units:"m"},prof:4,
        hp:{value:16,max:30,effectiveMax:32,temp:5}},
      favorites:[{id:".Item.s1",type:"item",sort:1}],currency:{gp:12}
    }
  };
  const ctx = {
    itemCategories:{inventory,features}, itemContext:Object.fromEntries(spells.map(i=>[i.id,{preparation:{applicable:true}}])),
    spellbook:{spell1:{label:"Livello 1",slot:"spell1",pips:[{n:1,filled:true}],items:spells}}
  };
  const parts = {
    sidebar:{speed:{value:9,label:"Camminare"}}, header:{showRests:true},
    details:{skills:[{key:"arc",label:"Arcano",prof:{multiplier:2},total:12,passive:22}],tools:[]},
    effects:{conditions:[],effects:{}}, biography:{characteristics:[],enriched:{value:""}},spells:{spellcasting:[]}
  };
  const options = {lang:"it",editable:true,config,typeLabels:{},tr:text,localize:key=>key,isGM:false};
  return {actor,ctx,parts,options, build:()=>buildModel(actor,ctx,parts,options)};
}

test("the 18 standard skill names stay English and custom skills, tools and original roll data stay intact", () => {
  const {actor,parts,build,options} = fixture();
  const keys = "acr ani arc ath dec his ins itm inv med nat prc prf per rel slt ste sur".split(" ");
  const expected = ["Acrobatics","Animal Handling","Arcana","Athletics","Deception","History","Insight",
    "Intimidation","Investigation","Medicine","Nature","Perception","Performance","Persuasion","Religion",
    "Sleight of Hand","Stealth","Survival"];
  const rows = parts.details.skills = keys.map((key,i)=>({key,label:"Abilità "+i,ability:"dex",abbreviation:"DEX",
    total:i,prof:{multiplier:1},passive:10+i})).reverse();
  rows.push({key:"homebrew",label:"Volo arcano",abbreviation:"VOL",total:3});
  parts.details.tools = [{key:"arc",label:"Strumento personalizzato",total:7}];
  const check = () => {
    const view = build();
    assert.deepEqual(view.skills.map(s=>s.label),[...expected,"Volo arcano"]);
    assert.deepEqual(view.skills.map(s=>s.key),[...keys,"homebrew"]);
    assert.equal(view.skills[0].abbr,"DES");
    assert.equal(view.skills[0].hint,"Competenza · Passiva 10");
    assert.equal(view.skills[17].mod,"+17");
    assert.equal(view.tools[0].label,"Strumento personalizzato");
  };
  check();
  options.editing = true;
  options.lang = "en";
  actor.type = "npc";
  actor.system.traits = {};
  Object.assign(parts.sidebar,{kcsSkills:rows,skills:[],tools:parts.details.tools});
  check();
  assert.equal(rows[0].key,"sur");
  assert.equal(rows[0].label,"Abilità 17");
  rows.push({key:"zoology",total:2});
  assert.equal(build().skills.at(-1).label,"zoology");
});

test("English system labels use Italian headings without renaming custom actions or changing slot detection", () => {
  const {actor,ctx,parts,options,build} = fixture();
  options.lang = "en";
  options.config = {...config,abilities:{int:{label:"Intelligence"}},restTypes:{short:{label:"Short Rest"}},
    activityActivationTypes:{action:{label:"Action",header:"Actions"},bonus:{label:"Bonus Action",header:"Bonus Actions"}}};
  options.typeLabels = {weapon:"Weapon",equipment:"Equipment"};
  actor.type = "npc";
  actor.system.traits = {};
  Object.assign(parts.sidebar,parts.details);
  actor.items.get("shield").system.activities.get("a").activation.type = "bonus";
  actor.items.get("sword").name = "Sword of Night";
  ctx.spellbook.spell1.label = "1st Level";
  const view = build();
  assert.equal(view.rests[0].label,"Riposo breve");
  assert.equal(view.scores[0].label,"Intelligenza");
  const groups = view.lists[0].groups;
  assert.deepEqual(groups.map(g=>g.label),["Tratti passivi","Azioni","Azioni bonus"]);
  const sword = groups[1].rows[0].display;
  assert.equal(sword.name,"Sword of Night");
  assert.equal(sword.sub,"Arma · Azione");
  assert.equal(view.slots[0].label,"1° livello");
  assert.ok(sameSlots(view.slots,ctx.spellbook));
  assert.equal(ctx.spellbook.spell1.label,"1st Level");
  actor.flags = {[ID]:{[CATEGORY_FLAG]:[{id:"own",name:"My Actions",items:["sword"]}]}};
  assert.equal(build().lists[0].groups[0].label,"My Actions");
});

test("Overview shows prepared load and lift in world units and jumping distances in feet", () => {
  const {actor,parts,build,options} = fixture();
  actor.system.abilities.str = {value:17,mod:3};
  actor.system.attributes.encumbrance = {max:510,value:62.5};
  const view = build();
  assert.deepEqual(view.physical.load,{unit:"lb",max:"510",current:"62,5",lift:new Intl.NumberFormat("it-IT").format(1020),over:false});
  assert.deepEqual(view.physical.jumps.map(j=>[j.label,j.running,j.standing]),[["Salto in lungo",17,8],["Salto in alto",6,3]]);
  actor.type = "npc";
  actor.system.traits = {size:"lg"};
  Object.assign(parts.sidebar,parts.details);
  options.metricWeight = true;
  actor.system.attributes.encumbrance = {max:127.5,value:130};
  actor.system.attributes.movement.units = "ft";
  actor.system.abilities.str = {value:14,mod:2};
  const next = build();
  assert.deepEqual(next.physical.load,{unit:"kg",max:"127,5",current:"130",lift:"255",over:true});
  assert.deepEqual(next.physical.jumps.map(j=>[j.running,j.standing]),[[14,7],[5,2]]);
  assert.equal(next.profile.some(row=>row.label==="Trasporto"),false);
  assert.ok(!read("templates/pane.hbs").includes("kcs-passives"));
});

test("zero loads, low Strength, missing data and active Khuzoe jump effects", () => {
  const {actor,build} = fixture();
  assert.equal(build().physical.load,null);
  assert.deepEqual(build().physical.jumps,[]);
  actor.system.attributes.encumbrance = {thresholds:{maximum:0},value:0};
  actor.system.abilities.str = {value:2,mod:-4};
  assert.equal(build().physical.load.current,"0");
  assert.equal(build().physical.jumps[1].running,0);
  const effect = (identifier,extra={},edition=2014) => ({
    flags:{"khuzoe-automations":{expandedSpell:{identifier,edition}}},...extra
  });
  actor.system.abilities.str = {value:16,mod:3};
  actor.effects = [effect("jump"), effect("jump"), effect("step-of-the-wind",{disabled:true}),
    effect("step-of-the-wind",{isSuppressed:true}), effect("step-of-the-wind",{duration:{expired:true}})];
  assert.deepEqual(build().physical.jumps.map(j=>j.running),[48,18]);
  actor.effects = [effect("jump",{},2024),effect("step-of-the-wind")];
  assert.deepEqual(build().physical.jumps.map(j=>j.running),[32,12]);
  assert.equal(actor.system.abilities.str.value,16);
});

test("derived stats, expertise and effective max HP come from the system", () => {
  const {actor,build,options} = fixture();
  const view = build();
  assert.deepEqual(view.hp,{value:16,max:32,temp:5,pct:50});
  assert.equal(view.scores[0].save, "+8");
  assert.equal("icon" in view.scores[0], false);
  assert.equal(view.skills[0].prof, "expert");
  assert.equal(view.skills[0].mod, "+12");
  assert.equal(view.rests.length, 1);
  actor.system.attributes.hp.value = 0;
  assert.ok(build().dying);
  actor.system.attributes.hp.effectiveMax = 0;
  options.editable = false;
  const empty = build();
  assert.equal(empty.hp.pct, 0);
  assert.equal(empty.dying, false);
  assert.equal(empty.rests.length, 0);
});

test("the general page handles multiclass levels, species, background and absent data", () => {
  const {actor,parts,build} = fixture();
  assert.deepEqual(build().profile, []);
  actor.classes = {a:{name:"Mago",system:{levels:3}}, b:{name:"Guerriero",system:{levels:7}}};
  parts.details.species = {name:"Nano"};
  parts.details.background = {name:"Artigiano"};
  assert.deepEqual(build().profile.map(p => [p.label,p.value]), [
    ["Classi","Guerriero 7 / Mago 3"],["Razza","Nano"],["Background","Artigiano"]
  ]);
  delete actor.classes.a;
  assert.equal(build().profile[0].label,"Classe");
  assert.equal(build().profile[0].value,"Guerriero");
});

test("item types form separate localized groups and repeated opens reuse prepared rows", () => {
  const {actor,ctx,options,build} = fixture();
  const categories = ctx.itemCategories;
  categories.classes = [{id:"mage",name:"Mago",type:"class",system:{levels:10}}];
  categories.species = [{id:"elf",name:"Elfo",type:"race",system:{}}];
  categories.features[0].system.type = {value:"class"};
  categories.features[1].system.type = {value:"feat"};
  categories.containers = [actor.items.get("bag")];
  categories.inventory.push({id:"art",name:"Dipinto",type:"artwork",system:{}});
  options.typeLabels.artwork = "Arte";
  let reads = 0, checks = 0;
  const activity = actor.items.get("sword").system.activities.get("a");
  Object.defineProperty(activity,"canUse",{get() { checks++; return true; }});
  Object.defineProperty(activity,"labels",{get() { reads++; return {damages:[{formula:"2d6"}]}; }});
  const lists = build().lists;
  const get = id => lists.find(list => list.id === id);
  const inventory = get("inventory");
  assert.equal(inventory.count,6);
  assert.deepEqual(inventory.groups.map(g=>g.label),["Armi","Equipaggiamento","Consumabili","Contenitori","Arte"]);
  assert.deepEqual(get("features").groups.map(g=>g.category),["classes","origin","class","feat"]);
  assert.equal(reads,0);
  assert.equal(checks,0);
  const sword = inventory.groups[0].rows[0].display;
  assert.equal(sword.rolls[0].damages[0].formula,"2d6");
  assert.equal(get("actions").groups[0].rows.find(r=>r.id==="sword").display.rolls,sword.rolls);
  assert.equal(reads,1);
  assert.equal(checks,1);
});

test("speed uses 5e feet for display without changing stored movement or special labels", () => {
  const {actor,parts,build,options} = fixture();
  const movement = actor.system.attributes.movement;
  assert.equal(build().speed,"30 ft");
  assert.equal(movement.units,"m");
  assert.equal(parts.sidebar.speed.value,9);
  options.editing = true;
  movement.units = "ft";
  parts.sidebar.speed.value = 35;
  assert.equal(build().speed,"35 ft");
  options.config = {...config,movementUnits:{...config.movementUnits,sq:{conversion:5}}};
  movement.units = "sq";
  parts.sidebar.speed.value = 6;
  assert.equal(build().speed,"30 ft");
  movement.units = "other";
  assert.equal(build().speed,"6 other");
  movement.units = "m";
  parts.sidebar.speed.value = 0;
  assert.equal(build().speed,"0 ft");
  assert.ok(build().pages.some(p=>p.key==="features"));
});

test("NPCs use challenge, all skills, native activation groups, death and legendary resources", () => {
  const {actor,ctx,parts,options,build} = fixture();
  actor.type = "npc";
  delete actor.system.favorites;
  actor.system.details = {cr:0.5,type:{value:"dragon"},alignment:"Neutrale"};
  actor.system.traits = {size:"huge"};
  actor.system.resources = {
    legact:{max:4,spent:1,value:3},legres:{max:2,spent:1},lair:{value:true,inside:true,initiative:20}
  };
  actor.system.attributes.hp.value = 0;
  parts.header.portrait = {src:"dragon.webp"};
  parts.sidebar = {skills:[],kcsSkills:parts.details.skills,tools:[],
    speed:[{label:"Volo",value:18},{label:"Nuoto",value:7.5},{label:"Teletrasporto"}]};
  delete parts.details;
  options.config = {...config,actorSizes:{huge:{label:"Enorme"}},creatureTypes:{dragon:{label:"Drago"}},
    activityActivationTypes:{...config.activityActivationTypes,legendary:{header:"Azioni leggendarie"}}};
  options.defaultGenie = true;
  ctx.modernRules = true;
  ctx.itemCategories.features.push(actor.items.get("sword"));
  ctx.itemContext.sword = {group:"legendary"};
  const view = build();
  assert.ok(view.npc);
  assert.equal(view.cr,"½");
  assert.equal(view.creature,"Drago");
  assert.equal(view.speed,"60 ft");
  assert.equal(view.profile.find(p=>p.label==="Velocità").value,"Volo 60 ft · Nuoto 25 ft · Teletrasporto");
  assert.equal(view.skills.length,1);
  assert.equal(view.portrait.src,"dragon.webp");
  assert.equal(view.dying,false);
  assert.equal(view.defenses.sigils.find(s=>s.key==="genie").badges[0].key,"dv");
  assert.deepEqual(view.legendary[0].pips.map(p=>[p.n,p.filled]),[[3,true],[2,true],[1,true],[0,false]]);
  assert.equal(view.legendary[1].value,1);
  assert.ok(view.lair.inside);
  assert.ok(!view.pages.some(p=>p.key==="features") && !view.lists.some(l=>l.id==="features"));
  const actions = view.lists.find(l=>l.id==="actions");
  assert.ok(actions.hasLegendary && actions.add && actions.actions);
  assert.deepEqual(actions.groups.map(g=>g.label),["Tratti passivi","Azioni","Azioni leggendarie"]);
  assert.equal(actions.groups.flatMap(g=>g.rows).filter(r=>r.id==="sword").length,1);
  assert.equal(actions.groups.at(-1).rows[0].id,"sword");
  assert.deepEqual(actions.groups[0].rows.map(r=>r.id),["trait","auto"]);
  assert.ok(view.lists.every(l=>l.filters.every(f=>f.key!=="favorite")));
  parts.header.showDeathSaves = true;
  options.editing = true;
  actor._source = {system:{details:{cr:0.25},resources:{legact:{max:3}}}};
  parts.spells.spellcasting = [{noSpellcaster:true}];
  const edit = build();
  assert.ok(edit.dying && edit.editor.spellFields);
  assert.equal(edit.editor.cr,"1/4");
  assert.equal(edit.editor.resources.legact.max,3);
  ctx.modernRules = false;
  assert.equal(build().lairInitiative,20);
});

test("NPC rewards follow the prepared CR and lair XP in play and edit, separate from character progress", () => {
  const {actor,parts,options,build} = fixture();
  parts.header.showExperience = true;
  actor.system.details.xp = {value:64000,max:85000};
  assert.deepEqual(build().xp, {value:64000,max:85000});
  assert.equal(build().xpAward, undefined);
  actor.type = "npc";
  Object.assign(parts.sidebar,parts.details);
  actor.system.details = {cr:20,xp:{value:25000}};
  actor.system.resources = {lair:{value:true,inside:false}};
  actor.getCRExp = () => assert.fail("Prepared rewards must not be recalculated");
  assert.equal(build().xpAward,"25.000");
  assert.equal(build().xp,null);
  options.editing = true;
  actor.system.resources.lair.inside = true;
  actor.system.details.xp.value = 33000;
  assert.equal(build().xpAward,"33.000");
  actor.system.details.cr = null;
  assert.equal(build().xpAward,null);
});

test("NPCs without prepared XP use the actor's CR calculation, including zero and fractional ratings", () => {
  const {actor,parts,build} = fixture();
  actor.type = "npc";
  Object.assign(parts.sidebar,parts.details);
  actor.getCRExp = cr => ({0:10,0.125:25,0.25:50,0.5:100,4:1100})[cr];
  for (const [cr,expected] of [[0,"10"],[0.125,"25"],[0.25,"50"],[0.5,"100"],[4,"1.100"],[null,null]]) {
    actor.system.details = {cr};
    assert.equal(build().xpAward,expected);
  }
  actor.system.details.cr = 3;
  actor.system.resources = {lair:{value:true,inside:true}};
  assert.equal(build().xpAward,"1.100");
});

test("NPC actions merge traits and weapons, retain owner assignments and restore native groups", () => {
  const {actor,ctx,parts,options,build} = fixture();
  actor.type = "npc";
  Object.assign(parts.sidebar,parts.details);
  actor.system.traits = {};
  const sword = actor.items.get("sword");
  sword.system.activities.get("a").activation.type = "legendary";
  ctx.itemCategories.features.push(sword,actor.items.get("s1"));
  ctx.itemContext.shield = {group:"lair"};
  const actions = () => build().lists.find(l=>l.id==="actions");
  const groups = () => actions().groups.map(g=>[g.category,g.rows.map(r=>r.id)]);
  assert.deepEqual(groups(),[["passive",["trait","auto"]],["legendary",["sword"]],["lair",["shield"]]]);
  assert.equal(actions().count,4);
  const saved = [{id:"custom",name:"Tempesta",items:["sword","trait"]}];
  actor.flags = {[ID]:{[CATEGORY_FLAG]:saved}};
  options.editing = true;
  assert.deepEqual(groups(),[["custom",["trait","sword"]],["passive",["auto"]],["lair",["shield"]]]);
  assert.ok(actions().hasLegendary);
  const legendary = actions().groups[0].rows[1];
  assert.ok(makeMatcher("sword","legendary")(legendary.search,legendary.tags));
  assert.deepEqual(saved[0].items,["sword","trait"]);
  saved[0].items = [];
  assert.ok(actions().groups.some(g=>g.legendary));
  sword.system.activities.get("a").activation.type = "reaction";
  assert.ok(!actions().hasLegendary);
});

test("legendary shortcuts are separate rows with only the configured attack and cost", () => {
  const {actor,ctx,parts,options,build} = fixture();
  actor.type = "npc";
  Object.assign(parts.sidebar,parts.details);
  actor.system.traits = {};
  const sword = actor.items.get("sword");
  ctx.itemCategories.features.push(sword);
  ctx.itemContext.sword = {group:"action",toHit:8,save:{dc:{value:20}}};
  const attack = {id:"b",type:"attack",activation:{type:"action"},canUse:true,
    labels:{modifier:"+13",damages:[{formula:"4d6 + 7",damageType:"slashing"}]}};
  sword.system.activities.set("b",attack);
  actor.flags = {[ID]:{[CATEGORY_FLAG]:[{id:"own",name:"Falci",items:["sword"]}]}};
  let lookups = 0;
  options.legendaryUses = {
    get(item) { if (item === sword) { lookups++; return {activity:attack,cost:2}; } },
    canConfigure:item=>item===sword
  };
  options.editing = true;
  const view = build(), actions = view.lists.find(l=>l.id==="actions");
  assert.equal(lookups,0);
  assert.ok(actions.hasLegendary);
  const original = actions.groups.find(g=>g.category==="own").rows[0];
  const [copy] = actions.groups.find(g=>g.legendary).rows;
  assert.equal(lookups,1);
  assert.equal(original.id,copy.id);
  assert.notEqual(original,copy);
  assert.equal(original.display.cost,null);
  assert.equal(original.display.modifier,"+8");
  assert.equal(copy.display.modifier,"+13");
  assert.equal(copy.display.rolls.length,1);
  assert.equal(copy.display.rolls[0].damages[0].formula,"4d6+7");
  assert.equal(copy.display.cost.pips.length,2);
  assert.ok(copy.display.use && copy.display.shortcut && copy.display.configureLegendary);
  assert.ok(!copy.display.equippable && !copy.display.canFavorite);
  assert.ok(makeMatcher("sword","legendary")(copy.search,copy.tags));
  assert.ok(!makeMatcher("sword","action")(copy.search,copy.tags));
  assert.ok(!makeMatcher("sword","legendary")(original.search,original.tags));
  const inventory = view.lists.find(l=>l.id==="inventory").groups.flatMap(g=>g.rows);
  assert.deepEqual(inventory.filter(r=>r.id==="sword"),[original]);
  assert.equal(attack.activation.type,"action");
  assert.equal(lookups,1);
});

test("legendary costs use the native activation, keep the native row first and bound large costs", () => {
  const {actor,ctx,parts,options,build} = fixture();
  actor.type = "npc";
  Object.assign(parts.sidebar,parts.details);
  actor.system.traits = {};
  const sword = actor.items.get("sword"), shield = actor.items.get("shield");
  const activation = shield.system.activities.get("a").activation;
  activation.type = "legendary";
  ctx.itemContext.shield = {group:"legendary"};
  const legendary = view => view.lists[0].groups.find(g=>g.legendary).rows;
  assert.equal(legendary(build())[0].display.cost.pips.length,1);
  activation.value = 3;
  sword.name = "A";
  options.legendaryUses = {get:item=>item===sword ? {activity:sword.system.activities.get("a"),cost:10000} : null};
  const view = build();
  const [native,shortcut] = legendary(view).sort(view.sort);
  assert.equal(native.id,"shield");
  assert.equal(native.display.cost.pips.length,3);
  assert.deepEqual(shortcut.display.cost,{value:10000,pips:[1],compact:true});
});

test("NPC shortcuts respect visibility and disappear when unavailable, leaving the ordinary action", () => {
  const {actor,ctx,parts,options,build} = fixture();
  actor.type = "npc";
  Object.assign(parts.sidebar,parts.details);
  actor.system.traits = {};
  const sword = actor.items.get("sword");
  ctx.itemCategories.features.push(actor.items.get("secret"),actor.items.get("s1"),actor.items.get("empty"));
  const activity = sword.system.activities.get("a");
  options.legendaryUses = {get:item=>({activity:item.system.activities.get("a"),cost:2})};
  const copies = () => build().lists[0].groups.flatMap(g=>g.rows).filter(r=>r.shortcut).map(r=>r.id);
  assert.deepEqual(copies(),["sword","shield"]);
  activity.canUse = false;
  assert.deepEqual(copies(),["shield"]);
  actor.isOwner = false;
  assert.deepEqual(copies(),[]);
  actor.isOwner = true;
  actor.pack = "monsters";
  assert.deepEqual(copies(),[]);
  actor.pack = null;
  actor.type = "character";
  assert.deepEqual(copies(),[]);
  actor.type = "npc";
  activity.canUse = true;
  delete options.legendaryUses;
  assert.deepEqual(copies(),[]);
  assert.ok(build().lists[0].groups.some(g=>g.rows.some(r=>r.id==="sword")));
});

test("integrated editing uses unmodified source values and never exposes controls to observers", () => {
  const {actor,options,build} = fixture();
  actor._source = {name:"Base",system:{
    abilities:{int:{value:13,proficient:0}},skills:{arc:{value:0.5}},
    attributes:{hp:{value:11}},currency:{gp:0}
  }};
  options.editing = true;
  const view = build();
  assert.ok(view.editing);
  assert.equal(view.editor.name,"Base");
  assert.equal(view.scores[0].base,13);
  assert.equal(view.scores[0].score,18);
  assert.equal(view.scores[0].trained,0);
  assert.equal(view.skills[0].training.find(t=>t.selected).n,0.5);
  assert.equal(view.editor.hp.value,11);
  assert.equal(view.editor.currency[0].value,0);
  const rows = v => v.lists.find(l=>l.id==="inventory").groups.flatMap(g=>g.rows).map(entry=>entry.display);
  assert.ok(rows(view).find(r=>r.id==="empty").quantityField);
  assert.equal(rows(view).find(r=>r.id==="secret").editing,false);
  for (const [obj,key,value] of [[actor,"isOwner",false],[actor,"limited",true],[options,"editable",false]]) {
    const prev = obj[key];
    obj[key] = value;
    const denied = build();
    assert.ok(!denied.editing && !denied.editor && !denied.canOrganize);
    assert.ok(rows(denied).every(r=>!r.editing && !r.quantityField));
    obj[key] = prev;
  }
});

test("large inventories search unloaded rows, reuse controls, and release observers", t => {
  const prior = globalThis.ResizeObserver;
  let disconnected = false;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() { disconnected = true; }
  };
  t.after(() => {
    if (prior) globalThis.ResizeObserver = prior;
    else delete globalThis.ResizeObserver;
  });
  const node = () => ({
    style:{}, setAttribute() {}, remove() {}, append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...children) { this.children = children; }
  });
  const group = Object.assign(node(), { ownerDocument:{createElement:node} });
  const root = new EventTarget(), pane = new EventTarget();
  pane.ownerDocument = group.ownerDocument;
  pane.querySelectorAll = () => [{querySelector:()=>group}];
  const rows = Array.from({length:500}, (_, i) => ({search:"item" + i, tags:i % 2 ? "weapon" : "equipment"}));
  const rendered = [];
  const list = new ItemList(root, pane, [{rows}], batch => batch.map(row => {
    rendered.push(row.search);
    return node();
  }));
  assert.equal(list.filter({query:"",filter:""}, true),500);
  assert.ok(rendered.length > 0 && rendered.length < 20);
  assert.equal(list.filter({query:"ITEM499",filter:"weapon"}),1);
  assert.equal(rendered.at(-1),"item499");
  const created = rendered.length;
  assert.equal(list.filter({query:"item499",filter:"equipment"}),0);
  assert.equal(list.filter({query:"",filter:""}),500);
  assert.equal(rendered.length,created);
  list.destroy();
  assert.ok(disconnected);
});

test("list warmup is bounded, yields to visible rows, and stops on filters, tab switches and close", t => {
  const prior = globalThis.ResizeObserver;
  const observers = [], idle = new Map(), rendered = [];
  let measure, serial = 0;
  globalThis.ResizeObserver = class {
    constructor(callback) { measure = callback; }
    observe() {}
    disconnect() { measure = null; }
  };
  t.after(() => {
    if (prior) globalThis.ResizeObserver = prior;
    else delete globalThis.ResizeObserver;
  });
  const win = {
    getComputedStyle: pane => pane.style,
    IntersectionObserver: class {
      targets = new Set();
      constructor(callback, {root,rootMargin}) {
        Object.assign(this,{callback,root,margin:parseInt(rootMargin)});
        observers.push(this);
      }
      observe(node) { this.targets.add(node); }
      unobserve(node) { this.targets.delete(node); }
      disconnect() { this.targets.clear(); }
      takeRecords() { return []; }
      notify(...nodes) { this.callback(nodes.map(target=>({target,isIntersecting:true})),this); }
    },
    requestIdleCallback(callback) { idle.set(++serial, callback); return serial; },
    cancelIdleCallback(id) { idle.delete(id); }
  };
  function runIdle(budget) {
    const [id, callback] = idle.entries().next().value;
    idle.delete(id);
    callback({timeRemaining:()=>budget});
  }
  const node = () => ({
    style:{}, children:[], setAttribute(key, value) { this[key] = value; }, remove() {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...children) { this.children = children; }
  });
  const root = {clientHeight:480}, entries = node(), pane = {
    isConnected:true, style:{overflowY:"auto"}, clientHeight:410,
    ownerDocument:{ defaultView:win, createElement:node },
    querySelectorAll:()=>[{querySelector:()=>entries}]
  };
  const rows = Array.from({length:500},(_,i)=>({search:"row"+i,tags:"weapon"}));
  const list = new ItemList(root, pane, [{rows}], batch => batch.map(row => {
    rendered.push(row.search);
    return node();
  }));
  list.filter({query:""},true);
  measure();
  const [urgent,ahead] = observers.sort((a,b)=>a.margin-b.margin);
  assert.equal(urgent.root,pane);
  assert.equal(ahead.root,pane);
  const first = rendered.length;
  assert.ok(first>0 && first<18);
  const [next,later,last] = [...ahead.targets];
  ahead.notify(next,later,last);
  assert.equal(idle.size,1);
  runIdle(0);
  assert.equal(rendered.length,first);
  runIdle(10);
  assert.ok(next.children.length && !later.children.length);
  urgent.notify(last);
  assert.ok(last.children.length);
  assert.ok(!urgent.targets.has(last) && !ahead.targets.has(last));
  assert.equal(idle.size,1);
  pane.hidden = true;
  measure();
  assert.equal(idle.size,0);
  assert.ok(!later.children.length && !urgent.targets.size && !ahead.targets.size);
  pane.hidden = false;
  pane.style.overflowY = "visible";
  measure();
  assert.equal(observers.at(-1).root,root);
  observers.at(-1).notify(later);
  assert.equal(idle.size,1);
  assert.equal(list.filter({query:"row499"}),1);
  assert.equal(idle.size,0);
  assert.equal(rendered.at(-1),"row499");
  assert.equal(list.filter({query:""}),500);
  observers.at(-1).notify([...observers.at(-1).targets][0]);
  assert.equal(idle.size,1);
  list.destroy();
  assert.equal(measure,null);
  assert.equal(idle.size,0);
  assert.ok(observers.every(o=>!o.targets.size));
});

test("the play view keeps favorites and skips passive, hidden and unavailable actions", () => {
  const {build} = fixture();
  const view = build();
  const rows = id => view.lists.find(l=>l.id===id).groups.flatMap(g=>g.rows).map(entry=>entry.display);
  assert.equal("quick" in view, false);
  assert.deepEqual(rows("spells").filter(r => r.favorite).map(r=>r.id), ["s1"]);
  assert.ok(rows("actions").some(r=>r.id==="shield"));
  assert.equal(rows("features").filter(r=>r.use).length, 0);
  assert.deepEqual(rows("spells").map(r=>[r.use,r.always]), [[false,false],[true,false],[true,true]]);
  assert.equal(view.slots[0].key, "spell1");
  for (const list of view.lists) for (const f of list.filters) assert.ok(f.label);
  const hidden = rows("inventory").find(r=>r.id==="secret");
  assert.equal(hidden.name, "Oggetto misterioso");
  assert.equal(hidden.img, "icons/svg/mystery-man.svg");
  assert.ok(!hidden.search.includes("secret"));
  assert.equal(hidden.tags, "");
  assert.equal(hidden.use, false);
});

test("search combines words, normalization and a filter, independently per window", () => {
  const hay = normalize("Fulmine • Capacità speciale");
  assert.ok(makeMatcher(" capacità FUL ", "favorite")(hay, "action favorite"));
  assert.ok(makeMatcher("ful capacita", "")(hay, "action"));
  assert.ok(!makeMatcher("ful", "action")(hay, "reaction"));
  const a = new SheetView(), b = new SheetView();
  a.state("actions").query = "ful";
  assert.equal(a.state("inventory").query, "");
  assert.equal(b.state("actions").query, "");
});

test("the Actions list excludes all spells, including prepared favorites and cantrips", () => {
  const {actor,build} = fixture();
  actor.items.get("s0").system.level = 0;
  const model = build();
  const list = id => model.lists.find(l => l.id === id);
  const rows = id => list(id).groups.flatMap(g=>g.rows).map(entry=>entry.display);
  assert.ok(rows("actions").every(r => r.type !== "spell"));
  assert.deepEqual(rows("actions").map(r => r.id).sort(), ["shield", "sword"]);
  assert.equal(list("actions").count, 2);
  assert.deepEqual(rows("spells").map(r => r.id), ["s0", "s1", "s2"]);
  assert.ok(rows("spells").find(r => r.id === "s1").favorite);
  assert.equal(rows("spells").find(r => r.id === "s2").prepTitle,text("Always"));
});

test("category order belongs to one actor and never changes other lists or makes spells usable as actions", () => {
  const {actor,build} = fixture();
  const actions = model => model.lists.find(l => l.id === "actions");
  const before = build();
  assert.equal(before.canOrganize, true);
  assert.equal(actions(before).groups[0].label, undefined);
  actor.flags = {[ID]:{[CATEGORY_FLAG]:[
    {id:"b",name:"Difesa",items:["shield","secret","s1"]},
    {id:"a",name:"Mischia",items:["sword"]},
    {id:"c",name:"Cure",items:["empty"]}
  ]}};
  const groups = model => actions(model).groups.map(g=>[g.label,g.rows.map(r=>r.id)]);
  const after = build();
  assert.deepEqual(groups(after), [["Difesa",["shield"]],["Mischia",["sword"]]]);
  assert.deepEqual(after.defenses,before.defenses);
  assert.deepEqual(after.lists.slice(1),before.lists.slice(1));
  assert.deepEqual(groups(fixture().build()),[[undefined,["sword","shield"]]]);
  actor.items.get("empty").system.quantity = 1;
  actor.items.get("sword").name = "Katana";
  actor.flags[ID][CATEGORY_FLAG][0].items = [];
  assert.deepEqual(groups(build()), [["Mischia",["sword"]],["Cure",["empty"]],["Senza categoria",["shield"]]]);
  const row = actions(build()).groups[0].rows[0].display;
  assert.ok(makeMatcher("mischia katana","action")(row.search,row.tags,"mischia"));
  assert.ok(!makeMatcher("mischia","bonus")(row.search,row.tags,"mischia"));
  assert.ok(!row.search.includes("mischia"));
  actor.isOwner = false;
  assert.equal(build().canOrganize, false);
  assert.equal(actions(build()).count, 3);
});

test("category drafts move actions exactly once, preserve inactive items and write a single actor flag", async () => {
  const {actor,build} = fixture();
  const original = [
    {id:"a",name:"Poteri",items:["sword","empty","gone","s1"]},
    {id:"b",name:"Difesa",items:["shield"]}
  ];
  actor.flags = {[ID]:{[CATEGORY_FLAG]:original}};
  const writes = [];
  actor.setFlag = async (id,key,data) => { writes.push([id,key,data]); actor.flags[id][key] = data; };
  const sheet = {actor,isEditable:true};
  const draft = new CategoryDraft(actor);
  await draft.save(sheet);
  assert.equal(writes.length,0);
  const [a,b] = draft.groups;
  const none = text("Category.None");
  assert.equal(draft.validate("   ",null,none),"Category.Missing");
  assert.equal(draft.validate(" difESA ",null,none),"Category.Duplicate");
  assert.equal(draft.validate(none,null,none),"Category.Duplicate");
  assert.equal(draft.validate("Difesa",b,none),undefined);
  draft.toggle(b,"sword");
  draft.toggle(b,"shield");
  b.name = "Scudi";
  draft.groups.reverse();
  assert.equal(original[1].name,"Difesa");
  assert.equal(original[0].items[0],"sword");
  await draft.save(sheet);
  assert.deepEqual(writes,[[ID,CATEGORY_FLAG,[
    {id:"b",name:"Scudi",items:["sword"]},{id:"a",name:"Poteri",items:["empty"]}
  ]]]);
  const other = new CategoryDraft(actor);
  other.groups.splice(0,1);
  await other.save(sheet);
  assert.equal(actor.items.size,10);
  const group = build().lists.find(l=>l.id==="actions").groups[0];
  assert.equal(group.label,none);
  assert.deepEqual(group.rows.map(row=>row.id),["sword","shield"]);
  assert.equal(a.name,"Poteri");
});

test("category writes recheck permissions and refuse to overwrite a newer draft", async () => {
  const {actor,options,build} = fixture();
  actor.setFlag = () => assert.fail("unexpected write");
  const draft = new CategoryDraft(actor);
  draft.groups.push({id:"a",name:"A",items:["sword"]});
  const sheet = {actor,isEditable:true};
  for (const [object,key,value] of [[actor,"isOwner",false],[actor,"limited",true],[sheet,"isEditable",false]]) {
    const old = object[key];
    object[key] = value;
    assert.equal(await draft.save(sheet),"ReadOnly");
    object[key] = old;
  }
  actor.flags = {[ID]:{[CATEGORY_FLAG]:[{id:"b",name:"B",items:[]}]}};
  assert.equal(await draft.save(sheet),"Category.Conflict");
  options.editable = false;
  assert.equal(build().canOrganize,false);
});

test("invalid category data cannot duplicate rows or hide the default list", () => {
  const {actor,build} = fixture();
  actor.flags = {[ID]:{[CATEGORY_FLAG]:[null, {}, {id:"a",name:"   "}, {id:"a",name:" Ok ",items:["sword","sword",1]},
    {id:"a",name:"Duplicate",items:["shield"]}, {id:"b",name:"B",items:["sword"]}, {id:"c",name:"C",items:{}}]}};
  assert.deepEqual(readCategories(actor),[
    {id:"a",name:"Ok",items:["sword"]},{id:"b",name:"B",items:[]},{id:"c",name:"C",items:[]}
  ]);
  actor.flags[ID][CATEGORY_FLAG] = "invalid";
  assert.deepEqual(readCategories(actor),[]);
  assert.equal(build().lists.find(l=>l.id==="actions").count,2);
});

test("the play view handles a container shared by two native categories and a deferred biography", () => {
  const {ctx,parts,build} = fixture();
  ctx.itemCategories.containers = [ctx.itemCategories.inventory.find(i => i.type === "container")];
  delete parts.biography;
  const model = build();
  const inventory = model.lists.find(l => l.id === "inventory");
  assert.equal(inventory.count,5);
  assert.equal(inventory.groups.flatMap(g=>g.rows).map(entry=>entry.display).filter(r => r.id === "bag").length,1);
  assert.equal(model.story,undefined);
  assert.equal(model.facts,undefined);
});

test("automatic DC 9999 is hidden without altering saves, spells or attack modifiers", () => {
  const {ctx,parts,build} = fixture();
  ctx.itemContext.sword = {save:{dc:{value:9999}}};
  ctx.itemContext.shield = {save:{dc:{value:16}}};
  ctx.itemContext.s1.save = {dc:{value:"9999"}};
  ctx.itemContext.s2.save = {dc:{value:9999}};
  ctx.itemContext.s2.toHit = 0;
  parts.spells.spellcasting = [{save:9999}, {save:17}];
  const model = build();
  const rows = model.lists.flatMap(l => l.groups.flatMap(g=>g.rows).map(entry=>entry.display));
  assert.ok(rows.filter(r => ["sword","s1"].includes(r.id)).every(r => !r.modifier && !r.rolls?.length));
  assert.equal(rows.find(r => r.id === "shield").rolls[0].save.text, "CD 16");
  assert.equal(rows.find(r => r.id === "s2").modifier, "+0");
  assert.deepEqual(model.spellcasting.map(s => s.save), [null, 17]);
  assert.equal(model.spellDC.value,17);
  assert.equal(ctx.itemContext.sword.save.dc.value, 9999);
  assert.equal(parts.spells.spellcasting[0].save, 9999);
});

test("the header uses the selected class DC and lists all valid spellbook DCs in system order", () => {
  const {parts,options,build} = fixture();
  const classes = parts.spells.spellcasting = [
    {label:"Bardo",save:15}, {label:"Artefice",save:17,primary:true}, {label:"Automatico",save:"9999"}
  ];
  assert.deepEqual(build().spellDC,{value:17,hint:"Bardo · CD 15\nArtefice · CD 17"});
  options.editing = true;
  classes[1].primary = false;
  assert.equal(build().spellDC.value,15);
  classes[0].save = 19;
  assert.equal(build().spellDC.value,19);
  assert.deepEqual(classes.map(c=>c.label),["Bardo","Artefice","Automatico"]);
});

test("NPCs use their spellbook DC without requiring an embedded class", () => {
  const {actor,parts,build} = fixture();
  actor.type = "npc";
  Object.assign(parts.sidebar,parts.details);
  actor.system.traits = {};
  actor.system.attributes.spell = {dc:12};
  const caster = {noSpellcaster:true,ability:{ability:"cha"},save:18};
  parts.spells.spellcasting = [caster];
  assert.equal(build().spellDC.value,18);
  caster.save = 9999;
  assert.equal(build().spellDC,null);
  parts.spells.spellcasting = [{noSpellcaster:true,save:0}];
  assert.equal(build().spellDC,null);
});

test("the derived proficiency DC is hidden unless a casting ability is set", () => {
  const {actor,parts,build} = fixture();
  const {attributes} = actor.system;
  attributes.spell = {dc:12};
  assert.equal(build().spellDC,null);
  attributes.spellcasting = "int";
  attributes.spell.dc = 16;
  assert.equal(build().spellDC.value,16);
  parts.spells.spellcasting = [{primary:true,save:9999}];
  assert.equal(build().spellDC,null);
  parts.spells.spellcasting = [];
  attributes.spell.dc = 9999;
  assert.equal(build().spellDC,null);
});

test("defenses use the prepared trait sets, including condition immunities, bypasses and the local sprite", () => {
  const {actor,options,parts,build} = fixture();
  const keys = "acid bludgeoning cold fire force lightning necrotic piercing poison psychic radiant slashing thunder genie".split(" ");
  const types = Object.fromEntries(keys.map(k=>[k,{label:k}]));
  types.bludgeoning.isPhysical = true;
  options.config = {...config,damageTypes:types,conditionTypes:{poisoned:{name:"Avvelenato"}},itemProperties:{mgc:{label:"Magici"}}};
  actor.system.traits = {
    dr:{value:new Set(["fire","bludgeoning"]),bypasses:new Set(["mgc"]),custom:"Tempesta; Fulmine blu"},
    dv:{value:new Set(["cold"])},di:{value:new Set(["poison"])},ci:{value:new Set(["poisoned"])}
  };
  parts.details.traits = {di:[{label:"Veleno"},{label:"Avvelenato"}],dm:[{label:"Tuono −3",icons:[]}]};
  const {rows,sigils} = build().defenses;
  assert.equal(sigils.length,14);
  const sprite = read("icons/damage.svg");
  for (const {symbol} of sigils) assert.ok(sprite.includes('<symbol id="' + symbol + '"'),symbol);
  assert.deepEqual(rows.map(r=>r.value),["Fuoco · Contundente · Tempesta · Fulmine blu","Veleno","Freddo","Avvelenato","Tuono −3"]);
  assert.match(rows[0].note,/Magici/);
  assert.equal(sigils.find(s=>s.key==="fire").badges[0].key,"dr");
  assert.equal(sigils.find(s=>s.key==="poison").badges[0].key,"di");
  assert.equal(sigils.find(s=>s.key==="cold").badges[0].key,"dv");
  types.soulFire = {label:"Fuoco spirituale",icon:"icons/fire.svg"};
  actor.system.traits.dr.value.add("soulFire");
  const extra = build().defenses.sigils.find(s=>s.key==="soulFire");
  assert.equal(extra.label,"Fuoco spirituale");
  assert.equal(extra.image,"icons/fire.svg");
  assert.equal(extra.badges[0].key,"dr");
});

test("implicit Genie vulnerability respects the optional extension, explicit traits and ALL without mutating actor data", () => {
  const {actor,options,build} = fixture();
  options.config = {...config,damageTypes:{genie:{label:"Geniale"},fire:{label:"Fuoco"}}};
  const traits = actor.system.traits = {dr:{value:new Set()},di:{value:new Set()},dv:{value:new Set()}};
  const genie = () => build().defenses.sigils.find(s=>s.key==="genie");
  assert.deepEqual(genie().badges,[]);
  options.defaultGenie = true;
  assert.equal(genie().badges[0].key,"dv");
  assert.equal(genie().badges[0].value,"Geniali");
  assert.ok(genie().hint.includes(text("Defense.DefaultGenie")));
  assert.equal(traits.dv.value.size,0);
  for (const key of ["dr","di","dv"]) {
    for (const type of ["genie","ALL"]) {
      traits[key].value.add(type);
      assert.deepEqual(genie().badges.map(b=>b.key),[key]);
      assert.ok(!genie().hint.includes(text("Defense.DefaultGenie")));
      traits[key].value.clear();
    }
  }
  options.defaultGenie = false;
  options.config = config;
  assert.equal(genie(),undefined);
  traits.di.value.add("genie");
  assert.equal(genie().symbol,"genie");
});

test("combat details keep prepared damage, healing, concentration and the required save together per activity", () => {
  const {actor,build,ctx,options} = fixture();
  options.config = {...config,abilities:{...config.abilities,dex:{abbreviation:"Des",label:"Destrezza"}}};
  const spell = actor.items.get("s2");
  spell.system.properties = new Set(["concentration"]);
  const act = spell.system.activities.get("a");
  act.save = {ability:new Set(["dex"]),dc:{value:17}};
  act.labels = {damages:[{formula:"8d6 + 4",damageType:"fire"},{formula:"1d4",damageType:"genie"}]};
  act.damage = {parts:[{formula:"4d6"}]};
  spell.system.activities.set("heal",{activation:{type:"bonus"},labels:{damage:[{formula:"1d8",damageType:"healing"}]}});
  spell.system.activities.set("silent",{activation:{type:"bonus"},isRider:true,labels:{damage:[{formula:"19d20"}]}});
  ctx.itemContext.s2.save = {ability:"DES",dc:{value:17}};
  ctx.itemContext.s2.toHit = 9;
  const row = build().lists.find(l=>l.id==="spells").groups[0].rows[2].display;
  assert.ok(row.always && row.prepLocked && row.concentration && row.use);
  assert.equal(row.modifier,"+9");
  assert.equal(row.rolls.length,2);
  assert.equal(row.rolls[0].save.text,"DES CD 17");
  assert.match(row.rolls[0].save.hint,/Destrezza/);
  assert.deepEqual(row.rolls[0].damages.map(d=>[d.formula,d.icons[0].symbol]),[["8d6+4","fire"],["1d4","genie"]]);
  assert.equal(row.rolls[1].damages[0].icons[0].icon,"heart-pulse");
  assert.equal(act.damage.parts[0].formula,"4d6");
});

test("equipment rows distinguish armor and shield AC, weapon damage, attunement and unidentified items", () => {
  const {actor,build} = fixture();
  const gear = actor.items.get("shield");
  Object.assign(gear.system,{type:{value:"shield"},armor:{value:3},attunement:"required",attuned:true});
  const physical = {damage:{base:{formula:"1d8 + 4",types:new Set(["slashing"])}}};
  Object.assign(actor.items.get("sword").system,physical);
  Object.assign(actor.items.get("secret").system,physical,{attunement:"required",attuned:true});
  const inventory = ()=>build().lists.find(l=>l.id==="inventory").groups.flatMap(g=>g.rows).map(entry=>entry.display);
  const {sword,shield,secret} = Object.fromEntries(inventory().map(row=>[row.id,row]));
  assert.equal(shield.ac,"CA +3");
  assert.ok(shield.attunable && shield.attuned);
  gear.system.isArmor = true;
  gear.system.type.value = "heavy";
  gear.system.armor.value = 18;
  assert.equal(inventory().find(r=>r.id==="shield").ac,"CA 18");
  assert.equal(sword.rolls[0].damages[0].formula,"1d8+4");
  assert.equal(sword.rolls[0].damages[0].icons[0].symbol,"slashing");
  assert.ok(!secret.attunable && !secret.attuned && !secret.rolls && !secret.ac && !secret.concentration);
});

test("only explicit Actor resource updates qualify for a partial render", () => {
  const update = {renderContext:"updateActor",renderData:{
    _id:"pg", _stats:{modifiedTime:1}, system:{attributes:{hp:{temp:0,value:22},inspiration:true}},
    "system.spells.spell2.value":1
  }};
  assert.deepEqual([...resourceUpdate(update)], ["hp", "inspiration", "slots"]);
  assert.ok(resourceUpdate({...update,parts:["header"]}));
  assert.equal(resourceUpdate({...update,parts:["effects","header"]}), null);
  assert.deepEqual([...resourceUpdate({action:"update",data:{"system.attributes.hp.value":0}})], ["hp"]);
  for (const extra of [{mode:1},{tab:"details"},{isFirstRender:true},{force:true},{renderContext:"updateitems"},
    {position:{width:700}},{renderData:{}},{renderData:[update.renderData]},{renderData:{_id:"pg"}}]) {
    assert.equal(resourceUpdate({...update,...extra}), null);
  }
  for (const field of ["ownership","name","flags.dnd5e","system.attributes.hp.max","system.details.cr","system.resources.lair.inside",
    "system.attributes.death.success","system.spells.spell2.override","system.favorites","items","effects"]) {
    assert.equal(resourceUpdate({...update,renderData:{...update.renderData,[field]:1}}),null,field);
  }
});

test("different slot counts, layout changes and zero HP require the full view", () => {
  const {actor,ctx,build} = fixture();
  const model = build();
  const view = new class extends SheetView { get model() { return model; } }();
  ctx.system = actor.system;
  const changes = new Set(["slots"]);
  assert.equal(view.canUpdate(ctx,changes),true);
  assert.equal(sameSlots(model.slots,{}),false);
  const slot = ctx.spellbook.spell1;
  ctx.spellbook.spell1 = {...slot, pips:[...slot.pips,{n:2,filled:true}]};
  assert.equal(view.canUpdate(ctx,changes),false);
  ctx.spellbook.spell1 = {...slot, slot:"pact"};
  assert.equal(view.canUpdate(ctx,changes),false);
  actor.system.attributes.hp.value = 0;
  assert.equal(view.canUpdate(ctx,new Set(["hp"])),false);
  actor.system.attributes.hp.value = 15;
  actor.system.attributes.hp.effectiveMax = 33;
  assert.equal(view.canUpdate(ctx,new Set(["hp"])),false);
});

test("HP uses 5e damage, healing and temp HP with safe positive inputs", () => {
  const calls = [];
  const actor = {isOwner:true,applyDamage:n=>calls.push(n),applyTempHP:n=>calls.push(["temp",n])};
  changeHp(actor,"damage","13");
  changeHp(actor,"heal","5");
  changeHp(actor,"temp","4");
  for (const n of ["",0,-1,1.1,Infinity,"bad"]) changeHp(actor,"damage",n);
  actor.isOwner = false;
  changeHp(actor,"heal","4");
  assert.deepEqual(calls, [13,-5,["temp",4]]);
});

test("item edits respect actor ownership, identification, preparation locks and native favorites", async () => {
  const {actor} = fixture();
  globalThis.game = {user:{isGM:false}};
  globalThis.CONFIG = {DND5E:config};
  const calls = [];
  const sheet = {actor,isEditable:true};
  for (const item of actor.items.values()) {
    item.update = data => calls.push(data);
    item.getRelativeUUID = () => ".Item." + item.id;
  }
  Object.assign(actor.system,{hasFavorite:()=>false,addFavorite:data=>calls.push(data)});
  await itemAction(sheet,"equip","sword");
  await itemAction(sheet,"attune","sword");
  actor.items.get("sword").system.attunement = "required";
  await itemAction(sheet,"attune","sword");
  actor.items.get("secret").system.attunement = "required";
  await itemAction(sheet,"attune","secret");
  await itemAction(sheet,"favorite","sword");
  await itemAction(sheet,"prepare","s1");
  await itemAction(sheet,"prepare","s2");
  await itemAction(sheet,"equip","secret");
  sheet.isEditable=false;
  await itemAction(sheet,"equip","sword");
  await itemAction(sheet,"attune","sword");
  await itemAction(sheet,"prepare","s0");
  assert.deepEqual(calls,[{"system.equipped":false},{"system.attuned":true},{type:"item",id:".Item.sword"},{"system.prepared":0}]);
});

test("quantity and delete require ownership, identification and edit mode", async () => {
  const {actor} = fixture();
  globalThis.game = {user:{isGM:false}};
  const calls = [], sheet = {actor,isEditable:true,isEditMode:false};
  const item = actor.items.get("empty");
  item.update = data => calls.push(data);
  item.deleteDialog = ({sheet:owner}) => calls.push(owner === sheet ? "confirm" : "wrong sheet");
  const quantity = valueAsNumber => itemAction(sheet,"quantity","empty",{target:{valueAsNumber}});
  const remove = () => itemAction(sheet,"delete","empty");
  await quantity(8);
  await remove();
  sheet.isEditMode = true;
  for (const value of [-1,1.2,NaN,3]) await quantity(value);
  await remove();
  item.isOwner = false;
  await remove();
  await quantity(4);
  item.isOwner = true;
  item.system.identified = false;
  await remove();
  await quantity(6);
  assert.deepEqual(calls,[{"system.quantity":3},"confirm"]);
});

test("activities use the same event as the Action Bar or the native workflow", async () => {
  const {actor} = fixture();
  globalThis.game = {user:{isGM:false},i18n:{localize:k=>k}};
  const calls = [], event = {shiftKey:true}, sheet = {actor,isEditable:true};
  globalThis.ui = {notifications:{warn:message=>calls.push(message)}};
  actor.items.get("sword").use = ({event})=>calls.push(["native",event]);
  await itemAction(sheet,"use","sword",event);
  const bar = {inspectItem:async item=>({item}),useAction:(option,e)=>calls.push([option.item.id,e])};
  game.khuzoeMonsterHud = {inventory:bar};
  await itemAction(sheet,"use","sword",event);
  bar.inspectItem = async () => ({blocked:"NoSlot"});
  await itemAction(sheet,"use","s2",event);
  bar.inspectItem = async item => {actor.items.delete(item.id);return {item};};
  await itemAction(sheet,"use","sword",event);
  assert.deepEqual(calls, [["native",event],["sword",event],"KCS.NoSlot"]);
});

test("a shortcut calls Automations once, never the ordinary item or the action bar", async () => {
  const {actor} = fixture();
  actor.type = "npc";
  const calls = [], event = {shiftKey:true}, sheet = {actor,isEditable:true};
  const item = actor.items.get("sword");
  item.use = ()=>calls.push("ordinary");
  const api = {use:(i,o)=>calls.push([i,o]),configure:i=>calls.push(i.id)};
  globalThis.game = {user:{isGM:false},i18n:{localize:k=>k},
    khuzoeMonsterHud:{inventory:{inspectItem:()=>calls.push("bar"),useAction:()=>calls.push("roll")}},
    modules:new Map([["khuzoe-automations",{api:{legendaryUses:api}}]])};
  globalThis.ui = {notifications:{warn:message=>calls.push(message)}};
  await itemAction(sheet,"useLegendary","sword",event);
  await itemAction(sheet,"configureLegendary","sword");
  sheet.isEditMode = true;
  await itemAction(sheet,"configureLegendary","sword");
  actor.isOwner = false;
  await itemAction(sheet,"configureLegendary","sword");
  await itemAction(sheet,"useLegendary","sword",event);
  actor.isOwner = true;
  game.modules.clear();
  await itemAction(sheet,"useLegendary","sword",event);
  assert.deepEqual(calls,[[item,{event,sheet}],"sword","KCS.Unavailable"]);
});

test("effect switches respect suppression, ownership and concentration", () => {
  const calls = [];
  const effect = {id:"x",isOwner:true,disabled:true,update:v=>calls.push(v)};
  const sheet = {isEditable:true,actor:{effects:new Map([["x",effect]]),concentration:{effects:new Set()}}};
  const button = {closest:()=>({dataset:{effectId:"x"}})};
  changeEffect(sheet,button,false);
  effect.isSuppressed=true;
  changeEffect(sheet,button,false);
  effect.isSuppressed=false;
  sheet.actor.concentration.effects.add(effect);
  changeEffect(sheet,button,false);
  assert.deepEqual(calls,[{disabled:false}]);
});
