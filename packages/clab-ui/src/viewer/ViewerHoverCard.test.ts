import assert from "node:assert/strict";
import test from "node:test";
import { placeHoverCard } from "./ViewerHoverCard";

const card = { width: 260, height: 100 };
const viewport = { width: 1000, height: 600 };

test("the hover card goes beside its node, and on the other side when it does not fit there", () => {
  assert.deepEqual(placeHoverCard({ left: 100, right: 180, top: 200 }, card, viewport), { left: 194, top: 200 });
  // No room on the right: the card ends where the gap before the node begins.
  assert.deepEqual(placeHoverCard({ left: 800, right: 880, top: 200 }, card, viewport), { left: 526, top: 200 });
});

test("the hover card stays inside the window", () => {
  assert.deepEqual(placeHoverCard({ left: 100, right: 180, top: 560 }, card, viewport), { left: 194, top: 492 });
  assert.deepEqual(placeHoverCard({ left: 100, right: 180, top: -40 }, card, viewport), { left: 194, top: 8 });
  // A window narrower than the node and the card together keeps the card on screen.
  assert.deepEqual(placeHoverCard({ left: 100, right: 180, top: 20 }, card, { width: 300, height: 600 }), { left: 32, top: 20 });
});
