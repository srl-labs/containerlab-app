import assert from "node:assert/strict";
import test from "node:test";
import { isViewerOptions, isViewerRuntime, resolveViewerOptions } from "./options";

test("nodes without positions use the force layout unless the auto layout is asked for", () => {
  assert.equal(resolveViewerOptions().layout, "force");
  assert.equal(resolveViewerOptions({ layout: "auto" }).layout, "auto");
  assert.ok(isViewerOptions({ layout: "auto" }));
  assert.ok(isViewerOptions({ layout: "force" }));
  assert.ok(!isViewerOptions({ layout: "radial" }));
});

test("a runtime is a list of named nodes with a state", () => {
  assert.ok(isViewerRuntime({ nodes: [] }));
  assert.ok(isViewerRuntime({ nodes: [{ name: "a", state: "running" }] }));
  assert.ok(isViewerRuntime({
    nodes: [{ name: "a", state: "running", status: "Up", ipv4Address: "10.0.0.1", ipv6Address: "::1", interfaces: [{ name: "eth1", state: "up", alias: "e1-1" }] }]
  }));
  for (const runtime of [
    null, [], {}, { nodes: {} }, { nodes: [null] }, { nodes: [{ name: "a" }] }, { nodes: [{ state: "running" }] },
    { nodes: [{ name: "a", state: "running", ipv4Address: 1 }] },
    { nodes: [{ name: "a", state: "running", interfaces: [{ name: "eth1" }] }] },
    { nodes: [{ name: "a", state: "running", interfaces: {} }] }
  ]) {
    assert.ok(!isViewerRuntime(runtime), JSON.stringify(runtime));
  }
});
