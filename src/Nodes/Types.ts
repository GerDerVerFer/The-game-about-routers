/* eslint-disable @typescript-eslint/no-unused-vars */
export type NodeTypes =
  "router" | "firewall" | "server" | "client" | "crypto" | "ids" | "external";

export const NODE_LABELS: Record<NodeTypes, string> = {
  router: "Роутер",
  firewall: "Фаервол",
  server: "Сервер",
  client: "Клиент",
  crypto: "СКЗИ",
  ids: "IDS/IPS",
  external: "Интернет",
};

export type NodeStatus =
  "active" | "installing" | "awaiting_config" | "disabled" | "rebooting";

export interface GeneratedPacketDetails {
  type: "data" | "malicious";
  isStealth: boolean;
}

// Packets
export interface Packet {
  id: string;
  type: "data" | "malicious";
  path: string[];
  progress: number;
  currentSegment: number;
  sourceId: string;
  targetId: string;
  isResponse: boolean;
  isEncrypted: boolean;
  isStealth?: boolean;
  wasFalsePositive?: boolean;
}

// Nodes
export interface Node {
  id: string;
  type: NodeTypes;
  x: number;
  y: number;
  status: NodeStatus;
  installationProgress: number;
  isUsed: boolean;
}
// Links
export interface Link {
  id: string;
  fromId: string;
  toId: string;
}

let linkIdCounter = 1;
let packetIdCounter = 1;

export function createPacket(
  path: string[],
  type: "data" | "malicious",
  sourceId: string,
  targetId: string,
  isResponse: boolean = false,
): Packet {
  return {
    id: `p${packetIdCounter++}`,
    type,
    path,
    progress: 0,
    currentSegment: 0,
    sourceId,
    isEncrypted: false,
    targetId,
    isResponse,
    isStealth: false,
  };
}

// Factory functions to create nodes and links with unique IDs
let nodeIdCounter = 1;

// Base class for all nodes
export abstract class BaseNode {
  id: string;
  type: NodeTypes;
  x: number;
  y: number;
  status: NodeStatus = "installing";
  installationProgress: number = 0;
  isUsed: boolean = false;

  overloadAccumulator: number = 0; // MS! node were overloaded ticker
  maxOverloadTime: number = 4000; // REboot timer
  rebootDuration: number = 5000; // Rebooting
  rebootTimer: number = 0;

  currentLoad: number = 0;
  maxCapacity: number = 100;
  spawnInterval: number = 0; // MS! Spawn interval for generating packets
  spawnTimer: number = 0;
  packetsPerSpawn: number = 1;

  constructor(type: NodeTypes, x: number, y: number) {
    this.id = `n${nodeIdCounter++}`;
    this.type = type;
    this.x = x;
    this.y = y;
  }

  public getGeneratedPacketDetails(
    threatBoost: number = 1,
  ): GeneratedPacketDetails | null {
    const totalMalicious = Math.min(0.8, 0.4 * threatBoost);
    const stealthShare = threatBoost > 1.2 ? 0.5 : 0.375;
    const stealthChance = totalMalicious * stealthShare;
    const regularMaliciousChance = totalMalicious - stealthChance;
    const dataChance = Math.max(0.15, 0.95 - totalMalicious);

    const rand = Math.random();
    if (rand < dataChance) return { type: "data", isStealth: false };
    if (rand < dataChance + regularMaliciousChance) {
      return { type: "malicious", isStealth: false };
    }
    if (rand < dataChance + totalMalicious) {
      return { type: "malicious", isStealth: true };
    }
    return null;
  }

  public getDisplayLabel(): string {
    return NODE_LABELS[this.type];
  }

  public getMinLoad(): number {
    return 0;
  }

  public getPacketLoadCost(_packet: Packet): number {
    return 1;
  }

  public triggerReboot(duration: number = this.rebootDuration): void {
    this.status = "rebooting";
    this.rebootTimer = duration;
    this.currentLoad = 0;
    this.overloadAccumulator = 0;
  }

  public shouldSpawn(deltaMS: number, rateMultiplier: number = 1): boolean {
    if (
      this.status !== "active" ||
      this.spawnInterval <= 0 ||
      rateMultiplier <= 0
    ) {
      return false;
    }
    this.spawnTimer += deltaMS * rateMultiplier;
    if (this.spawnTimer >= this.spawnInterval) {
      this.spawnTimer = Math.min(
        this.spawnTimer - this.spawnInterval,
        this.spawnInterval,
      );
      return true;
    }
    return false;
  }

  public canPassPacket(_packet: Packet): boolean {
    if (this.status !== "active") return false;
    if (this.currentLoad >= this.maxCapacity) return false;
    return true;
  }

  // Ticking on devices
  public tick(deltaMS: number) {
    if (this.status === "rebooting") {
      this.rebootTimer -= deltaMS;
      if (this.rebootTimer <= 0) {
        this.status = "active"; // Rebooted!
        this.currentLoad = this.getMinLoad();
        this.overloadAccumulator = 0;
      }
      return; // Cant heat or cool
    }

    // Cooling
    const minLoad = this.getMinLoad();
    if (this.currentLoad > minLoad) {
      const coolingPerSec = Math.max(2, this.maxCapacity * 0.5);
      this.currentLoad = Math.max(
        minLoad,
        this.currentLoad - (coolingPerSec * deltaMS) / 1000,
      );
    } else if (this.currentLoad < minLoad) {
      this.currentLoad = minLoad;
    }

    // Heating logic
    if (this.currentLoad >= this.maxCapacity) {
      this.overloadAccumulator += deltaMS;
      if (this.overloadAccumulator >= this.maxOverloadTime) {
        this.triggerReboot();
      }
    } else {
      // Cooling
      this.overloadAccumulator = Math.max(
        0,
        this.overloadAccumulator - deltaMS,
      );
    }
  }
}

// Specific node types with their unique behaviors
// Client node generates data packets
export class ClientNode extends BaseNode {
  activeTimeMS: number = 0;
  hasConnectedOnce: boolean = false;

  constructor(x: number, y: number) {
    super("client", x, y);
    this.spawnInterval = 1800;
  }

  public tick(deltaMS: number) {
    super.tick(deltaMS);
    if (this.status === "active") {
      this.activeTimeMS += deltaMS;
    }
  }

  public canPenalizeNoRoute(): boolean {
    return this.hasConnectedOnce || this.activeTimeMS >= 8000;
  }

  public getGeneratedPacketDetails(): GeneratedPacketDetails | null {
    return { type: "data", isStealth: false };
  }
}

// Server node, can respond to packets and always allows packets to pass
export class ServerNode extends BaseNode {
  constructor(x: number, y: number) {
    super("server", x, y);
    this.maxCapacity = 14;
    this.maxOverloadTime = 7000;
  }
}

// SKZI, encrypting packets for more income
export class CryptoNode extends BaseNode {
  constructor(x: number, y: number) {
    super("crypto", x, y);
    this.maxCapacity = 8;
    this.maxOverloadTime = 6000;
  }

  public getPacketLoadCost(packet: Packet): number {
    return packet.isResponse ? 0.5 : 1;
  }
}

// Router node has a maximum capacity for packets and dropspackets if overloaded
export class RouterNode extends BaseNode {
  constructor(x: number, y: number) {
    super("router", x, y);
    this.maxCapacity = 28;
    this.maxOverloadTime = 6000;
  }

  public getPacketLoadCost(packet: Packet): number {
    return packet.isResponse ? 0.5 : 1;
  }
}

// Internet node generates malicious packets and always allows packets to pass
export class ExternalNode extends BaseNode {
  constructor(x: number, y: number) {
    super("external", x, y);
    this.maxCapacity = 999999;
    this.maxOverloadTime = 9999999;
    this.spawnInterval = 1200;
    this.packetsPerSpawn = 2;
  }

  public getGeneratedPacketDetails(
    _threatBoost?: number,
  ): GeneratedPacketDetails | null {
    const rand = Math.random();
    if (rand < 0.55) return { type: "data", isStealth: false };
    if (rand < 0.8) return { type: "malicious", isStealth: false };
    if (rand < 0.95) return { type: "malicious", isStealth: true };
    return null;
  }
}

// Firewall node blocks malicious packets if the blockMalicious property is true
export class FirewallNode extends BaseNode {
  blockMalicious: boolean = true;

  constructor(x: number, y: number) {
    super("firewall", x, y);
    this.maxCapacity = 10;
    this.maxOverloadTime = 6000;
  }
  public getPacketLoadCost(packet: Packet): number {
    return packet.isResponse ? 0 : 1;
  }

  public canPassPacket(packet: Packet): boolean {
    if (!super.canPassPacket(packet)) return false;
    if (
      packet.type === "malicious" &&
      !packet.isStealth &&
      this.blockMalicious
    ) {
      return false;
    }
    return true;
  }
}

// IDS IPS node detects malicious packets and can trigger alerts
export class IDSNode extends BaseNode {
  ipsMode: boolean = false; // false = IDS (детекция), true = IPS (автоблокировка)
  falsePositiveChance: number = 0.05; // 5% шанс ложного срабатывания в IPS
  detectedCount: number = 0;
  blockedCount: number = 0;

  constructor(x: number, y: number) {
    super("ids", x, y);
    this.maxCapacity = 14;
    this.maxOverloadTime = 7000;
  }

  public getDisplayLabel(): string {
    return this.ipsMode ? "IPS" : "IDS";
  }

  public getMinLoad(): number {
    return this.ipsMode ? 4 : 0; // Фоновая нагрузка движка глубокой инспекции
  }

  public getPacketLoadCost(packet: Packet): number {
    if (packet.isResponse) return 0;
    return this.ipsMode ? 2 : 1;
  }

  public toggleMode(): void {
    this.ipsMode = !this.ipsMode;
    this.triggerReboot();
  }

  public canPassPacket(packet: Packet): boolean {
    if (!super.canPassPacket(packet)) return false;

    if (this.ipsMode) {
      if (packet.type === "malicious") {
        if (packet.isStealth) {
          packet.isStealth = false;
        }
        this.detectedCount++;
        this.blockedCount++;
        return false;
      }

      if (
        packet.type === "data" &&
        !packet.isResponse &&
        Math.random() < this.falsePositiveChance
      ) {
        packet.wasFalsePositive = true;
        this.blockedCount++;
        return false;
      }
    }

    return true;
  }
}

// Dummies (now)
export class StandardNode extends BaseNode {
  constructor(type: NodeTypes, x: number, y: number) {
    super(type, x, y);
  }
}

export function createNode(type: NodeTypes, x: number, y: number): BaseNode {
  switch (type) {
    case "client":
      return new ClientNode(x, y);
    case "external":
      return new ExternalNode(x, y);
    case "firewall":
      return new FirewallNode(x, y);
    case "server":
      return new ServerNode(x, y);
    case "router":
      return new RouterNode(x, y);
    case "crypto":
      return new CryptoNode(x, y);
    case "ids":
      return new IDSNode(x, y);
    default:
      return new StandardNode(type, x, y);
  }
}

export function createLink(fromId: string, toId: string): Link {
  return {
    id: `l${linkIdCounter++}`,
    fromId,
    toId,
  };
}
