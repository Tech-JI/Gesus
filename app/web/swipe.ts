// Keep vertical scrolling, multi-touch and controls with their own gestures
// native. A completed swipe must never also tap the link underneath it.
export function swipe(
  root: HTMLElement,
  accepts: (event: PointerEvent) => boolean,
  commit: (dx: number) => void,
  drag?: (dx: number) => void,
) {
  let start: PointerEvent | undefined,
    blockClick = false;
  const reset = () => {
    if (start) drag?.(0);
    start = undefined;
  };
  root.addEventListener("pointerdown", (e) => {
    reset();
    blockClick = false;
    if (e.isPrimary && e.pointerType === "touch" && accepts(e)) start = e;
  });
  root.addEventListener("pointercancel", reset);
  // A native fling can consume the tap immediately following a fast swipe.
  root.addEventListener(
    "touchmove",
    (event) => {
      if (!start || !event.cancelable || event.touches.length !== 1) return;
      const point = event.touches[0];
      const dx = Math.abs(point.clientX - start.clientX);
      if (dx > 6 && dx > 2 * Math.abs(point.clientY - start.clientY))
        event.preventDefault();
    },
    { passive: false },
  );
  root.addEventListener("pointermove", (e) => {
    if (!start || start.pointerId !== e.pointerId) return;
    const x = e.clientX - start.clientX,
      y = e.clientY - start.clientY;
    if (Math.abs(y) > Math.max(12, Math.abs(x))) return reset();
    if (Math.abs(x) > 10) drag?.(x);
  });
  root.addEventListener("pointerup", (e) => {
    if (!start || start.pointerId !== e.pointerId) return;
    const x = e.clientX - start.clientX,
      y = e.clientY - start.clientY;
    reset();
    if (Math.abs(x) < 54 || Math.abs(x) < Math.abs(y) * 2) return;
    blockClick = true;
    commit(x);
  });
  root.addEventListener(
    "click",
    (e) => {
      if (!blockClick || !e.detail) return;
      blockClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}

// Keep pan-y enabled. A WebView can cancel the pointer stream as soon as
// vertical scrolling starts, so claim only a deliberate downward touch.
export function pullDown(
  root: HTMLElement,
  accepts: (target: Element) => boolean,
  drag: (progress: number) => void,
  commit: () => void,
) {
  let start: Touch | undefined;
  let progress = 0;
  function reset() {
    start?.target.removeEventListener("touchend", finish);
    start?.target.removeEventListener("touchcancel", reset);
    if (progress) drag(0);
    start = undefined;
    progress = 0;
  }
  function finish() {
    const target = start?.target as Element;
    const done = progress === 1 && root.contains(target) && accepts(target);
    reset();
    if (done) commit();
  }
  document.addEventListener(
    "touchstart",
    (event) => {
      reset();
      const target = event.target as Element;
      if (
        event.touches.length === 1 &&
        root.contains(target) &&
        accepts(target)
      ) {
        start = event.touches[0];
        // Back or a dashboard update may detach the target before lift.
        start.target.addEventListener("touchend", finish);
        start.target.addEventListener("touchcancel", reset);
      }
    },
    { passive: true, capture: true },
  );
  root.addEventListener(
    "touchmove",
    (event) => {
      if (!start) return;
      const point = event.touches[0];
      if (
        !event.cancelable ||
        event.touches.length !== 1 ||
        point.identifier !== start.identifier
      )
        return reset();
      const dx = Math.abs(point.clientX - start.clientX);
      const dy = point.clientY - start.clientY;
      if (Math.max(dx, Math.abs(dy)) < 8 && !progress) return;
      if (dy <= 0 || dx * 2 > dy) return reset();
      event.preventDefault();
      progress = Math.min(1, dy / 76);
      drag(progress);
    },
    { passive: false },
  );
  window.addEventListener("blur", reset);
  document.addEventListener("visibilitychange", reset);
}
