import { TIME } from "../Config";
import { ClientNode, ServerNode } from "../Nodes/Types";
import type { CanvasRenderer } from "./Canvas";
import type { GameSimulation } from "./Simulation";

export interface ContractModifiers {
  clientRateMult: number;
  externalRateMult: number;
  threatBoost: number;
}

export interface ContractDefinition {
  id: string;
  title: string;
  description: string;
  requiredReputation: number;
  durationHours: number;
  minActiveClients: number;
  minEncryptedDelivered: number;
  requireSegmentedServers: boolean;
  maxPacketLossPercent: number;
  maxHacks: number;
  minMaintainReputation: number;
  rewardBudget: number;
  rewardReputation: number;
  failPenaltyBudget: number;
  failPenaltyReputation: number;
  isFinal?: boolean;
  modifiers: ContractModifiers;
}

export interface ContractEvaluation {
  activeClients: number;
  hasInternalServer: boolean;
  hasPublicServer: boolean;
  encryptedDelivered: number;
  packetLossPercent: number;
  totalPackets: number;
  hacks: number;
  reputation: number;
  structuralOk: boolean;
  completionOk: boolean;
  breachedByHack: boolean;
  breachedByReputation: boolean;
}

export interface ContractTickResult {
  event: "none" | "completed" | "failed";
  contract?: ContractDefinition;
  failReason?: string;
  isVictory?: boolean;
}

export const CONTRACTS: ContractDefinition[] = [
  {
    id: "pilot_office",
    title: "Пилотный запуск",
    description:
      "Соберите базовый защищённый контур с выходом в Интернет и продержитесь без взломов.",
    requiredReputation: 0,
    durationHours: 8,
    minActiveClients: 1,
    minEncryptedDelivered: 0,
    requireSegmentedServers: false,
    maxPacketLossPercent: 12,
    maxHacks: 0,
    minMaintainReputation: 40,
    rewardBudget: 800,
    rewardReputation: 5,
    failPenaltyBudget: 200,
    failPenaltyReputation: 5,
    modifiers: {
      clientRateMult: 1.0,
      externalRateMult: 1.0,
      threatBoost: 1.0,
    },
  },
  {
    id: "branch_expansion",
    title: "Расширение отдела",
    description:
      "Подключите 4 рабочих места (пригодится Коммутатор) и выдержите повышенный офисный трафик.",
    requiredReputation: 65,
    durationHours: 12,
    minActiveClients: 4,
    minEncryptedDelivered: 0,
    requireSegmentedServers: false,
    maxPacketLossPercent: 8,
    maxHacks: 0,
    minMaintainReputation: 60,
    rewardBudget: 1600,
    rewardReputation: 8,
    failPenaltyBudget: 350,
    failPenaltyReputation: 6,
    modifiers: {
      clientRateMult: 1.35,
      externalRateMult: 1.0,
      threatBoost: 1.05,
    },
  },
  {
    id: "crypto_gateway",
    title: "Финансовый шлюз",
    description:
      "Обеспечьте передачу зашифрованных пакетов через СКЗИ при повышенном внешнем давлении.",
    requiredReputation: 75,
    durationHours: 14,
    minActiveClients: 2,
    minEncryptedDelivered: 25,
    requireSegmentedServers: false,
    maxPacketLossPercent: 6,
    maxHacks: 0,
    minMaintainReputation: 70,
    rewardBudget: 2600,
    rewardReputation: 10,
    failPenaltyBudget: 500,
    failPenaltyReputation: 8,
    modifiers: {
      clientRateMult: 1.05,
      externalRateMult: 1.2,
      threatBoost: 1.25,
    },
  },
  {
    id: "gov_audit",
    title: "Государственный аудит",
    description:
      "Разделите серверы на Внутренний [INT] и Публичный [WEB], шифруйте трафик и отразите атаки.",
    requiredReputation: 80,
    durationHours: 16,
    minActiveClients: 3,
    minEncryptedDelivered: 35,
    requireSegmentedServers: true,
    maxPacketLossPercent: 5,
    maxHacks: 0,
    minMaintainReputation: 75,
    rewardBudget: 4500,
    rewardReputation: 15,
    failPenaltyBudget: 800,
    failPenaltyReputation: 10,
    isFinal: true,
    modifiers: {
      clientRateMult: 1.15,
      externalRateMult: 1.35,
      threatBoost: 1.45,
    },
  },
];

export class ContractManager {
  public activeContract: ContractDefinition | null = null;
  public completedIds = new Set<string>();
  public elapsedMinutes = 0;
  public victoryShown = false;

  public getModifiers(): ContractModifiers {
    return (
      this.activeContract?.modifiers ?? {
        clientRateMult: 1,
        externalRateMult: 1,
        threatBoost: 1,
      }
    );
  }

  public canAccept(contract: ContractDefinition, reputation: number): boolean {
    if (this.activeContract) return false;
    return reputation >= contract.requiredReputation;
  }

  public accept(contractId: string, sim: GameSimulation): boolean {
    if (this.activeContract) return false;
    const found = CONTRACTS.find((c) => c.id === contractId);
    if (!found || sim.reputation < found.requiredReputation) return false;

    this.activeContract = found;
    this.elapsedMinutes = 0;
    sim.resetStats();
    return true;
  }

  public cancel(sim: GameSimulation): ContractDefinition | null {
    if (!this.activeContract) return null;
    const cancelled = this.activeContract;
    this.activeContract = null;
    this.elapsedMinutes = 0;
    sim.applyContractOutcome(
      -cancelled.failPenaltyBudget,
      -cancelled.failPenaltyReputation,
    );
    return cancelled;
  }

  public evaluate(
    sim: GameSimulation,
    scene: CanvasRenderer,
  ): ContractEvaluation | null {
    const c = this.activeContract;
    if (!c) return null;

    const allNodes = scene.nodes.getAll();
    const activeClients = allNodes.filter(
      (n) => n.data instanceof ClientNode && n.data.status === "active",
    ).length;

    const hasInternalServer = allNodes.some(
      (n) =>
        n.data instanceof ServerNode &&
        n.data.status === "active" &&
        n.data.role === "internal",
    );
    const hasPublicServer = allNodes.some(
      (n) =>
        n.data instanceof ServerNode &&
        n.data.status === "active" &&
        n.data.role === "public",
    );

    const totalPackets = sim.stats.delivered + sim.stats.dropped;
    const packetLossPercent = sim.getPacketLossPercent();
    const encryptedDelivered = sim.stats.encryptedDelivered;
    const hacks = sim.stats.hacks;
    const reputation = sim.reputation;

    const serversOk =
      !c.requireSegmentedServers || (hasInternalServer && hasPublicServer);
    const structuralOk =
      activeClients >= c.minActiveClients &&
      serversOk &&
      reputation >= c.minMaintainReputation;

    const lossOk =
      totalPackets < 15 || packetLossPercent <= c.maxPacketLossPercent;
    const encryptedOk = encryptedDelivered >= c.minEncryptedDelivered;

    return {
      activeClients,
      hasInternalServer,
      hasPublicServer,
      encryptedDelivered,
      packetLossPercent,
      totalPackets,
      hacks,
      reputation,
      structuralOk,
      completionOk: structuralOk && lossOk && encryptedOk,
      breachedByHack: hacks > c.maxHacks,
      breachedByReputation: reputation < c.minMaintainReputation - 15,
    };
  }

  public tick(
    scaledDeltaMS: number,
    sim: GameSimulation,
    scene: CanvasRenderer,
  ): ContractTickResult {
    const c = this.activeContract;
    if (!c) return { event: "none" };

    const evalState = this.evaluate(sim, scene)!;

    if (evalState.breachedByHack) {
      this.activeContract = null;
      this.elapsedMinutes = 0;
      sim.applyContractOutcome(-c.failPenaltyBudget, -c.failPenaltyReputation);
      return {
        event: "failed",
        contract: c,
        failReason: "взлом периметра",
      };
    }

    if (evalState.breachedByReputation) {
      this.activeContract = null;
      this.elapsedMinutes = 0;
      sim.applyContractOutcome(-c.failPenaltyBudget, -c.failPenaltyReputation);
      return {
        event: "failed",
        contract: c,
        failReason: "критическое падение репутации",
      };
    }

    const durationMinutes = c.durationHours * 60;
    if (evalState.structuralOk && this.elapsedMinutes < durationMinutes) {
      const deltaMinutes =
        (scaledDeltaMS / 1000) * TIME.MINUTES_PER_REAL_SECOND;
      this.elapsedMinutes = Math.min(
        durationMinutes,
        this.elapsedMinutes + deltaMinutes,
      );
    }

    if (this.elapsedMinutes >= durationMinutes && evalState.completionOk) {
      this.activeContract = null;
      this.elapsedMinutes = 0;
      this.completedIds.add(c.id);
      sim.applyContractOutcome(c.rewardBudget, c.rewardReputation);

      const isVictory = Boolean(c.isFinal && !this.victoryShown);
      if (isVictory) {
        this.victoryShown = true;
      }

      return {
        event: "completed",
        contract: c,
        isVictory,
      };
    }

    return { event: "none" };
  }
}
