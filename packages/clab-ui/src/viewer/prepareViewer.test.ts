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

type NodeData = { state?: string; extraData?: Record<string, unknown> };
const nodeData = (snapshot: ReturnType<typeof prepareViewer>["snapshot"], id: string): NodeData =>
  snapshot.nodes.find(candidate => candidate.id === id)?.data as NodeData;

test("a state with null for the values it does not have is read like one that leaves them out", () => {
  const yaml = "name: nulls\ntopology:\n  nodes: {a: {kind: linux}, b: {kind: linux}}\n  links:\n    - endpoints: [a:eth1, b:eth1]\n";
  const { snapshot } = prepareViewer(yaml, undefined, {
    nodes: [
      { name: "a", state: "running", status: null, ipv4Address: null, ipv6Address: null, interfaces: null },
      { name: "b", state: "running", interfaces: [{ name: "eth1", state: "up", alias: null }] }
    ]
  });
  assert.equal(snapshot.deploymentState, "deployed");
  assert.equal(nodeData(snapshot, "a").state, "running");
  assert.equal(nodeData(snapshot, "a").extraData?.mgmtIpv4Address, "");
  assert.equal(nodeData(snapshot, "b").state, "running");
});

test("containers of a lab that runs under another name than its file gives still find their nodes", () => {
  const links = "  links:\n    - endpoints: [leaf1:eth1, spine-leaf1:eth1]\n";
  const nodes = "  nodes: {leaf1: {kind: linux}, spine-leaf1: {kind: linux}}\n";
  const runtime = (lab: string) => ({
    nodes: [
      { name: `clab-${lab}-leaf1`, state: "running", interfaces: [{ name: "eth1", state: "up" }] },
      { name: `clab-${lab}-spine-leaf1`, state: "exited", interfaces: [{ name: "eth1", state: "up" }] }
    ]
  });
  // A name read from the environment, and a lab deployed with --name.
  for (const [name, lab] of [["${LAB:=demo}", "demo"], ["fixed", "other"]]) {
    const { snapshot } = prepareViewer(`name: ${name}\ntopology:\n${nodes}${links}`, undefined, runtime(lab));
    assert.equal(nodeData(snapshot, "leaf1").state, "running", name);
    assert.equal(nodeData(snapshot, "spine-leaf1").state, "exited", "the longest node name a container ends with is its node");
    assert.equal(snapshot.edges[0].data?.linkStatus, "up", name);
  }
});

test("a container the lab name accounts for wins over one that only ends like the node", () => {
  const yaml = "name: live\ntopology:\n  nodes: {a: {kind: linux}}\n";
  const own = { name: "clab-live-a", state: "running" };
  const other = { name: "clab-other-a", state: "exited" };
  for (const nodes of [[own, other], [other, own]]) {
    assert.equal(nodeData(prepareViewer(yaml, undefined, { nodes }).snapshot, "a").state, "running");
  }
});

test("a distributed SR-SIM node takes its state from the containers of its components", () => {
  const yaml = (name: string) => `name: ${name}
topology:
  nodes:
    sr1:
      kind: nokia_srsim
      type: sr-7
      components: [{slot: A}, {slot: 1}]
    client: {kind: linux}
  links:
    - endpoints: ["sr1:1/1/c1/1", "client:eth1"]
`;
  const runtime = {
    nodes: [
      { name: "clab-dist-sr1-a", state: "running", ipv4Address: "172.20.20.5" },
      // The line card holds the port; the link asks the node, not one of its containers.
      { name: "clab-dist-sr1-1", state: "running", interfaces: [{ name: "e1-1-c1-1", state: "up" }] },
      { name: "clab-dist-client", state: "running", interfaces: [{ name: "eth1", state: "up" }] }
    ]
  };
  for (const name of ["dist", "${LAB:=dist}"]) {
    const { snapshot } = prepareViewer(yaml(name), undefined, runtime);
    assert.equal(nodeData(snapshot, "sr1").state, "running", name);
    assert.equal(nodeData(snapshot, "client").state, "running", name);
    assert.equal(snapshot.edges[0].data?.linkStatus, "up", name);
  }
});

test("a bridge is no container: the canvas draws it as a network, without a state", () => {
  const { snapshot } = prepareViewer(
    "name: br\ntopology:\n  nodes: {a: {kind: linux}, br1: {kind: bridge}}\n  links:\n    - endpoints: [a:eth1, br1:eth1]\n",
    undefined,
    { nodes: [{ name: "a", state: "running" }] }
  );
  assert.equal(snapshot.nodes.find(node => node.id === "a")?.type, "topology-node");
  assert.equal(snapshot.nodes.find(node => node.id === "br1")?.type, "network-node");
});

test("nodes a saved layout does not know are set below it, apart from each other", () => {
  const yaml = "name: grown\ntopology:\n  nodes: {leaf1: {kind: linux}, leaf2: {kind: linux}, spine1: {kind: linux}, spine2: {kind: linux}, spine3: {kind: linux}}\n";
  const annotations = JSON.stringify({
    nodeAnnotations: [{ id: "leaf1", position: { x: 100, y: 200 } }, { id: "leaf2", position: { x: 300, y: 260 } }]
  });
  const { snapshot } = prepareViewer(yaml, annotations);
  const position = (id: string) => snapshot.nodes.find(node => node.id === id)?.position;
  assert.deepEqual(position("leaf1"), { x: 100, y: 200 });
  assert.deepEqual(position("leaf2"), { x: 300, y: 260 });
  const added = ["spine1", "spine2", "spine3"].map(position);
  assert.equal(new Set(added.map(place => `${place?.x},${place?.y}`)).size, 3, "no two nodes share a place");
  for (const place of added) {
    assert.ok(place !== undefined && place.y > 260, "below the saved layout");
    assert.ok(place.x >= 100 && place.x <= 300, "within its width");
  }
  // Without any saved position the nodes are left to the layout the viewer was asked for.
  for (const node of prepareViewer(yaml).snapshot.nodes) assert.deepEqual(node.position, { x: 0, y: 0 });
});

test("a state that is not a list of named nodes fails with an actionable error", () => {
  const yaml = "topology: {nodes: {a: {kind: linux}}}";
  for (const runtime of [[], {}, { nodes: {} }, { nodes: [{ name: "a" }] }, { graphlive: [{ name: "clab-graphlive-a", state: "running" }] }]) {
    assert.throws(() => prepareViewer(yaml, undefined, runtime as never), /The lab state must be/);
  }
});

test("without a runtime the state of the lab is not known, with null it is not deployed; neither carries a state", () => {
  const yaml = "name: docs\ntopology:\n  nodes: {a: {kind: linux}, b: {kind: linux}}\n  links:\n    - endpoints: [a:eth1, b:eth1]\n";
  for (const [runtime, deploymentState] of [[undefined, "unknown"], [null, "undeployed"]] as const) {
    const { snapshot } = prepareViewer(yaml, undefined, runtime);
    assert.equal(snapshot.deploymentState, deploymentState);
    assert.equal((snapshot.nodes[0].data as { state?: string }).state, "");
    assert.equal(snapshot.edges[0].data?.linkStatus, undefined);
  }
});
