interface PendingApprovalViewProps {
  email: string;
  onRefresh: () => void;
  onSignOut: () => void;
}

export function PendingApprovalView({ email, onRefresh, onSignOut }: PendingApprovalViewProps) {
  return (
    <div className="center-card-wrap">
      <div className="auth-card">
        <h1>Waiting for approval</h1>
        <p className="muted">
          Signed in as <strong>{email || "responder"}</strong>. Your account role is{" "}
          <code>pending</code>. Ask the project owner to set <code>profiles.role = 'responder'</code>{" "}
          in Supabase, then refresh.
        </p>
        <div className="row-actions">
          <button className="btn-primary" type="button" onClick={onRefresh}>
            Check approval
          </button>
          <button className="btn-secondary" type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
