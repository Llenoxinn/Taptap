import { useEffect, useMemo, useRef, useState } from "react";
import { decodeFlags, filterAndSortReports, formatAge, playCriticalAlertTone } from "../queueLogic.ts";
import { AuthSession, DashboardRepo, ReportRow, ReportStatus } from "../types.ts";
import { PriorityBadge } from "./PriorityShape.tsx";
import { ReportMap } from "./ReportMap.tsx";

interface ResponderWorkspaceProps {
  repo: DashboardRepo;
  session: AuthSession;
  onSignOut: () => void;
}

interface UndoEntry {
  msgId: string;
  label: string;
  previous: {
    status: ReportStatus;
    acked_at: string | null;
    acked_by: string | null;
    closed_at: string | null;
  };
}

export function ResponderWorkspace({ repo, session, onSignOut }: ResponderWorkspaceProps) {
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [showTest, setShowTest] = useState(false);
  const [queueFilter, setQueueFilter] = useState<"all" | "unacked" | "critical">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const [criticalFlashId, setCriticalFlashId] = useState<string | null>(null);
  const [undoEntry, setUndoEntry] = useState<UndoEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const selectId = (id: string | null) => {
    selectedIdRef.current = id;
    setSelectedId(id);
  };

  const baseReports = useMemo(
    () => filterAndSortReports(reports, showTest),
    [reports, showTest],
  );

  const visibleReports = useMemo(() => {
    if (queueFilter === "unacked") return baseReports.filter((r) => r.status === "new");
    if (queueFilter === "critical") return baseReports.filter((r) => r.priority === 0);
    return baseReports;
  }, [baseReports, queueFilter]);

  const kpi = useMemo(() => {
    let critical = 0;
    let urgent = 0;
    let unacked = 0;
    for (const r of baseReports) {
      if (r.priority === 0) critical++;
      if (r.priority === 1) urgent++;
      if (r.status === "new") unacked++;
    }
    return { critical, urgent, unacked };
  }, [baseReports]);

  useEffect(() => {
    let active = true;
    repo
      .listReports()
      .then((rows) => {
        if (active) setReports(rows);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load reports");
      });

    const unsub = repo.subscribeReports({
      onInsert(row) {
        setReports((prev) => {
          const idx = prev.findIndex((r) => r.msg_id === row.msg_id);
          if (idx >= 0) {
            const copy = prev.slice();
            copy[idx] = row;
            return copy;
          }
          return [...prev, row];
        });
        if (row.priority === 0 && (showTest || !row.is_test)) {
          setCriticalFlashId(row.msg_id);
          playCriticalAlertTone();
        }
      },
      onUpdate(row) {
        setReports((prev) => prev.map((r) => (r.msg_id === row.msg_id ? row : r)));
      },
      onDelete(msgId) {
        setReports((prev) => prev.filter((r) => r.msg_id !== msgId));
      },
    });

    return () => {
      active = false;
      unsub();
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, [repo, showTest]);

  useEffect(() => {
    if (visibleReports.length === 0) {
      selectId(null);
    } else if (!selectedId || !visibleReports.some((r) => r.msg_id === selectedId)) {
      selectId(visibleReports[0].msg_id);
    }
  }, [visibleReports, selectedId]);

  async function applyStatus(row: ReportRow, nextStatus: ReportStatus) {
    setError(null);
    const nowIso = new Date().toISOString();
    const prevSnapshot = {
      status: row.status,
      acked_at: row.acked_at,
      acked_by: row.acked_by,
      closed_at: row.closed_at,
    };
    const nextPatch = {
      status: nextStatus,
      acked_at: nextStatus === "acked" ? (row.acked_at ?? nowIso) : row.acked_at,
      acked_by: nextStatus === "acked" ? (row.acked_by ?? session.userId) : row.acked_by,
      closed_at: nextStatus === "resolved" || nextStatus === "false" ? nowIso : null,
    };

    try {
      const updated = await repo.updateReportStatus(row.msg_id, nextPatch);
      setReports((prev) => prev.map((r) => (r.msg_id === row.msg_id ? updated : r)));

      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
      setUndoEntry({
        msgId: row.msg_id,
        label: `Marked ${nextStatus}`,
        previous: prevSnapshot,
      });
      undoTimerRef.current = window.setTimeout(() => {
        setUndoEntry(null);
      }, 5_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    }
  }

  async function handleUndo() {
    if (!undoEntry) return;
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    const target = undoEntry;
    setUndoEntry(null);
    try {
      const reverted = await repo.updateReportStatus(target.msgId, target.previous);
      setReports((prev) => prev.map((r) => (r.msg_id === target.msgId ? reverted : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Undo failed");
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (visibleReports.length === 0) return;

      const idx = Math.max(0, visibleReports.findIndex((r) => r.msg_id === selectedIdRef.current));
      if (e.key === "j") {
        const next = visibleReports[Math.min(visibleReports.length - 1, idx + 1)];
        if (next) selectId(next.msg_id);
      } else if (e.key === "k") {
        const prev = visibleReports[Math.max(0, idx - 1)];
        if (prev) selectId(prev.msg_id);
      } else if (e.key === "a") {
        const current = visibleReports[idx];
        if (current && current.status === "new") {
          void applyStatus(current, "acked");
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <div className="header-left">
          <h1>Taptap Queue</h1>
          <span className="muted queue-count">{visibleReports.length} visible</span>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={showTest}
              onChange={(e) => setShowTest(e.target.checked)}
            />
            <span>Show test reports</span>
          </label>
        </div>
        <div className="header-right">
          <span className="muted shortcut-hint">Keys: j/k move · a acknowledge</span>
          <button className="btn-secondary" type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </header>

      {error && <div className="error-banner" role="alert">{error}</div>}

      <div className="workspace-split">
        <section className="map-section">
          <ReportMap reports={visibleReports} selectedId={selectedId} onSelect={selectId} />
        </section>

        <aside className="queue-section" aria-label="SOS Queue">
          <div className="kpi-strip" aria-label="Queue summary">
            <div className="kpi-cell kpi-critical">
              <span className="kpi-value">{kpi.critical}</span>
              <span className="kpi-label">Critical</span>
            </div>
            <div className="kpi-cell kpi-urgent">
              <span className="kpi-value">{kpi.urgent}</span>
              <span className="kpi-label">Urgent</span>
            </div>
            <div className="kpi-cell kpi-unacked">
              <span className="kpi-value">{kpi.unacked}</span>
              <span className="kpi-label">Unacked</span>
            </div>
          </div>

          <div className="filter-bar" role="group" aria-label="Queue filter">
            <button
              type="button"
              className={`filter-pill ${queueFilter === "all" ? "active" : ""}`}
              aria-pressed={queueFilter === "all"}
              onClick={() => setQueueFilter("all")}
            >
              All ({baseReports.length})
            </button>
            <button
              type="button"
              className={`filter-pill ${queueFilter === "unacked" ? "active" : ""}`}
              aria-pressed={queueFilter === "unacked"}
              onClick={() => setQueueFilter("unacked")}
            >
              Unacked ({kpi.unacked})
            </button>
            <button
              type="button"
              className={`filter-pill ${queueFilter === "critical" ? "active" : ""}`}
              aria-pressed={queueFilter === "critical"}
              onClick={() => setQueueFilter("critical")}
            >
              Critical ({kpi.critical})
            </button>
          </div>

          {visibleReports.length === 0 ? (
            <p className="muted empty-queue">No SOS reports match this filter.</p>
          ) : (
            <ul className="queue-list">
              {visibleReports.map((r) => {
                const isSelected = r.msg_id === selectedId;
                const isFlash = r.msg_id === criticalFlashId;
                const flags = decodeFlags(r.flags);
                const priorityClass = r.priority === 0 ? "prio-0" : r.priority === 1 ? "prio-1" : "prio-2";
                return (
                  <li
                    key={r.msg_id}
                    data-selected={isSelected ? "true" : "false"}
                    aria-current={isSelected ? "true" : undefined}
                    className={`queue-row ${priorityClass} ${isSelected ? "selected" : ""} ${isFlash ? "critical-flash" : ""}`}
                    onClick={() => selectId(r.msg_id)}
                  >
                    <div className="row-top">
                      <PriorityBadge priority={r.priority} />
                      <span className={`status-pill status-${r.status}`}>{r.status}</span>
                    </div>

                    <div className="row-meta">
                      <strong>
                        {r.people} people{r.injured > 0 ? ` · ${r.injured} injured` : ""}
                      </strong>
                      <span> · {formatAge(r.created_at)}</span>
                      <span> · {r.hops} hops</span>
                    </div>

                    <div className="row-sub">
                      {r.lat !== null && r.lon !== null
                        ? `${r.lat.toFixed(4)}, ${r.lon.toFixed(4)} (±${r.accuracy_m}m)`
                        : "Location pending"}
                      {r.is_test && <span className="test-chip">TEST</span>}
                    </div>

                    {flags.length > 0 && (
                      <div className="flag-chips">
                        {flags.map((f) => (
                          <span key={f} className="flag-chip">{f}</span>
                        ))}
                      </div>
                    )}

                    {r.note && <p className="row-note">{r.note}</p>}

                    <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn-ack"
                        disabled={r.status !== "new"}
                        onClick={() => void applyStatus(r, "acked")}
                      >
                        Acknowledge
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={r.status === "resolved"}
                        onClick={() => void applyStatus(r, "resolved")}
                      >
                        Mark resolved
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={r.status === "false"}
                        onClick={() => void applyStatus(r, "false")}
                      >
                        Mark false
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>

      {undoEntry && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>{undoEntry.label}</span>
          <button type="button" className="btn-primary" onClick={() => void handleUndo()}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
