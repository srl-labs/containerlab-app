import assert from "node:assert/strict";
import test from "node:test";

import type Docker from "dockerode";

import { inspectLabs } from "./inspect.ts";

function container(name: string, labels: Record<string, string>): Docker.ContainerInfo {
  return {
    Id: `${name}-0123456789ab`,
    Names: [`/${name}`],
    Image: "registry.srlinux.dev/pub/nokia_srsim:25.10.R2",
    State: "running",
    Status: "Up 1 minute",
    Labels: { containerlab: "srsimcap", "clab-node-kind": "nokia_srsim", ...labels },
    Ports: [],
    NetworkSettings: { Networks: {} }
  } as unknown as Docker.ContainerInfo;
}

test("inspect records name the topology node of a sub-container", async () => {
  // Labels of a distributed SR-SIM node (dist) and an integrated one (integ).
  const docker = {
    listContainers: async () => [
      container("clab-srsimcap-dist-a", { "clab-node-name": "dist-a", "clab-root-node-name": "dist" }),
      container("clab-srsimcap-integ", { "clab-node-name": "integ" })
    ]
  } as unknown as Docker;

  const labs = (await inspectLabs(docker, "srsimcap")) as unknown as Record<
    string,
    Array<{ name: string; nodeName: string; rootNodeName?: string }>
  >;

  assert.deepEqual(
    labs.srsimcap.map(({ name, nodeName, rootNodeName }) => ({ name, nodeName, rootNodeName })),
    [
      { name: "clab-srsimcap-dist-a", nodeName: "dist-a", rootNodeName: "dist" },
      { name: "clab-srsimcap-integ", nodeName: "integ", rootNodeName: undefined }
    ]
  );
});

test("inspect records leave out netns holders and give their node the holder's addressing", async () => {
  // SR Linux node leaf1 runs in the network namespace of leaf1-netns (containerlab 0.83+).
  const holder = container("clab-srsimcap-leaf1-netns", {
    "clab-node-name": "leaf1-netns",
    "clab-internal-node": "true",
    "clab-root-node-name": "leaf1",
    "clab-root-node-longname": "clab-srsimcap-leaf1"
  });
  Object.assign(holder, {
    HostConfig: { NetworkMode: "srsimcap" },
    NetworkSettings: { Networks: { srsimcap: { IPAddress: "10.58.2.11", IPPrefixLen: 24 } } },
    Ports: [{ IP: "0.0.0.0", PrivatePort: 22, PublicPort: 50022, Type: "tcp" }]
  });
  const docker = {
    listContainers: async () => [container("clab-srsimcap-leaf1", { "clab-node-name": "leaf1" }), holder]
  } as unknown as Docker;

  const labs = (await inspectLabs(docker, "srsimcap")) as unknown as Record<
    string,
    Array<{ name: string; ipv4_address: string; mgmt_network?: string; ports?: unknown[] }>
  >;

  assert.deepEqual(
    labs.srsimcap.map(({ name, ipv4_address, mgmt_network, ports }) => ({
      name,
      ipv4_address,
      mgmt_network,
      ports: ports?.length
    })),
    [{ name: "clab-srsimcap-leaf1", ipv4_address: "10.58.2.11/24", mgmt_network: "srsimcap", ports: 1 }]
  );
});
