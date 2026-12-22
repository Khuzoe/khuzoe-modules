import { clockSeconds, clone } from "./calendar-math.mjs";

function requireAccess(controller) {
  if (!controller.isGM) throw new Error("Solo il GM può importare un calendario.");
  if (controller.binding.enabled) throw new Error("Prima di importare scollega l’orologio Khuzoe da Foundry. Controlla prima gli aggiornamenti in sospeso.");
  if (!controller.client || !controller.context.campaignId) throw new Error("Seleziona la campagna in Khuzoe Wiki Sync.");
  if (!controller.context.authenticated) throw new Error("Accedi alla wiki con l’account del DM.");
  if (!controller.context.remoteWrites) throw new Error("Per scrivere sulla wiki abilita la modalità Bidirezionale o Solo Foundry → sito.");
}

function verifyTarget(controller, data) {
  requireAccess(controller);
  if (!data?.permissions?.canEdit || data.campaignId !== controller.context.campaignId)
    throw new Error("Serve un account autorizzato a modificare questa campagna wiki.");
  if (!data.capabilities?.coordinatedWrites || !data.capabilities.idempotency || !data.capabilities.seconds ||
    !Number.isSafeInteger(data.version) || !Number.isSafeInteger(data.calendar?.definition?.revision) || !Array.isArray(data.calendar?.events))
    throw new Error("Aggiorna il servizio calendario della wiki prima di migrare.");
}

// Only compare values owned by this import. The server assigns revisions,
// audit fields and the user's existing quick steps.
function structure(d) {
  return JSON.stringify([d.name, d.epochName, d.firstWeekdayIndex, d.timeSystem.hoursPerDay,
    d.timeSystem.minutesPerHour, d.months.map(m => [m.id,m.name,m.days]), d.weekdays.map(w => [w.id,w.name,w.short])]);
}
function keepMonthIds(calendar, target) {
  const { definition, clock, events } = calendar;
  const ids = new Map(), used = new Set();
  for (const month of definition.months) {
    const matches = target.months.filter(old => old.name === month.name);
    const id = matches.length === 1 ? matches[0].id : month.id;
    if (used.has(id)) throw new Error("Mesi con identificativi sovrapposti nella campagna. Verifica i nomi dei mesi.");
    used.add(id);
    ids.set(month.id, id);
    month.id = id;
  }
  for (const moment of [clock, ...events.flatMap(e => [e.start, e.end])]) {
    if (moment) moment.date.monthId = ids.get(moment.date.monthId);
  }
  if (target.timeSystem.quickSteps) definition.timeSystem.quickSteps = clone(target.timeSystem.quickSteps);
}

export function planMigration(converted, destination, { useSourceClock = false } = {}) {
  const { definition: old, clock: before, events: saved } = destination.calendar;
  const imported = clone(converted);
  keepMonthIds(imported, old);
  const { definition, events } = imported;
  const oldEvents = new Map(saved.map(e => [e.id,e]));
  const pending = [], skipped = [];
  for (const event of events) {
    const prior = oldEvents.get(event.id);
    if (!prior) pending.push(event);
    else if (prior.migratedFrom?.collection === "simple-calendar" && prior.migratedFrom.id === event.migratedFrom.id) skipped.push(event);
    else throw new Error(`Esiste un altro evento con lo stesso identificativo di «${event.title}». Nessun evento verrà sovrascritto.`);
  }
  // Existing records, including archived and personal notes, must remain valid
  // on the same named month. A matching numeric index is not sufficient.
  const validate = moment => {
    const id = moment.date.monthId;
    if (definition.months.find(m => m.id === id)?.name !== old.months.find(m => m.id === id)?.name) return false;
    try { clockSeconds(definition, moment); return true; } catch { return false; }
  };
  const invalid = saved.filter(e => !validate(e.start) || (e.end && (!validate(e.end)
    || clockSeconds(definition,e.end) < clockSeconds(definition,e.start))));
  if (invalid.length) throw new Error(`La nuova struttura renderebbe incompatibili ${invalid.length} eventi della wiki, tra cui «${invalid[0].title}». Usa un’altra campagna o verifica le date.`);
  const different = structure(old) !== structure(definition);
  if (different && skipped.length) throw new Error("Il calendario della wiki è cambiato dopo l’importazione. Controlla la struttura prima di riprovare.");
  const writeStructure = destination.source === "default" || different;
  const setTime = writeStructure || (useSourceClock && clockSeconds(old, before) !== clockSeconds(definition, imported.clock));
  const clock = setTime ? imported.clock : before;
  const projected = new TextEncoder().encode(JSON.stringify({ definition, clock, events: [...saved,...pending] })).length;
  if (projected + pending.length * 700 > 1024 * 1024) throw new Error("Il calendario supererebbe il limite di 1 MiB della wiki. Riduci il testo o gli allegati e riprova.");
  return { definition, clock, setTime, writeStructure, pending, skipped, saved: saved.length, version: destination.version };
}

export async function inspectDestination(controller, origin) {
  controller.assertContext(origin);
  requireAccess(controller);
  const data = await controller.request();
  controller.assertContext(origin);
  verifyTarget(controller, data);
  return data;
}

// Config and event writes are separate operations in Wiki Sync. Recheck the
// reviewed version before every write. After a disconnect, re-reading the same
// file skips confirmed identities without rolling back unrelated changes.
export function runMigration(controller, converted, { origin, version, useSourceClock, progress }) {
  return controller.serial(async () => {
    let result = await inspectDestination(controller, origin);
    if (result.version !== version) throw new Error("La wiki è cambiata. Aggiorna l’anteprima prima di importare.");
    const plan = planMigration(converted, result, { useSourceClock });
    let count = 0, changed = false;
    const save = async (path, fields) => {
      controller.assertContext(origin);
      verifyTarget(controller, result);
      const expectedVersion = result.version;
      result = await controller.request(path, { ...fields, expectedVersion, operationId: crypto.randomUUID() });
      controller.assertContext(origin);
      verifyTarget(controller, result);
      changed = true;
      controller.consume(result);
      if (result.version !== expectedVersion + 1 || structure(result.calendar.definition) !== structure(plan.definition))
        throw new Error("La wiki ha restituito una versione o una struttura inattesa.");
    };
    try {
      if (plan.setTime) {
        await save("config", { definition: plan.definition, clock: plan.clock });
        if (clockSeconds(plan.definition, result.calendar.clock) !== clockSeconds(plan.definition, plan.clock))
          throw new Error("La wiki non ha confermato la data importata.");
      }
      for (const event of plan.pending) {
        await save("events/upsert", { event, expectedRevision: 0, expectedDefinitionRevision: result.calendar.definition.revision });
        const saved = result.calendar.events.find(e => e.id === event.id);
        if (!saved || saved.migratedFrom?.id !== event.migratedFrom.id || saved.visibility !== event.visibility)
          throw new Error(`La wiki non ha confermato «${event.title}».`);
        count++;
        progress?.(count, plan.pending.length);
      }
      return { added: count, skipped: plan.skipped.length, configured: plan.setTime };
    } catch (error) {
      throw new Error(`Importazione interrotta. Note confermate ${count} su ${plan.pending.length}. ${error.message} Rileggi la destinazione e riprova con lo stesso file. Le modifiche già salvate restano sulla wiki.`);
    } finally {
      if (changed && controller.captureContext() === origin) controller.announceChange();
    }
  });
}
