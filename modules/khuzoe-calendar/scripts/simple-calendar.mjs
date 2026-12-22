// Read the v2 backup produced by Simple Calendar Reborn. No Foundry documents
// or settings are changed here. The original journal data never goes to Wiki Sync.
import { clockSeconds, mod, units, validateDefinition, weekday } from "./calendar-math.mjs";

export const REBORN = "foundryvtt-simple-calendar-reborn";
export const LEGACY = "foundryvtt-simple-calendar";
const noteData = entry => entry?.flags?.[REBORN]?.noteData ?? entry?.flags?.[LEGACY]?.noteData;
const string = value => String(value ?? "").trim();
function check(ok, message) { if (!ok) throw new Error(message); }
function integer(value, label, min = 0, max = 9999) {
  const number = Number(value);
  check((typeof value === "number" || (typeof value === "string" && value.trim())) &&
    Number.isInteger(number) && number >= min && number <= max, `${label} non valido (${min}–${max}).`);
  return number;
}
function label(value, max, field) {
  check(typeof value === "string" && value.trim() && value.trim().length <= max, `${field} mancante o troppo lungo (massimo ${max} caratteri).`);
  return value.trim();
}
function rows(value, max, field) {
  check(Array.isArray(value) && value.length && value.length <= max, `${field} mancanti o oltre il limite di ${max}.`);
  return value;
}

export function readSimpleWorld(world = game) {
  check(world.user?.isGM, "Solo il GM può leggere le note del mondo.");
  const source = [REBORN, LEGACY].find(id => world.modules.get(id)?.active);
  check(source, "Carica il backup JSON oppure apri questa finestra con Simple Calendar Reborn attivo.");
  const calendars = world.settings.get(source, "calendar-configuration");
  check(Array.isArray(calendars) && calendars.length, "Nessun calendario salvato. Esporta la configurazione da Reborn e seleziona il file JSON.");
  const notes = Object.fromEntries(calendars.map(c => [c.id, []]));
  for (const journal of world.journal) {
    const data = journal.flags?.[source]?.noteData;
    if (data && Object.hasOwn(notes, data.calendarId)) notes[data.calendarId].push(journal.toObject());
  }
  const global = world.settings.settings?.has(`${source}.global-configuration`)
    ? structuredClone(world.settings.get(source, "global-configuration")) : {};
  const { permissions = {}, ...globalConfig } = global || {};
  return { exportVersion: 2, globalConfig, permissions, calendars: structuredClone(calendars), notes,
    activeCalendar: world.settings.get(source, "active-calendar") };
}

export function readBackup(input, fallbackName = "Calendario importato") {
  let data = input;
  if (typeof input === "string") {
    try { data = JSON.parse(input.replace(/^\uFEFF/, "")); }
    catch { throw new Error("Il file non è un JSON valido. Esporta configurazione e note da Simple Calendar Reborn."); }
  }
  check(data && typeof data === "object" && (data.exportVersion == null || data.exportVersion === 2),
    "Serve un backup di Simple Calendar in formato versione 2.");
  // A preset has a single calendar and a flat array of notes.
  const single = !data.calendars && Boolean(data.calendar);
  const list = single ? [data.calendar] : data.calendars;
  check(Array.isArray(list) && list.length, "Il backup non contiene calendari. Includi anche la configurazione del calendario nell’esportazione.");
  const ids = new Set();
  return list.map((calendar, i) => {
    check(calendar && typeof calendar === "object", `Configurazione non valida nel calendario ${i+1}.`);
    const id = string(calendar.id || (single ? "default" : ""));
    check(id && !ids.has(id), `Identificativo mancante o duplicato nel calendario ${i+1}.`);
    ids.add(id);
    const notes = single ? data.notes : data.notes && Object.hasOwn(data.notes, id) ? data.notes[id] : undefined;
    check(notes === undefined || Array.isArray(notes), "Elenco delle note non valido.");
    const name = string(calendar.name) || (list.length === 1 ? fallbackName : `Calendario ${i+1}`);
    const view = data.permissions?.viewCalendar;
    const restricted = view && (view.player === false || view.trustedPlayer === false);
    return { id, name, calendar, notes: notes ?? [], hasNotes: notes !== undefined, active: data.activeCalendar === id, restricted };
  });
}

// Distinct stable IDs even if two Foundry IDs differ only by case. Wiki IDs
// are lowercased. For presets without document IDs use their source position.
function stableId(value) {
  return Array.from(new TextEncoder().encode(value), b => b.toString(16).padStart(2, "0")).join("");
}
function slug(name, index, prefix, taken) {
  const base = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 68) || `${prefix}-${index+1}`;
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  taken.add(id);
  return id;
}

function sourceWeekday(c, year, monthIndex, day, length) {
  const month = c.months[monthIndex];
  if (month.startingWeekday != null) return mod(integer(month.startingWeekday, "Giorno iniziale") - 1 + day, length);
  const zero = integer(c.year?.yearZero ?? 0, "Anno di riferimento", -99999999, 99999999);
  const first = integer(c.year?.firstWeekday ?? 0, "Primo giorno della settimana");
  const rule = c.leapYear?.rule ?? "none";
  const offset = Number(c.leapYear?.startingYear ?? 0);
  const interval = rule === "custom" ? integer(c.leapYear.customMod, "Intervallo bisestile", 1, 99999999) : 0;
  const leap = y => {
    const n = y - offset;
    return interval ? n % interval === 0 : rule === "gregorian" && n % 4 === 0 && (n % 100 !== 0 || n % 400 === 0);
  };
  // Match Reborn's epoch, including its treatment of year zero.
  const count = y => {
    const n = y - offset;
    const total = interval ? Math.floor(n / interval) : rule === "gregorian"
      ? Math.floor(n / 4) - Math.floor(n / 100) + Math.floor(n / 400) : 0;
    return total > 0 && leap(y) ? total - 1 : total;
  };
  const included = m => !m.intercalary || m.intercalaryInclude;
  const days = (m, extended) => Number(extended ? m.numberOfLeapYearDays ?? m.numberOfDays : m.numberOfDays);
  const sum = (list, extended) => list.filter(included).reduce((n, m) => n + days(m, extended), 0);
  const normal = sum(c.months, false), extra = sum(c.months, true) - normal;
  const before = year < zero;
  let distance;
  if (before) {
    distance = (zero-year-1)*normal + (count(zero)-count(year)-Number(leap(year)))*extra +
      sum(c.months.slice(monthIndex+1), leap(year)) + days(month, leap(year)) - day;
    if (year <= 0 && rule !== "none") distance += (zero === 0 ? (leap(year) ? 0 : -1) : Number(leap(year))) * extra;
    distance = -distance;
  } else {
    distance = (year-zero)*normal + Math.abs(count(year)-count(zero))*extra + sum(c.months.slice(0,monthIndex),leap(year)) + day;
    if (year > 0 && zero === 0 && rule !== "none") distance += extra;
  }
  check(Number.isSafeInteger(distance), "La data di riferimento supera la precisione supportata.");
  return mod(first + distance, length);
}

// A template's contents stay inert, including images and scripts. Store only
// text in wiki events, preserving paragraphs, links and page boundaries.
export function journalText(html) {
  if (!html) return "";
  if (!/[<&]/.test(html)) return string(html);
  const template = document.createElement("template");
  template.innerHTML = String(html);
  const tree = template.content;
  tree.querySelectorAll("script,style,iframe,object,embed,template,noscript").forEach(el => el.remove());
  tree.querySelectorAll("br").forEach(el => el.replaceWith("\n"));
  tree.querySelectorAll("img").forEach(el => el.replaceWith(el.getAttribute("alt") || "[Immagine]"));
  tree.querySelectorAll("a[href]").forEach(el => {
    const href = el.getAttribute("href");
    if (/^https?:\/\//i.test(href) && el.textContent !== href) el.append(` (${href})`);
  });
  tree.querySelectorAll("p,div,li,blockquote,h1,h2,h3,h4,h5,h6,tr").forEach(el => el.append("\n"));
  return tree.textContent.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function journalContent(note, plain, warnings) {
  const pages = Array.isArray(note.pages) ? [...note.pages].sort((a,b) => a.sort - b.sort) : [];
  const sections = pages.map(page => {
    const title = page.name !== note.name ? string(page.name) : "";
    const content = plain(page.text?.content) || string(page.text?.markdown);
    if (page.src || (page.type && page.type !== "text")) warnings.add("I file multimediali restano nel diario originale. Nelle note si conservano titolo e riferimento.");
    return [title, content, string(page.src)].filter(Boolean).join("\n");
  });
  return sections.filter(Boolean).join("\n\n") || plain(note.content ?? note.text?.content);
}
function sharedNote(note) {
  // A per-user grant never implies access for every participant of the wiki.
  const everyone = permissions => permissions && [2,3].includes(permissions.default) &&
    Object.values(permissions).every(level => [2,3].includes(level));
  const inherited = permissions => !permissions || Object.values(permissions).every(level => [-1,2,3].includes(level));
  if (!everyone(note.ownership ?? note.permission) || note.flags?.core?.secret) return false;
  const pages = note.pages ?? [];
  if (pages.some(page => !inherited(page.ownership) || page.src || page.type && page.type !== "text")) return false;
  return ![note.content, note.text?.content, ...pages.flatMap(page => [page.text?.content, page.text?.markdown])]
    .some(html => /secret|data-visibility|data-private/i.test(html ?? ""));
}

const repeatIds = ["", "weekly", "monthly", "yearly"];
function splitDescription(text) {
  const parts = [];
  while (text.length > 12000) {
    let cut = text.lastIndexOf("\n", 12000);
    if (cut < 9000) cut = 12000;
    if (/[\uD800-\uDBFF]/.test(text[cut-1])) cut--;
    parts.push(text.slice(0,cut));
    text = text.slice(cut);
  }
  return [...parts, text];
}

// Keep non-computable rules available to the GM on the wiki without putting
// raw JSON, Foundry permissions or private notes into a shared world setting.
export function almanacText(c) {
  const sections = [];
  const names = c.year?.yearNames;
  if (names?.length) sections.push(`Nomi degli anni (da ${c.year.yearNamesStart ?? 0})\n${names.join(" · ")}`);
  if (c.leapYear?.rule && c.leapYear.rule !== "none") {
    const rule = c.leapYear.rule === "gregorian" ? "gregoriana" : `ogni ${c.leapYear.customMod} anni`;
    const variants = c.months.filter(m => m.numberOfLeapYearDays != null && m.numberOfDays !== m.numberOfLeapYearDays);
    sections.push([`Regola bisestile ${rule} (da ${c.leapYear.startingYear ?? 0})`,
      ...variants.map(m => `${m.name} · ${m.numberOfDays} giorni ordinari, ${m.numberOfLeapYearDays} bisestili`)].join("\n"));
  }
  const stamp = seconds => {
    const m = Math.floor(seconds / (c.time.secondsInMinute ?? 60));
    const hour = c.time.minutesInHour ?? 60;
    return `${Math.floor(m/hour)}:${String(m%hour).padStart(2,"0")}`;
  };
  for (const season of c.seasons ?? []) {
    const lines = [`${season.name} · dal ${Number(season.startingDay)+1} ${c.months[season.startingMonth]?.name ?? "—"}`];
    if (season.sunriseTime != null && season.sunsetTime != null)
      lines.push(`Alba ${stamp(season.sunriseTime)} · tramonto ${stamp(season.sunsetTime)}`);
    sections.push(lines.join("\n"));
  }
  for (const moon of c.moons ?? []) {
    const lines = [`${moon.name} · ciclo di ${moon.cycleLength} giorni`];
    const origin = moon.firstNewMoon;
    if (origin && c.months[origin.month]) lines.push(`Luna nuova di riferimento · ${Number(origin.day)+1} ${c.months[origin.month].name} ${origin.year}`);
    for (const phase of moon.phases ?? []) lines.push(`${phase.name} · ${phase.length} g`);
    sections.push(lines.join("\n"));
  }
  return sections.join("\n\n");
}
function readNote(entry, index, source, options, warnings) {
  const data = noteData(entry);
  check(data?.startDate && (!data.calendarId || data.calendarId === source.id), "Riferimento alla data o al calendario non valido.");
  const id = string(entry._id || entry.id || `row-${index}`);
  const key = `sc-${stableId(source.id)}-${stableId(id)}`;
  check(key.length <= 145, "Identificativo troppo lungo per la wiki.");
  const title = label(entry.name ?? data.title, 240, "Titolo della nota");
  const description = journalContent(entry, options.plainText ?? journalText, warnings);
  const allDay = data.allDay !== false;
  const tags = [...new Set((data.categories || []).map(t => label(t?.name ?? t, 80, "Categoria")))];
  check(tags.length <= 24, "Sono ammesse al massimo 24 categorie per nota.");
  const repeat = repeatIds[integer(data.repeats ?? 0, "Ripetizione", 0, 3)];
  const kind = tags.some(tag => /^(holiday|festività|festa|ricorrenza)$/i.test(tag)) ? "holiday" : "note";
  const visibility = options.share && !source.restricted && sharedNote(entry) ? "players" : "dm";
  const refs = repeat ? [{ type: "khuzoe-recurrence", id: repeat }] : [];
  if (data.remindUsers?.length || data.macro) warnings.add("Promemoria personali e azioni automatiche restano nel backup.");
  const parts = splitDescription(description);
  if (parts.length > 1) warnings.add("Le note lunghe sono state suddivise in più parti per rispettare il limite della wiki.");
  return parts.map((part, i) => ({
    id: i ? `${key}-p${i+1}` : key,
    title: parts.length === 1 ? title : `${title.slice(0,220)} (${i+1}/${parts.length})`,
    description: part, kind, visibility, allDay, tags, refs, status: "scheduled",
    migratedFrom: { collection: "simple-calendar", id: `${source.id}/${id}` },
    start: data.startDate, end: data.endDate ?? null
  }));
}

export function convertSimpleCalendar(source, options = {}) {
  const c = source.calendar;
  const warnings = new Set(), monthIds = new Set(), weekdayIds = new Set();
  const current = c.currentDate;
  check(current && c.time, "Mancano la data attuale o le impostazioni del tempo.");
  const year = integer(current.year, "Anno corrente", -99999999, 99999999);
  const rawEvents = source.notes.flatMap((note, i) => {
    try { return readNote(note, i, source, options, warnings); }
    catch (error) { throw new Error(`Nota ${i+1} «${string(note?.name)}» — ${error.message}`); }
  });
  if (!source.hasNotes) warnings.add("Il file non include le note di questo calendario. Per trasferirle, esporta anche le note da Reborn.");
  if (source.restricted) warnings.add("Reborn limita la lettura del calendario. Le note restano ai DM. Su Khuzoe la data e i nomi dei mesi sono condivisi.");
  const months = rows(c.months, 48, "Mesi").map((m,i) => {
    const name = label(m.name, 80, "Nome del mese");
    const regular = integer(m.numberOfDays, "Numero di giorni");
    const extended = integer(m.numberOfLeapYearDays ?? regular, "Numero di giorni bisestili");
    check(regular || extended, `Il mese ${name} non contiene giorni.`);
    // Fixed years in the wiki. Prefer the normal length, retaining leap-only
    // dates if an entry needs them. Never move a note to a neighbouring month.
    return { id: slug(name, i, "month", monthIds), name, days: regular || extended };
  });
  const weekdays = rows(c.weekdays, 32, "Giorni della settimana").map((w,i) => {
    const name = label(w.name, 80, "Nome del giorno");
    const short = label(string(w.abbreviation) || name.slice(0,3), 12, "Abbreviazione del giorno");
    return { id: slug(name, i, "day", weekdayIds), name, short };
  });
  const hoursPerDay = integer(c.time.hoursInDay ?? 24, "Ore al giorno", 1);
  const minutesPerHour = integer(c.time.minutesInHour ?? 60, "Minuti per ora", 1);
  const seconds = integer(c.time.secondsInMinute ?? 60, "Secondi per minuto", 1);
  const epochName = [string(c.year?.prefix), string(c.year?.postfix)].filter(Boolean).join(" ");
  check(epochName.length <= 24, "Il nome dell’era supera 24 caratteri.");
  const definition = { schemaVersion: 2, name: label(source.name, 120, "Nome del calendario"), epochName,
    firstWeekdayIndex: 0, months, weekdays, timeSystem: { hoursPerDay, minutesPerHour } };
  const moment = (value, allDay, isClock = false) => {
    const index = integer(value.month, "Indice del mese", 0, months.length-1);
    const m = months[index], original = c.months[index];
    const max = Math.max(original.numberOfDays, original.numberOfLeapYearDays ?? 0);
    const day = integer(value.day, "Indice del giorno", 0, max-1) + 1;
    m.days = Math.max(m.days, day);
    const date = { year: integer(value.year, "Anno", -99999999, 99999999), monthId: m.id, day };
    if (allDay) return { date, time: null };
    // Only currentDate.seconds is the count since midnight. Note times use
    // separate hour, minute and seconds fields.
    const total = isClock ? integer(value.seconds ?? 0, "Secondi dalla mezzanotte", 0, hoursPerDay*minutesPerHour*seconds-1)
      : (integer(value.hour ?? 0, "Ora", 0, hoursPerDay-1)*minutesPerHour + integer(value.minute ?? 0, "Minuto", 0, minutesPerHour-1))*seconds
        + integer(value.seconds ?? value.second ?? 0, "Secondo", 0, seconds-1);
    return { date, time: { hour: Math.floor(total/(seconds*minutesPerHour)), minute: Math.floor(total/seconds)%minutesPerHour,
      second: Math.floor((total%seconds)*60/seconds) } };
  };
  const clock = moment(current, false, true);
  const ids = new Set();
  const events = rawEvents.map(event => {
    check(!ids.has(event.id), `Identificativo duplicato nella nota «${event.title}».`);
    ids.add(event.id);
    try {
      return { ...event, start: moment(event.start, event.allDay), end: event.end && moment(event.end, event.allDay) };
    } catch (error) { throw new Error(`«${event.title}» — ${error.message}`); }
  });
  validateDefinition(definition);
  const dayIndex = sourceWeekday(c, year, Number(current.month), Number(current.day), weekdays.length);
  definition.firstWeekdayIndex = mod(dayIndex - weekday(definition, clock.date), weekdays.length);
  for (const event of events) {
    const start = clockSeconds(definition, event.start);
    if (event.end) {
      const end = clockSeconds(definition, event.end);
      if (end < start) {
        if (!options.startOnly) throw Object.assign(new Error(`«${event.title}» termina prima dell’inizio. Correggi il file o scegli di conservare solo l’inizio per gli intervalli invertiti.`), {code:"INVERTED_RANGE"});
        warnings.add(`«${event.title}» ha la fine precedente all’inizio. Sarà salvato solo l’inizio.`);
      }
      if (end <= start) event.end = null;
    }
  }
  const variable = c.months.filter(m => m.numberOfLeapYearDays != null && m.numberOfLeapYearDays !== m.numberOfDays);
  if (variable.length) warnings.add(`La wiki usa anni fissi. Durate adottate ogni anno per ${variable.map(m => {
    const month = months[c.months.indexOf(m)]; return `${month.name} (${month.days} g)`;
  }).join(", ")}.`);
  if (c.months.some(m => (m.intercalary && !m.intercalaryInclude) || m.startingWeekday != null)) {
    warnings.add("I mesi intercalari seguono la settimana continua di Khuzoe. Il giorno della settimana è allineato alla data importata.");
  }
  if (seconds !== 60) warnings.add(`Secondi convertiti da ${seconds} a 60 per minuto, mantenendo ore e minuti.`);
  if (c.year?.prefix || c.year?.yearNames?.length || c.months.some(m => m.numericRepresentationOffset)) {
    warnings.add("L’era segue l’anno. I nomi degli anni e le numerazioni speciali non cambiano la data visualizzata.");
  }
  if (events.some(e => e.refs.length)) warnings.add("Le ripetizioni funzionano nel calendario di Foundry. Il sito mostra la data originale di ciascuna serie.");
  const almanac = almanacText(c);
  if (almanac && options.almanac) {
    const parts = splitDescription(almanac);
    parts.forEach((description, i) => events.push({
      id: label(`sc-${stableId(source.id)}-almanac-${i+1}`, 160, "Identificativo dell’almanacco"),
      title: `Almanacco · ${definition.name}${parts.length > 1 ? ` (${i+1}/${parts.length})` : ""}`,
      description, allDay: true, start: { date: { ...clock.date }, time: null }, end: null,
      kind: "note", status: "scheduled", visibility: "dm", tags: ["Almanacco"], refs: [],
      migratedFrom: { collection: "simple-calendar", id: `${source.id}/almanac/${i+1}` }
    }));
  }
  if (c.seasons?.length || c.moons?.length) warnings.add("I cicli lunari e le stagioni sono dati di consultazione. La wiki non li calcola.");
  return { definition, clock, events, warnings: [...warnings], daysPerYear: units(definition).yearDays };
}
