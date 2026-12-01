// How the hover cards name the state of a node.
import type { NodeReadiness } from "../../../topology/runtime";

export const READINESS_LABELS: Record<NodeReadiness, string> = {
  ready: "Running",
  starting: "Starting",
  stopping: "Stopping",
  unhealthy: "Unhealthy",
  paused: "Paused",
  stopped: "Stopped"
};

/** For a node, or a link, of a lab that is not deployed. */
export const NOT_DEPLOYED_LABEL = "Not deployed";
