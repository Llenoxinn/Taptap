export type Priority = 0 | 1 | 2;
export type ReportStatus = "new" | "acked" | "resolved" | "false";
export type ProfileRole = "pending" | "responder";

export interface ReportRow {
  msg_id: string;
  msg_prefix?: string | number;
  priority: Priority;
  created_at: string;
  received_at: string;
  lat: number | null;
  lon: number | null;
  accuracy_m: number;
  people: number;
  injured: number;
  expires_at: string;
  flags: number;
  note: string;
  hops: number;
  is_test: boolean;
  status: ReportStatus;
  acked_at: string | null;
  acked_by: string | null;
  closed_at: string | null;
}

export interface AuthSession {
  userId: string;
  email: string;
}

export interface DashboardRepo {
  getSession(): Promise<AuthSession | null>;
  onAuthChange(cb: (session: AuthSession | null) => void): () => void;
  signInWithMagicLink(email: string): Promise<void>;
  signInWithPassword(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  fetchRole(userId: string): Promise<ProfileRole>;
  listReports(): Promise<ReportRow[]>;
  updateReportStatus(
    msgId: string,
    patch: {
      status: ReportStatus;
      acked_at: string | null;
      acked_by: string | null;
      closed_at: string | null;
    },
  ): Promise<ReportRow>;
  subscribeReports(handlers: {
    onInsert: (row: ReportRow) => void;
    onUpdate: (row: ReportRow) => void;
    onDelete: (msgId: string) => void;
  }): () => void;
}
