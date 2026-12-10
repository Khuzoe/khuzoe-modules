import { MODULE_ID } from "./calendar-math.mjs";

// SmallTime's 24-hour UI reads raw world seconds. Adapt that read to the native
// calendar epoch, without editing SmallTime or claiming support for its custom-day UI.
export function adaptSmallTime(Helpers) {
  const original = Helpers?.getWorldTimeSecondsOfDay;
  if (typeof original !== "function" || original.khuzoeCalendar) return;
  function secondsOfDay(...args) {
    const calendar = globalThis.game?.time?.calendar;
    const days = calendar?.days;
    if (calendar?.constructor?.khuzoeCalendar && days?.hoursPerDay === 24 && days?.minutesPerHour === 60 && days?.secondsPerMinute === 60) {
      const time = calendar.timeToComponents(game.time.worldTime);
      return Math.trunc(time.hour * 3600 + time.minute * 60 + time.second);
    }
    return original.apply(this, args);
  }
  secondsOfDay.khuzoeCalendar = true;
  Helpers.getWorldTimeSecondsOfDay = secondsOfDay;
}

// SmallTime's normal time-change handler can also change scene darkness and write a world setting.
// A recovered server time or a new calendar offset only needs to refresh the local display.
export function refreshSmallTimeDisplay(Helpers) {
  const app = game.modules.get("smalltime")?.myApp;
  if (!app?.rendered) return;
  const seconds = Helpers.getWorldTimeSecondsOfDay();
  const minutes = Math.floor(seconds / 60);
  const display = app.constructor.convertTimeIntegerToDisplay(minutes);
  app.currentTime = minutes;
  const text = (selector, value) => {
    const node = app.element.querySelector(selector);
    if (node) node.textContent = value;
  };
  text("#hourString", display.hours);
  text("#minuteString", display.minutes);
  text("#secondString", String(seconds % 60).padStart(2, "0"));
  text("#dateDisplay", Helpers.getDate(game.settings.get("smalltime", "date-format")));
  const slider = app.element.querySelector("#timeSlider");
  if (slider) slider.value = String(minutes);
}

export async function installSmallTimeAdapter() {
  if (!game.modules.get("smalltime")?.active) return;
  const { Helpers } = await import("../../smalltime/scripts/helpers.mjs");
  if (typeof Helpers?.getWorldTimeSecondsOfDay !== "function") throw new Error("Questa versione di SmallTime non espone il lettore dell'ora compatibile.");
  adaptSmallTime(Helpers);
  const refresh = () => refreshSmallTimeDisplay(Helpers);
  Hooks.on(`${MODULE_ID}.calendarChanged`, refresh);
  Hooks.on(`${MODULE_ID}.clockSynchronized`, refresh);
  if (game.time.calendar.constructor.khuzoeCalendar) refresh();
}
