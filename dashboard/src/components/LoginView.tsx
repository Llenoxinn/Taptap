import { FormEvent, useState } from "react";

interface LoginViewProps {
  onMagicLink: (email: string) => Promise<void>;
  onPasswordSignIn: (email: string, password: string) => Promise<void>;
}

export function LoginView({ onMagicLink, onPasswordSignIn }: LoginViewProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (usePassword) {
        await onPasswordSignIn(email, password);
      } else {
        await onMagicLink(email);
        setSent(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-card-wrap">
      <form className="auth-card" onSubmit={handleSubmit}>
        <h1>Taptap Responder</h1>
        <p className="muted">
          Sign in with an approved responder account. New accounts start as pending until promoted in Supabase.
        </p>

        <label className="field-label">
          Email
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="responder@example.org"
          />
        </label>

        {usePassword && (
          <label className="field-label">
            Password
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}

        {error && <p className="error-text">{error}</p>}
        {sent && !usePassword && (
          <p className="ok-text">Magic link sent. Open the link in your email to continue.</p>
        )}

        <button className="btn-primary" type="submit" disabled={busy}>
          {busy ? "Signing in…" : usePassword ? "Sign in" : "Send magic link"}
        </button>

        <button
          className="btn-link"
          type="button"
          onClick={() => {
            setUsePassword(!usePassword);
            setError(null);
          }}
        >
          {usePassword ? "Use email magic link instead" : "Use password fallback"}
        </button>
      </form>
    </div>
  );
}
