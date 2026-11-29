import { useCallback, useEffect, useState } from "react";
import { LoginView } from "./components/LoginView.tsx";
import { PendingApprovalView } from "./components/PendingApprovalView.tsx";
import { ResponderWorkspace } from "./components/ResponderWorkspace.tsx";
import { TestModeBanner } from "./components/TestModeBanner.tsx";
import { AuthSession, DashboardRepo, ProfileRole } from "./types.ts";

export function App({ repo }: { repo: DashboardRepo }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [role, setRole] = useState<ProfileRole | null>(null);
  const [loading, setLoading] = useState(true);

  const loadRole = useCallback(
    async (s: AuthSession | null) => {
      if (!s) {
        setRole(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        setRole(await repo.fetchRole(s.userId));
      } catch {
        setRole("pending");
      } finally {
        setLoading(false);
      }
    },
    [repo],
  );

  useEffect(() => {
    let active = true;
    repo.getSession().then((s) => {
      if (!active) return;
      setSession(s);
      void loadRole(s);
    });
    const unsub = repo.onAuthChange((s) => {
      setSession(s);
      void loadRole(s);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [repo, loadRole]);

  return (
    <div className="app-root">
      <TestModeBanner />
      {loading ? (
        <div className="center-card-wrap">
          <p className="muted">Loading…</p>
        </div>
      ) : !session ? (
        <LoginView
          onMagicLink={(email) => repo.signInWithMagicLink(email)}
          onPasswordSignIn={(email, password) => repo.signInWithPassword(email, password)}
        />
      ) : role !== "responder" ? (
        <PendingApprovalView
          email={session.email}
          onRefresh={() => void loadRole(session)}
          onSignOut={() => void repo.signOut()}
        />
      ) : (
        <ResponderWorkspace
          repo={repo}
          session={session}
          onSignOut={() => void repo.signOut()}
        />
      )}
    </div>
  );
}
