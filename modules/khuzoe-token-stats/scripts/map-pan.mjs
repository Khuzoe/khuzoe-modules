// Foundry 14 limits pointer moves by the length of the previous ticker step.
// With a high refresh display this can discard all input for the next render.
// Only batch the map's own right-mouse drag, never a placeable or a left drag.
export function installMapPan(board) {
  const manager=board?.mouseInteractionManager;
  const {stage,app}=board ?? {};
  const ticker=app?.ticker, actions=manager?.callbacks;
  const move=actions?.dragRightMove, drop=actions?.dragRightDrop;
  if (!stage?.on || !ticker?.addOnce || !manager?.states || manager.layer!==stage ||
      typeof move!=="function" || typeof drop!=="function" || !Number.isFinite(manager.dragTime)) return;

  let pending,gesture;
  const active=()=>board.ready && !stopped && board.currentMouseManager===manager
    && manager._dragRight && manager.state===manager.states.DRAG && !manager.interactionData.cancelled
    && actions.dragRightMove===queue && actions.dragRightDrop===release;
  const right=e=>e.pointerType==="mouse" && e.buttons===2;
  let stopped=false;

  // This listener precedes the native drag listener, installed on mouse down.
  // Leave click, threshold, permissions, coordinate conversion and the original
  // pan callback to Foundry. Replace only the interval on an established drag.
  function sample(e) {
    if (right(e) && gesture===manager.interactionData && active() && ticker.started) manager.dragTime=0;
  }
  function free(record) {
    const {event}=record;
    delete event.interactionData;
    event.manager.freeEvent(event);
  }
  function clear() {
    gesture=null;
    if (!pending) return;
    ticker.remove(flush);
    free(pending);
    pending=null;
  }
  function apply(record) {
    try {
      // Ignore a sample superseded by a wheel zoom, another camera move or
      // cancellation. The pooled PIXI event was cloned before dispatch ended.
      if (record.data!==manager.interactionData || record.data.cancelled || !board.ready ||
          stage.scale.x!==record.scale || stage.pivot.x!==record.x || stage.pivot.y!==record.y) return;
      return move.call(record.target,record.event);
    } finally { free(record); }
  }
  function flush() {
    if (!pending) return;
    const record=pending;
    pending=null;
    if (active()) apply(record);
    else {gesture=null;free(record);}
  }
  function queue(e) {
    if (active() && ticker.started) {
      // Canvas.pan also synthesizes a pointermove to refresh hover state.
      if (gesture===e.interactionData && !e.buttons && e.nativeEvent?.isTrusted===false) return;
      const data=e.interactionData;
      if (right(e) && data?.destination?.clone && e.manager?.clonePointerEvent && e.manager.freeEvent) {
        const event=e.manager.clonePointerEvent(e);
        event.interactionData={...data,destination:data.destination.clone()};
        gesture=data;
        if (pending) free(pending);
        else ticker.addOnce(flush,undefined,75);
        pending={event,target:this,data,x:stage.pivot.x,y:stage.pivot.y,scale:stage.scale.x};
        return;
      }
    }
    clear();
    return move.call(this,e);
  }
  function release(e) {
    // Foundry changes the state to DROP and replaces destination on pointerup.
    // Deliver the last approved movement once, before the original drop.
    if (pending && e.button===2 && e.type!=="pointercancel" && !stopped && board.currentMouseManager===manager) {
      ticker.remove(flush);
      const record=pending;
      pending=null;
      apply(record);
    }
    clear();
    return drop.call(this,e);
  }
  actions.dragRightMove=queue;
  actions.dragRightDrop=release;
  stage.on("pointermove",sample);
  const win=app.view?.ownerDocument?.defaultView;
  win?.addEventListener("blur",clear);
  win?.addEventListener("pointercancel",clear,true);
  return ()=>{
    stopped=true;
    clear();
    stage.off("pointermove",sample);
    win?.removeEventListener("blur",clear);
    win?.removeEventListener("pointercancel",clear,true);
    if (actions.dragRightMove===queue) actions.dragRightMove=move;
    if (actions.dragRightDrop===release) actions.dragRightDrop=drop;
  };
}
