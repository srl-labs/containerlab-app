import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { NodeProps } from "@xyflow/react";

import { ScriptButtonNode } from "./ScriptButtonNode";

// The run control itself is covered in the browser, by the script button specs of the UI harness.
test("without a host to run it, a script button keeps its icon and color but is no control", () => {
  const props = {
    id: "traffic-start",
    data: { label: "Start traffic", script: "bash traffic.sh start all", color: "#2e9e5b", icon: "play" },
    selected: false
  } as unknown as NodeProps;
  const html = renderToStaticMarkup(<ScriptButtonNode {...props} />);
  assert.match(html, /Start traffic/);
  assert.match(html, /aria-hidden="true" data-testid="script-button-icon-traffic-start"[^>]*background:#2e9e5b/);
  assert.match(html, /data-testid="PlayArrowRoundedIcon"/);
  assert.doesNotMatch(html, /<button/);
});
