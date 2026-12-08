import { mountViewer as mountSharedViewer, setViewerHighlight, setViewerRuntime } from "../../clab-ui/src/viewer/mountViewer";
import type { MountViewerOptions, ViewerHandle } from "../../clab-ui/src/viewer/publicTypes";

export type {
  MountViewerOptions, ViewerHandle, ViewerLinkInfo, ViewerNodeInfo, ViewerOptions, ViewerRuntime, ViewerRuntimeInterface, ViewerRuntimeNode
} from "../../clab-ui/src/viewer/publicTypes";

/** Mount one read-only canvas. Use the HTML component for multiple isolated diagrams. */
export function mountViewer(container: Element, options: MountViewerOptions): ViewerHandle {
  const root = mountSharedViewer(container, options);
  let mounted = true;
  return {
    // Direct mounts share stores: a handle that was unmounted must not touch the viewer that follows.
    setRuntime: runtime => { if (mounted) setViewerRuntime(runtime); },
    highlight: nodes => { if (mounted) setViewerHighlight(nodes); },
    unmount: () => {
      mounted = false;
      root.unmount();
    }
  };
}
