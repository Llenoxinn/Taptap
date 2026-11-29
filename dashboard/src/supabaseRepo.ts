import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { AuthSession, DashboardRepo, ProfileRole, ReportRow, ReportStatus } from "./types.ts";

export function createSupabaseRepo(url: string, anonKey: string): DashboardRepo {
  const client: SupabaseClient = createClient(url, anonKey);

  return {
    async getSession(): Promise<AuthSession | null> {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session?.user) return null;
      return {
        userId: data.session.user.id,
        email: data.session.user.email ?? "",
      };
    },

    onAuthChange(cb: (session: AuthSession | null) => void): () => void {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        cb(
          session?.user
            ? { userId: session.user.id, email: session.user.email ?? "" }
            : null,
        );
      });
      return () => data.subscription.unsubscribe();
    },

    async signInWithMagicLink(email: string): Promise<void> {
      const { error } = await client.auth.signInWithOtp({ email: email.trim() });
      if (error) throw error;
    },

    async signInWithPassword(email: string, password: string): Promise<void> {
      const { error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
    },

    async signOut(): Promise<void> {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    },

    async fetchRole(userId: string): Promise<ProfileRole> {
      const { data, error } = await client
        .from("profiles")
        .select("role")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return data?.role === "responder" ? "responder" : "pending";
    },

    async listReports(): Promise<ReportRow[]> {
      const { data, error } = await client
        .from("reports")
        .select("*")
        .order("priority", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ReportRow[];
    },

    async updateReportStatus(
      msgId: string,
      patch: {
        status: ReportStatus;
        acked_at: string | null;
        acked_by: string | null;
        closed_at: string | null;
      },
    ): Promise<ReportRow> {
      const { data, error } = await client
        .from("reports")
        .update(patch)
        .eq("msg_id", msgId)
        .select("*")
        .single();
      if (error) throw error;
      return data as ReportRow;
    },

    subscribeReports(handlers): () => void {
      const channel = client
        .channel("reports-feed")
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "reports" },
          (payload) => handlers.onInsert(payload.new as ReportRow),
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "reports" },
          (payload) => handlers.onUpdate(payload.new as ReportRow),
        )
        .on(
          "postgres_changes",
          { event: "DELETE", schema: "public", table: "reports" },
          (payload) => {
            const oldRow = payload.old as { msg_id?: string };
            if (oldRow?.msg_id) handlers.onDelete(oldRow.msg_id);
          },
        )
        .subscribe();

      return () => {
        void client.removeChannel(channel);
      };
    },
  };
}
