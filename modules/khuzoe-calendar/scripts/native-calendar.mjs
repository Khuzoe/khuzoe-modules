import { MODULE_ID, calendarConfig, clone, units } from "./calendar-math.mjs";

// Absolute dates use an epoch offset. Elapsed time remains unchanged, so linking
// a calendar never advances core.time or rebases existing ActiveEffects.
export function createCalendarClass(Base, offset = 0) {
  return class KhuzoeCalendarData extends Base {
    static khuzoeCalendar = true;
    static formatApproximateDate(calendar, components, options) {
      if (calendar.seasons?.values?.length && Base.formatApproximateDate) return Base.formatApproximateDate(calendar, components, options);
      const month = calendar.months.values[components.month];
      return `${components.dayOfMonth + 1} ${game.i18n?.localize?.(month.name) ?? month.name} ${components.year + calendar.years.yearZero}`;
    }
    timeToComponents(time = 0) {
      const result = super.timeToComponents(time + offset);
      result.dayOfWeek = ((result.dayOfWeek % this.days.values.length) + this.days.values.length) % this.days.values.length;
      return result;
    }
    componentsToTime(components) {
      // v14 uses this API for ActiveEffect durations too ({minute: 1}, {year: 1}).
      // Calendar dates carry month/day-of-month metadata; plain unit amounts
      // must remain elapsed seconds, with no campaign epoch subtraction.
      const isDate = Number.isFinite(components.month) || Number.isFinite(components.dayOfMonth);
      return isDate ? this.dateComponentsToTime(components) : this.elapsedSeconds(components);
    }
    dateComponentsToTime(components) { return super.componentsToTime(components) - offset; }
    elapsedSeconds(components) { return super.componentsToTime(components); }
    componentsToUnit(components, unit, { roundFn = "ceil" } = {}) {
      if (unit === "second") return this.elapsedSeconds(components);
      const factors = { second: 1, minute: this.days.secondsPerMinute, hour: this.days.secondsPerMinute * this.days.minutesPerHour, day: this.days.secondsPerMinute * this.days.minutesPerHour * this.days.hoursPerDay };
      factors.year = factors.day * this.days.daysPerYear;
      if (!factors[unit] || !["ceil", "floor", "round", "trunc"].includes(roundFn)) throw new Error("Unità temporale non valida.");
      return Math[roundFn](this.elapsedSeconds(components) / factors[unit]);
    }
    add(start, delta) {
      const time = typeof start === "number" ? start : this.dateComponentsToTime(start);
      return this.timeToComponents(time + (typeof delta === "number" ? delta : this.elapsedSeconds(delta)));
    }
    difference(end, start = game.time.worldTime) {
      const from = typeof start === "number" ? start : this.dateComponentsToTime(start);
      const to = typeof end === "number" ? end : this.dateComponentsToTime(end);
      const { year, day, hour, minute, second } = super.timeToComponents(to - from);
      // A difference is a duration, not a calendar date. Keep it round-trippable.
      return { year, day, hour, minute, second };
    }
    format(time = game.time.worldTime, formatter = "timestamp", options = {}) {
      const resolved = typeof formatter === "function" ? formatter : CONFIG.time.formatters?.[formatter];
      if (["approximateDate", "formatApproximateDate"].includes(formatter) || (resolved && resolved === Base.formatApproximateDate)) formatter = this.constructor.formatApproximateDate;
      // Core passes durations as seconds to formatDuration/formatAgo.
      if (typeof time === "number" && (["duration", "formatDuration", "ago", "formatAgo"].includes(formatter) || formatter === this.constructor.formatDuration || formatter === this.constructor.formatAgo)) return super.format(super.timeToComponents(time), formatter, options);
      return super.format(time, formatter, options);
    }
  };
}

export class NativeCalendarBridge {
  constructor() { this.original = null; this.signature = ""; }
  install(binding) {
    if (!binding?.enabled) return this.restore();
    const signature = JSON.stringify([binding.definition, binding.offset]);
    if (signature === this.signature && CONFIG.time.worldCalendarClass?.khuzoeCalendar) return;
    if (!this.original) this.original = { config: clone(CONFIG.time.worldCalendarConfig), Class: CONFIG.time.worldCalendarClass, advance: game.time.advance, set: game.time.set, sync: game.time.sync };
    CONFIG.time.worldCalendarConfig = calendarConfig(binding.definition);
    CONFIG.time.worldCalendarClass = createCalendarClass(this.original.Class, binding.offset);
    if (!this.advance) {
      const original = this.original.advance;
      this.advance = function(delta, options) {
        return original.call(this, typeof delta === "number" ? delta : this.calendar.elapsedSeconds(delta), options);
      };
      game.time.advance = this.advance;
    }
    if (!this.set) {
      const original = this.original.set;
      this.set = function(time, options) {
        // Unlike componentsToTime, GameTime.set always means an absolute date,
        // including partial objects with no month metadata.
        return original.call(this, typeof time === "number" ? time : this.calendar.dateComponentsToTime(time), options);
      };
      game.time.set = this.set;
    }
    if (!this.sync) {
      // Foundry v14's periodic sync can correct worldTime without an updateWorldTime hook.
      const original = this.original.sync, bridge = this;
      this.sync = async function sync(...args) {
        const before = bridge.lastWorldTime;
        const result = await original.apply(this, args);
        // A world-time update or another sync may have overtaken this reply.
        if (bridge.sync === sync && bridge.lastWorldTime !== before && this.worldTime !== bridge.lastWorldTime) {
          await original.apply(this, args);
        }
        if (bridge.sync === sync && this.worldTime !== bridge.lastWorldTime) {
          bridge.lastWorldTime = this.worldTime;
          Hooks.callAll(`${MODULE_ID}.clockSynchronized`, this.worldTime);
        }
        return result;
      };
      game.time.sync = this.sync;
    }
    game.time.initializeCalendar();
    this.lastWorldTime = game.time.worldTime;
    this.signature = signature;
    Hooks.callAll(`${MODULE_ID}.calendarChanged`, game.time.calendar);
    globalThis.dnd5e?.ui?.calendar?.render?.();
  }
  restore() {
    if (!this.original) return;
    if (CONFIG.time.worldCalendarClass?.khuzoeCalendar) {
      CONFIG.time.worldCalendarClass = this.original.Class;
      CONFIG.time.worldCalendarConfig = this.original.config;
      game.time.initializeCalendar();
      Hooks.callAll(`${MODULE_ID}.calendarChanged`, game.time.calendar);
    }
    if (game.time.advance === this.advance) game.time.advance = this.original.advance;
    if (game.time.set === this.set) game.time.set = this.original.set;
    if (game.time.sync === this.sync) game.time.sync = this.original.sync;
    this.original = null; this.advance = null; this.set = null; this.sync = null; this.signature = "";
  }
}

export function compatibilityNotices(definition, modules = game.modules) {
  const active = (id) => modules.get(id)?.active;
  const notices = [];
  for (const id of ["foundryvtt-simple-calendar", "foundryvtt-simple-calendar-reborn", "calendaria", "simple-timekeeping", "seasons-and-stars"]) if (active(id)) notices.push({ blocking: true, text: `${modules.get(id).title || id} è attivo: scegli un solo gestore del calendario prima di collegare l'orologio.` });
  if (active("smalltime") && (definition.timeSystem.hoursPerDay !== 24 || definition.timeSystem.minutesPerHour !== 60)) notices.push({ blocking: false, text: "SmallTime non supporta questo giorno personalizzato: ora e oscurità collegate possono divergere. Usa l'orologio Khuzoe e disattiva il collegamento dell'oscurità di SmallTime." });
  if (units(definition).day !== 86400) {
    const names = ["monks-active-tiles", "monks-enhanced-journal"].filter(active).map((id) => modules.get(id).title || id);
    if (names.length) notices.push({ blocking: false, text: `Il giorno ha una durata personalizzata. Verifica le funzioni giornaliere di: ${names.join(", ")}.` });
  }
  return notices;
}
