import assert from "node:assert/strict";
import {test} from "node:test";
import {bindToast} from "../dist/js/toast.js";

function toast() {
  const row = Object.assign(new EventTarget(), {
    style: {}, dataset: {}, offsetWidth: 200,
    setPointerCapture(id) { this.captured = id; },
    remove() { this.removed = true; },
    fire(type, clientX = 0, clientY = 0, pointerId = 1) {
      const event = Object.assign(new Event(type, {cancelable: true, bubbles: true}), {
        pointerId, clientX, clientY, isPrimary: true, button: 0,
      });
      this.dispatchEvent(event);
      return event;
    },
  });
  bindToast(row);
  return row;
}

test("a toast consumes taps and honours its original expiry", t => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"]});
  const row = toast();
  t.mock.timers.tick(2000);
  assert.ok(row.fire("pointerdown").defaultPrevented);
  assert.equal(row.captured, 1);
  row.fire("pointerup", 3);
  const click = row.fire("click");
  assert.ok(click.defaultPrevented && click.cancelBubble);
  t.mock.timers.tick(2699);
  assert.ok(!row.removed);
  t.mock.timers.tick(1);
  assert.ok(row.removed);
});

test("both swipe directions dismiss only the captured toast", t => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"]});
  const next = toast();
  for (const dx of [-60, 60]) {
    const row = toast();
    row.fire("pointerdown", 100);
    row.fire("pointermove", 100 + dx, 3);
    assert.equal(row.style.transform, "translateX(" + dx + "px)");
    row.fire("pointerup", 200, 0, 2);
    assert.ok(!row.dataset.dismissing);
    row.fire("pointerup", 100 + dx, 3);
    row.fire("lostpointercapture");
    assert.equal(row.style.opacity, "0");
    t.mock.timers.tick(150);
    assert.ok(row.removed && !next.removed);
  }
});

test("vertical, cancelled and interrupted gestures restore the toast", t => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"]});
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) {
    const row = toast();
    row.fire("pointerdown");
    row.fire("pointermove", 80);
    row.fire(end, 80, end === "pointerup" ? 120 : 0);
    assert.equal(row.style.transform, "");
    t.mock.timers.tick(150);
    assert.ok(!row.removed);
  }
});

test("expiry during a press waits until the release click is absorbed", t => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"]});
  const row = toast();
  row.fire("pointerdown");
  t.mock.timers.tick(5000);
  row.fire("pointerup");
  assert.ok(!row.removed);
  assert.ok(row.fire("click").defaultPrevented);
  t.mock.timers.tick(150);
  assert.ok(row.removed);
});
