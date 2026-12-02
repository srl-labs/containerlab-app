/* global describe, it, after, beforeEach */
import Module from "module";
import path from "path";

import { expect } from "chai";

const originalResolve = (Module as any)._resolveFilename;
(Module as any)._resolveFilename = function (
  request: string,
  parent: any,
  isMain: boolean,
  options: any
) {
  if (request === "vscode") {
    return path.join(__dirname, "..", "..", "helpers", "vscode-stub.js");
  }
  return originalResolve.call(this, request, parent, isMain, options);
};

import {
  eventStreamFor,
  handleEventLineForTests,
  resetForTests
} from "../../../src/services/containerlabEvents";
import { foldInternalContainers } from "../../../src/treeView/inspector";

function containerEvent(id: string, name: string, attributes: Record<string, string>): string {
  return JSON.stringify({
    type: "container",
    action: "running",
    actor_id: id,
    actor_name: `clab-demo-${name}`,
    attributes: {
      name: `clab-demo-${name}`,
      containerlab: "demo",
      "clab-node-name": name,
      "clab-node-longname": `clab-demo-${name}`,
      "clab-node-kind": "nokia_srlinux",
      "clab-topo-file": "/labs/demo.clab.yml",
      state: "running",
      status: "Up 2 hours",
      ...attributes
    }
  });
}

describe("inspector internal containers", () => {
  beforeEach(() => {
    resetForTests();
  });

  after(() => {
    (Module as any)._resolveFilename = originalResolve;
  });

  it("hides netns holders and gives their node the holder's addressing", () => {
    // SR Linux runs in the network namespace of a holder since containerlab 0.83.
    handleEventLineForTests(containerEvent("aaaaaaaaaaaa", "leaf1", { network: "unknown" }));
    handleEventLineForTests(
      containerEvent("bbbbbbbbbbbb", "leaf1-netns", {
        "clab-internal-node": "true",
        "clab-root-node-name": "leaf1",
        "clab-root-node-longname": "clab-demo-leaf1",
        network: "demo",
        mgmt_ipv4: "10.58.2.11/24",
        ports: "0.0.0.0:50022->22/tcp"
      })
    );
    handleEventLineForTests(containerEvent("cccccccccccc", "srv1", { mgmt_ipv4: "10.58.2.31/24" }));

    const labs = foldInternalContainers(eventStreamFor("local").getGroupedContainers());

    expect(labs.demo.map((container) => container.Names[0])).to.deep.equal([
      "clab-demo-leaf1",
      "clab-demo-srv1"
    ]);
    const [leaf1, srv1] = labs.demo;
    expect(leaf1.NetworkSettings.IPv4addr).to.equal("10.58.2.11");
    expect(leaf1.NetworkSettings.IPv4pLen).to.equal(24);
    expect(leaf1.NetworkName).to.equal("demo");
    expect(leaf1.Ports).to.deep.equal([{ port: 50022, protocol: "tcp" }]);
    expect(srv1.NetworkSettings.IPv4addr).to.equal("10.58.2.31");
    expect(Reflect.get(labs.demo, "topo-file")).to.equal("/labs/demo.clab.yml");
  });
});
