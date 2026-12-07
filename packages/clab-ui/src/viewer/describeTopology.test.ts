import assert from "node:assert/strict";
import test from "node:test";

import { describeTopology, parseViewerSource } from "./describeTopology";
import { prepareViewer } from "./prepareViewer";

test("source inspection uses parsed ranges and resolves defaults, kind images, and overrides", () => {
  const yaml = `name: test
topology:
  defaults: {kind: linux, image: alpine:3.23}
  kinds:
    nokia_srlinux: {image: srl:latest}
  nodes:
    'client:one': {}
    router:
      kind: nokia_srlinux
    explicit:
      kind: nokia_srlinux
      image: custom:1
  links:
    - endpoints: [router:e1-1, explicit:e1-1]
`;
  const description = describeTopology(yaml);
  assert.equal(description.links, 1);
  assert.deepEqual(description.nodes, [
    { id: "client:one", kind: "linux", image: "alpine:3.23", startLine: 7, endLine: 7 },
    { id: "router", kind: "nokia_srlinux", image: "srl:latest", startLine: 8, endLine: 9 },
    { id: "explicit", kind: "nokia_srlinux", image: "custom:1", startLine: 10, endLine: 12 }
  ]);
});

test("malformed, empty, and non-topology input produces a readable error", () => {
  for (const yaml of ["", "name: incomplete", "topology: {nodes: {}}", "topology: ["])
    assert.throws(() => describeTopology(yaml));
});

test("YAML aliases can provide node configuration without losing the source location", () => {
  const result = describeTopology(`name: aliases
settings: &linux {kind: linux, image: alpine:3.23}
topology:
  nodes:
    client: *linux
`);
  assert.deepEqual(result.nodes[0], {
    id: "client", kind: "linux", image: "alpine:3.23", startLine: 5, endLine: 5
  });
});

test("a link that is drawn is found in the source under the id of its edge", () => {
  const yaml = `name: links
topology:
  nodes:
    leaf1: {kind: linux}
    leaf2: {kind: linux}
  links:
    - endpoints: ["leaf1:eth1", "leaf2:eth1"]
    - endpoints: ["leaf1:eth2"]
    # an extended link spans the lines of its mapping
    - type: veth
      endpoints:
        - {node: leaf1, interface: eth3}
        - {node: leaf2, interface: eth3}
      mtu: 9000

    - type: host
      endpoint: {node: leaf2, interface: eth4}
      host-interface: veth-leaf2
`;
  const { description, links } = parseViewerSource(yaml);
  // The count is the one of the list; the link with one end is not drawn and takes no edge id.
  assert.equal(description.links, 4);
  assert.deepEqual([...links], [
    ["Clab-Link0", { endpoints: ["leaf1:eth1", "leaf2:eth1"], startLine: 7, endLine: 7 }],
    ["Clab-Link1", { endpoints: ["leaf1:eth3", "leaf2:eth3"], startLine: 10, endLine: 14 }],
    ["Clab-Link2", { endpoints: ["leaf2:eth4", "host:veth-leaf2"], startLine: 16, endLine: 18 }]
  ]);
  // The ids and the ends are the ones of the edges the graph draws.
  const { snapshot } = prepareViewer(yaml);
  assert.deepEqual(snapshot.edges.map(edge => edge.id), [...links.keys()]);
  for (const edge of snapshot.edges) {
    const ends = links.get(edge.id)?.endpoints.map(end => end.split(":")[0]);
    assert.deepEqual(ends?.slice(0, 1), [edge.source]);
  }
});

test("links written as a flow list or reached through an alias", () => {
  const flow = parseViewerSource(`name: flow
topology:
  nodes: {a: {kind: linux}, b: {kind: linux}}
  links: [{endpoints: ["a:eth1", "b:eth1"]},
          {endpoints: ["a:eth2", "b:eth2"]}]
`).links;
  assert.deepEqual([...flow.values()].map(link => [link.startLine, link.endLine]), [[4, 4], [5, 5]]);
  // A list behind an alias has no items of its own to point at: such a link is drawn, not located.
  const alias = parseViewerSource(`name: alias
wiring: &wiring
  - endpoints: ["a:eth1", "b:eth1"]
topology:
  nodes: {a: {kind: linux}, b: {kind: linux}}
  links: *wiring
`).links;
  assert.equal(alias.size, 0);
});
