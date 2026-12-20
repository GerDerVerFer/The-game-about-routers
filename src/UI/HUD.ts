import type { Application } from "pixi.js";
import { ECONOMY, REPUTATION } from "../Config";
import type { DayCycleManager } from "../Modules/Daycycle";

export type ToolMode = "pan" | "connect";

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

  private readonly panBtn = document.getElementById("mode-pan")!;
  private readonly connectBtn = document.getElementById("mode-connect")!;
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
    this.app.canvas.style.cursor = mode === "pan" ? "grab" : "crosshair";

    if (mode === "pan") {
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
}
