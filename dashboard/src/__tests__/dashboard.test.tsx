import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { AuthSession, DashboardRepo, ProfileRole, ReportRow } from "../types.ts";

function makeReport(overrides: Partial<ReportRow>): ReportRow {
  return {
    msg_id: "00000000-0000-0000-0000-000000000001",
    priority: 1,
    created_at: "2026-11-25T01:00:00Z",
    received_at: "2026-11-25T01:05:00Z",
    lat: 10.3157,
    lon: 123.8854,
    accuracy_m: 15,
    people: 3,
    injured: 1,
    expires_at: "2026-11-27T01:00:00Z",
    flags: 1,
    note: "Flooding",
    hops: 2,
    is_test: false,
    status: "new",
    acked_at: null,
    acked_by: null,
    closed_at: null,
    ...overrides,
  };
}

function makeFakeRepo(opts: {
  role: ProfileRole;
  reports?: ReportRow[];
}): {
  repo: DashboardRepo;
  updateSpy: ReturnType<typeof vi.fn>;
} {
  const session: AuthSession = { userId: "user-1", email: "responder@taptap.test" };
  let rows = (opts.reports ?? []).slice();
  const updateSpy = vi.fn(async (msgId: string, patch) => {
    const idx = rows.findIndex((r) => r.msg_id === msgId);
    rows[idx] = { ...rows[idx], ...patch };
    return rows[idx];
  });

  const repo: DashboardRepo = {
    getSession: async () => session,
    onAuthChange: () => () => {},
    signInWithMagicLink: async () => {},
    signInWithPassword: async () => {},
    signOut: async () => {},
    fetchRole: async () => opts.role,
    listReports: async () => rows,
    updateReportStatus: updateSpy,
    subscribeReports: () => () => {},
  };

  return { repo, updateSpy };
}

describe("Taptap Responder Dashboard", () => {
  it("shows TEST MODE bar and blocks pending accounts from viewing reports", async () => {
    const { repo } = makeFakeRepo({
      role: "pending",
      reports: [makeReport({ note: "Secret SOS" })],
    });
    render(<App repo={repo} />);

    expect(screen.getByText(/TEST MODE/i)).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Waiting for approval")).toBeTruthy());
    expect(screen.queryByText("Secret SOS")).toBeNull();
  });

  it("sorts queue Critical -> Urgent -> Info, oldest first, and hides test reports until toggled", async () => {
    const { repo } = makeFakeRepo({
      role: "responder",
      reports: [
        makeReport({ msg_id: "info-1", priority: 2, created_at: "2026-11-25T00:10:00Z", note: "Info note" }),
        makeReport({ msg_id: "crit-new", priority: 0, created_at: "2026-11-25T00:30:00Z", note: "Critical newer" }),
        makeReport({ msg_id: "crit-old", priority: 0, created_at: "2026-11-25T00:05:00Z", note: "Critical oldest" }),
        makeReport({ msg_id: "urg-1", priority: 1, created_at: "2026-11-25T00:15:00Z", note: "Urgent note" }),
        makeReport({ msg_id: "test-1", priority: 0, created_at: "2026-11-25T00:01:00Z", note: "Hidden test SOS", is_test: true }),
      ],
    });

    const { container } = render(<App repo={repo} />);
    await waitFor(() => expect(screen.getByText("Critical oldest")).toBeTruthy());

    expect(screen.queryByText("Hidden test SOS")).toBeNull();
    const notesBefore = Array.from(container.querySelectorAll(".row-note")).map((n) => n.textContent);
    expect(notesBefore).toEqual(["Critical oldest", "Critical newer", "Urgent note", "Info note"]);

    fireEvent.click(screen.getByLabelText("Show test reports"));
    await waitFor(() => expect(screen.getByText("Hidden test SOS")).toBeTruthy());
  });

  it("acknowledges with Undo within 5s and supports j/k/a keyboard shortcuts", async () => {
    const crit1 = makeReport({ msg_id: "r1", priority: 0, created_at: "2026-11-25T00:05:00Z", note: "First" });
    const crit2 = makeReport({ msg_id: "r2", priority: 0, created_at: "2026-11-25T00:10:00Z", note: "Second" });
    const { repo, updateSpy } = makeFakeRepo({ role: "responder", reports: [crit1, crit2] });

    render(<App repo={repo} />);
    await waitFor(() =>
      expect(screen.getByText("First").closest("li")?.getAttribute("data-selected")).toBe("true"),
    );

    // Move down to Second with 'j', then press 'a' to acknowledge it
    fireEvent.keyDown(window, { key: "j" });
    await waitFor(() =>
      expect(screen.getByText("Second").closest("li")?.getAttribute("data-selected")).toBe("true"),
    );
    fireEvent.keyDown(window, { key: "a" });

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy.mock.calls[0][0]).toBe("r2");
    expect(updateSpy.mock.calls[0][1].status).toBe("acked");

    // Click Undo within 5s
    const undoBtn = await screen.findByText("Undo");
    fireEvent.click(undoBtn);
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(2));
    expect(updateSpy.mock.calls[1][0]).toBe("r2");
    expect(updateSpy.mock.calls[1][1].status).toBe("new");
  });

  it("filters queue via Unacked and Critical quick filter pills", async () => {
    const { repo } = makeFakeRepo({
      role: "responder",
      reports: [
        makeReport({ msg_id: "c1", priority: 0, status: "acked", note: "Acked critical" }),
        makeReport({ msg_id: "u1", priority: 1, status: "new", note: "New urgent" }),
        makeReport({ msg_id: "i1", priority: 2, status: "new", note: "New info" }),
      ],
    });

    render(<App repo={repo} />);
    await waitFor(() => expect(screen.getByText("Acked critical")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Unacked \(2\)/i }));
    await waitFor(() => expect(screen.queryByText("Acked critical")).toBeNull());
    expect(screen.getByText("New urgent")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Critical \(1\)/i }));
    await waitFor(() => expect(screen.getByText("Acked critical")).toBeTruthy());
    expect(screen.queryByText("New urgent")).toBeNull();
  });
});
