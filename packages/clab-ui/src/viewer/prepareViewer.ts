import { TopologyParser } from "../core/parsing/TopologyParser";
import { applyGraphLabelMigrations } from "../core/parsing/GraphLabelMigrator";
import type { TopologySnapshot } from "../core/types/messages";
import type { TopologyAnnotations } from "../core/types/topology";
import { isRecord } from "../core/utilities/typeHelpers";
import { createNewLabAnnotations } from "../core/annotations/types";
import { migrateGeneratedNetworkNodeAnnotations } from "../core/io/TopologyIO";
import { getLabName } from "../core/parsing/utils";
import { createRuntimeContainerDataProvider } from "../topology/runtime";
import { parseViewerSource } from "./describeTopology";
import { isViewerRuntime } from "./options";
import { runtimeContainers } from "./runtimeContainers";
import type { ViewerRuntime } from "./publicTypes";
import { buildEdgeAnnotationLookup, findEdgeAnnotationInLookup } from "../annotations/edgeAnnotations";
import { DEFAULT_ENDPOINT_LABEL_OFFSET, parseEndpointLabelOffset } from "../annotations/endpointLabelOffset";

function isAnnotations(value: unknown): value is TopologyAnnotations {
  if (!isRecord(value)) return false;
  const arrays = ["nodeAnnotations", "networkNodeAnnotations", "edgeAnnotations", "aliasEndpointAnnotations", "groupStyleAnnotations", "freeTextAnnotations", "freeShapeAnnotations", "trafficRateAnnotations", "scriptButtonAnnotations"];
  return arrays.every(key => value[key] === undefined || (Array.isArray(value[key]) && value[key].every(isRecord))) &&
    (value.viewerSettings === undefined || isRecord(value.viewerSettings));
}

/** Distance between two nodes set next to a saved layout. */
const UNSAVED_NODE_GAP = 120;

/**
 * A saved layout may be older than the topology. Nodes it holds no position for go in rows
 * below it instead of on top of each other at the origin. A topology without any saved
 * position is left as it is, for the layout the viewer was asked for.
 */
function placeUnsavedNodes<T extends { id: string; type?: string; position: { x: number; y: number } }>(
  nodes: T[],
  annotations: TopologyAnnotations
): T[] {
  const saved = new Map<string, { x: number; y: number }>();
  for (const annotation of [...(annotations.nodeAnnotations ?? []), ...(annotations.networkNodeAnnotations ?? [])]) {
    const position: unknown = annotation.position;
    if (isRecord(position) && typeof position.x === "number" && typeof position.y === "number") {
      saved.set(annotation.id, { x: position.x, y: position.y });
    }
  }
  const placed: { x: number; y: number }[] = [];
  const unsaved = new Map<string, number>();
  for (const node of nodes) {
    const position = saved.get(node.id);
    if (position !== undefined) placed.push(position);
    else if (node.type === "topology-node" || node.type === "network-node") unsaved.set(node.id, unsaved.size);
  }
  if (placed.length === 0 || unsaved.size === 0) return nodes;
  const left = Math.min(...placed.map(position => position.x));
  const right = Math.max(...placed.map(position => position.x));
  const bottom = Math.max(...placed.map(position => position.y));
  const perRow = Math.floor((right - left) / UNSAVED_NODE_GAP) + 1;
  return nodes.map(node => {
    const index = unsaved.get(node.id);
    if (index === undefined) return node;
    return {
      ...node,
      position: {
        x: left + (index % perRow) * UNSAVED_NODE_GAP,
        y: bottom + (Math.floor(index / perRow) + 1) * UNSAVED_NODE_GAP
      }
    };
  });
}

/** What is known of the lab: it runs, it is not deployed, or nobody said. */
function deploymentStateOf(runtime: ViewerRuntime | null | undefined): TopologySnapshot["deploymentState"] {
  if (runtime === undefined) return "unknown";
  return runtime === null ? "undeployed" : "deployed";
}

/**
 * The same graph parser and legacy graph labels as the editor, with no host or file I/O.
 * With a runtime the lab counts as deployed: nodes carry their state and links that of their ends.
 * With null it is known not to be deployed, and without one its state is not known.
 */
export function prepareViewer(yaml: string, annotationsSource?: string, runtime?: ViewerRuntime | null) {
  if (runtime !== undefined && runtime !== null && !isViewerRuntime(runtime)) {
    throw new Error("The lab state must be an object with a nodes list, each node with a name and a state");
  }
  const { topology, description, links } = parseViewerSource(yaml);
  const value: unknown = annotationsSource !== undefined && annotationsSource.trim() !== "" ? JSON.parse(annotationsSource) : createNewLabAnnotations();
  if (!isAnnotations(value)) throw new Error("Topology annotations must be a JSON object with annotation arrays");
  migrateGeneratedNetworkNodeAnnotations(value, new Set(Object.keys(topology.topology?.nodes ?? {})));
  // The state names its nodes, not their lab: file every node under the name the parser looks them up with.
  const labName = String(getLabName(topology));
  const parsed = TopologyParser.parseToReactFlowFromParsed(topology, {
    annotations: value,
    ...(runtime ? { labName, containerDataProvider: createRuntimeContainerDataProvider(runtimeContainers(runtime, topology, labName)) } : {})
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
    nodes: placeUnsavedNodes(parsed.topology.nodes, annotations),
    edges,
    annotations,
    yamlFileName: "topology.clab.yml",
    annotationsFileName: "topology.clab.yml.annotations.json",
    yamlContent: yaml,
    annotationsContent: annotationsSource ?? "{}",
    labName: parsed.labName,
    mode: "view",
    deploymentState: deploymentStateOf(runtime),
    canUndo: false,
    canRedo: false
  };
  return { snapshot, description, links };
}
