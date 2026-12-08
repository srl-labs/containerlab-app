import "../types/assets";
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import type { NodeTypes } from "@xyflow/react";

import { applySnapshotToStores } from "../services/topologyHostSync";
import { useTopoViewerStore } from "../stores/topoViewerStore";
import { useGraphStore } from "../stores/graphStore";
import { useCanvasStore } from "../stores/canvasStore";
import { applyThemeVars } from "../theme/devTheme";
import { getRecordUnknown } from "../core/utilities/typeHelpers";

import type { MountViewerOptions as PublicMountViewerOptions, ViewerRuntime } from "./publicTypes";
import { prepareViewer } from "./prepareViewer";
import { ViewerCanvas, viewerNodeTypes } from "./ViewerCanvas";
import { resolveViewerOptions, type ViewerOptions } from "./options";
import "./viewer.css";

export interface MountViewerOptions extends PublicMountViewerOptions {
  viewerOptions?: ViewerOptions;
}

type Appearance = ViewerOptions["appearance"];

/** The topology on the canvas, kept to apply a new lab state or new colors to it. Direct mounts share stores. */
let mounted: { yaml: string; annotations?: string; runtime?: string; setAppearance?: (appearance: Appearance) => void } | null = null;

/**
 * Per-node annotation flags otherwise override React Flow's read-only canvas props. A viewer
 * asked to let its nodes be moved frees the devices and networks of the lab, nothing else.
 */
function lockNodes(nodeDrag: boolean): void {
  useGraphStore.getState().setNodes(nodes => nodes.map(node => ({
    ...node,
    draggable: nodeDrag && (node.type === "topology-node" || node.type === "network-node"),
    connectable: false,
    deletable: false
  })));
}

/**
 * The colors of the embedding page changed, as they do with its theme. The canvas is drawn with
 * them again and not only given new CSS variables: the frame of an icon is part of an image, in
 * an ink chosen for the background it sits on.
 */
export function setViewerAppearance(appearance: Appearance): void {
  mounted?.setAppearance?.(appearance);
}

/**
 * Puts the spotlight on nodes of the mounted topology, by their names: they stand out and the
 * rest fades. A text beside the topology points at the nodes it is about this way. Nodes that
 * are linked to each other, as those along a path, show the links between them; nodes that are
 * not, as a single one, show all of their links. Names the topology does not have are left out;
 * no names, or none it has, end the spotlight.
 */
export function setViewerHighlight(nodes?: readonly string[] | null): void {
  if (mounted === null) return;
  const graph = useGraphStore.getState();
  const known = new Set(graph.nodes.map(node => node.id));
  const spotlight = new Set((nodes ?? []).filter(id => known.has(id)));
  const between = graph.edges.some(edge => edge.source !== edge.target && spotlight.has(edge.source) && spotlight.has(edge.target));
  useCanvasStore.setState({ spotlight: spotlight.size > 0 ? { nodes: spotlight, between } : null });
}

/**
 * Node states only show for a lab whose state is known, deployed or not; a lab nobody tells
 * the state of keeps its documentation look.
 */
function showRuntimeBadges(stateKnown: boolean): void {
  useCanvasStore.setState(state => ({ nodeRenderConfig: { ...state.nodeRenderConfig, suppressRuntimeBadges: !stateKnown } }));
}

/**
 * Places nodes without saved positions with the layered layout of the apps. ELK is most of that
 * layout's code, so it is fetched only here; without it the force layout already applied stays.
 */
async function applyAutoLayout(isCurrent: () => boolean): Promise<void> {
  try {
    const { applyAutoLayout: layout } = await import("../components/canvas/layout/autoLayout");
    if (!isCurrent()) return;
    const graph = useGraphStore.getState();
    const { nodes, edges } = await layout(graph.nodes, graph.edges);
    if (!isCurrent()) return;
    // The lab state may have been replaced while the layout ran: keep the nodes and links that
    // are on the canvas now, and take from the layout only what it decides.
    const laidNodes = new Map(nodes.map(node => [node.id, node]));
    const laidEdges = new Map(edges.map(edge => [edge.id, edge]));
    graph.setNodes(current => current.map(node => {
      const laid = laidNodes.get(node.id);
      return laid === undefined ? node : { ...node, position: laid.position, data: { ...node.data, layer: laid.data.layer } };
    }));
    graph.setEdges(current => current.map(edge => {
      const laid = laidEdges.get(edge.id);
      return laid?.data === undefined ? edge : { ...edge, data: { ...edge.data, topologyType: laid.data.topologyType } };
    }));
  } catch (error) {
    console.warn("[clab-viewer] The auto layout could not be loaded; using the force layout.", error);
  }
}

/**
 * Shows a new state of the lab on the mounted topology: that of the deployed lab, null for a lab
 * that is not deployed, or none. Positions, the viewport and the selection stay; only what the
 * state decides is replaced.
 */
export function setViewerRuntime(runtime?: ViewerRuntime | null): void {
  if (mounted === null) return;
  const serialized = runtime === undefined ? undefined : JSON.stringify(runtime);
  if (serialized === mounted.runtime) return;
  const { snapshot } = prepareViewer(mounted.yaml, mounted.annotations, runtime);
  // Remember only a state that could be drawn: one that was refused has to be refused again.
  mounted.runtime = serialized;
  const nodeData = new Map(snapshot.nodes.map(node => [node.id, getRecordUnknown(node.data)]));
  const edgeData = new Map(snapshot.edges.map(edge => [edge.id, getRecordUnknown(edge.data)]));
  const graph = useGraphStore.getState();
  graph.setNodes(nodes => nodes.map(node => {
    const data = nodeData.get(node.id);
    return data === undefined ? node : { ...node, data: { ...node.data, state: data.state, extraData: data.extraData } };
  }));
  graph.setEdges(edges => edges.map(edge => {
    const data = edgeData.get(edge.id);
    return data === undefined ? edge : { ...edge, data: { ...edge.data, linkStatus: data.linkStatus, extraData: data.extraData } };
  }));
  useTopoViewerStore.getState().setDeploymentState(snapshot.deploymentState);
  showRuntimeBadges(runtime !== undefined);
}

/**
 * What the canvas shows of the lab: whether it is deployed, not deployed or of an unknown state,
 * and for a deployed lab the state of each node, matched to the topology by the parser.
 */
export function viewerNodeStates(): { deployed: boolean; deployment: "deployed" | "undeployed" | "unknown"; nodes: Record<string, string>[] } {
  // The stores keep the last topology after its viewer is gone; that one is on no canvas.
  const deployment = mounted === null ? "unknown" : useTopoViewerStore.getState().deploymentState;
  const deployed = deployment === "deployed";
  if (!deployed) return { deployed, deployment, nodes: [] };
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  const nodes = useGraphStore.getState().nodes.filter(node => node.type === "topology-node").map(node => {
    const extraData = getRecordUnknown(getRecordUnknown(node.data)?.extraData);
    return {
      id: node.id,
      state: text(extraData?.state),
      status: text(extraData?.status),
      ipv4Address: text(extraData?.mgmtIpv4Address),
      ipv6Address: text(extraData?.mgmtIpv6Address)
    };
  });
  return { deployed, deployment, nodes };
}

// Reuse the editor's parser, saved-layout normalization, and renderers without starting the
// editor, its host session, schema, commands, panels, or subscriptions.
export function mountViewer(container: Element, options: MountViewerOptions): Root {
  const { snapshot, description, links } = prepareViewer(options.yaml, options.annotations, options.runtime);
  const current: NonNullable<typeof mounted> = {
    yaml: options.yaml,
    annotations: options.annotations,
    runtime: options.runtime === undefined ? undefined : JSON.stringify(options.runtime)
  };
  mounted = current;
  useTopoViewerStore.setState(useTopoViewerStore.getInitialState());
  const needsLayout = applySnapshotToStores(snapshot);
  const resolved = resolveViewerOptions(options.viewerOptions, options.borderless);
  lockNodes(resolved.nodeDrag);
  useTopoViewerStore.setState({
    isLocked: true,
    selectedNode: null,
    selectedEdge: null,
    ...(resolved.linkStyle !== undefined ? { linkStyle: resolved.linkStyle } : {}),
    ...(resolved.linkCurvature !== undefined ? { linkCurvature: resolved.linkCurvature } : {})
  });
  useCanvasStore.setState({
    linkSourceNode: null,
    annotationHandlers: null,
    hoveredLink: null,
    spotlight: null,
    linkHoverHighlight: resolved.linkHover,
    nodeRenderConfig: { suppressLabels: !resolved.nodeLabels, suppressRuntimeBadges: options.runtime === undefined },
    edgeRenderConfig: {
      labelMode: resolved.linkLabels ?? useTopoViewerStore.getState().linkLabelMode,
      suppressLabels: false,
      suppressHitArea: false
    }
  });
  applyThemeVars(options.theme ?? "dark");
  const root = createRoot(container, { onUncaughtError: options.onError });
  // A selection is one thing: choosing a link lets go of the node, and the other way round.
  const select = (node: string | null, edge: string | null): void => {
    resolved.onNodeSelect?.(node);
    resolved.onLinkSelect?.(edge === null ? null : (links.get(edge) ?? null));
  };
  let viewerOptions = resolved;
  // What the canvas is drawn with, known once it may be drawn.
  let nodeTypes: NodeTypes | null = null;
  const render = (): void => {
    if (nodeTypes === null) return;
    root.render(<ViewerCanvas options={viewerOptions} nodeTypes={nodeTypes} onReady={() => options.onReady?.(description)} onSelect={select} />);
  };
  // A viewer that is gone takes no more states. Direct mounts share stores, so the topology is
  // only forgotten when no other viewer took its place.
  let unmounted = false;
  const unmount = root.unmount.bind(root);
  root.unmount = () => {
    unmounted = true;
    if (mounted === current) mounted = null;
    unmount();
  };
  // Colors the page does not name keep their value. A canvas not painted yet is painted with the new ones.
  current.setAppearance = appearance => {
    const named = Object.fromEntries(Object.entries(appearance ?? {}).filter(([, value]) => typeof value === "string" && value !== ""));
    viewerOptions = { ...viewerOptions, appearance: { ...viewerOptions.appearance, ...named } };
    if (!unmounted) render();
  };
  // Annotations become nodes when the snapshot is applied: ask the canvas, not the snapshot.
  const pending = viewerNodeTypes(useGraphStore.getState().nodes.map(node => node.type));
  const autoLayout = needsLayout && resolved.layout === "auto";
  if (!(pending instanceof Promise) && !autoLayout) {
    nodeTypes = pending;
    render();
    return root;
  }
  // The canvas is painted once, with every kind of node it has and on the layout it keeps. A
  // viewer unmounted or replaced while they load must not be drawn into, nor move the nodes of
  // the topology that follows.
  const isCurrent = (): boolean => !unmounted && mounted === current;
  void Promise.all([pending, autoLayout ? applyAutoLayout(isCurrent) : undefined]).then(([loaded]) => {
    if (!isCurrent()) return;
    if (autoLayout) lockNodes(resolved.nodeDrag);
    nodeTypes = loaded;
    render();
  }, (error: unknown) => {
    // Only the annotations can fail here: the auto layout falls back to the layout it replaces.
    if (isCurrent()) options.onError?.(error);
  });
  return root;
}
