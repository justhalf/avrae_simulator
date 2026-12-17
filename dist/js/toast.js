// Only transient notices receive this behaviour. Workspace recovery stays available.
export function bindToast(row) {
  const lifetime = 4700;
  const expires = Date.now() + lifetime;
  const remove = () => row.remove();
  let timer = setTimeout(remove, lifetime);
  let drag;

  row.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
  });
  row.addEventListener("pointerdown", event => {
    if (drag || !event.isPrimary || event.button !== 0 || row.dataset.dismissing) return;
    event.preventDefault();
    row.setPointerCapture(event.pointerId);
    clearTimeout(timer);
    row.dataset.dragging = "true";
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY};
  });

  function distance(event) {
    const dx = event.clientX - drag.x;
    return Math.abs(dx) > 1.5 * Math.abs(event.clientY - drag.y) ? dx : 0;
  }

  row.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    row.style.transform = `translateX(${distance(event)}px)`;
  });

  function finish(event) {
    if (drag?.id !== event.pointerId) return;
    const dx = event.type === "pointerup" ? distance(event) : 0;
    drag = undefined;
    delete row.dataset.dragging;
    const dismiss = Math.abs(dx) >= Math.max(28, Math.min(60, row.offsetWidth / 4));
    if (dismiss) {
      row.dataset.dismissing = "true";
      row.style.opacity = "0";
      row.style.transform = `translateX(${dx + Math.sign(dx) * 48}px)`;
    } else {
      row.style.transform = "";
    }
    // Keep the pointer target alive through the final click, even on a long press.
    timer = setTimeout(remove, dismiss ? 150 : Math.max(150, expires - Date.now()));
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    row.addEventListener(type, finish);
  }
}
