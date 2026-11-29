import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { createSupabaseRepo } from "./supabaseRepo.ts";
import "./styles.css";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const root = createRoot(document.getElementById("root")!);

if (!url || !anonKey) {
  root.render(
    <div style={{ padding: 24, fontFamily: "system-ui", color: "#f2f4f7", background: "#0e1116", minHeight: "100vh" }}>
      <h1>Taptap Responder Dashboard</h1>
      <p>
        Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{" "}
        <code>dashboard/.env</code> (see <code>dashboard/.env.example</code>).
      </p>
    </div>,
  );
} else {
  root.render(
    <StrictMode>
      <App repo={createSupabaseRepo(url, anonKey)} />
    </StrictMode>,
  );
}
