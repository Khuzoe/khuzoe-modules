// Keep diagnostics local. Never replace Foundry's notification service.
export const khuzoeLog = {
  info(message) { console.debug("Khuzoe |", message); },
  warn(message) { console.warn("Khuzoe |", message); },
  error(message) { console.error("Khuzoe |", message); }
};
