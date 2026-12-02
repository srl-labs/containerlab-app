import { create } from "zustand";

type EventAttributeValue = string | number;

export interface ContainerState {
  endpointId: string;
  name: string;
  containerId: string;
  labName: string;
  labPath: string;
  owner: string;
  nodeName: string;
  /** The topology node of a sub-container, e.g. a distributed SR-SIM node's CPM or card. */
  rootNodeName?: string;
  kind: string;
  image: string;
  state: string;
  status: string;
  ipv4Address: string;
  ipv6Address: string;
  interfaces: Map<string, InterfaceState>;
}

export interface InterfaceState {
  name: string;
  alias: string;
  label: string;
  state: string;
  type: string;
  mac: string;
  mtu: string;
  ifIndex?: string;
  rxBps?: string;
  txBps?: string;
  rxPps?: string;
  txPps?: string;
  rxBytes?: string;
  txBytes?: string;
  rxPackets?: string;
  txPackets?: string;
  statsIntervalSeconds?: string;
  netemDelay?: string;
  netemJitter?: string;
  netemLoss?: string;
  netemRate?: string;
  netemCorruption?: string;
}

export interface LabState {
  endpointId: string;
  name: string;
  owner: string;
  topologyPath: string;
  containers: Map<string, ContainerState>;
}

interface LabRuntimeSnapshotContainer {
  name: string;
  containerId?: string;
  image?: string;
  kind?: string;
  state?: string;
  status?: string;
  ipv4Address?: string;
  ipv6Address?: string;
  labName?: string;
  labPath?: string;
  absLabPath?: string;
  nodeName?: string;
  owner?: string;
}

interface LabRuntimeSnapshot {
  containers: LabRuntimeSnapshotContainer[];
  endpointId: string;
  labName?: string;
  topologyPath?: string;
}

interface LabRemovalTarget {
  endpointId?: string;
  labName?: string;
  topologyPath?: string;
}

/** A network namespace holder: its container name and management addresses. */
interface MgmtHolder {
  name: string;
  ipv4Address: string;
  ipv6Address: string;
}

interface LabStoreState {
  labs: Map<string, LabState>;
  labsByEndpoint: Map<string, Map<string, LabState>>;
  connectedByEndpoint: Map<string, boolean>;
  /**
   * The addresses of the network namespace holders of each endpoint, by lab
   * and topology node (see {@link holderKey}).
   */
  mgmtHoldersByEndpoint: Map<string, Map<string, MgmtHolder>>;
  clear: () => void;
  clearEndpoint: (endpointId: string) => void;
  getAllLabs: () => Map<string, LabState>;
  getLabsForEndpoint: (endpointId: string) => Map<string, LabState>;
  processEvent: (endpointId: string, event: EventData) => void;
  removeLabByTopology: (target: LabRemovalTarget) => void;
  replaceLabSnapshot: (snapshot: LabRuntimeSnapshot) => void;
  setConnected: (endpointId: string, connected: boolean) => void;
  updateInterfaceNetemState: (update: InterfaceNetemUpdate) => void;
}

export interface EventData {
  time?: number;
  type: string;
  action: string;
  attributes: Record<string, EventAttributeValue>;
}

function getAttrString(
  attrs: Record<string, EventAttributeValue>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const value = attrs[key];
    if (typeof value === "string") {
      return value;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }

  return undefined;
}

function getEventString(event: EventData, ...keys: string[]): string | undefined {
  const source = event as unknown as Record<string, unknown>;
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string") {
      return value;
    }
  }
  return undefined;
}

function normalizeLabStorePath(pathValue: string | undefined): string {
  return (pathValue ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+?/g, "/")
    .replace(/^\.\//, "");
}

function normalizeLabStoreName(labName: string | undefined): string {
  return (labName ?? "").trim().toLowerCase();
}

function resolveLabStoreKey(labPath: string | undefined): string | null {
  const normalizedPath = normalizeLabStorePath(labPath);
  return normalizedPath ? `path:${normalizedPath}` : null;
}

function resolveNamedLabStoreKey(labName: string | undefined): string | null {
  const normalizedName = normalizeLabStoreName(labName);
  return normalizedName ? `name:${normalizedName}` : null;
}

function findExistingLabEntry(
  labs: Map<string, LabState>,
  labPath: string | undefined
): { key: string; lab: LabState } | null {
  const preferredKey = resolveLabStoreKey(labPath);
  if (preferredKey) {
    const exact = labs.get(preferredKey);
    if (exact) {
      return { key: preferredKey, lab: exact };
    }
  }

  const normalizedPath = normalizeLabStorePath(labPath);
  if (normalizedPath) {
    for (const [key, lab] of labs.entries()) {
      if (normalizeLabStorePath(lab.topologyPath) === normalizedPath) {
        return { key, lab };
      }
      for (const container of lab.containers.values()) {
        if (normalizeLabStorePath(container.labPath) === normalizedPath) {
          return { key, lab };
        }
      }
    }
  }

  return null;
}

function findLabEntryByContainerName(
  labs: Map<string, LabState>,
  containerName: string | undefined
): { key: string; lab: LabState } | null {
  if (!containerName || containerName.trim().length === 0) {
    return null;
  }
  const target = containerName.trim();
  for (const [key, lab] of labs.entries()) {
    if (lab.containers.has(target)) {
      return { key, lab };
    }
  }
  return null;
}

function findLabEntryByName(
  labs: Map<string, LabState>,
  labName: string | undefined
): { key: string; lab: LabState } | null {
  const target = normalizeLabStoreName(labName);
  if (!target) {
    return null;
  }
  const matches: Array<{ key: string; lab: LabState }> = [];
  for (const [key, lab] of labs.entries()) {
    if (normalizeLabStoreName(lab.name) === target) {
      matches.push({ key, lab });
      if (matches.length > 1) {
        return null;
      }
    }
  }
  return matches[0] ?? null;
}

function fallbackContainerState(action: string): string {
  switch (action.trim().toLowerCase()) {
    case "pause":
      return "paused";
    case "die":
    case "stop":
    case "kill":
      return "exited";
    case "create":
      return "created";
    default:
      return "running";
  }
}

function fallbackContainerStatus(state: string): string {
  switch (state) {
    case "exited":
      return "Exited";
    case "paused":
      return "Paused";
    default:
      return "";
  }
}

/** Docker reports health changes as `health_status: <health>` events. */
const HEALTH_STATUS_ACTION = "health_status:";

/** Events after which the container's last status line no longer applies. */
const STATUS_RESETTING_ACTIONS = new Set([
  "create",
  "start",
  "restart",
  "die",
  "stop",
  "kill",
  "pause",
  "unpause"
]);

function healthFromAction(action: string): string | undefined {
  if (!action.startsWith(HEALTH_STATUS_ACTION)) {
    return undefined;
  }
  const health = action.slice(HEALTH_STATUS_ACTION.length).trim();
  return health.length > 0 ? health : undefined;
}

/** Puts the health in a status line the way Docker shows it: `Up 5 minutes (healthy)`. */
function statusWithHealth(status: string, health: string): string {
  const base = status.replace(/\s*\((?:healthy|unhealthy|health: [^)]*)\)\s*$/i, "").trim() || "Up";
  const suffix = health === "healthy" || health === "unhealthy" ? health : `health: ${health}`;
  return `${base} (${suffix})`;
}

/**
 * The status line after a container event. Live events carry none, so the last
 * one stays until a health change or a start or stop makes it outdated.
 */
function resolveContainerEventStatus(
  attrs: Record<string, EventAttributeValue>,
  action: string,
  incoming: ContainerState,
  existing: ContainerState | undefined
): string {
  const reported = getAttrString(attrs, "status");
  if (reported !== undefined) {
    return reported;
  }
  const normalizedAction = action.trim().toLowerCase();
  const health = healthFromAction(normalizedAction);
  if (health !== undefined) {
    return statusWithHealth(existing?.status ?? "", health);
  }
  if (!existing || STATUS_RESETTING_ACTIONS.has(normalizedAction)) {
    return fallbackContainerStatus(incoming.state);
  }
  return existing.status;
}

function isRunningContainerState(state: string): boolean {
  const normalized = state.trim().toLowerCase();
  return normalized.includes("running") || normalized.includes("healthy");
}

function stateFromStatus(status: string | undefined): string {
  const normalized = (status ?? "").trim().toLowerCase();
  if (normalized === "up" || normalized.startsWith("up ")) {
    return "running";
  }
  if (normalized.startsWith("exited")) {
    return "exited";
  }
  return "";
}

function interfacesForContainerState(
  existing: ContainerState | undefined,
  incoming: ContainerState
): Map<string, InterfaceState> {
  const interfaces = new Map(existing?.interfaces ?? incoming.interfaces);
  if (interfaces.size === 0 || isRunningContainerState(incoming.state)) {
    return interfaces;
  }

  for (const [name, iface] of interfaces.entries()) {
    interfaces.set(name, { ...iface, state: "down" });
  }
  return interfaces;
}

function rootNodeNameOf(attrs: Record<string, EventAttributeValue>): { rootNodeName?: string } {
  const rootNodeName = getAttrString(attrs, "clab-root-node-name") ?? "";
  return rootNodeName === "" ? {} : { rootNodeName };
}

/**
 * Whether an event is about one of containerlab's internal helper containers,
 * e.g. the holder of an SR Linux or SR-SIM node's network namespace (since
 * containerlab 0.83). They are not nodes, so the labs do not list them.
 */
function isInternalNodeEvent(event: EventData): boolean {
  return getAttrString(event.attributes, "clab-internal-node") === "true";
}

function holderKey(labName: string, nodeName: string): string {
  return `${labName}/${nodeName}`;
}

/** The holder of the network namespace of a container's topology node, if any. */
function holderFor(
  container: ContainerState,
  holders: Map<string, MgmtHolder> | undefined
): MgmtHolder | undefined {
  return holders?.get(holderKey(container.labName, container.rootNodeName ?? container.nodeName));
}

/**
 * A node in the network namespace of a holder has no management address of
 * its own, so it shows the holder's.
 */
function withHolderAddresses(
  container: ContainerState,
  holders: Map<string, MgmtHolder> | undefined
): ContainerState {
  const holder = holderFor(container, holders);
  if (!holder || container.ipv4Address !== "N/A" || container.ipv6Address !== "N/A") {
    return container;
  }
  return { ...container, ipv4Address: holder.ipv4Address, ipv6Address: holder.ipv6Address };
}

/** Whether an event is about a container the endpoint knows as a holder. */
function isHolderContainerEvent(event: EventData, holders: Map<string, MgmtHolder> | undefined): boolean {
  if (!holders || holders.size === 0) {
    return false;
  }
  const name =
    getAttrString(event.attributes, "name", "container-name", "container") ??
    getEventString(event, "actor_name", "actorName");
  return [...holders.values()].some((holder) => holder.name === name);
}

/**
 * The holder a holder's container event describes, or undefined when the
 * event changes nothing known about it, e.g. an exec in a running holder.
 */
function holderFromEvent(event: EventData, known: MgmtHolder | undefined): MgmtHolder | undefined {
  const attrs = event.attributes;
  const ipv4Address = getAttrString(attrs, "ipv4-address", "mgmt_ipv4") ?? "N/A";
  const ipv6Address = getAttrString(attrs, "ipv6-address", "mgmt_ipv6") ?? "N/A";
  const state = getAttrString(attrs, "state") ?? fallbackContainerState(event.action);
  const unaddressed = ipv4Address === "N/A" && ipv6Address === "N/A";
  if (known && unaddressed && isRunningContainerState(state)) {
    return undefined;
  }
  const name = getAttrString(attrs, "name") ?? getEventString(event, "actor_name", "actorName") ?? "";
  return { name, ipv4Address, ipv6Address };
}

/** The labs of an endpoint with the addresses of a holder given to the nodes in its namespace. */
function withHolderInLabs(
  endpointLabs: Map<string, LabState>,
  holders: Map<string, MgmtHolder>,
  holder: MgmtHolder
): Map<string, LabState> {
  let next = endpointLabs;
  for (const [labKey, lab] of endpointLabs.entries()) {
    const nodes = [...lab.containers.entries()].filter(
      ([, container]) => holderFor(container, holders) === holder
    );
    if (nodes.length === 0) {
      continue;
    }
    const containers = new Map(lab.containers);
    for (const [containerKey, container] of nodes) {
      containers.set(containerKey, {
        ...container,
        ipv4Address: holder.ipv4Address,
        ipv6Address: holder.ipv6Address
      });
    }
    if (next === endpointLabs) {
      next = new Map(endpointLabs);
    }
    next.set(labKey, { ...lab, containers });
  }
  return next;
}

/**
 * Takes a holder's container event: remembers its addresses and gives them to
 * the nodes in its namespace. Its interfaces are the node's own, which the
 * node reports itself.
 */
function applyHolderEvent(
  state: LabStoreState,
  endpointId: string,
  event: EventData
): Partial<LabStoreState> | LabStoreState {
  const labName = getAttrString(event.attributes, "lab", "containerlab") ?? "";
  const rootNodeName = getAttrString(event.attributes, "clab-root-node-name") ?? "";
  if (event.type !== "container" || labName === "" || rootNodeName === "") {
    return state;
  }

  const key = holderKey(labName, rootNodeName);
  const holders = new Map(state.mgmtHoldersByEndpoint.get(endpointId) ?? []);
  const removed = shouldRemoveContainer(event.action);
  const holder = removed ? undefined : holderFromEvent(event, holders.get(key));
  if (holder) {
    holders.set(key, holder);
  } else if (removed) {
    holders.delete(key);
  } else {
    return state;
  }
  const mgmtHoldersByEndpoint = new Map(state.mgmtHoldersByEndpoint);
  mgmtHoldersByEndpoint.set(endpointId, holders);

  const endpointLabs = state.labsByEndpoint.get(endpointId);
  const nextEndpointLabs =
    endpointLabs && holder ? withHolderInLabs(endpointLabs, holders, holder) : endpointLabs;
  if (!nextEndpointLabs || nextEndpointLabs === endpointLabs) {
    return { mgmtHoldersByEndpoint };
  }
  const labsByEndpoint = new Map(state.labsByEndpoint);
  labsByEndpoint.set(endpointId, nextEndpointLabs);
  return { mgmtHoldersByEndpoint, labsByEndpoint, labs: mergeLabsByEndpoint(labsByEndpoint) };
}

function shouldRemoveContainer(action: string): boolean {
  return action === "destroy" || action === "delete" || action === "remove";
}

function extractContainerState(
  endpointId: string,
  attrs: Record<string, EventAttributeValue>,
  action = ""
): ContainerState {
  const fallbackState = fallbackContainerState(action);
  const fallbackStatus = fallbackContainerStatus(fallbackState);

  return {
    endpointId,
    name: getAttrString(attrs, "name") ?? "",
    containerId: getAttrString(attrs, "container-id", "id", "name") ?? "",
    labName: getAttrString(attrs, "lab", "containerlab") ?? "",
    labPath: getAttrString(attrs, "lab-path", "clab-topo-file") ?? "",
    owner: getAttrString(attrs, "clab-owner", "owner") ?? "",
    nodeName: getAttrString(attrs, "clab-node-name") ?? "",
    ...rootNodeNameOf(attrs),
    kind: getAttrString(attrs, "clab-node-kind") ?? "",
    image: getAttrString(attrs, "image") ?? "",
    state: getAttrString(attrs, "state") ?? fallbackState,
    status: getAttrString(attrs, "status") ?? fallbackStatus,
    ipv4Address: getAttrString(attrs, "ipv4-address", "mgmt_ipv4") ?? "N/A",
    ipv6Address: getAttrString(attrs, "ipv6-address", "mgmt_ipv6") ?? "N/A",
    interfaces: new Map()
  };
}

type MutableInterfaceField = Exclude<keyof InterfaceState, "name">;

const INTERFACE_ATTRIBUTE_FIELDS: Array<[MutableInterfaceField, string]> = [
  ["alias", "alias"],
  ["state", "state"],
  ["type", "type"],
  ["mac", "mac"],
  ["mtu", "mtu"],
  ["rxBps", "rx_bps"],
  ["txBps", "tx_bps"],
  ["rxPps", "rx_pps"],
  ["txPps", "tx_pps"],
  ["rxBytes", "rx_bytes"],
  ["txBytes", "tx_bytes"],
  ["rxPackets", "rx_packets"],
  ["txPackets", "tx_packets"],
  ["statsIntervalSeconds", "interval_seconds"],
  ["netemDelay", "netem_delay"],
  ["netemJitter", "netem_jitter"],
  ["netemLoss", "netem_loss"],
  ["netemRate", "netem_rate"],
  ["netemCorruption", "netem_corruption"]
];

const NETEM_INTERFACE_FIELDS = [
  "netemDelay",
  "netemJitter",
  "netemLoss",
  "netemRate",
  "netemCorruption"
] as const;

const DEFAULT_INTERFACE_NETEM_STATE = {
  netemDelay: "0ms",
  netemJitter: "0ms",
  netemLoss: "0%",
  netemRate: "0",
  netemCorruption: "0"
} as const;

type InterfaceNetemField = typeof NETEM_INTERFACE_FIELDS[number];

export type InterfaceNetemPatch = Partial<Pick<InterfaceState, InterfaceNetemField>>;

interface InterfaceNetemUpdate {
  endpointId?: string;
  topologyPath?: string;
  labName?: string;
  nodeName: string;
  interfaceName: string;
  netem: InterfaceNetemPatch;
}

function normalizeNetemTargetValue(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function labMatchesNetemTarget(lab: LabState, update: InterfaceNetemUpdate): boolean {
  const targetPath = normalizeLabStorePath(update.topologyPath);
  if (targetPath) {
    const labPathMatches = normalizeLabStorePath(lab.topologyPath) === targetPath;
    const containerPathMatches = [...lab.containers.values()].some(
      (container) => normalizeLabStorePath(container.labPath) === targetPath
    );
    if (labPathMatches || containerPathMatches) {
      return true;
    }
  }

  const targetLabName = normalizeLabStoreName(update.labName);
  if (targetLabName) {
    return normalizeLabStoreName(lab.name) === targetLabName;
  }

  // Runtime events and topology sessions can report different path forms.
  // If the path did not match, let the node/container/interface match decide.
  return true;
}

function containerMatchesNetemTarget(lab: LabState, container: ContainerState, nodeName: string): boolean {
  const target = normalizeNetemTargetValue(nodeName);
  if (!target) {
    return false;
  }

  const containerName = normalizeNetemTargetValue(container.name);
  const containerNodeName = normalizeNetemTargetValue(container.nodeName);
  if (containerName === target || containerNodeName === target) {
    return true;
  }

  const labPrefix = `clab-${normalizeNetemTargetValue(lab.name)}-`;
  const shortContainerName = containerName.startsWith(labPrefix)
    ? containerName.slice(labPrefix.length)
    : containerName;
  return shortContainerName === target || containerName.endsWith(`-${target}`);
}

function findInterfaceEntry(
  interfaces: Map<string, InterfaceState>,
  interfaceName: string
): [string, InterfaceState] | undefined {
  const target = normalizeNetemTargetValue(interfaceName);
  if (!target) {
    return undefined;
  }
  for (const [key, iface] of interfaces.entries()) {
    if (
      normalizeNetemTargetValue(iface.name) === target ||
      normalizeNetemTargetValue(iface.alias) === target
    ) {
      return [key, iface];
    }
  }
  return undefined;
}

function applyNetemPatch(iface: InterfaceState, patch: InterfaceNetemPatch): InterfaceState {
  const next = { ...iface };
  for (const field of NETEM_INTERFACE_FIELDS) {
    const value = patch[field];
    if (value !== undefined) {
      next[field] = value;
    }
  }
  return next;
}

function interfaceNetemPatchChanges(iface: InterfaceState, patch: InterfaceNetemPatch): boolean {
  return NETEM_INTERFACE_FIELDS.some((field) => {
    const value = patch[field];
    return value !== undefined && iface[field] !== value;
  });
}

function shouldDeleteInterface(interfaceName: string, action: string): boolean {
  return interfaceName.startsWith("clab-") || action === "delete";
}

function baseInterfaceState(interfaceName: string, existing: InterfaceState | undefined): InterfaceState {
  return {
    name: interfaceName,
    alias: existing?.alias ?? "",
    label: existing?.label ?? interfaceName,
    state: existing?.state ?? "",
    type: existing?.type ?? "",
    mac: existing?.mac ?? "",
    mtu: existing?.mtu ?? "",
    ...(existing ? {} : DEFAULT_INTERFACE_NETEM_STATE)
  };
}

function applyInterfaceAttributes(
  next: InterfaceState,
  attrs: Record<string, EventAttributeValue>
): void {
  for (const [field, attr] of INTERFACE_ATTRIBUTE_FIELDS) {
    const value = getAttrString(attrs, attr);
    if (value !== undefined) {
      next[field] = value;
    }
  }
  const ifIndex = getAttrString(attrs, "index", "ifindex");
  if (ifIndex !== undefined) {
    next.ifIndex = ifIndex;
  }
  next.label = next.alias || next.name;
}

function preserveInterfaceMetadata(next: InterfaceState, existing: InterfaceState | undefined): void {
  if (!existing) {
    return;
  }
  for (const field of ["alias", "label", "type", "mac", "mtu"] as const) {
    next[field] = existing[field];
  }
}

function preserveInterfaceNetemState(
  next: InterfaceState,
  existing: InterfaceState | undefined
): void {
  if (!existing) {
    return;
  }
  for (const field of NETEM_INTERFACE_FIELDS) {
    if (next[field] === undefined && existing[field] !== undefined) {
      next[field] = existing[field];
    }
  }
}

function removeInterfaceRecordsWithSameIndex(
  interfaces: Map<string, InterfaceState>,
  incomingName: string,
  incomingIfIndex: string | undefined
): void {
  if (incomingIfIndex === undefined || incomingIfIndex.trim().length === 0) {
    return;
  }

  for (const [existingName, existing] of interfaces.entries()) {
    if (existingName === incomingName) {
      continue;
    }
    if (existing.ifIndex === incomingIfIndex) {
      interfaces.delete(existingName);
    }
  }
}

function upsertInterface(
  container: ContainerState,
  attrs: Record<string, EventAttributeValue>,
  action: string
): void {
  const interfaceName = getAttrString(attrs, "ifname", "interface") ?? "";
  if (!interfaceName) {
    return;
  }
  if (shouldDeleteInterface(interfaceName, action)) {
    container.interfaces.delete(interfaceName);
    return;
  }

  const existing = container.interfaces.get(interfaceName);
  const next = baseInterfaceState(interfaceName, existing);
  applyInterfaceAttributes(next, attrs);
  preserveInterfaceNetemState(next, existing);
  if (action === "stats") {
    preserveInterfaceMetadata(next, existing);
  }

  removeInterfaceRecordsWithSameIndex(container.interfaces, interfaceName, next.ifIndex);
  container.interfaces.set(interfaceName, next);
}

interface EventLabContext {
  attrs: Record<string, EventAttributeValue>;
  containerName: string;
  endpointLabs: Map<string, LabState>;
  lab: LabState;
  labKey: string;
}

function resolveExistingLabEntry(
  labs: Map<string, LabState>,
  labPath: string,
  labName: string,
  containerName: string,
  preferredLabKey: string | null
): { key: string; lab: LabState } | null {
  return (
    findExistingLabEntry(labs, labPath) ??
    (containerName ? findLabEntryByContainerName(labs, containerName) : null) ??
    (!preferredLabKey && labName ? findLabEntryByName(labs, labName) : null)
  );
}

function cloneOrCreateLab(
  endpointId: string,
  attrs: Record<string, EventAttributeValue>,
  labName: string,
  labPath: string,
  existingLab: LabState | undefined
): LabState {
  if (!existingLab) {
    return {
      endpointId,
      name: labName,
      owner: getAttrString(attrs, "clab-owner", "owner") ?? "",
      topologyPath: labPath,
      containers: new Map()
    };
  }
  return {
    endpointId,
    name: labName || existingLab.name,
    owner: existingLab.owner,
    topologyPath: labPath || existingLab.topologyPath,
    containers: new Map(existingLab.containers)
  };
}

function resolveEventLabContext(
  endpointId: string,
  event: EventData,
  previousLabs: Map<string, LabState> | undefined
): EventLabContext | null {
  const attrs = event.attributes;
  const labName = getAttrString(attrs, "lab", "containerlab") ?? "";
  const labPath = getAttrString(attrs, "lab-path", "clab-topo-file") ?? "";
  const containerName =
    getAttrString(attrs, "name", "container-name", "container") ??
    getEventString(event, "actor_name", "actorName") ??
    "";
  const preferredLabKey = resolveLabStoreKey(labPath);
  const endpointLabs = new Map(previousLabs ?? new Map());
  const existingEntry = resolveExistingLabEntry(endpointLabs, labPath, labName, containerName, preferredLabKey);
  const labKey = preferredLabKey ?? existingEntry?.key ?? resolveNamedLabStoreKey(labName);
  if (!labKey || !containerName) {
    return null;
  }
  if (existingEntry && preferredLabKey && existingEntry.key !== preferredLabKey) {
    endpointLabs.delete(existingEntry.key);
  }
  return {
    attrs,
    containerName,
    endpointLabs,
    lab: cloneOrCreateLab(endpointId, attrs, labName, labPath, existingEntry?.lab),
    labKey
  };
}

function applyContainerEvent(
  context: EventLabContext,
  endpointId: string,
  action: string,
  holders: Map<string, MgmtHolder> | undefined
): void {
  const { attrs, containerName, endpointLabs, lab, labKey } = context;
  if (shouldRemoveContainer(action)) {
    lab.containers.delete(containerName);
    if (lab.containers.size === 0) {
      endpointLabs.delete(labKey);
    } else {
      endpointLabs.set(labKey, lab);
    }
    return;
  }

  const incoming = extractContainerState(endpointId, attrs, action);
  const existing = lab.containers.get(containerName);
  const container: ContainerState = withHolderAddresses(
    {
      ...(existing ?? incoming),
      ...incoming,
      status: resolveContainerEventStatus(attrs, action, incoming, existing),
      endpointId,
      interfaces: interfacesForContainerState(existing, incoming)
    },
    holders
  );
  lab.owner = incoming.owner || lab.owner;
  lab.topologyPath = incoming.labPath || lab.topologyPath;
  lab.name = incoming.labName || lab.name;
  lab.containers.set(containerName, container);
  endpointLabs.set(labKey, lab);
}

function applyInterfaceEvent(
  context: EventLabContext,
  endpointId: string,
  action: string,
  holders: Map<string, MgmtHolder> | undefined
): void {
  const { attrs, containerName, endpointLabs, lab, labKey } = context;
  const existing = lab.containers.get(containerName);
  if (!existing && action === "delete") {
    // The removed interface of a node that is already gone (on c9s they are
    // reported after the destroy): no placeholder node, or the lab comes back.
    if (lab.containers.size > 0) {
      endpointLabs.set(labKey, lab);
    }
    return;
  }
  const placeholder = extractContainerState(endpointId, attrs, action);
  const container: ContainerState = existing
    ? { ...existing, endpointId, interfaces: new Map(existing.interfaces) }
    : withHolderAddresses(placeholder, holders);
  upsertInterface(container, attrs, action);
  lab.containers.set(containerName, container);
  lab.topologyPath = placeholder.labPath || lab.topologyPath;
  lab.name = placeholder.labName || lab.name;
  endpointLabs.set(labKey, lab);
}

function applyLabEventContext(
  context: EventLabContext,
  endpointId: string,
  event: EventData,
  holders: Map<string, MgmtHolder> | undefined
): void {
  if (event.type === "container") {
    applyContainerEvent(context, endpointId, event.action, holders);
    return;
  }
  if (event.type === "interface" || event.type === "interface-stats") {
    applyInterfaceEvent(context, endpointId, event.action, holders);
  }
}

function mergeLabsByEndpoint(
  labsByEndpoint: Map<string, Map<string, LabState>>
): Map<string, LabState> {
  const merged = new Map<string, LabState>();
  for (const [endpointId, endpointLabs] of labsByEndpoint.entries()) {
    for (const [labKey, lab] of endpointLabs.entries()) {
      merged.set(`${endpointId}:${labKey}`, lab);
    }
  }
  return merged;
}

function firstSnapshotValue(
  containers: LabRuntimeSnapshotContainer[],
  pick: (container: LabRuntimeSnapshotContainer) => string | undefined
): string {
  for (const container of containers) {
    const value = pick(container)?.trim();
    if (value) {
      return value;
    }
  }
  return "";
}

function snapshotTopologyPath(snapshot: LabRuntimeSnapshot): string {
  return (
    firstSnapshotValue(snapshot.containers, (container) => container.absLabPath || container.labPath) ||
    snapshot.topologyPath ||
    ""
  );
}

function snapshotLabName(snapshot: LabRuntimeSnapshot): string {
  return firstSnapshotValue(snapshot.containers, (container) => container.labName) || snapshot.labName || "";
}

function labMatchesRemovalTarget(lab: LabState, target: LabRemovalTarget): boolean {
  if (target.endpointId && lab.endpointId !== target.endpointId) {
    return false;
  }

  const targetPath = normalizeLabStorePath(target.topologyPath);
  if (targetPath) {
    if (normalizeLabStorePath(lab.topologyPath) === targetPath) {
      return true;
    }
    return [...lab.containers.values()].some(
      (container) => normalizeLabStorePath(container.labPath) === targetPath
    );
  }

  const targetLabName = normalizeLabStoreName(target.labName);
  return Boolean(targetLabName) && normalizeLabStoreName(lab.name) === targetLabName;
}

function buildContainerFromSnapshot(
  endpointId: string,
  container: LabRuntimeSnapshotContainer,
  existing: ContainerState | undefined
): ContainerState {
  const status = container.status ?? existing?.status ?? "";
  const state = container.state?.trim() || stateFromStatus(status) || existing?.state || "";
  return {
    endpointId,
    name: container.name,
    containerId: container.containerId ?? existing?.containerId ?? "",
    labName: container.labName ?? existing?.labName ?? "",
    labPath: container.absLabPath ?? container.labPath ?? existing?.labPath ?? "",
    owner: container.owner ?? existing?.owner ?? "",
    nodeName: container.nodeName ?? existing?.nodeName ?? "",
    ...(existing?.rootNodeName === undefined ? {} : { rootNodeName: existing.rootNodeName }),
    kind: container.kind ?? existing?.kind ?? "",
    image: container.image ?? existing?.image ?? "",
    state,
    status,
    ipv4Address: container.ipv4Address ?? existing?.ipv4Address ?? "N/A",
    ipv6Address: container.ipv6Address ?? existing?.ipv6Address ?? "N/A",
    interfaces: new Map(existing?.interfaces ?? [])
  };
}

function replaceSnapshotInEndpointLabs(
  endpointId: string,
  endpointLabs: Map<string, LabState>,
  snapshot: LabRuntimeSnapshot
): Map<string, LabState> {
  const topologyPath = snapshotTopologyPath(snapshot);
  const labName = snapshotLabName(snapshot);
  const firstContainerName = firstSnapshotValue(snapshot.containers, (container) => container.name);
  const preferredLabKey = resolveLabStoreKey(topologyPath);
  const existingEntry = resolveExistingLabEntry(
    endpointLabs,
    topologyPath,
    labName,
    firstContainerName,
    preferredLabKey
  );
  const labKey = preferredLabKey ?? existingEntry?.key ?? resolveNamedLabStoreKey(labName);
  if (!labKey) {
    return endpointLabs;
  }

  const nextEndpointLabs = new Map(endpointLabs);
  if (existingEntry && existingEntry.key !== labKey) {
    nextEndpointLabs.delete(existingEntry.key);
  }

  const containers = new Map<string, ContainerState>();
  for (const container of snapshot.containers) {
    const containerName = container.name.trim();
    if (!containerName) {
      continue;
    }
    containers.set(
      containerName,
      buildContainerFromSnapshot(
        endpointId,
        { ...container, name: containerName },
        existingEntry?.lab.containers.get(containerName)
      )
    );
  }

  if (containers.size === 0) {
    nextEndpointLabs.delete(labKey);
    return nextEndpointLabs;
  }

  nextEndpointLabs.set(labKey, {
    endpointId,
    name: labName || existingEntry?.lab.name || "",
    owner: firstSnapshotValue(snapshot.containers, (container) => container.owner) || existingEntry?.lab.owner || "",
    topologyPath: topologyPath || existingEntry?.lab.topologyPath || "",
    containers
  });
  return nextEndpointLabs;
}

export const useLabStore = create<LabStoreState>((set, get) => ({
  labs: new Map(),
  labsByEndpoint: new Map(),
  connectedByEndpoint: new Map(),
  mgmtHoldersByEndpoint: new Map(),

  setConnected: (endpointId, connected) =>
    set((state) => {
      const connectedByEndpoint = new Map(state.connectedByEndpoint);
      connectedByEndpoint.set(endpointId, connected);
      return { connectedByEndpoint };
    }),

  processEvent: (endpointId, event) => {
    const { labsByEndpoint: previousLabsByEndpoint, mgmtHoldersByEndpoint } = get();
    if (isInternalNodeEvent(event)) {
      set((state) => applyHolderEvent(state, endpointId, event));
      return;
    }
    // A holder's interfaces are those of its node, which reports them itself.
    if (isHolderContainerEvent(event, mgmtHoldersByEndpoint.get(endpointId))) {
      return;
    }
    const context = resolveEventLabContext(endpointId, event, previousLabsByEndpoint.get(endpointId));
    if (!context) {
      return;
    }
    applyLabEventContext(context, endpointId, event, mgmtHoldersByEndpoint.get(endpointId));

    set((state) => {
      const labsByEndpoint = new Map(state.labsByEndpoint);
      labsByEndpoint.set(endpointId, context.endpointLabs);
      return {
        labsByEndpoint,
        labs: mergeLabsByEndpoint(labsByEndpoint)
      };
    });
  },

  removeLabByTopology: (target) =>
    set((state) => {
      let changed = false;
      const labsByEndpoint = new Map(state.labsByEndpoint);

      for (const [endpointId, endpointLabs] of state.labsByEndpoint.entries()) {
        if (target.endpointId && endpointId !== target.endpointId) {
          continue;
        }

        const nextEndpointLabs = new Map(endpointLabs);
        for (const [labKey, lab] of endpointLabs.entries()) {
          if (labMatchesRemovalTarget(lab, target)) {
            nextEndpointLabs.delete(labKey);
            changed = true;
          }
        }

        if (nextEndpointLabs.size === 0) {
          labsByEndpoint.delete(endpointId);
        } else if (nextEndpointLabs.size !== endpointLabs.size) {
          labsByEndpoint.set(endpointId, nextEndpointLabs);
        }
      }

      if (!changed) {
        return state;
      }

      return {
        labsByEndpoint,
        labs: mergeLabsByEndpoint(labsByEndpoint)
      };
    }),

  replaceLabSnapshot: (snapshot) =>
    set((state) => {
      const endpointId = snapshot.endpointId.trim();
      if (!endpointId) {
        return state;
      }

      const previousEndpointLabs = state.labsByEndpoint.get(endpointId) ?? new Map();
      const nextEndpointLabs = replaceSnapshotInEndpointLabs(endpointId, previousEndpointLabs, snapshot);
      if (nextEndpointLabs === previousEndpointLabs) {
        return state;
      }

      const labsByEndpoint = new Map(state.labsByEndpoint);
      if (nextEndpointLabs.size === 0) {
        labsByEndpoint.delete(endpointId);
      } else {
        labsByEndpoint.set(endpointId, nextEndpointLabs);
      }

      return {
        labsByEndpoint,
        labs: mergeLabsByEndpoint(labsByEndpoint)
      };
    }),

  updateInterfaceNetemState: (update) =>
    set((state) => {
      let changed = false;
      const labsByEndpoint = new Map(state.labsByEndpoint);

      for (const [endpointId, endpointLabs] of state.labsByEndpoint.entries()) {
        if (update.endpointId && endpointId !== update.endpointId) {
          continue;
        }

        let endpointChanged = false;
        const nextEndpointLabs = new Map(endpointLabs);

        for (const [labKey, lab] of endpointLabs.entries()) {
          if (!labMatchesNetemTarget(lab, update)) {
            continue;
          }

          for (const [containerKey, container] of lab.containers.entries()) {
            if (!containerMatchesNetemTarget(lab, container, update.nodeName)) {
              continue;
            }
            const interfaceEntry = findInterfaceEntry(container.interfaces, update.interfaceName);
            if (!interfaceEntry) {
              continue;
            }
            const [interfaceKey, iface] = interfaceEntry;
            if (!interfaceNetemPatchChanges(iface, update.netem)) {
              continue;
            }

            const nextInterfaces = new Map(container.interfaces);
            nextInterfaces.set(interfaceKey, applyNetemPatch(iface, update.netem));

            const nextContainers = new Map(lab.containers);
            nextContainers.set(containerKey, { ...container, interfaces: nextInterfaces });
            nextEndpointLabs.set(labKey, { ...lab, containers: nextContainers });
            endpointChanged = true;
            changed = true;
            break;
          }
        }

        if (endpointChanged) {
          labsByEndpoint.set(endpointId, nextEndpointLabs);
        }
      }

      if (!changed) {
        return state;
      }

      return {
        labsByEndpoint,
        labs: mergeLabsByEndpoint(labsByEndpoint)
      };
    }),

  clearEndpoint: (endpointId) =>
    set((state) => {
      const labsByEndpoint = new Map(state.labsByEndpoint);
      const connectedByEndpoint = new Map(state.connectedByEndpoint);
      const mgmtHoldersByEndpoint = new Map(state.mgmtHoldersByEndpoint);
      labsByEndpoint.delete(endpointId);
      connectedByEndpoint.delete(endpointId);
      mgmtHoldersByEndpoint.delete(endpointId);
      return {
        labsByEndpoint,
        connectedByEndpoint,
        mgmtHoldersByEndpoint,
        labs: mergeLabsByEndpoint(labsByEndpoint)
      };
    }),

  clear: () => set({
    labs: new Map(),
    labsByEndpoint: new Map(),
    connectedByEndpoint: new Map(),
    mgmtHoldersByEndpoint: new Map()
  }),

  getAllLabs: () => get().labs,
  getLabsForEndpoint: (endpointId) => get().labsByEndpoint.get(endpointId) ?? new Map()
}));
