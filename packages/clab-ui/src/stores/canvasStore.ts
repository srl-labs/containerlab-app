/**
 * canvasStore - Zustand store for canvas-scoped state
 *
 * Manages link creation, render config, and annotation handlers.
 * Edge info (parallel/loop) is computed separately as derived data.
 */
import { createWithEqualityFn } from "zustand/traditional";
import type { Edge, Node } from "@xyflow/react";

import type { AnnotationHandlers, EdgeLabelMode } from "../components/canvas/types";
import type { NodeBoxAppearance } from "../core/types/topology";

interface EdgeRenderConfig {
  labelMode: EdgeLabelMode;
  suppressLabels: boolean;
  suppressHitArea: boolean;
}

interface NodeRenderConfig {
  suppressLabels: boolean;
  suppressRuntimeBadges?: boolean;
  /** Zoomed out too far for the CPU badge to read */
  suppressCpuBadges?: boolean;
}

/** Box look the node editor shows on one node before it is applied */
interface NodeBoxPreview {
  nodeId: string;
  box: NodeBoxAppearance | undefined;
}

/** Link under the pointer, with the two nodes it joins */
interface HoveredLink {
  id: string;
  source: string;
  target: string;
}

export type LinkHoverState = "none" | "hovered" | "dimmed";

/** The nodes that stand out while the rest of the topology fades */
interface Spotlight {
  nodes: ReadonlySet<string>;
  /**
   * Whether only the links between these nodes stand out, as for the nodes along a path;
   * otherwise every link of one of them does, as for a single node.
   */
  between: boolean;
}

interface ParallelEdgeInfo {
  /** Index of this edge within its parallel group */
  index: number;
  /** Total number of edges in this parallel group */
  total: number;
  /** True if edge direction matches canonical direction (smaller nodeId → larger nodeId) */
  isCanonicalDirection: boolean;
}

interface LoopEdgeInfo {
  /** Index of this loop edge on the node */
  loopIndex: number;
}

export interface EdgeInfo {
  getParallelInfo: (edgeId: string) => ParallelEdgeInfo | null;
  getLoopInfo: (edgeId: string) => LoopEdgeInfo | null;
}

interface CanvasState {
  linkSourceNode: string | null;
  edgeRenderConfig: EdgeRenderConfig;
  nodeRenderConfig: NodeRenderConfig;
  annotationHandlers: AnnotationHandlers | null;
  /** Convert edited annotation geometry back to coordinates while the map is active. */
  getAnnotationGeoUpdate:
    | ((node: Node) => {
        geoCoordinates?: { lat: number; lng: number };
        endGeoCoordinates?: { lat: number; lng: number };
      } | null)
    | null;
  /** Kept out of the graph so each slider step or color change repaints only that node */
  nodeBoxPreview: NodeBoxPreview | null;
  fitViewRequestId: number;
  /**
   * A node to center on once it is drawn, such as from a link to it; `select`
   * false leaves the selection, and the panel showing, as they are.
   */
  focusNodeRequest: { nodeId: string; requestId: number; select: boolean } | null;
  nodeFilter: string;
  hoveredLink: HoveredLink | null;
  /** Whether hovering a link highlights it; embedders of the viewer opt in. */
  linkHoverHighlight: boolean;
  /**
   * Nodes a page put the spotlight on, as the viewer does for the nodes its text is about:
   * they and their links stand out, the rest of the topology fades.
   */
  spotlight: Spotlight | null;
}

interface CanvasActions {
  setLinkSourceNode: (nodeId: string | null) => void;
  setEdgeRenderConfig: (config: EdgeRenderConfig) => void;
  setNodeRenderConfig: (config: NodeRenderConfig) => void;
  setAnnotationHandlers: (handlers: AnnotationHandlers | null) => void;
  setNodeBoxPreview: (preview: NodeBoxPreview | null) => void;
  requestFitView: () => void;
  requestFocusNode: (nodeId: string, options?: { select?: boolean }) => void;
  /** Ends the focus request with this id; a newer request stays. */
  clearFocusNodeRequest: (requestId: number) => void;
  setNodeFilter: (nodeFilter: string) => void;
  setHoveredLink: (link: HoveredLink | null) => void;
}

export type CanvasStore = CanvasState & CanvasActions;

// ============================================================================
// Edge Info Computation (extracted for reuse)
// ============================================================================

/** Group edges by loop/regular and categorize by node pair */
function groupEdges(edges: Edge[]) {
  const edgesByPair = new Map<string, { id: string; source: string; target: string }[]>();
  const loopEdgesByNode = new Map<string, string[]>();

  for (const edge of edges) {
    if (edge.source === edge.target) {
      const loops = loopEdgesByNode.get(edge.source) ?? [];
      loops.push(edge.id);
      loopEdgesByNode.set(edge.source, loops);
    } else {
      const [nodeA, nodeB] =
        edge.source.localeCompare(edge.target) <= 0
          ? [edge.source, edge.target]
          : [edge.target, edge.source];
      const pairKey = `${nodeA}|||${nodeB}`;

      const group = edgesByPair.get(pairKey) ?? [];
      group.push({ id: edge.id, source: edge.source, target: edge.target });
      edgesByPair.set(pairKey, group);
    }
  }

  return { edgesByPair, loopEdgesByNode };
}

/** Process loop edges and populate the loop info map */
function processLoopEdges(
  loopEdgesByNode: Map<string, string[]>,
  loopInfoMap: Map<string, LoopEdgeInfo>
) {
  for (const [, loopEdges] of loopEdgesByNode) {
    loopEdges.sort((a, b) => a.localeCompare(b));
    for (let i = 0; i < loopEdges.length; i++) {
      loopInfoMap.set(loopEdges[i], { loopIndex: i });
    }
  }
}

/** Process parallel edge groups and populate the parallel info map */
function processParallelEdges(
  edgesByPair: Map<string, { id: string; source: string; target: string }[]>,
  parallelInfoMap: Map<string, ParallelEdgeInfo>
) {
  for (const [, group] of edgesByPair) {
    group.sort((a, b) => a.id.localeCompare(b.id));

    for (let i = 0; i < group.length; i++) {
      const edge = group[i];
      const isCanonicalDirection = edge.source.localeCompare(edge.target) <= 0;
      parallelInfoMap.set(edge.id, {
        index: i,
        total: group.length,
        isCanonicalDirection
      });
    }
  }
}

/** Build edge info from edges array */
function buildEdgeInfo(edges: Edge[]): EdgeInfo {
  const parallelInfoMap = new Map<string, ParallelEdgeInfo>();
  const loopInfoMap = new Map<string, LoopEdgeInfo>();

  const { edgesByPair, loopEdgesByNode } = groupEdges(edges);
  processLoopEdges(loopEdgesByNode, loopInfoMap);
  processParallelEdges(edgesByPair, parallelInfoMap);

  return {
    getParallelInfo: (edgeId: string) => parallelInfoMap.get(edgeId) ?? null,
    getLoopInfo: (edgeId: string) => loopInfoMap.get(edgeId) ?? null
  };
}

// ============================================================================
// Initial State
// ============================================================================

const defaultEdgeRenderConfig: EdgeRenderConfig = {
  labelMode: "show-all",
  suppressLabels: false,
  suppressHitArea: false
};

const defaultNodeRenderConfig: NodeRenderConfig = {
  suppressLabels: false
};

const initialState: CanvasState = {
  linkSourceNode: null,
  edgeRenderConfig: defaultEdgeRenderConfig,
  nodeRenderConfig: defaultNodeRenderConfig,
  annotationHandlers: null,
  getAnnotationGeoUpdate: null,
  nodeBoxPreview: null,
  fitViewRequestId: 0,
  focusNodeRequest: null,
  nodeFilter: "",
  hoveredLink: null,
  linkHoverHighlight: true,
  spotlight: null
};

// ============================================================================
// Module-level Edge Info Cache (avoids setState during render)
// ============================================================================

let edgeInfoCache: {
  edgesRef: Edge[] | null;
  info: EdgeInfo | null;
} = {
  edgesRef: null,
  info: null
};

// ============================================================================
// Store Creation
// ============================================================================

export const useCanvasStore = createWithEqualityFn<CanvasStore>((set) => ({
  ...initialState,

  setLinkSourceNode: (linkSourceNode) => {
    set({ linkSourceNode });
  },

  setEdgeRenderConfig: (edgeRenderConfig) => {
    set({ edgeRenderConfig });
  },

  setNodeRenderConfig: (nodeRenderConfig) => {
    set({ nodeRenderConfig });
  },

  setAnnotationHandlers: (annotationHandlers) => {
    set({ annotationHandlers });
  },

  setNodeBoxPreview: (nodeBoxPreview) => {
    set({ nodeBoxPreview });
  },
  requestFitView: () => {
    set((state) => ({ fitViewRequestId: state.fitViewRequestId + 1 }));
  },
  requestFocusNode: (nodeId, options) => {
    set((state) => ({
      focusNodeRequest: {
        nodeId,
        requestId: (state.focusNodeRequest?.requestId ?? 0) + 1,
        select: options?.select !== false
      }
    }));
  },
  clearFocusNodeRequest: (requestId) => {
    set((state) => (state.focusNodeRequest?.requestId === requestId ? { focusNodeRequest: null } : state));
  },
  setNodeFilter: (nodeFilter) => {
    set({ nodeFilter });
  },
  setHoveredLink: (hoveredLink) => {
    set((state) => (state.hoveredLink?.id === hoveredLink?.id ? state : { hoveredLink }));
  }
}));

/**
 * Get edge info with caching (module-level cache to avoid setState during render).
 * This function is safe to call during render because it doesn't trigger React updates.
 */
function getEdgeInfo(edges: Edge[]): EdgeInfo {
  // If same reference, return cached
  if (edgeInfoCache.edgesRef === edges && edgeInfoCache.info) {
    return edgeInfoCache.info;
  }

  // Compute new edge info
  const info = buildEdgeInfo(edges);

  // Update module-level cache (no React state update)
  edgeInfoCache = { edgesRef: edges, info };

  return info;
}

// ============================================================================
// Selector Hooks (for convenience)
// ============================================================================

/** Get edge render config */
export const useEdgeRenderConfig = () => useCanvasStore((state) => state.edgeRenderConfig);

/** Get node render config */
export const useNodeRenderConfig = () => useCanvasStore((state) => state.nodeRenderConfig);

/** Get annotation handlers */
export const useAnnotationHandlers = () => useCanvasStore((state) => state.annotationHandlers);

/**
 * Whether this link is the hovered one, fades behind another hovered link, or neither. Without
 * a hovered link, the links of the nodes in the spotlight stand out the same way.
 */
export const useLinkHoverState = (edgeId: string, source: string, target: string): LinkHoverState =>
  useCanvasStore((state) => {
    if (state.hoveredLink !== null) return state.hoveredLink.id === edgeId ? "hovered" : "dimmed";
    if (state.spotlight === null) return "none";
    const { nodes, between } = state.spotlight;
    const ends = Number(nodes.has(source)) + Number(nodes.has(target));
    return (between ? ends === 2 : ends > 0) ? "hovered" : "dimmed";
  });

/** Whether this node is an end of the hovered link, or in the spotlight */
export const useIsHoveredLinkEnd = (nodeId: string): boolean =>
  useCanvasStore(
    (state) =>
      (state.hoveredLink !== null &&
        (state.hoveredLink.source === nodeId || state.hoveredLink.target === nodeId)) ||
      state.spotlight?.nodes.has(nodeId) === true
  );

/** Whether this node fades behind the nodes in the spotlight */
export const useIsOutsideSpotlight = (nodeId: string): boolean =>
  useCanvasStore((state) => state.spotlight !== null && !state.spotlight.nodes.has(nodeId));

/** Get a node's box look, with the node editor's unapplied preview on top */
export function useNodeBoxAppearance(
  nodeId: string,
  box: NodeBoxAppearance | undefined
): NodeBoxAppearance | undefined {
  // Other nodes select null, so a preview only re-renders the node it is for.
  const preview = useCanvasStore((state) =>
    state.nodeBoxPreview?.nodeId === nodeId ? state.nodeBoxPreview : null
  );
  return preview ? preview.box : box;
}

/** Get fitView request id */
export const useFitViewRequestId = () => useCanvasStore((state) => state.fitViewRequestId);

/** Get link creation context (legacy API shape) */
export const useLinkCreationContext = () => {
  const linkSourceNode = useCanvasStore((state) => state.linkSourceNode);
  return { linkSourceNode };
};

/**
 * Hook to get edge info computed from edges array.
 * Uses module-level cached computation (safe to call during render).
 */
export function useEdgeInfo(edges: Edge[]): EdgeInfo {
  return getEdgeInfo(edges);
}
