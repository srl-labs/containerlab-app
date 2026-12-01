import assert from "node:assert/strict";
import test from "node:test";
import { prepareViewer } from "./prepareViewer";

test("legacy graph labels retain positions and icons without a host session", () => {
  const { snapshot } = prepareViewer(`name: legacy
topology:
  nodes:
    router:
      kind: linux
      labels: {graph-posX: "140", graph-posY: "280", graph-icon: spine}
`);
  assert.deepEqual(snapshot.nodes[0].position, { x: 140, y: 280 });
  assert.equal(snapshot.nodes[0].data.role, "spine");
  assert.deepEqual(snapshot.annotations.nodeAnnotations?.[0].position, { x: 140, y: 280 });
});

test("saved link label offsets override the global value, including explicitly disabled offsets", () => {
  const yaml = `name: labels
topology:
  nodes: {a: {kind: linux}, b: {kind: linux}}
  links:
    - endpoints: [a:eth1, b:eth1]
    - endpoints: [a:eth2, b:eth2]
`;
  const { snapshot } = prepareViewer(yaml, JSON.stringify({
    viewerSettings: { endpointLabelOffset: 55 },
    edgeAnnotations: [
      { source: "a", target: "b", sourceEndpoint: "eth1", targetEndpoint: "eth1", endpointLabelOffset: 45 },
      { source: "a", target: "b", sourceEndpoint: "eth2", targetEndpoint: "eth2", endpointLabelOffsetEnabled: false }
    ]
  }));
  assert.equal(snapshot.edges[0].data?.endpointLabelOffset, 45);
  assert.equal(snapshot.edges[1].data?.endpointLabelOffset, 0);
  assert.equal(snapshot.edges[1].data?.endpointLabelOffsetEnabled, false);
});

test("invalid annotation collections fail with an actionable error", () => {
  const yaml = "topology: {nodes: {a: {kind: linux}}}";
  for (const annotations of ["null", "[]", '{"nodeAnnotations":{}}', '{"nodeAnnotations":[null]}', '{"viewerSettings":[]}']) {
    assert.throws(() => prepareViewer(yaml, annotations), /Topology annotations must be/);
  }
});

test("topologies without annotations show boxed nodes, saved annotations keep their style", () => {
  const yaml = "name: style\ntopology:\n  nodes: {a: {kind: linux}}\n";
  assert.equal(prepareViewer(yaml).snapshot.annotations.viewerSettings?.nodeStyle, "boxed");
  assert.equal(prepareViewer(yaml, "{}").snapshot.annotations.viewerSettings?.nodeStyle, undefined);
});

test("a runtime marks the lab deployed and gives nodes and links their state", () => {
  const yaml = `name: live
topology:
  nodes: {a: {kind: linux}, b: {kind: linux}, c: {kind: linux}}
  links:
    - endpoints: [a:eth1, b:eth1]
    - endpoints: [b:eth2, c:eth1]
`;
  const { snapshot } = prepareViewer(yaml, undefined, {
    nodes: [
      { name: "a", state: "running", status: "Up 2 minutes (healthy)", ipv4Address: "172.20.20.2/24", interfaces: [{ name: "eth1", state: "up" }] },
      // A host may name a node by its container.
      { name: "clab-live-b", state: "exited", interfaces: [{ name: "eth1", state: "up" }, { name: "eth2", state: "down" }] }
    ]
  });
  const node = (id: string) => snapshot.nodes.find(candidate => candidate.id === id)?.data as { state?: string; extraData?: Record<string, unknown> };
  assert.equal(snapshot.deploymentState, "deployed");
  assert.equal(node("a").state, "running");
  assert.equal(node("a").extraData?.status, "Up 2 minutes (healthy)");
  assert.equal(node("a").extraData?.mgmtIpv4Address, "172.20.20.2");
  assert.equal(node("b").state, "exited");
  assert.equal(node("c").state, "", "a node the runtime does not list has no state");
  assert.equal(snapshot.edges[0].data?.linkStatus, "up");
  assert.equal(snapshot.edges[1].data?.linkStatus, undefined, "a link needs the state of both ends");
});

test("a lab whose name is not text still gets the state of its nodes", () => {
  const { snapshot } = prepareViewer("name: 2026\ntopology:\n  nodes: {a: {kind: linux}}\n", undefined, { nodes: [{ name: "a", state: "running" }] });
  assert.equal((snapshot.nodes[0].data as { state?: string }).state, "running");
});

test("a state that is not a list of named nodes fails with an actionable error", () => {
  const yaml = "topology: {nodes: {a: {kind: linux}}}";
  for (const runtime of [null, {}, { nodes: {} }, { nodes: [{ name: "a" }] }, { graphlive: [{ name: "clab-graphlive-a", state: "running" }] }]) {
    assert.throws(() => prepareViewer(yaml, undefined, runtime as never), /The lab state must be/);
  }
});

test("without a runtime the lab is not deployed and carries no state", () => {
  const { snapshot } = prepareViewer("name: docs\ntopology:\n  nodes: {a: {kind: linux}, b: {kind: linux}}\n  links:\n    - endpoints: [a:eth1, b:eth1]\n");
  assert.equal(snapshot.deploymentState, "undeployed");
  assert.equal((snapshot.nodes[0].data as { state?: string }).state, "");
  assert.equal(snapshot.edges[0].data?.linkStatus, undefined);
});
