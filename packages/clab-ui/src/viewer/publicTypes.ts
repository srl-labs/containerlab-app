/** Portable viewer contracts shared by the editor package and standalone distribution. */
export interface ViewerOptions {
  controls?: boolean;
  background?: "dots" | "lines" | "none";
  transparent?: boolean;
  nodeLabels?: boolean;
  linkLabels?: "show-all" | "on-select" | "hide";
  /** Straight lines, right-angle elbows, or curves; defaults to the style saved in the annotations. */
  linkStyle?: "straight" | "elbow" | "curve";
  /** How far curved links swing out, from 0.2 to 1; defaults to the curvature saved in the annotations. */
  linkCurvature?: number;
  /** Highlight a hovered link and both of its nodes, and fade the other links. Off by default. */
  linkHover?: boolean;
  /**
   * Show a card with the details of the node or link the pointer rests on: kind and image, the
   * ends of a link and, when the state of the lab is known, its state and management addresses.
   * Off by default.
   */
  hoverCards?: boolean;
  /**
   * Let the reader move the devices and networks of the topology. A node that is dropped snaps
   * to the grid, as it does in the Containerlab apps; texts, shapes and groups stay where they
   * are. The positions are not saved: drawing the topology again puts the nodes back. Off by
   * default.
   */
  nodeDrag?: boolean;
  /**
   * How a topology without saved positions is laid out: a quick `force` layout (the default), or
   * the layered `auto` layout of the Containerlab apps, which is loaded only when it is needed.
   * A saved layout stays as it is; nodes it holds no position for are set below it.
   */
  layout?: "force" | "auto";
  zoomOnScroll?: boolean;
  panOnDrag?: boolean;
  fitPadding?: number;
  /** Colors/fonts supplied by the embedding page, also applied inside the iframe. */
  appearance?: Partial<Record<"background" | "foreground" | "surface" | "border" | "accent" | "edge" | "font", string>>;
  /** The node the reader selected, or `null` when the selection moved to a link or was cleared. */
  onNodeSelect?: (id: string | null) => void;
  /** The link the reader selected, or `null` when the selection moved to a node or was cleared. */
  onLinkSelect?: (link: ViewerLinkInfo | null) => void;
}

export interface ViewerNodeInfo {
  id: string;
  kind: string;
  image: string;
  startLine: number;
  endLine: number;
}

/** A link of the topology and the lines of the YAML that define it. */
export interface ViewerLinkInfo {
  /** Both ends as the graph names them, e.g. `leaf1:e1-1`, or `host:eth0` for an end outside the lab. */
  endpoints: [string, string];
  startLine: number;
  endLine: number;
}

/** One interface of a running node. */
export interface ViewerRuntimeInterface {
  /** Interface name as the link endpoint names it, e.g. `eth1`. */
  name: string;
  /** Operational state, e.g. `up` or `down`. */
  state: string;
  /** Another name the endpoint may use for the interface, e.g. `e1-1`. */
  alias?: string | null;
}

/** A node of the lab as it runs. An optional value may be left out or be `null`, as JSON writes it. */
export interface ViewerRuntimeNode {
  /**
   * Node name as written in the topology, or the name of its container. A container of a lab
   * that runs under another name than its file gives is matched by the node name it ends with.
   */
  name: string;
  /** Container state, e.g. `running`, `exited` or `paused`. */
  state: string;
  /** Status line, e.g. `Up 5 minutes (healthy)`; tells a starting or unhealthy node. */
  status?: string | null;
  ipv4Address?: string | null;
  ipv6Address?: string | null;
  /** Interface states; a link shows up or down once both of its ends are known. */
  interfaces?: ViewerRuntimeInterface[] | null;
}

/** The state of a deployed lab. A node that is not listed shows as stopped. */
export interface ViewerRuntime {
  nodes: ViewerRuntimeNode[];
}

export interface MountViewerOptions {
  /** Raw containerlab YAML. */
  yaml: string;
  /** Raw annotations JSON, including saved positions and visual annotations. */
  annotations?: string;
  /**
   * The state of the deployed lab, or `null` for a lab that is known not to be deployed: its
   * nodes then show as not deployed. Leave it out when the state of the lab is not known.
   */
  runtime?: ViewerRuntime | null;
  theme?: "light" | "dark";
  borderless?: boolean;
  viewerOptions?: ViewerOptions;
  /** Fires once the graph is measured, fitted, and painted. */
  onReady?: (description: { nodes: ViewerNodeInfo[]; links: number }) => void;
  onError?: (error: unknown) => void;
}

export interface ViewerHandle {
  /**
   * Show a new state of the deployed lab without mounting the topology again: `null` for a lab
   * that is not deployed, nothing when its state is not known.
   */
  setRuntime(runtime?: ViewerRuntime | null): void;
  /**
   * Put the spotlight on nodes, by their names: they stand out and the rest of the topology
   * fades. A page uses it to show which nodes its text is about. Nodes linked to each other, as
   * those along a path, show the links between them; other nodes show all of their links. Call
   * it without names to end the spotlight.
   */
  highlight(nodes?: readonly string[] | null): void;
  /** Dispose the viewer before removing its container or mounting another topology. */
  unmount(): void;
}
