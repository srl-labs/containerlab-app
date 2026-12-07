import React, { lazy, Suspense, useEffect, useRef } from "react";
import {
  Background, BackgroundVariant, Controls, ReactFlow, ReactFlowProvider,
  useNodesInitialized, useReactFlow, type Node
} from "@xyflow/react";

import { TopologyNode } from "../components/canvas/nodes/TopologyNode";
import { NetworkNode } from "../components/canvas/nodes/NetworkNode";
import { TopologyEdge } from "../components/canvas/edges/TopologyEdge";
import { MAX_FIT_ZOOM } from "../components/canvas/fitView";
import { IconBackgroundContext } from "../icons/iconInk";
import { useGraphStore } from "../stores/graphStore";
import { useTopoViewerStore } from "../stores/topoViewerStore";
import { snapToGrid } from "../utils/grid";
import type { resolveViewerOptions } from "./options";

const edgeTypes = { "topology-edge": TopologyEdge };
// Most documentation only needs devices and links. Load richer annotations when present.
const nodeTypes = {
  "topology-node": TopologyNode,
  "network-node": NetworkNode,
  "group-node": lazy(() => import("../components/canvas/nodes/GroupNode").then(m => ({ default: m.GroupNode }))),
  "free-shape-node": lazy(() => import("../components/canvas/nodes/FreeShapeNode").then(m => ({ default: m.FreeShapeNode }))),
  "free-text-node": lazy(() => import("../components/canvas/nodes/FreeTextNode").then(m => ({ default: m.FreeTextNode }))),
  "traffic-rate-node": lazy(() => import("../components/canvas/nodes/TrafficRateNode").then(m => ({ default: m.TrafficRateNode }))),
  "script-button-node": lazy(() => import("../components/canvas/nodes/ScriptButtonNode").then(m => ({ default: m.ScriptButtonNode })))
};
// The card is fetched when a viewer asks for it, like the richer annotations.
const HoverCard = lazy(() => import("./ViewerHoverCard"));
type Options = ReturnType<typeof resolveViewerOptions>;

/** A node that is dropped snaps to the grid, as it does in the apps. */
function snapDroppedNodes(_event: unknown, _node: Node, dropped: Node[]): void {
  useGraphStore.getState().onNodesChange(dropped.map(node => ({ type: "position", id: node.id, position: snapToGrid(node.position), dragging: false })));
}

function ViewportReady({ options, onReady }: { options: Options; onReady: () => void }) {
  const initialized = useNodesInitialized();
  const flow = useReactFlow();
  const ready = useRef(false);
  useEffect(() => {
    if (!initialized || ready.current) return;
    let cancelled = false;
    let frame = 0;
    void flow.fitView({ padding: options.fitPadding, maxZoom: MAX_FIT_ZOOM, duration: 0 }).then(() => {
      if (cancelled) return;
      // A second animation frame means the fitted graph has actually had a paint opportunity.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (cancelled) return;
          ready.current = true;
          options.onInit?.(flow);
          onReady();
        });
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [initialized, flow, options, onReady]);
  return null;
}

/** What the reader clicked: a node, a link by the id of its edge, or neither. */
type OnSelect = (node: string | null, edge: string | null) => void;
interface CanvasProps { options: Options; onReady: () => void; onSelect: OnSelect }

function Canvas({ options, onReady, onSelect }: CanvasProps) {
  const nodes = useGraphStore(state => state.nodes);
  const edges = useGraphStore(state => state.edges);
  const onNodesChange = useGraphStore(state => state.onNodesChange);
  const onEdgesChange = useGraphStore(state => state.onEdgesChange);
  const appearance = options.appearance;
  const canvas = useRef<HTMLDivElement>(null);
  const style: React.CSSProperties & Record<`--viewer-${string}`, string | undefined> = {
    "--viewer-background": options.transparent ? "transparent" : appearance?.background,
    // Link labels and line outlines need a solid color even on a transparent canvas.
    "--viewer-paper": appearance?.background,
    "--viewer-foreground": appearance?.foreground,
    "--viewer-surface": appearance?.surface,
    "--viewer-border": appearance?.border,
    "--viewer-accent": appearance?.accent,
    "--viewer-edge": appearance?.edge,
    "--viewer-font": appearance?.font
  };
  return (
    <IconBackgroundContext.Provider value={appearance?.background ?? null}>
      <div ref={canvas} className="clab-viewer-canvas" style={style}>
        <ReactFlow
          nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
          onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
          nodesDraggable={options.nodeDrag} nodesConnectable={false} edgesReconnectable={false}
          // A node is moved without being selected: the inspector follows clicks only.
          selectNodesOnDrag={false} onNodeDragStop={snapDroppedNodes}
          deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null}
          zoomOnScroll={options.zoomOnScroll} zoomOnPinch={options.zoomOnScroll}
          preventScrolling={options.zoomOnScroll}
          zoomActivationKeyCode={null} panOnDrag={options.panOnDrag}
          minZoom={0.05} maxZoom={4}
          onNodeClick={(_, node) => onSelect(node.id, null)}
          onEdgeClick={(_, edge) => onSelect(null, edge.id)}
          onPaneClick={() => onSelect(null, null)}
          onSelectionChange={({ nodes: selectedNodes, edges: selectedEdges }) => {
            useTopoViewerStore.setState({ selectedNode: selectedNodes[0]?.id ?? null, selectedEdge: selectedEdges[0]?.id ?? null });
          }}
          proOptions={{ hideAttribution: true }}
        >
          {options.background !== "none" && <Background variant={options.background === "lines" ? BackgroundVariant.Lines : BackgroundVariant.Dots} gap={20} color="var(--viewer-border, var(--vscode-panel-border))" />}
          {options.controls && <Controls showInteractive={false} fitViewOptions={{ padding: options.fitPadding, maxZoom: MAX_FIT_ZOOM }} />}
          <ViewportReady options={options} onReady={onReady} />
        </ReactFlow>
        {options.hoverCards && <Suspense fallback={null}><HoverCard canvasRef={canvas} /></Suspense>}
      </div>
    </IconBackgroundContext.Provider>
  );
}

export function ViewerCanvas(props: CanvasProps) {
  return <Suspense fallback={null}><ReactFlowProvider><Canvas {...props} /></ReactFlowProvider></Suspense>;
}
