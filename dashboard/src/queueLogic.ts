import { Priority, ReportRow } from "./types.ts";

export const PRIORITY_LABEL: Record<Priority, string> = {
  0: "Critical",
  1: "Urgent",
  2: "Info",
};

export const PRIORITY_COLOR: Record<Priority, string> = {
  0: "#E5484D",
  1: "#F5A524",
  2: "#3E9BFF",
};

const FLAG_LABELS: Array<[number, string]> = [
  [1 << 0, "Flooding"],
  [1 << 1, "Elderly"],
  [1 << 2, "Child"],
  [1 << 3, "Pregnant"],
  [1 << 4, "Need medicine"],
];

export function decodeFlags(flags: number): string[] {
  return FLAG_LABELS.filter(([bit]) => (flags & bit) !== 0).map(([, name]) => name);
}

/** DESIGN.md §5: Critical -> Urgent -> Info, then oldest first. Hides test reports unless toggled. */
export function filterAndSortReports(reports: ReportRow[], showTest: boolean): ReportRow[] {
  return reports
    .filter((r) => showTest || !r.is_test)
    .slice()
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return Date.parse(a.created_at) - Date.parse(b.created_at);
    });
}

export function formatAge(createdAtIso: string, nowMs: number = Date.now()): string {
  const diffMin = Math.max(0, Math.floor((nowMs - Date.parse(createdAtIso)) / 60_000));
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin} min ago`;
  const h = Math.floor(diffMin / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
}

export function playCriticalAlertTone(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // Audio unavailable (headless / blocked autoplay)
  }
}
