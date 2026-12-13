import { TIME } from "../Config";

export type DayPhaseId =
  | "morning"
  | "work_morning"
  | "peak"
  | "lunch"
  | "work_evening"
  | "evening"
  | "night";

// Defines a time-of-day phase and its multipliers for traffic and threats.
export interface DayPhase {
  id: DayPhaseId;
  label: string;
  color: string;
  clientRateMult: number;
  externalRateMult: number;
  threatBoost: number;
}

// Callbacks for reacting to day cycle events, such as phase changes, paydays, and random events
export interface DayTickCallbacks {
  onPhaseChange?: (phase: DayPhase) => void;
  onDayChange?: (day: number) => void;
  onPayday?: (day: number) => void;
  onFirmwareUpdate?: () => void;
  onEventStart?: (label: string) => void;
  onEventEnd?: () => void;
}

export type DayEventId =
  "payday" | "traffic_surge" | "night_raid" | "firmware_update";

// Represents a temporary event that modifies the base phase multipliers.
export interface ActiveDayEvent {
  id: Exclude<DayEventId, "payday" | "firmware_update">;
  label: string;
  remainingMinutes: number;
  clientRateMult: number;
  externalRateMult: number;
  threatBoost: number;
}

// Optional hooks used by the game to react to time and event changes.
export interface DayTickCallbacks {
  onPhaseChange?: (phase: DayPhase) => void;
  onPayday?: (day: number) => void;
  onFirmwareUpdate?: () => void;
  onEventStart?: (label: string) => void;
  onEventEnd?: () => void;
}

// Table of in-game phases and their traffic/threat balance.
const PHASES: Record<DayPhaseId, DayPhase> = {
  morning: {
    id: "morning",
    label: "Раннее утро",
    color: "#38bdf8",
    clientRateMult: 0.5,
    externalRateMult: 0.7,
    threatBoost: 0.8,
  },
  work_morning: {
    id: "work_morning",
    label: "Рабочее утро",
    color: "#4ade80",
    clientRateMult: 1.0,
    externalRateMult: 1.0,
    threatBoost: 1.0,
  },
  peak: {
    id: "peak",
    label: "Дневной пик",
    color: "#f59e0b",
    clientRateMult: 1.7,
    externalRateMult: 1.35,
    threatBoost: 1.1,
  },
  lunch: {
    id: "lunch",
    label: "Обед",
    color: "#f1ff83",
    clientRateMult: 0.35,
    externalRateMult: 0.8,
    threatBoost: 0.9,
  },
  work_evening: {
    id: "work_evening",
    label: "Рабочий день",
    color: "#4ade80",
    clientRateMult: 1.2,
    externalRateMult: 1.1,
    threatBoost: 1.05,
  },
  evening: {
    id: "evening",
    label: "Вечер",
    color: "#38bdf8",
    clientRateMult: 0.4,
    externalRateMult: 0.75,
    threatBoost: 1.15,
  },
  night: {
    id: "night",
    label: "Ночь",
    color: "#7d5adb",
    clientRateMult: 0.15,
    externalRateMult: 1.25,
    threatBoost: 1.65,
  },
};

export class DayCycleManager {
  public day: number = 1;
  public minutes: number = TIME.START_HOUR * 60;
  public activeEvent: ActiveDayEvent | null = null;
  private lastPhaseId: DayPhaseId;
  private eventCooldownMinutes: number = 120;

  constructor() {
    this.lastPhaseId = this.getCurrentPhase().id;
  }

  // Selects the current phase from the elapsed hours in the day.
  public getCurrentPhase(): DayPhase {
    const hour = this.minutes / 60;
    if (hour >= 4 && hour < 9) return PHASES.morning;
    if (hour >= 9 && hour < 11.5) return PHASES.work_morning;
    if (hour >= 11.5 && hour < 13.5) return PHASES.peak;
    if (hour >= 13.5 && hour < 15) return PHASES.lunch;
    if (hour >= 15 && hour < 19) return PHASES.work_evening;
    if (hour >= 19 && hour < 23) return PHASES.evening;
    return PHASES.night;
  }

  // Active events are applied on top of the current phase multiplier.
  public getClientRateMult(): number {
    const base = this.getCurrentPhase().clientRateMult;
    return base * (this.activeEvent?.clientRateMult ?? 1);
  }

  public getExternalRateMult(): number {
    const base = this.getCurrentPhase().externalRateMult;
    return base * (this.activeEvent?.externalRateMult ?? 1);
  }

  public getThreatBoost(): number {
    const base = this.getCurrentPhase().threatBoost;
    return base * (this.activeEvent?.threatBoost ?? 1);
  }

  // Formats the in-game clock for display as HH:MM.
  public getFormattedTime(): string {
    const hours = Math.floor(this.minutes / 60);
    const mins = Math.floor(this.minutes % 60);
    return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}`;
  }

  // Advances the clock and triggers scheduled events, phase changes, and random events.
  public tick(deltaMS: number, callbacks: DayTickCallbacks): void {
    const deltaMinutes = (deltaMS / 1000) * TIME.MINUTES_PER_REAL_SECOND;
    const prevMinutes = this.minutes;
    this.minutes += deltaMinutes;

    // Check for payday time (18:00)
    const paydayMin = TIME.PAYDAY_HOUR * 60;
    if (prevMinutes < paydayMin && this.minutes >= paydayMin) {
      callbacks.onPayday?.(this.day);
    }

    // New day detection
    if (this.minutes >= 24 * 60) {
      this.minutes -= 24 * 60;
      this.day += 1;
      callbacks.onDayChange?.(this.day);
    }

    // Day phase change detection
    const currentPhase = this.getCurrentPhase();
    if (currentPhase.id !== this.lastPhaseId) {
      this.lastPhaseId = currentPhase.id;
      callbacks.onPhaseChange?.(currentPhase);
    }

    // Active event handling
    if (this.activeEvent) {
      this.activeEvent.remainingMinutes -= deltaMinutes;
      if (this.activeEvent.remainingMinutes <= 0) {
        this.activeEvent = null;
        callbacks.onEventEnd?.();
      }
      return;
    }

    // Cooldown for triggering new events
    this.eventCooldownMinutes -= deltaMinutes;
    if (this.eventCooldownMinutes <= 0) {
      this.eventCooldownMinutes = 180 + Math.random() * 120;
      this.tryTriggerRandomEvent(currentPhase.id, callbacks);
    }
  }

  private tryTriggerRandomEvent(
    phaseId: DayPhaseId,
    callbacks: DayTickCallbacks,
  ): void {
    const roll = Math.random();

    if (
      (phaseId === "work_morning" ||
        phaseId === "peak" ||
        phaseId === "work_evening") &&
      roll < 0.45
    ) {
      this.activeEvent = {
        id: "traffic_surge",
        label: "Всплеск клиентского трафика!",
        remainingMinutes: 90,
        clientRateMult: 1.6,
        externalRateMult: 1.1,
        threatBoost: 1.0,
      };
      callbacks.onEventStart?.(this.activeEvent.label);
    } else if ((phaseId === "night" || phaseId === "evening") && roll < 0.55) {
      this.activeEvent = {
        id: "night_raid",
        label: "Аномальная активность в сети!",
        remainingMinutes: 120,
        clientRateMult: 1.0,
        externalRateMult: 1.5,
        threatBoost: 1.35,
      };
      callbacks.onEventStart?.(this.activeEvent.label);
    } else if (roll >= 0.7) {
      callbacks.onFirmwareUpdate?.();
    }
  }
}
