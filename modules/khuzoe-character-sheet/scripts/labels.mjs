// The system supplies these labels already localized for the Foundry client.
// Use stable 5e IDs only in the sheet, leaving CONFIG and custom content alone.
const labels = {
  skill: {
    acr:"Acrobatics", ani:"Animal Handling", arc:"Arcana", ath:"Athletics", dec:"Deception",
    his:"History", ins:"Insight", itm:"Intimidation", inv:"Investigation", med:"Medicine",
    nat:"Nature", prc:"Perception", prf:"Performance", per:"Persuasion", rel:"Religion",
    slt:"Sleight of Hand", ste:"Stealth", sur:"Survival"
  },
  ability: {
    str:"Forza", dex:"Destrezza", con:"Costituzione", int:"Intelligenza",
    wis:"Saggezza", cha:"Carisma", hon:"Onore", san:"Sanità mentale"
  },
  abbr: {str:"FOR", dex:"DES", con:"COS", int:"INT", wis:"SAG", cha:"CAR", hon:"ONO", san:"SAN"},
  training: {0:"Senza competenza", 0.5:"Mezza competenza", 1:"Competenza", 2:"Maestria"},
  rest: {short:"Riposo breve", long:"Riposo lungo"},
  group: {
    action:"Azioni", bonus:"Azioni bonus", reaction:"Reazioni", mythic:"Azioni mitiche", lair:"Azioni di tana",
    minute:"Minuti", hour:"Ore", day:"Giorni", crew:"Azioni dell’equipaggio", special:"Speciali"
  },
  activation: {
    action:"Azione", bonus:"Azione bonus", reaction:"Reazione", legendary:"Leggendaria",
    mythic:"Mitica", lair:"Azione di tana", minute:"Minuto", hour:"Ora", day:"Giorno",
    crew:"Equipaggio", special:"Speciale"
  },
  item: {
    feat:"Capacità", weapon:"Arma", equipment:"Equipaggiamento", consumable:"Consumabile",
    tool:"Strumento", container:"Contenitore", loot:"Bottino", spell:"Incantesimo",
    class:"Classe", subclass:"Sottoclasse", race:"Specie", background:"Background", facility:"Struttura"
  },
  school: {
    abj:"Abiurazione", con:"Evocazione", div:"Divinazione", enc:"Ammaliamento",
    evo:"Invocazione", ill:"Illusione", nec:"Necromanzia", trs:"Trasmutazione"
  },
  method: {atwill:"A volontà", innate:"Incantesimi innati", ritual:"Rituali", pact:"Magia del patto", item:"Incantesimi da oggetti"},
  trait: {
    saves:"Tiri salvezza", skills:"Abilità", languages:"Lingue", armor:"Armature", weapon:"Armi", tool:"Strumenti",
    di:"Immunità ai danni", dr:"Resistenze", dv:"Vulnerabilità", dm:"Modificatori", ci:"Immunità alle condizioni"
  },
  damage: {
    acid:"Acido", bludgeoning:"Contundente", cold:"Freddo", fire:"Fuoco", force:"Forza",
    lightning:"Fulmine", necrotic:"Necrotico", piercing:"Perforante", poison:"Veleno",
    psychic:"Psichico", radiant:"Radioso", slashing:"Tagliente", thunder:"Tuono",
    healing:"Cura", temphp:"PF temporanei"
  },
  condition: {
    bleeding:"Sanguinante", blinded:"Accecato", burning:"In fiamme", charmed:"Affascinato",
    cursed:"Maledetto", dehydration:"Disidratazione", deafened:"Assordato", diseased:"Malato",
    exhaustion:"Indebolimento", falling:"In caduta", frightened:"Spaventato", grappled:"Afferrato",
    incapacitated:"Incapacitato", invisible:"Invisibile", malnutrition:"Malnutrizione",
    paralyzed:"Paralizzato", petrified:"Pietrificato", poisoned:"Avvelenato", prone:"Prono",
    restrained:"Trattenuto", silenced:"Silenziato", stunned:"Stordito", suffocation:"Soffocamento",
    surprised:"Sorpreso", transformed:"Trasformato", unconscious:"Privo di sensi", dead:"Morto"
  },
  detail: {
    alignment:"Allineamento", eyes:"Occhi", height:"Altezza", faith:"Fede", hair:"Capelli",
    weight:"Peso", gender:"Genere", skin:"Pelle", age:"Età"
  },
  size: {tiny:"Minuscola", sm:"Piccola", med:"Media", lg:"Grande", huge:"Enorme", grg:"Mastodontica"},
  creature: {
    aberration:"Aberrazione", beast:"Bestia", celestial:"Celestiale", construct:"Costrutto", dragon:"Drago",
    elemental:"Elementale", fey:"Folletto", fiend:"Immondo", giant:"Gigante", humanoid:"Umanoide",
    monstrosity:"Mostruosità", ooze:"Melma", plant:"Vegetale", undead:"Non morto"
  },
  sense: {blindsight:"Vista cieca", darkvision:"Scurovisione", tremorsense:"Percezione tellurica",
    truesight:"Vista pura", passivePerception:"Perception passiva"},
  movement: {walk:"Camminata", burrow:"Scavo", climb:"Scalata", fly:"Volo", jump:"Salto", swim:"Nuoto"}
};

export function sheetLabel(group, id) {
  const values = labels[group];
  return Object.hasOwn(values, id) ? values[id] : undefined;
}

// Movement and sense rows sometimes contain a localized label without a key.
// Only match registered standard entries, never translate custom free text.
export function measureLabel(group, row, config) {
  if (row.value == null) return row.label;
  const key = row.key ?? Object.keys(config ?? {}).find(k => (config[k]?.label ?? config[k]) === row.label);
  return sheetLabel(group, key) ?? row.label;
}

export function spellSectionLabel(section) {
  const level = /^spell(\d+)$/.exec(section.slot)?.[1];
  if (level != null) return level === "0" ? "Trucchetti" : level + "° livello";
  return sheetLabel("method", section.id ?? section.slot) ?? section.label;
}
