import { TopologyParser } from "../core/parsing/TopologyParser";
import { applyGraphLabelMigrations } from "../core/parsing/GraphLabelMigrator";
import type { TopologySnapshot } from "../core/types/messages";
import type { TopologyAnnotations } from "../core/types/topology";
import { isRecord } from "../core/utilities/typeHelpers";
import { createNewLabAnnotations } from "../core/annotations/types";
import { migrateGeneratedNetworkNodeAnnotations } from "../core/io/TopologyIO";
import { getLabName } from "../core/parsing/utils";
import type { HostRuntimeContainer } from "../host/contracts";
import { createRuntimeContainerDataProvider } from "../topology/runtime";
import { parseViewerSource } from "./describeTopology";
import { isViewerRuntime } from "./options";
import type { ViewerRuntime } from "./publicTypes";
import { buildEdgeAnnotationLookup, findEdgeAnnotationInLookup } from "../annotations/edgeAnnotations";
import { DEFAULT_ENDPOINT_LABEL_OFFSET, parseEndpointLabelOffset } from "../annotations/endpointLabelOffset";

function isAnnotations(value: unknown): value is TopologyAnnotations {
  if (!isRecord(value)) return false;
  const arrays = ["nodeAnnotations", "networkNodeAnnotations", "edgeAnnotations", "aliasEndpointAnnotations", "groupStyleAnnotations", "freeTextAnnotations", "freeShapeAnnotations", "trafficRateAnnotations", "scriptButtonAnnotations"];
  return arrays.every(key => value[key] === undefined || (Array.isArray(value[key]) && value[key].every(isRecord))) &&
    (value.viewerSettings === undefined || isRecord(value.viewerSettings));
}

/** The lab state as the containers of the lab, which is what the graph parser reads it from. */
function runtimeContainers(runtime: ViewerRuntime, labName: string): HostRuntimeContainer[] {
  return runtime.nodes.map(node => ({
    name: node.name,
    nodeName: node.name,
    labName,
    state: node.state,
    status: node.status,
    kind: "",
    image: "",
    ipv4Address: node.ipv4Address ?? "",
    ipv6Address: node.ipv6Address ?? "",
    interfaces: (node.interfaces ?? []).map(iface => ({
      name: iface.name, alias: iface.alias ?? "", mac: "", mtu: 0, state: iface.state, type: ""
    }))
  }));
}

/**
 * The same graph parser and legacy graph labels as the editor, with no host or file I/O.
 * With a runtime the lab counts as deployed: nodes carry their state and links that of their ends.
 */
export function prepareViewer(yaml: string, annotationsSource?: string, runtime?: ViewerRuntime) {
  if (runtime !== undefined && !isViewerRuntime(runtime)) {
    throw new Error("The lab state must be an object with a nodes list, each node with a name and a state");
  }
  const { topology, description } = parseViewerSource(yaml);
  const value: unknown = annotationsSource !== undefined && annotationsSource.trim() !== "" ? JSON.parse(annotationsSource) : createNewLabAnnotations();
  if (!isAnnotations(value)) throw new Error("Topology annotations must be a JSON object with annotation arrays");
  migrateGeneratedNetworkNodeAnnotations(value, new Set(Object.keys(topology.topology?.nodes ?? {})));
  // The state names its nodes, not their lab: file every node under the name the parser looks them up with.
  const labName = String(getLabName(topology));
  const parsed = TopologyParser.parseToReactFlowFromParsed(topology, {
    annotations: value,
    ...(runtime ? { labName, containerDataProvider: createRuntimeContainerDataProvider(runtimeContainers(runtime, labName)) } : {})
  });
  const annotations = applyGraphLabelMigrations(value, parsed.graphLabelMigrations);
  const edgeAnnotations = buildEdgeAnnotationLookup(annotations.edgeAnnotations);
  const defaultOffset = parseEndpointLabelOffset(annotations.viewerSettings?.endpointLabelOffset) ?? DEFAULT_ENDPOINT_LABEL_OFFSET;
  const edges = parsed.topology.edges.map(edge => {
    const data = edge.data;
    if (data === undefined) return edge;
    const annotation = findEdgeAnnotationInLookup(edgeAnnotations, {
      id: edge.id, source: edge.source, target: edge.target,
      sourceEndpoint: data.sourceEndpoint, targetEndpoint: data.targetEndpoint
    });
    const enabled = annotation?.endpointLabelOffsetEnabled ?? true;
    return {
      ...edge,
      data: {
        ...data,
        endpointLabelOffsetEnabled: enabled,
        endpointLabelOffset: enabled ? (parseEndpointLabelOffset(annotation?.endpointLabelOffset) ?? defaultOffset) : 0
      }
    };
  });
  const snapshot: TopologySnapshot = {
    revision: 1,
    ...parsed.topology,
    edges,
    annotations,
    yamlFileName: "topology.clab.yml",
    annotationsFileName: "topology.clab.yml.annotations.json",
    yamlContent: yaml,
    annotationsContent: annotationsSource ?? "{}",
    labName: parsed.labName,
    mode: "view",
    deploymentState: runtime ? "deployed" : "undeployed",
    canUndo: false,
    canRedo: false
  };
  return { snapshot, description };
}
