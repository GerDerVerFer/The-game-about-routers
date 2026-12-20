import type { Application } from "pixi.js";
import { ECONOMY, REPUTATION } from "../Config";
import type { DayCycleManager } from "../Modules/Daycycle";
import {
  CONTRACTS,
  type ContractEvaluation,
  type ContractManager,
} from "../Modules/Contracts";
import { type CanvasRenderer } from "../Modules/Canvas";
import { GameSimulation } from "../Modules/Simulation";

export type ToolMode = "pan" | "connect" | "delete";

export class HUD {
  private currentMode: ToolMode = "pan";
  private timeScale = 1;
  private onExitConnectMode: (() => void) | null = null;

  private transientNoticeText: string | null = null;
  private transientNoticeTimer = 0;

  private readonly budgetEl = document.getElementById("ui-budget")!;
  private readonly incomeEl = document.getElementById("ui-income")!;
  private readonly upkeepEl = document.getElementById("ui-upkeep")!;
  private readonly reputationEl = document.getElementById("ui-reputation")!;

  private readonly timeWidgetEl = document.getElementById("time-widget")!;
  private readonly timeEl = document.getElementById("ui-time")!;
  private readonly phaseEl = document.getElementById("ui-phase")!;
  private readonly eventBannerEl = document.getElementById("event-banner")!;
  private readonly eventTextEl = document.getElementById("ui-event-text")!;

  private readonly contractsBtn = document.getElementById("btn-contracts")!;
  private readonly contractWidgetEl =
    document.getElementById("contract-widget")!;
  private readonly contractTitleEl =
    document.getElementById("ui-contract-title")!;
  private readonly contractTimerEl =
    document.getElementById("ui-contract-timer")!;
  private readonly contractSlaEl = document.getElementById("ui-contract-sla")!;

  private readonly contractsModalEl =
    document.getElementById("contracts-modal")!;
  private readonly contractsListEl = document.getElementById("contracts-list")!;
  private readonly closeContractsBtn = document.getElementById(
    "btn-close-contracts",
  )!;

  private readonly panBtn = document.getElementById("mode-pan")!;
  private readonly connectBtn = document.getElementById("mode-connect")!;
  private readonly deleteBtn = document.getElementById("mode-delete")!;
  private readonly speedBtns = [
    document.getElementById("speed-0")!,
    document.getElementById("speed-1")!,
    document.getElementById("speed-2")!,
  ];
  private readonly catalogBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>("#catalog [data-add]"),
  );

  constructor(private app: Application) {
    this.panBtn.addEventListener("click", () => this.setMode("pan"));
    this.connectBtn.addEventListener("click", () => this.setMode("connect"));
    this.deleteBtn.addEventListener("click", () => this.setMode("delete"));
    this.speedBtns[0].addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.setTimeScale(0);
    });

    this.speedBtns[1].addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.setTimeScale(1);
    });
    this.speedBtns[2].addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.setTimeScale(2);
    });
    for (const btn of this.catalogBtns) {
      const kind = btn.dataset.add ?? "";
      const cost = ECONOMY.COST[kind] ?? 0;
      const costEl = btn.querySelector<HTMLElement>(".node-cost");
      if (costEl) costEl.innerText = `$${cost}`;
    }
  }

  public setOnExitConnectMode(cb: () => void): void {
    this.onExitConnectMode = cb;
  }

  public getMode(): ToolMode {
    return this.currentMode;
  }

  public setMode(mode: ToolMode): void {
    this.currentMode = mode;
    this.panBtn.classList.toggle("active", mode === "pan");
    this.connectBtn.classList.toggle("active", mode === "connect");
    this.deleteBtn.classList.toggle("active", mode === "delete");
    this.app.canvas.style.cursor = mode === "pan" ? "grab" : "crosshair";

    if (mode !== "connect") {
      this.onExitConnectMode?.();
    }
  }

  public getTimeScale(): number {
    return this.timeScale;
  }

  public setTimeScale(scale: number): void {
    this.timeScale = scale;
    this.speedBtns[0].classList.toggle("active", scale === 0);
    this.speedBtns[1].classList.toggle("active", scale === 1);
    this.speedBtns[2].classList.toggle("active", scale === 2);
  }

  public updateFinance(
    budget: number,
    income: number,
    upkeep: number,
    bankruptSecondsLeft: number | null = null,
  ): void {
    this.budgetEl.innerText =
      bankruptSecondsLeft !== null
        ? `$${Math.floor(budget)} (${bankruptSecondsLeft}с)`
        : `$${Math.floor(budget)}`;
    this.budgetEl.style.color = budget >= 0 ? "#4ade80" : "#f87171";
    this.incomeEl.innerText = `+$${income}/с`;
    this.upkeepEl.innerText = `-$${upkeep}/с`;
    for (const btn of this.catalogBtns) {
      const kind = btn.dataset.add ?? "";
      const cost = ECONOMY.COST[kind] ?? 0;
      btn.classList.toggle("too-expensive", budget < cost);
    }
  }

  public updateReputation(reputation: number): void {
    this.reputationEl.innerText = `${Math.floor(reputation)}%`;
    if (reputation >= 70) {
      this.reputationEl.style.color = "#4ade80";
    } else if (reputation >= REPUTATION.LOW_THRESHOLD) {
      this.reputationEl.style.color = "#f59e0b";
    } else {
      this.reputationEl.style.color = "#f87171";
    }
  }

  public showBannerNotice(text: string, durationMs: number = 3500): void {
    this.transientNoticeText = text;
    this.transientNoticeTimer = durationMs;
  }

  public flashPhase(): void {
    this.timeWidgetEl.classList.remove("phase-flash");
    void this.timeWidgetEl.offsetWidth;
    this.timeWidgetEl.classList.add("phase-flash");
    setTimeout(() => this.timeWidgetEl.classList.remove("phase-flash"), 900);
  }

  public updateTime(dayCycle: DayCycleManager, rawDeltaMS: number = 0): void {
    if (this.transientNoticeTimer > 0) {
      this.transientNoticeTimer -= rawDeltaMS;
      if (this.transientNoticeTimer <= 0) {
        this.transientNoticeText = null;
      }
    }

    const phase = dayCycle.getCurrentPhase();
    this.timeEl.innerText = `День ${dayCycle.day} · ${dayCycle.getFormattedTime()}`;
    this.phaseEl.innerText = phase.label;
    this.phaseEl.style.color = phase.color;

    const bannerText = dayCycle.activeEvent?.label ?? this.transientNoticeText;
    if (bannerText) {
      this.eventBannerEl.classList.remove("hidden");
      this.eventTextEl.innerText = bannerText;
    } else {
      this.eventBannerEl.classList.add("hidden");
    }
  }

  public showGameOver(title: string, subtitle: string): void {
    const overlay = document.createElement("div");
    overlay.id = "bankrupt-overlay";
    overlay.style.cssText =
      "position:absolute; top:0; left:0; width:100%; height:100%; background:rgba(23,27,36,0.92); z-index:999; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:24px; color:#f87171; font-size:32px; font-weight:bold; font-family:monospace;";
    overlay.innerHTML = `${title}<br><span style='font-size:16px; color:#cfd5de; margin-top:16px; max-width:460px;'>${subtitle}</span>`;
    document.body.appendChild(overlay);
  }

  public bindContractsUI(
    contracts: ContractManager,
    sim: GameSimulation,
    scene: CanvasRenderer,
    onContractChanged: () => void,
  ): void {
    const openModal = () => {
      this.renderContractsModal(contracts, sim, scene, onContractChanged);
      this.contractsModalEl.classList.remove("hidden");
    };
    const closeModal = () => {
      this.contractsModalEl.classList.add("hidden");
    };

    this.contractsBtn.addEventListener("click", openModal);
    this.contractWidgetEl.addEventListener("click", openModal);
    this.closeContractsBtn.addEventListener("click", closeModal);
    this.contractsModalEl.addEventListener("click", (e) => {
      if (e.target === this.contractsModalEl) closeModal();
    });
  }

  public isContractsModalOpen(): boolean {
    return !this.contractsModalEl.classList.contains("hidden");
  }

  public closeContractsModal(): void {
    this.contractsModalEl.classList.add("hidden");
  }

  private renderContractsModal(
    contracts: ContractManager,
    sim: GameSimulation,
    scene: CanvasRenderer,
    onContractChanged: () => void,
  ): void {
    this.contractsListEl.innerHTML = CONTRACTS.map((c) => {
      const isActive = contracts.activeContract?.id === c.id;
      const isDone = contracts.completedIds.has(c.id);
      const repOk = sim.reputation >= c.requiredReputation;

      const reqs: string[] = [
        `Срок: ${c.durationHours}ч`,
        `Клиенты: ≥${c.minActiveClients}`,
        `Потери: <${c.maxPacketLossPercent}%`,
        `Взломы: ${c.maxHacks}`,
      ];
      if (c.minEncryptedDelivered > 0) {
        reqs.push(`Шифр. пакетов: ≥${c.minEncryptedDelivered}`);
      }
      if (c.requireSegmentedServers) {
        reqs.push(`Серверы: INT + WEB`);
      }
      if (c.requiredReputation > 0) {
        reqs.push(`Репутация: ≥${c.requiredReputation}%`);
      }

      let actionHtml = "";
      if (isActive) {
        actionHtml = `<button class="contract-btn contract-btn-cancel" data-cancel-contract>Отменить (-$${c.failPenaltyBudget}, -${c.failPenaltyReputation}% реп.)</button>`;
      } else if (!repOk) {
        actionHtml = `<button class="contract-btn" disabled>Нужна репутация ${c.requiredReputation}%</button>`;
      } else if (contracts.activeContract) {
        actionHtml = `<button class="contract-btn" disabled>Завершите текущий контракт</button>`;
      } else {
        actionHtml = `<button class="contract-btn contract-btn-accept" data-accept-contract="${c.id}">${isDone ? "Повторить контракт" : "Принять контракт"}</button>`;
      }

      const statusBadge = isActive ? " · АКТИВЕН" : isDone ? " · ВЫПОЛНЕН" : "";

      return `
        <div class="contract-item ${isActive ? "is-active" : ""} ${isDone && !isActive ? "is-done" : ""}">
          <div class="contract-item-top">
            <span class="contract-item-title">${c.title}${statusBadge}</span>
            <span class="contract-item-reward">+$${c.rewardBudget} | +${c.rewardReputation}% реп.</span>
          </div>
          <p class="contract-item-desc">${c.description}</p>
          <div class="contract-item-reqs">${reqs.map((r) => `<span>• ${r}</span>`).join("")}</div>
          ${actionHtml}
        </div>
      `;
    }).join("");

    this.contractsListEl
      .querySelectorAll<HTMLButtonElement>("[data-accept-contract]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.acceptContract!;
          if (contracts.accept(id, sim)) {
            this.contractsModalEl.classList.add("hidden");
            onContractChanged();
          }
        });
      });

    this.contractsListEl
      .querySelector("[data-cancel-contract]")
      ?.addEventListener("click", () => {
        const cancelled = contracts.cancel(sim);
        if (cancelled) {
          this.showBannerNotice(
            `Контракт «${cancelled.title}» отменён (-$${cancelled.failPenaltyBudget})`,
          );
          this.renderContractsModal(contracts, sim, scene, onContractChanged);
          onContractChanged();
        }
      });
  }

  public updateContractWidget(
    contracts: ContractManager,
    evalState: ContractEvaluation | null,
  ): void {
    const c = contracts.activeContract;
    this.contractsBtn.classList.toggle("has-active", Boolean(c));

    if (!c || !evalState) {
      this.contractWidgetEl.classList.add("hidden");
      this.contractsBtn.innerText = "Контракты";
      return;
    }

    this.contractWidgetEl.classList.remove("hidden");

    const elapsedH = (contracts.elapsedMinutes / 60).toFixed(1);
    this.contractTitleEl.innerText = c.title;
    this.contractTimerEl.innerText = evalState.structuralOk
      ? `${elapsedH} / ${c.durationHours}ч`
      : `Пауза · ${elapsedH}/${c.durationHours}ч`;
    this.contractsBtn.innerText = `Контракт (${elapsedH}/${c.durationHours}ч)`;

    const pills: string[] = [];
    const clientCls =
      evalState.activeClients >= c.minActiveClients ? "sla-ok" : "sla-bad";
    pills.push(
      `<span class="${clientCls}">Клиенты: ${evalState.activeClients}/${c.minActiveClients}</span>`,
    );

    if (c.requireSegmentedServers) {
      const segOk = evalState.hasInternalServer && evalState.hasPublicServer;
      pills.push(
        `<span class="${segOk ? "sla-ok" : "sla-bad"}">INT+WEB: ${segOk ? "OK" : "Нет"}</span>`,
      );
    }

    if (c.minEncryptedDelivered > 0) {
      const encCls =
        evalState.encryptedDelivered >= c.minEncryptedDelivered
          ? "sla-ok"
          : "sla-warn";
      pills.push(
        `<span class="${encCls}">Шифр: ${evalState.encryptedDelivered}/${c.minEncryptedDelivered}</span>`,
      );
    }

    const lossOk =
      evalState.totalPackets < 15 ||
      evalState.packetLossPercent <= c.maxPacketLossPercent;
    pills.push(
      `<span class="${lossOk ? "sla-ok" : "sla-bad"}">Потери: ${evalState.packetLossPercent.toFixed(1)}% (&lt;${c.maxPacketLossPercent}%)</span>`,
    );

    pills.push(
      `<span class="${evalState.hacks === 0 ? "sla-ok" : "sla-bad"}">Взломы: ${evalState.hacks}</span>`,
    );

    this.contractSlaEl.innerHTML = pills.join("");
  }

  public showVictory(
    day: number,
    budget: number,
    reputation: number,
    onContinue: () => void,
  ): void {
    const overlay = document.createElement("div");
    overlay.id = "victory-overlay";
    overlay.style.cssText =
      "position:absolute; inset:0; background:rgba(15,18,25,0.9); z-index:999; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:24px; color:#4ade80; font-family:monospace;";
    overlay.innerHTML = `
      <div style="font-size:32px; font-weight:bold; margin-bottom:12px;">ПОБЕДА!</div>
      <div style="font-size:16px; color:#e2e8f0; max-width:480px; line-height:1.5; margin-bottom:18px;">
        Вы прошли государственный аудит и построили устойчивую, сегментированную и защищённую инфраструктуру.
      </div>
      <div style="font-size:14px; color:#94a3b8; margin-bottom:24px;">
        Дней: ${day} · Бюджет: $${Math.floor(budget)} · Репутация: ${Math.floor(reputation)}%
      </div>
      <button id="btn-victory-continue" style="background:#4ade80; color:#171b24; border:none; padding:12px 24px; border-radius:6px; font-size:14px; font-weight:bold; cursor:pointer; font-family:inherit;">
        Продолжить в свободном режиме
      </button>
    `;
    document.body.appendChild(overlay);
    document
      .getElementById("btn-victory-continue")
      ?.addEventListener("click", () => {
        overlay.remove();
        onContinue();
      });
  }
}
