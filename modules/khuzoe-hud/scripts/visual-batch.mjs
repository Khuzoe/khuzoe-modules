// Only decoration is deferred. Commands, permissions and document updates
// do not await a frame. Keep one measurement per owner and paint after all
// reads, including when a popout uses its own animation clock.
const batches = new WeakMap();

export function paintTogether(element, read, owner = element) {
  const view = element.ownerDocument.defaultView;
  let batch = batches.get(view);
  if (!batch) {
    batch = new Map();
    batches.set(view, batch);
    let frame, timer;
    function flush() {
      if (batches.get(view) !== batch) return;
      batches.delete(view);
      view.clearTimeout(timer);
      view.cancelAnimationFrame(frame);
      const writes = [];
      for (const {element:el, read:measure} of batch.values()) {
        if (!el.isConnected) continue;
        try { measure(writes); }
        catch (error) { console.warn("Khuzoe HUD | Lettura chat", error); }
      }
      for (const write of writes) {
        try { write(); }
        catch (error) { console.warn("Khuzoe HUD | Aspetto chat", error); }
      }
    }
    frame = view.requestAnimationFrame(flush);
    timer = view.setTimeout(flush, 120);
  }
  batch.set(owner, {element, read});
}
