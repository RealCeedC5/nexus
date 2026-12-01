import { TICKS_PER_DAY, TICKS_PER_HOUR, TICKS_PER_MINUTE, TICK_SECONDS } from './constants';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export interface ClockInfo {
  tick: number;
  /** 1-based day number. Day 1 is a Monday. */
  day: number;
  weekday: number;
  weekdayLabel: string;
  isWeekend: boolean;
  hour: number;
  minute: number;
  /** Fractional hour of day, e.g. 7.5 = 07:30. */
  hourF: number;
  secondsOfDay: number;
  label: string;
}

export function dayOf(tick: number): number {
  return Math.floor(tick / TICKS_PER_DAY) + 1;
}

export function hourOf(tick: number): number {
  return (tick % TICKS_PER_DAY) / TICKS_PER_HOUR;
}

export function weekdayOf(tick: number): number {
  return Math.floor(tick / TICKS_PER_DAY) % 7;
}

export function isWeekend(tick: number): boolean {
  return weekdayOf(tick) >= 5;
}

/** Tick at which `hour` (fractional) occurs on the same simulated day as `tick`. */
export function tickAtHour(tick: number, hour: number): number {
  return Math.floor(tick / TICKS_PER_DAY) * TICKS_PER_DAY + Math.round(hour * TICKS_PER_HOUR);
}

export function clockInfo(tick: number): ClockInfo {
  const secondsOfDay = (tick % TICKS_PER_DAY) * TICK_SECONDS;
  const hour = Math.floor(secondsOfDay / 3600);
  const minute = Math.floor((secondsOfDay % 3600) / 60);
  const weekday = weekdayOf(tick);
  const day = dayOf(tick);
  return {
    tick,
    day,
    weekday,
    weekdayLabel: WEEKDAYS[weekday],
    isWeekend: weekday >= 5,
    hour,
    minute,
    hourF: secondsOfDay / 3600,
    secondsOfDay,
    label: `Day ${day}, ${WEEKDAYS[weekday]} ${pad(hour)}:${pad(minute)}`,
  };
}

export function formatDuration(ticks: number): string {
  const minutes = (ticks * TICK_SECONDS) / 60;
  if (minutes < 60) return `${minutes.toFixed(1)} min`;
  return `${(minutes / 60).toFixed(1)} h`;
}

export function ticksToMinutes(ticks: number): number {
  return ticks / TICKS_PER_MINUTE;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}
