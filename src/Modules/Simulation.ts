import type { Application } from "pixi.js";
import { ECONOMY, REPUTATION, TIME } from "../Config";
import {
  ClientNode,
  CryptoNode,
  ExternalNode,
  FirewallNode,
  IDSNode,
  RouterNode,
  SwitchNode,
} from "../Nodes/Types";
import type { AlertsManager } from "../UI/Alerts";
import type { HUD } from "../UI/HUD";
import type { CanvasRenderer } from "./Canvas";
import type { ContractModifiers } from "./Contracts";
import type { DayCycleManager } from "./Daycycle";

export interface NetworkStats {
  delivered: number;
  dropped: number;
  encryptedDelivered: number;
  hacks: number;
  blockedViruses: number;
}

export class GameSimulation {
  public budget: number = ECONOMY.START_BUDGET;
  public reputation: number = REPUTATION.START;
  public isGameOver = false;

  public stats: NetworkStats = {
    delivered: 0,
    dropped: 0,
    encryptedDelivered: 0,
    hacks: 0,
    blockedViruses: 0,
  };

  private currentIncome = 0;
  private currentUpkeep = 0;
  private actualIncomeAccumulator = 0;
  private timeSinceLastFinanceTick = 0;
  private bankruptTimer = 0;
  private deliveryStreak = 0;
  private hadHackToday = false;

  constructor(
    private app: Application,
    private scene: CanvasRenderer,
    private alerts: AlertsManager,
    private hud: HUD,
  ) {
    this.bindPacketCallbacks();
    this.syncFinanceUI();
    this.hud.updateReputation(this.reputation);
  }

  public resetStats(): void {
    this.stats = {
      delivered: 0,
      dropped: 0,
      encryptedDelivered: 0,
      hacks: 0,
      blockedViruses: 0,
    };
  }

  public getPacketLossPercent(): number {
    const total = this.stats.delivered + this.stats.dropped;
    if (total === 0) return 0;
    return (this.stats.dropped / total) * 100;
  }

  public applyContractOutcome(budgetDelta: number, repDelta: number): void {
    this.budget += budgetDelta;
    this.syncFinanceUI();
    if (repDelta !== 0) {
      this.changeReputation(repDelta);
    }
  }

  private triggerGameOver(title: string, subtitle: string): void {
    if (this.isGameOver) return;
    this.isGameOver = true;
    this.app.ticker.stop();
    this.hud.showGameOver(title, subtitle);
  }

  private getReputationIncomeMult(): number {
    if (this.reputation >= REPUTATION.HIGH_THRESHOLD) {
      return REPUTATION.HIGH_INCOME_MULT;
    }
    if (this.reputation < REPUTATION.LOW_THRESHOLD) {
      return REPUTATION.LOW_INCOME_MULT;
    }
    return 1;
  }

  private syncFinanceUI(bankruptSecondsLeft: number | null = null): void {
    this.hud.updateFinance(
      this.budget,
      this.currentIncome,
      this.currentUpkeep,
      bankruptSecondsLeft,
    );
  }

  private changeReputation(delta: number): void {
    if (this.isGameOver) return;
    this.reputation = Math.max(
      REPUTATION.MIN,
      Math.min(REPUTATION.MAX, this.reputation + delta),
    );
    this.hud.updateReputation(this.reputation);

    if (this.reputation <= REPUTATION.MIN) {
      this.triggerGameOver(
        "РЕПУТАЦИОННЫЙ КРАХ",
        "Слишком много сбоев и утечек — пользователи и клиенты ушли к конкурентам.",
      );
    }
  }

  public trySpend(cost: number, screenX: number, screenY: number): boolean {
    if (this.budget < cost) {
      this.alerts.showScreenAlert(
        "Недостаточно средств!",
        screenX,
        screenY,
        "error",
      );
      return false;
    }
    this.budget -= cost;
    this.syncFinanceUI();
    return true;
  }

  public refundNode(nodeId: string, screenX: number, screenY: number): void {
    const node = this.scene.nodes.get(nodeId);
    if (!node) return;

    const baseCost = ECONOMY.COST[node.data.type] || 0;
    const refundRate = node.data.isUsed
      ? ECONOMY.REFUND_USED
      : ECONOMY.REFUND_UNUSED;
    const refund = Math.floor(baseCost * refundRate);

    if (refund > 0) {
      this.budget += refund;
      this.syncFinanceUI();
      this.alerts.showScreenAlert(
        `Возврат: +$${refund}`,
        screenX,
        screenY,
        "success",
      );
    }
  }

  private bindPacketCallbacks(): void {
    this.scene.packets.onServerReceiveRequest = (requestPacket) => {
      if (requestPacket.type === "malicious") return;

      const responder = this.scene.nodes.get(requestPacket.targetId);
      const requester = this.scene.nodes.get(requestPacket.sourceId);

      if (responder && requester) {
        const returnPath = this.scene.links.findPathTo(
          requester.data.id,
          responder.data.id,
        );
        if (returnPath) {
          this.scene.packets.spawn(
            returnPath,
            "data",
            responder.data.id,
            requester.data.id,
            true,
            requestPacket.isEncrypted,
          );
        }
      }
    };

    this.scene.packets.onPacketArrive = (packet) => {
      if (packet.type === "data") {
        const source = this.scene.nodes.get(packet.sourceId);
        const target = this.scene.nodes.get(packet.targetId);

        let baseIncome: number = ECONOMY.INCOME_PER_CLIENT;
        if (target?.data instanceof ExternalNode) {
          baseIncome = ECONOMY.INCOME_PER_EXTERNAL;
        } else if (source?.data instanceof ExternalNode) {
          baseIncome = ECONOMY.INCOME_CLIENT_EXTERNAL;
        }

        const encMult = packet.isEncrypted ? ECONOMY.ENCRYPTED_INCOME_MULT : 1;
        const repMult = this.getReputationIncomeMult();
        const income = Math.round(baseIncome * encMult * repMult);

        this.budget += income;
        this.actualIncomeAccumulator += income;

        this.stats.delivered += 1;
        if (packet.isEncrypted) this.stats.encryptedDelivered += 1;

        this.deliveryStreak++;
        if (this.deliveryStreak >= REPUTATION.DELIVERY_STREAK_FOR_GAIN) {
          this.deliveryStreak = 0;
          this.changeReputation(1);
        }
      } else if (packet.type === "malicious") {
        this.hadHackToday = true;
        this.stats.hacks += 1;
        this.budget -= ECONOMY.PENALTY;
        this.changeReputation(-REPUTATION.PENALTY_HACK);

        const victimNode = this.scene.nodes.get(
          packet.path[packet.path.length - 1],
        );
        if (victimNode) {
          const randomMsg = this.alerts.getRandomHackMessage();
          this.alerts.showWorldAlert(
            `${randomMsg} -$${ECONOMY.PENALTY} | -${REPUTATION.PENALTY_HACK}% реп.`,
            victimNode.data.x,
            victimNode.data.y,
            "error",
          );
        }
      }
      this.syncFinanceUI();
    };

    this.scene.packets.onThreatDetected = (_packet, idsNode) => {
      this.alerts.showWorldAlert(
        "Скрытая угроза обнаружена!",
        idsNode.x,
        idsNode.y,
        "warning",
      );
    };

    this.scene.packets.onPacketBlocked = (packet) => {
      const blockerId = packet.path[packet.currentSegment + 1];
      const blocker = this.scene.nodes.get(blockerId);
      if (!blocker || blocker.data.status === "rebooting") return;

      if (blocker.data.currentLoad >= blocker.data.maxCapacity) {
        if (packet.type === "data") {
          this.stats.dropped += 1;
          this.changeReputation(-REPUTATION.PENALTY_PACKET_DROP);
        }
        if (Math.random() < 0.2) {
          this.alerts.showWorldAlert(
            "Перегрузка! Пакеты сброшены",
            blocker.data.x,
            blocker.data.y,
            "warning",
          );
        }
        return;
      }

      if (blocker.data instanceof FirewallNode) {
        if (packet.type === "malicious") {
          this.stats.blockedViruses += 1;
          this.changeReputation(REPUTATION.GAIN_PER_BLOCKED_VIRUS);
          this.alerts.showWorldAlert(
            "Вирус заблокирован!",
            blocker.data.x,
            blocker.data.y,
            "success",
          );
        } else {
          this.stats.dropped += 1;
          this.changeReputation(-REPUTATION.PENALTY_PACKET_DROP);
          this.alerts.showWorldAlert(
            "Трафик заблокирован фаерволом",
            blocker.data.x,
            blocker.data.y,
            "info",
          );
        }
      } else if (blocker.data instanceof IDSNode) {
        if (packet.wasFalsePositive) {
          this.stats.dropped += 1;
          this.changeReputation(-REPUTATION.PENALTY_FALSE_POSITIVE);
          this.alerts.showWorldAlert(
            `Ложное срабатывание IPS! -${REPUTATION.PENALTY_FALSE_POSITIVE}% реп.`,
            blocker.data.x,
            blocker.data.y,
            "warning",
          );
        } else if (packet.type === "malicious") {
          this.stats.blockedViruses += 1;
          this.changeReputation(REPUTATION.GAIN_PER_BLOCKED_VIRUS);
          this.alerts.showWorldAlert(
            "IPS заблокировал угрозу!",
            blocker.data.x,
            blocker.data.y,
            "success",
          );
        }
      } else if (packet.type === "data") {
        this.stats.dropped += 1;
        this.changeReputation(-REPUTATION.PENALTY_PACKET_DROP);
      }
    };
  }

  public spawnTraffic(
    scaledDeltaMS: number,
    dayCycle: DayCycleManager,
    contractMods?: ContractModifiers,
  ): void {
    const activeNodes = this.scene.nodes
      .getAll()
      .filter((node) => node.data.status === "active");

    const clientRate =
      dayCycle.getClientRateMult() * (contractMods?.clientRateMult ?? 1);
    const externalRate =
      dayCycle.getExternalRateMult() * (contractMods?.externalRateMult ?? 1);
    const threatBoost =
      dayCycle.getThreatBoost() * (contractMods?.threatBoost ?? 1);

    for (const node of activeNodes) {
      const rateMult =
        node.data instanceof ExternalNode ? externalRate : clientRate;

      if (!node.data.shouldSpawn(scaledDeltaMS, rateMult)) continue;

      if (node.data instanceof ClientNode) {
        const wantsExternal = Math.random() < 0.5;
        const route = wantsExternal
          ? this.scene.links.findOptimalExternalPath(node.data.id)
          : this.scene.links.findOptimalServerPath(node.data.id);

        if (route) {
          node.data.hasConnectedOnce = true;
          const details = node.data.getGeneratedPacketDetails();
          if (details) {
            this.scene.packets.spawn(
              route.path,
              details.type,
              node.data.id,
              route.targetId,
              false,
              false,
              details.isStealth,
            );
          }
        } else if (node.data.canPenalizeNoRoute()) {
          this.stats.dropped += 1;
          this.changeReputation(-REPUTATION.PENALTY_NO_ROUTE);
          const msg = wantsExternal
            ? this.alerts.getRandomNoInternetMessage()
            : this.alerts.getRandomNoServerMessage();
          this.alerts.showWorldAlert(
            `${msg} -${REPUTATION.PENALTY_NO_ROUTE}% реп.`,
            node.data.x,
            node.data.y,
            "warning",
          );
        }
      } else if (node.data instanceof ExternalNode) {
        for (let i = 0; i < node.data.packetsPerSpawn; i++) {
          const details = node.data.getGeneratedPacketDetails(threatBoost);
          if (!details) continue;

          const route =
            details.type === "malicious"
              ? this.scene.links.findRandomTargetPath(node.data.id, [
                  "server",
                  "client",
                ])
              : this.scene.links.findOptimalServerPath(node.data.id);

          if (route) {
            this.scene.packets.spawn(
              route.path,
              details.type,
              node.data.id,
              route.targetId,
              false,
              false,
              details.isStealth,
            );
          }
        }
      }
    }
  }

  public tickFinance(scaledDeltaMS: number): void {
    this.timeSinceLastFinanceTick += scaledDeltaMS;
    if (this.timeSinceLastFinanceTick < 1000) return;

    this.timeSinceLastFinanceTick -= 1000;

    const billableNodes = this.scene.nodes
      .getAll()
      .filter(
        (node) =>
          node.data.status === "active" && !(node.data instanceof ExternalNode),
      );
    this.currentUpkeep = billableNodes.length * ECONOMY.UPKEEP_PER_NODE;
    this.currentIncome = this.actualIncomeAccumulator;
    this.actualIncomeAccumulator = 0;

    this.budget -= this.currentUpkeep;

    if (this.budget < 0) {
      this.bankruptTimer += 1;
      const secondsLeft = ECONOMY.BANKRUPCY_TIME - this.bankruptTimer;
      this.syncFinanceUI(secondsLeft);

      if (
        this.bankruptTimer >= ECONOMY.BANKRUPCY_TIME ||
        this.budget <= ECONOMY.START_BUDGET * -1
      ) {
        this.triggerGameOver(
          "БАНКРОТСТВО",
          "Вы не смогли удержать сеть на плаву.",
        );
      }
    } else {
      this.bankruptTimer = 0;
      this.syncFinanceUI();
    }
  }

  public handleNewDay(): void {
    if (!this.hadHackToday) {
      this.changeReputation(REPUTATION.GAIN_CLEAN_DAY);
      this.hud.showBannerNotice(
        `Сутки без взломов! +${REPUTATION.GAIN_CLEAN_DAY}% репутации`,
      );
    }
    this.hadHackToday = false;
  }

  public handlePayday(day: number): void {
    const billableCount = this.scene.nodes
      .getAll()
      .filter(
        (n) => n.data.status === "active" && !(n.data instanceof ExternalNode),
      ).length;
    const salary = TIME.PAYDAY_BASE + billableCount * TIME.PAYDAY_PER_NODE;
    this.budget -= salary;
    this.syncFinanceUI();
    this.hud.showBannerNotice(`День ${day}: зарплата отделу (-$${salary})`);
  }

  public handleFirmwareUpdate(): void {
    const candidates = this.scene.nodes
      .getAll()
      .filter(
        (n) =>
          n.data.status === "active" &&
          (n.data instanceof RouterNode ||
            n.data instanceof SwitchNode ||
            n.data instanceof FirewallNode ||
            n.data instanceof CryptoNode ||
            n.data instanceof IDSNode),
      );
    if (candidates.length === 0) return;

    const target = candidates[Math.floor(Math.random() * candidates.length)];
    target.data.triggerReboot(3000);
    target.updateVisuals();
    this.alerts.showWorldAlert(
      "Плановое обновление ПО (3с)",
      target.data.x,
      target.data.y,
      "reboot",
    );
  }
}
