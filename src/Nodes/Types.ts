/* eslint-disable @typescript-eslint/no-unused-vars */
import { PORTS } from "../Config";
export type NodeTypes =
  | "router"
  | "switch"
  | "firewall"
  | "server"
  | "client"
  | "crypto"
  | "ids"
  | "external";

export const NODE_LABELS: Record<NodeTypes, string> = {
  router: "Роутер",
  switch: "Коммутатор",
  firewall: "Фаервол",
  server: "Сервер",
  client: "Клиент",
  crypto: "СКЗИ",
  ids: "IDS/IPS",
  external: "Интернет",
};

export type NodeStatus =
  "active" | "installing" | "awaiting_config" | "disabled" | "rebooting";
export type RouterMode = "balanced" | "shortest" | "secure";
export type ServerRole = "universal" | "internal" | "public";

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
  isExternal?: boolean;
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
    isExternal: false,
    targetId,
    isResponse,
    isStealth: false,
  };
}

// Factory functions to create nodes and links with unique IDs
let nodeIdCounter = 1;

// Firewall types and rules
export type FirewallCondition =
  "malicious" | "external" | "encrypted" | "unencrypted" | "any";
export type FirewallAction = "block" | "allow";
export type FirewallOverloadPolicy = "fail_closed" | "fail_open";

export interface FirewallRule {
  id: string;
  condition: FirewallCondition;
  action: FirewallAction;
}

let fwRuleIdCounter = 1;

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
  maxPorts: number = 2;
  spawnInterval: number = 0;
  spawnTimer: number = 0;
  packetsPerSpawn: number = 1;

  constructor(type: NodeTypes, x: number, y: number) {
    this.id = `n${nodeIdCounter++}`;
    this.type = type;
    this.x = x;
    this.y = y;
    this.maxPorts = PORTS[type] ?? 2;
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

  protected onRebootComplete(): void {
    this.status = "active";
    this.currentLoad = this.getMinLoad();
    this.overloadAccumulator = 0;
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
        this.onRebootComplete();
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
// Server node, can respond to packets and filter traffic by network role
export class ServerNode extends BaseNode {
  role: ServerRole = "universal";

  constructor(x: number, y: number) {
    super("server", x, y);
    this.maxCapacity = 14;
    this.maxOverloadTime = 7000;
  }

  public getDisplayLabel(): string {
    if (this.role === "internal") return "Сервер [INT]";
    if (this.role === "public") return "Сервер [WEB]";
    return "Сервер";
  }

  public setRole(role: ServerRole): void {
    this.role = role;
    this.maxCapacity = role === "universal" ? 14 : 18;
  }

  public acceptsFrom(sourceType: NodeTypes): boolean {
    if (this.role === "internal") return sourceType === "client";
    if (this.role === "public") return sourceType === "external";
    return true;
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
// Router node routes packets according to its routing mode
export class RouterNode extends BaseNode {
  routingMode: RouterMode = "balanced";

  constructor(x: number, y: number) {
    super("router", x, y);
    this.maxCapacity = 28;
    this.maxOverloadTime = 6000;
  }

  public getDisplayLabel(): string {
    if (this.routingMode === "shortest") return "Роутер [MIN]";
    if (this.routingMode === "secure") return "Роутер [SEC]";
    return "Роутер";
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
// Firewall node filters packets top-down using ordered policy rules
export class FirewallNode extends BaseNode {
  rules: FirewallRule[] = [
    { id: `r${fwRuleIdCounter++}`, condition: "malicious", action: "block" },
  ];
  overloadPolicy: FirewallOverloadPolicy = "fail_closed";
  readonly maxRules = 4;

  constructor(x: number, y: number) {
    super("firewall", x, y);
    this.maxCapacity = 12;
    this.maxOverloadTime = 6000;
  }

  public getMinLoad(): number {
    return Math.min(this.maxRules, this.rules.length);
  }

  public getPacketLoadCost(packet: Packet): number {
    // Stateful-фильтрация: ответные пакеты не требуют повторной инспекции
    return packet.isResponse ? 0 : 1;
  }

  public addRule(): void {
    if (this.rules.length >= this.maxRules) return;
    const used = new Set(this.rules.map((r) => r.condition));
    const fallbackOrder: FirewallCondition[] = [
      "external",
      "unencrypted",
      "encrypted",
      "malicious",
      "any",
    ];
    const nextCondition = fallbackOrder.find((c) => !used.has(c)) ?? "external";

    this.rules.push({
      id: `r${fwRuleIdCounter++}`,
      condition: nextCondition,
      action: nextCondition === "encrypted" ? "allow" : "block",
    });
  }

  public removeRule(index: number): void {
    if (index < 0 || index >= this.rules.length) return;
    this.rules.splice(index, 1);
  }

  public moveRule(index: number, dir: -1 | 1): void {
    const target = index + dir;
    if (target < 0 || target >= this.rules.length) return;
    const [rule] = this.rules.splice(index, 1);
    this.rules.splice(target, 0, rule);
  }

  public getRuleConflicts(): string[] {
    const warnings: string[] = [];

    for (let i = 0; i < this.rules.length; i++) {
      const curr = this.rules[i];
      for (let j = 0; j < i; j++) {
        const prev = this.rules[j];

        if (prev.condition === "any") {
          warnings.push(
            `Правило #${i + 1} перекрыто правилом #${j + 1} («Любой»).`,
          );
          break;
        }
        if (prev.condition === curr.condition) {
          warnings.push(
            `Правило #${i + 1} дублирует условие правила #${j + 1}.`,
          );
          break;
        }
        if (
          prev.action === "allow" &&
          curr.condition === "malicious" &&
          curr.action === "block" &&
          (prev.condition === "external" || prev.condition === "unencrypted")
        ) {
          const condName =
            prev.condition === "external" ? "Внешний" : "Без шифра";
          warnings.push(
            `#${j + 1} («${condName} → Пропустить») пропустит вирусы мимо #${i + 1}!`,
          );
        }
      }
    }

    return warnings;
  }

  private matchesCondition(
    condition: FirewallCondition,
    packet: Packet,
  ): boolean {
    switch (condition) {
      case "malicious":
        return packet.type === "malicious" && !packet.isStealth;
      case "external":
        return !!packet.isExternal;
      case "encrypted":
        return packet.isEncrypted;
      case "unencrypted":
        return !packet.isEncrypted;
      case "any":
        return true;
    }
  }

  public canPassPacket(packet: Packet): boolean {
    if (this.status !== "active") return false;

    if (this.currentLoad >= this.maxCapacity) {
      return this.overloadPolicy === "fail_open";
    }

    // Установленные ответы сервера проходят без повторной фильтрации
    if (packet.isResponse) return true;

    for (const rule of this.rules) {
      if (this.matchesCondition(rule.condition, packet)) {
        return rule.action === "allow";
      }
    }

    return true;
  }
}

export class SwitchNode extends BaseNode {
  constructor(x: number, y: number) {
    super("switch", x, y);
    this.maxCapacity = 36;
    this.maxOverloadTime = 6000;
  }

  public getPacketLoadCost(_packet: Packet): number {
    return 0.5;
  }
}

// IDS IPS node detects malicious packets and can trigger alerts
export class IDSNode extends BaseNode {
  ipsMode: boolean = false; // false = IDS , true = IPS
  pendingIpsMode: boolean | null = null;
  private applyPendingOnReboot: boolean = false;

  falsePositiveChance: number = 0.05;
  detectedCount: number = 0;
  blockedCount: number = 0;

  constructor(x: number, y: number) {
    super("ids", x, y);
    this.maxCapacity = 14;
    this.maxOverloadTime = 7000;
  }

  public getDisplayLabel(): string {
    const base = this.ipsMode ? "IPS" : "IDS";
    if (this.pendingIpsMode !== null) {
      return `${base} -> ${this.pendingIpsMode ? "IPS" : "IDS"}`;
    }
    return base;
  }

  public getMinLoad(): number {
    return this.ipsMode ? 4 : 0;
  }

  public getPacketLoadCost(packet: Packet): number {
    if (packet.isResponse) return 0;
    return this.ipsMode ? 2 : 1;
  }

  public toggleMode(): boolean {
    if (this.status === "awaiting_config" || this.status === "disabled") {
      this.ipsMode = !this.ipsMode;
      this.pendingIpsMode = null;
      return false;
    }

    const targetMode = !this.ipsMode;
    this.pendingIpsMode =
      this.pendingIpsMode === targetMode ? null : targetMode;
    return true;
  }

  public manualReboot(): void {
    this.applyPendingOnReboot = true;
    this.triggerReboot();
  }

  protected onRebootComplete(): void {
    if (this.applyPendingOnReboot && this.pendingIpsMode !== null) {
      this.ipsMode = this.pendingIpsMode;
      this.pendingIpsMode = null;
    }
    this.applyPendingOnReboot = false;
    super.onRebootComplete();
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
    case "switch":
      return new SwitchNode(x, y);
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
