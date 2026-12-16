// id, D&D5e preset, Italian label, English label. One artwork serves many items.
export const kinds = Object.freeze({
  gem:["loot","gem"], treasure:["loot","treasure"], gear:["loot","gear"],
  material:["loot","material"], art:["loot","art"], food:["consumable","food"],
  potion:["consumable","potion"], supply:["consumable","trinket"], scroll:["consumable","scroll"],
  tool:["tool","art"], music:["tool","music"], game:["tool","game"], bag:["container",""]
});

const groups={
  Gems:[["gem","gem","Gemma","Gem"]],
  Travel:[
    ["rations","food","Razioni","Rations"],
    ["bread","food","Pane","Bread"],
    ["cheese","food","Formaggio","Cheese"],
    ["meat","food","Carne","Meat"],
    ["apple","food","Mela","Apple"],
    ["berries","food","Bacche","Berries"],
    ["fish","food","Pesce","Fish"],
    ["honey","food","Miele","Honey"],
    ["waterskin","gear","Otre","Waterskin"],
    ["beer","food","Birra","Ale"],
    ["wine","food","Vino","Wine"],
    ["tea","food","Tè","Tea"],
    ["potion","potion","Pozione","Potion"],
    ["vial","gear","Fiala","Vial"],
    ["oil","supply","Olio","Oil"],
    ["salve","supply","Unguento","Salve"]
  ],
  Writing:[
    ["paper","gear","Fogli di carta","Paper sheets"],
    ["parchment","gear","Pergamena","Parchment"],
    ["scroll","scroll","Rotolo magico","Spell scroll"],
    ["letter","gear","Lettera","Letter"],
    ["book","gear","Libro","Book"],
    ["journal","gear","Diario","Journal"],
    ["map","gear","Mappa","Map"],
    ["quill","gear","Penna d’oca","Quill"],
    ["ink","supply","Inchiostro","Ink"],
    ["wax","gear","Sigillo","Seal"],
    ["chalk","supply","Gesso","Chalk"],
    ["card","game","Carte","Cards"],
    ["key","gear","Chiave","Key"],
    ["lock","gear","Lucchetto","Padlock"],
    ["dice","game","Dadi","Dice"],
    ["contract","gear","Documento","Document"]
  ],
  Camp:[
    ["backpack","bag","Zaino","Backpack"],
    ["pouch","bag","Borsello","Pouch"],
    ["chest","bag","Scrigno","Chest"],
    ["sack","bag","Sacco","Sack"],
    ["rope","gear","Corda","Rope"],
    ["torch","supply","Torcia","Torch"],
    ["lantern","gear","Lanterna","Lantern"],
    ["candle","supply","Candela","Candle"],
    ["bedroll","gear","Giaciglio","Bedroll"],
    ["tent","gear","Tenda","Tent"],
    ["tinderbox","gear","Acciarino","Tinderbox"],
    ["pot","gear","Pentola","Cooking pot"],
    ["bandage","supply","Bende","Bandages"],
    ["medkit","gear","Kit da guaritore","Healer’s kit"],
    ["bottle","gear","Bottiglia","Bottle"],
    ["soap","supply","Sapone","Soap"]
  ],
  Valuables:[
    ["coins","treasure","Monete","Coins"],
    ["ingot","treasure","Lingotto","Ingot"],
    ["ore","material","Minerale","Ore"],
    ["crystal","gem","Cristallo","Crystal"],
    ["pearl","gem","Perla","Pearl"],
    ["dust","material","Polvere","Dust"],
    ["ring","treasure","Anello","Ring"],
    ["amulet","treasure","Amuleto","Amulet"],
    ["herb","material","Erbe","Herbs"],
    ["mushroom","material","Fungo","Mushroom"],
    ["flower","material","Fiore","Flower"],
    ["root","material","Radice","Root"],
    ["feather","material","Piuma","Feather"],
    ["bone","material","Osso","Bone"],
    ["leather","material","Cuoio","Leather"],
    ["cloth","material","Stoffa","Cloth"]
  ],
  Instruments:[
    ["compass","gear","Bussola","Compass"],
    ["spyglass","gear","Cannocchiale","Spyglass"],
    ["mirror","gear","Specchio","Mirror"],
    ["hourglass","gear","Clessidra","Hourglass"],
    ["tools","tool","Attrezzi","Tools"],
    ["kit","tool","Kit da alchimista","Alchemist’s supplies"],
    ["mortar","tool","Mortaio","Mortar"],
    ["scales","gear","Bilancia","Scales"],
    ["needle","gear","Ago e filo","Needle and thread"],
    ["bell","gear","Campanella","Bell"],
    ["chain","gear","Catena","Chain"],
    ["magnifier","gear","Lente","Magnifying glass"],
    ["flute","music","Flauto","Flute"],
    ["lute","music","Liuto","Lute"],
    ["mask","art","Maschera","Mask"],
    ["relic","art","Statuetta","Statuette"]
  ]
};

export const palette = [
  ["sky","#40bfff","Azzurro","Sky blue","Diamante","Diamond"],
  ["red","#e51337","Rosso","Red","Rubino","Ruby"],
  ["green","#0bc183","Verde","Green","Smeraldo","Emerald"],
  ["violet","#a552f1","Viola","Purple","Ametista","Amethyst"],
  ["amber","#ffae22","Ambra","Amber","Topazio","Topaz"],
  ["blue","#364eef","Blu","Blue","Zaffiro","Sapphire"]
].map(([key,hex,it,en,gemIt,gemEn])=>({key,hex,it,en,gemIt,gemEn}));

const aliases={
  gem:palette.map(p=>p.gemIt+" "+p.gemEn).join(" ")+" gioiello jewel pietra preziosa",
  paper:"carta foglio fogli pergamene page pages",rations:"razione razioni viaggio provviste food ration",
  potion:"pozione pozioni cura guarigione elisir healing elixir",vial:"fiala fialetta ampolla boccetta",
  quill:"pennino penna piuma",scroll:"pergamena scroll incantesimo",coins:"oro moneta gold money",
  bandage:"fascia benda bende",medkit:"cura guarigione medicina cure",backpack:"borsa zaino bag",
  pouch:"borsa monete",herb:"erba pianta piante",tools:"strumenti utensili",dust:"polvere magica"
};
export const normalize=text=>text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
export const catalog=Object.entries(groups).flatMap(([group,rows])=>rows.map(([id,kind,it,en])=>({
  id,kind,it,en,group,search:normalize([it,en,id,aliases[id]??""].join(" "))
})));
export const byIcon=new Map(catalog.map(row=>[row.id,row]));
export const titleOf=(entry,lang=game.i18n.lang)=>lang.startsWith("it")?entry.it:entry.en;
export function defaultName(id,color,lang=game.i18n.lang){
  const entry=byIcon.get(id);
  const preset=palette.find(p=>p.hex===color);
  if(id==="gem"&&preset)return lang.startsWith("it")?preset.gemIt:preset.gemEn;
  return titleOf(entry,lang);
}
export function searchIcons(query,group=""){
  const tokens=normalize(query).split(/\s+/);
  return catalog.filter(row=>(!group||groupOf(row)===group)&&tokens.every(token=>row.search.includes(token)));
}
export const sections=["Valuables","Travel","Writing","Camp","Instruments"];
export const groupOf=entry=>entry.group==="Gems"?"Valuables":entry.group;
