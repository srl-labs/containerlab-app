import { isDistributedSrosNode } from "../core/parsing/DistributedSrosMapper";
import { resolveNodeConfig } from "../core/parsing/NodeConfigResolver";
import { computeFullPrefix } from "../core/parsing/utils";
import type { ClabTopology } from "../core/types/topology";
import { isRecord } from "../core/utilities/typeHelpers";
import type { HostRuntimeContainer } from "../host/contracts";
import type { ViewerRuntime } from "./publicTypes";

/** What tells which entries of a state are the containers of a topology node. */
interface RuntimeTarget {
  name: string;
  kind: string;
  /** A distributed SR-SIM node runs one container for each component, named `<node>-<slot>`. */
  distributed: boolean;
}

/** The nodes of the topology by their name in lower case, which is how container names compare. */
function runtimeTargets(topology: ClabTopology): Map<string, RuntimeTarget> {
  const targets = new Map<string, RuntimeTarget>();
  for (const [name, node] of Object.entries(topology.topology?.nodes ?? {})) {
    const resolved = resolveNodeConfig(topology, isRecord(node) ? node : {});
    targets.set(name.toLowerCase(), { name, kind: resolved.kind ?? "", distributed: isDistributedSrosNode(resolved) });
  }
  return targets;
}

/** The node a name stands for: the node itself, or a component of a distributed node. */
function targetNamed(name: string, targets: Map<string, RuntimeTarget>): RuntimeTarget | undefined {
  const node = targets.get(name);
  if (node !== undefined) return node;
  const cut = name.lastIndexOf("-");
  const base = cut > 0 ? targets.get(name.slice(0, cut)) : undefined;
  return base?.distributed === true ? base : undefined;
}

/** A node name, or a container name the lab name in the topology file accounts for. */
function directTarget(name: string, prefix: string, targets: Map<string, RuntimeTarget>): RuntimeTarget | undefined {
  const direct = targetNamed(name, targets);
  if (direct !== undefined || prefix === "" || !name.startsWith(`${prefix}-`)) return direct;
  return targetNamed(name.slice(prefix.length + 1), targets);
}

/**
 * A lab may run under another name than its file gives: deployed with `--name`, or named from
 * an environment variable. Its containers still end in the node name; the longest one fits best.
 */
function suffixTarget(name: string, targets: Map<string, RuntimeTarget>): RuntimeTarget | undefined {
  const cut = name.lastIndexOf("-");
  const component = cut > 0 ? name.slice(0, cut) : "";
  let best: RuntimeTarget | undefined;
  for (const [key, target] of targets) {
    const fits = name.endsWith(`-${key}`) || (target.distributed && component.endsWith(`-${key}`));
    if (fits && (best === undefined || target.name.length > best.name.length)) best = target;
  }
  return best;
}

/** The lab state as the containers of the lab, which is what the graph parser reads it from. */
export function runtimeContainers(runtime: ViewerRuntime, topology: ClabTopology, labName: string): HostRuntimeContainer[] {
  const targets = runtimeTargets(topology);
  const prefix = computeFullPrefix(topology, labName).toLowerCase();
  const names = runtime.nodes.map(node => node.name.trim().toLowerCase());
  const direct = names.map(name => directTarget(name, prefix, targets));
  // A name the topology file accounts for wins over one that only ends like the node.
  const named = new Set(direct.map(target => target?.name));
  return runtime.nodes.map((node, index) => {
    const guess = direct[index] === undefined ? suffixTarget(names[index], targets) : undefined;
    const target = direct[index] ?? (guess !== undefined && !named.has(guess.name) ? guess : undefined);
    return {
      name: node.name,
      // The parser finds a container by its node, whatever the lab is called where it runs.
      nodeName: target?.name ?? node.name,
      labName,
      state: node.state,
      status: node.status ?? undefined,
      // The kind tells the parser which containers are the components of one distributed node.
      kind: target?.kind ?? "",
      image: "",
      ipv4Address: node.ipv4Address ?? "",
      ipv6Address: node.ipv6Address ?? "",
      interfaces: (node.interfaces ?? []).map(iface => ({
        name: iface.name, alias: iface.alias ?? "", mac: "", mtu: 0, state: iface.state, type: ""
      }))
    };
  });
}
