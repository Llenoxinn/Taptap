import { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import {
  AckStatus,
  base64ToBytes,
  bigIntToPrefixHex,
  buildServerReply,
  bytesToBase64,
  bytesToHex,
  decodeEnvelope,
  hexToBytes,
  Kind,
  openSosBody,
  openUpdateBody,
  prefixHexToBigInt,
  Priority,
  ServerKeySecret,
  TTL_SECONDS,
  uuidToMsgId,
  verifyEnvelopeSignature,
} from "./codec.ts";

export const MAX_BATCH_ENVELOPES = 500;
export const CLOCK_SKEW_S = 600;
export const MAX_HOPS = 16;
export const SOS_PER_HOUR = 5;
export const UPDATES_PER_HOUR = 10;
export const DEFAULT_ACK_GRACE_S = 5;

export interface IntakeRequestBody {
  envelopes: string[];
  summary: string[];
}

export interface StoredReply {
  refMsgIdUuid: string;
  refPrefixBigInt: bigint;
  kind: Kind.RECEIPT | Kind.ACK;
  ackStatus: number;
  replyPrefixBigInt: bigint;
  envelope: Uint8Array;
  expiresAt: number;
}

export interface AckableReport {
  msgIdUuid: string;
  msgPrefixBigInt: bigint;
  priority: Priority;
  expiresAt: number;
  ackStatus: AckStatus;
  eventAt: number;
}

export interface IntakeStore {
  isSenderFlagged(senderKey: Uint8Array): Promise<boolean>;
  hasReport(msgIdUuid: string): Promise<boolean>;
  countRecentIntake(senderKey: Uint8Array, kind: Kind.SOS | Kind.UPDATE, sinceEpochS: number): Promise<number>;
  recordIntakeRate(senderKey: Uint8Array, kind: Kind.SOS | Kind.UPDATE, nowEpochS: number): Promise<void>;
  upsertSos(params: {
    msgIdUuid: string;
    msgPrefixBigInt: bigint;
    senderKey: Uint8Array;
    priority: Priority;
    createdAt: number;
    lat: number | null;
    lon: number | null;
    accuracyM: number;
    people: number;
    injured: number;
    expiresAt: number;
    flags: number;
    note: string;
    hops: number;
    isTest: boolean;
  }): Promise<void>;
  applyLocationUpdate(params: {
    refMsgIdUuid: string;
    senderKey: Uint8Array;
    lat: number | null;
    lon: number | null;
    accuracyM: number;
    expiresAt: number;
  }): Promise<"updated" | "pending" | "rejected">;
  getReply(refMsgIdUuid: string, kind: Kind.RECEIPT | Kind.ACK, ackStatus: number): Promise<StoredReply | null>;
  saveReply(reply: StoredReply): Promise<void>;
  listRepliesForPrefixes(prefixes: bigint[]): Promise<StoredReply[]>;
  listAckableReports(prefixes: bigint[], cutoffEpochS: number): Promise<AckableReport[]>;
}

export interface IntakeOptions {
  nowEpochS?: number;
  ackGraceS?: number;
}

export async function handleIntakeRequest(
  body: IntakeRequestBody,
  store: IntakeStore,
  secrets: Map<number, ServerKeySecret>,
  currentKeyId: number,
  options: IntakeOptions = {},
): Promise<{ envelopes: string[] }> {
  const now = options.nowEpochS ?? Math.floor(Date.now() / 1000);
  const ackGraceS = options.ackGraceS ?? DEFAULT_ACK_GRACE_S;
  const currentSecret = secrets.get(currentKeyId);
  if (!currentSecret) throw new Error(`Missing currentKeyId ${currentKeyId}`);

  const rawEnvelopes = Array.isArray(body.envelopes) ? body.envelopes.slice(0, MAX_BATCH_ENVELOPES) : [];
  const rawSummary = Array.isArray(body.summary) ? body.summary : [];

  const summaryPrefixes = new Set<string>();
  const summaryBigInts = new Set<bigint>();
  for (const hex of rawSummary) {
    if (typeof hex !== "string" || !/^[0-9a-fA-F]{16}$/.test(hex)) continue;
    const norm = hex.toLowerCase();
    summaryPrefixes.add(norm);
    summaryBigInts.add(prefixHexToBigInt(norm));
  }

  const repliesOut = new Map<string, Uint8Array>();

  const pushIfMissingFromSummary = (prefixHexStr: string, bytes: Uint8Array) => {
    if (!summaryPrefixes.has(prefixHexStr) && !repliesOut.has(prefixHexStr)) {
      repliesOut.set(prefixHexStr, bytes);
    }
  };

  for (const b64 of rawEnvelopes) {
    if (typeof b64 !== "string") continue;
    let raw: Uint8Array;
    try {
      raw = base64ToBytes(b64);
    } catch {
      continue;
    }

    const env = decodeEnvelope(raw);
    if (!env) continue;
    if (env.kind !== Kind.SOS && env.kind !== Kind.UPDATE) continue;
    if (env.expiresAt <= now) continue;
    if (env.createdAt > now + CLOCK_SKEW_S) continue;
    if (env.expiresAt - env.createdAt > TTL_SECONDS[env.priority]) continue;
    if (env.hops > MAX_HOPS) continue;
    if (!(await verifyEnvelopeSignature(env))) continue;
    if (await store.isSenderFlagged(env.senderKey)) continue;

    if (env.kind === Kind.SOS) {
      const payload = await openSosBody(env, secrets);
      if (!payload) continue;

      const exists = await store.hasReport(env.msgIdUuid);
      if (!exists) {
        const count = await store.countRecentIntake(env.senderKey, Kind.SOS, now - 3600);
        if (count >= SOS_PER_HOUR) continue;
        await store.recordIntakeRate(env.senderKey, Kind.SOS, now);
      }

      await store.upsertSos({
        msgIdUuid: env.msgIdUuid,
        msgPrefixBigInt: env.prefixBigInt,
        senderKey: env.senderKey,
        priority: env.priority,
        createdAt: env.createdAt,
        lat: payload.latE7 !== null ? payload.latE7 / 1e7 : null,
        lon: payload.lonE7 !== null ? payload.lonE7 / 1e7 : null,
        accuracyM: payload.accuracyM,
        people: payload.people,
        injured: payload.injured,
        expiresAt: env.expiresAt,
        flags: payload.flags,
        note: payload.note,
        hops: env.hops,
        isTest: payload.isTest,
      });
    } else {
      const opened = await openUpdateBody(env, secrets);
      if (!opened) continue;

      const existingReply = await store.getReply(env.msgIdUuid, Kind.RECEIPT, 0);
      if (!existingReply) {
        const count = await store.countRecentIntake(env.senderKey, Kind.UPDATE, now - 3600);
        if (count >= UPDATES_PER_HOUR) continue;
        const result = await store.applyLocationUpdate({
          refMsgIdUuid: opened.refMsgIdUuid,
          senderKey: env.senderKey,
          lat: opened.location.latE7 !== null ? opened.location.latE7 / 1e7 : null,
          lon: opened.location.lonE7 !== null ? opened.location.lonE7 / 1e7 : null,
          accuracyM: opened.location.accuracyM,
          expiresAt: env.expiresAt,
        });
        if (result === "rejected") continue;
        await store.recordIntakeRate(env.senderKey, Kind.UPDATE, now);
      }
    }

    let receipt = await store.getReply(env.msgIdUuid, Kind.RECEIPT, 0);
    if (!receipt) {
      const bytes = await buildServerReply(
        Kind.RECEIPT,
        env.msgId,
        env.priority,
        env.expiresAt,
        0,
        now,
        currentSecret,
      );
      const decoded = decodeEnvelope(bytes)!;
      receipt = {
        refMsgIdUuid: env.msgIdUuid,
        refPrefixBigInt: env.prefixBigInt,
        kind: Kind.RECEIPT,
        ackStatus: 0,
        replyPrefixBigInt: decoded.prefixBigInt,
        envelope: bytes,
        expiresAt: env.expiresAt,
      };
      await store.saveReply(receipt);
    }
    pushIfMissingFromSummary(bigIntToPrefixHex(receipt.replyPrefixBigInt), receipt.envelope);
  }

  // Return any cached RECEIPT/ACK for IDs in summary plus newly eligible ACKs after the Undo grace window.
  const summaryPrefixList = Array.from(summaryBigInts);
  if (summaryPrefixList.length > 0) {
    const cached = await store.listRepliesForPrefixes(summaryPrefixList);
    for (const r of cached) {
      pushIfMissingFromSummary(bigIntToPrefixHex(r.replyPrefixBigInt), r.envelope);
    }

    const ackables = await store.listAckableReports(summaryPrefixList, now - ackGraceS);
    for (const rep of ackables) {
      let ack = await store.getReply(rep.msgIdUuid, Kind.ACK, rep.ackStatus);
      if (!ack) {
        const bytes = await buildServerReply(
          Kind.ACK,
          uuidToMsgId(rep.msgIdUuid),
          rep.priority,
          rep.expiresAt,
          rep.ackStatus,
          rep.eventAt,
          currentSecret,
        );
        const decoded = decodeEnvelope(bytes)!;
        ack = {
          refMsgIdUuid: rep.msgIdUuid,
          refPrefixBigInt: rep.msgPrefixBigInt,
          kind: Kind.ACK,
          ackStatus: rep.ackStatus,
          replyPrefixBigInt: decoded.prefixBigInt,
          envelope: bytes,
          expiresAt: rep.expiresAt,
        };
        await store.saveReply(ack);
      }
      pushIfMissingFromSummary(bigIntToPrefixHex(ack.replyPrefixBigInt), ack.envelope);
    }
  }

  return {
    envelopes: Array.from(repliesOut.values()).map(bytesToBase64),
  };
}

function toPgBytea(bytes: Uint8Array): string {
  return `\\x${bytesToHex(bytes)}`;
}

function fromPgBytea(val: string | Uint8Array): Uint8Array {
  if (val instanceof Uint8Array) return val;
  if (typeof val === "string" && val.startsWith("\\x")) return hexToBytes(val.slice(2));
  throw new Error("Unsupported bytea format");
}

function statusStringToAckStatus(status: string): AckStatus | null {
  if (status === "acked") return AckStatus.ACKNOWLEDGED;
  if (status === "resolved") return AckStatus.RESOLVED;
  if (status === "false") return AckStatus.FALSE;
  return null;
}

export class SupabaseIntakeStore implements IntakeStore {
  constructor(private readonly client: SupabaseClient) {}

  async isSenderFlagged(senderKey: Uint8Array): Promise<boolean> {
    const { data, error } = await this.client
      .from("senders")
      .select("flagged")
      .eq("sender_key", toPgBytea(senderKey))
      .maybeSingle();
    if (error) throw error;
    return Boolean(data?.flagged);
  }

  async hasReport(msgIdUuid: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("reports")
      .select("msg_id")
      .eq("msg_id", msgIdUuid)
      .maybeSingle();
    if (error) throw error;
    return data !== null;
  }

  async countRecentIntake(senderKey: Uint8Array, kind: Kind.SOS | Kind.UPDATE, sinceEpochS: number): Promise<number> {
    const { count, error } = await this.client
      .from("intake_rate_log")
      .select("id", { count: "exact", head: true })
      .eq("sender_key", toPgBytea(senderKey))
      .eq("kind", kind)
      .gt("accepted_at", new Date(sinceEpochS * 1000).toISOString());
    if (error) throw error;
    return count ?? 0;
  }

  async recordIntakeRate(senderKey: Uint8Array, kind: Kind.SOS | Kind.UPDATE, nowEpochS: number): Promise<void> {
    const { error } = await this.client.from("intake_rate_log").insert({
      sender_key: toPgBytea(senderKey),
      kind,
      accepted_at: new Date(nowEpochS * 1000).toISOString(),
    });
    if (error) throw error;
  }

  async upsertSos(params: {
    msgIdUuid: string;
    msgPrefixBigInt: bigint;
    senderKey: Uint8Array;
    priority: Priority;
    createdAt: number;
    lat: number | null;
    lon: number | null;
    accuracyM: number;
    people: number;
    injured: number;
    expiresAt: number;
    flags: number;
    note: string;
    hops: number;
    isTest: boolean;
  }): Promise<void> {
    const { error } = await this.client.rpc("upsert_sos_report", {
      p_msg_id: params.msgIdUuid,
      p_msg_prefix: params.msgPrefixBigInt.toString(),
      p_sender_key: toPgBytea(params.senderKey),
      p_priority: params.priority,
      p_created_at: new Date(params.createdAt * 1000).toISOString(),
      p_lat: params.lat,
      p_lon: params.lon,
      p_accuracy_m: params.accuracyM,
      p_people: params.people,
      p_injured: params.injured,
      p_expires_at: new Date(params.expiresAt * 1000).toISOString(),
      p_flags: params.flags,
      p_note: params.note,
      p_hops: params.hops,
      p_is_test: params.isTest,
    });
    if (error) throw error;
  }

  async applyLocationUpdate(params: {
    refMsgIdUuid: string;
    senderKey: Uint8Array;
    lat: number | null;
    lon: number | null;
    accuracyM: number;
    expiresAt: number;
  }): Promise<"updated" | "pending" | "rejected"> {
    if (params.lat === null || params.lon === null) return "rejected";
    const { data: parent, error } = await this.client
      .from("reports")
      .select("sender_key, lat, lon, accuracy_m")
      .eq("msg_id", params.refMsgIdUuid)
      .maybeSingle();
    if (error) throw error;

    if (!parent) {
      const { error: pendErr } = await this.client.from("pending_updates").upsert({
        ref_msg_id: params.refMsgIdUuid,
        sender_key: toPgBytea(params.senderKey),
        lat: params.lat,
        lon: params.lon,
        accuracy_m: params.accuracyM,
        expires_at: new Date(params.expiresAt * 1000).toISOString(),
      });
      if (pendErr) throw pendErr;
      return "pending";
    }

    const parentKey = fromPgBytea(parent.sender_key);
    if (bytesToHex(parentKey) !== bytesToHex(params.senderKey)) return "rejected";

    const shouldUpdate =
      parent.lat === null || parent.lon === null || params.accuracyM < Number(parent.accuracy_m);
    if (shouldUpdate) {
      const { error: updErr } = await this.client
        .from("reports")
        .update({ lat: params.lat, lon: params.lon, accuracy_m: params.accuracyM })
        .eq("msg_id", params.refMsgIdUuid);
      if (updErr) throw updErr;
    }
    return "updated";
  }

  async getReply(refMsgIdUuid: string, kind: Kind.RECEIPT | Kind.ACK, ackStatus: number): Promise<StoredReply | null> {
    const { data, error } = await this.client
      .from("server_replies")
      .select("*")
      .eq("ref_msg_id", refMsgIdUuid)
      .eq("kind", kind)
      .eq("ack_status", ackStatus)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      refMsgIdUuid: data.ref_msg_id,
      refPrefixBigInt: BigInt(data.ref_prefix),
      kind: data.kind,
      ackStatus: data.ack_status,
      replyPrefixBigInt: BigInt(data.reply_prefix),
      envelope: fromPgBytea(data.envelope),
      expiresAt: Math.floor(Date.parse(data.expires_at) / 1000),
    };
  }

  async saveReply(reply: StoredReply): Promise<void> {
    const { error } = await this.client.from("server_replies").upsert(
      {
        ref_msg_id: reply.refMsgIdUuid,
        ref_prefix: reply.refPrefixBigInt.toString(),
        kind: reply.kind,
        ack_status: reply.ackStatus,
        reply_prefix: reply.replyPrefixBigInt.toString(),
        envelope: toPgBytea(reply.envelope),
        expires_at: new Date(reply.expiresAt * 1000).toISOString(),
      },
      { onConflict: "ref_msg_id,kind,ack_status", ignoreDuplicates: true },
    );
    if (error) throw error;
  }

  async listRepliesForPrefixes(prefixes: bigint[]): Promise<StoredReply[]> {
    const { data, error } = await this.client
      .from("server_replies")
      .select("*")
      .in("ref_prefix", prefixes.map((p) => p.toString()));
    if (error) throw error;
    return (data ?? []).map((row: {
      ref_msg_id: string;
      ref_prefix: string | number;
      kind: number;
      ack_status: number;
      reply_prefix: string | number;
      envelope: string | Uint8Array;
      expires_at: string;
    }) => ({
      refMsgIdUuid: row.ref_msg_id,
      refPrefixBigInt: BigInt(row.ref_prefix),
      kind: row.kind as Kind.RECEIPT | Kind.ACK,
      ackStatus: row.ack_status,
      replyPrefixBigInt: BigInt(row.reply_prefix),
      envelope: fromPgBytea(row.envelope),
      expiresAt: Math.floor(Date.parse(row.expires_at) / 1000),
    }));
  }

  async listAckableReports(prefixes: bigint[], cutoffEpochS: number): Promise<AckableReport[]> {
    const { data, error } = await this.client
      .from("reports")
      .select("msg_id, msg_prefix, priority, expires_at, status, acked_at, closed_at")
      .in("msg_prefix", prefixes.map((p) => p.toString()))
      .in("status", ["acked", "resolved", "false"]);
    if (error) throw error;

    const out: AckableReport[] = [];
    for (const row of data ?? []) {
      const ackStatus = statusStringToAckStatus(row.status);
      if (ackStatus === null) continue;
      const tsIso = row.status === "acked" ? row.acked_at : (row.closed_at ?? row.acked_at);
      if (!tsIso) continue;
      const eventAt = Math.floor(Date.parse(tsIso) / 1000);
      if (eventAt > cutoffEpochS) continue;
      out.push({
        msgIdUuid: row.msg_id,
        msgPrefixBigInt: BigInt(row.msg_prefix),
        priority: row.priority,
        expiresAt: Math.floor(Date.parse(row.expires_at) / 1000),
        ackStatus,
        eventAt,
      });
    }
    return out;
  }
}

export class InMemoryIntakeStore implements IntakeStore {
  readonly flaggedSenders = new Set<string>();
  readonly reports = new Map<string, {
    msgIdUuid: string;
    msgPrefixBigInt: bigint;
    senderKeyHex: string;
    priority: Priority;
    createdAt: number;
    lat: number | null;
    lon: number | null;
    accuracyM: number;
    people: number;
    injured: number;
    expiresAt: number;
    flags: number;
    note: string;
    hops: number;
    isTest: boolean;
    status: "new" | "acked" | "resolved" | "false";
    ackedAt: number | null;
    closedAt: number | null;
  }>();
  readonly pendingUpdates = new Map<string, {
    senderKeyHex: string;
    lat: number;
    lon: number;
    accuracyM: number;
    expiresAt: number;
  }>();
  readonly rateLog: Array<{ senderKeyHex: string; kind: Kind.SOS | Kind.UPDATE; at: number }> = [];
  readonly replies = new Map<string, StoredReply>();

  private replyKey(refId: string, kind: Kind, status: number): string {
    return `${refId}:${kind}:${status}`;
  }

  async isSenderFlagged(senderKey: Uint8Array): Promise<boolean> {
    return this.flaggedSenders.has(bytesToHex(senderKey));
  }

  async hasReport(msgIdUuid: string): Promise<boolean> {
    return this.reports.has(msgIdUuid);
  }

  async countRecentIntake(senderKey: Uint8Array, kind: Kind.SOS | Kind.UPDATE, sinceEpochS: number): Promise<number> {
    const hex = bytesToHex(senderKey);
    return this.rateLog.filter((r) => r.senderKeyHex === hex && r.kind === kind && r.at > sinceEpochS).length;
  }

  async recordIntakeRate(senderKey: Uint8Array, kind: Kind.SOS | Kind.UPDATE, nowEpochS: number): Promise<void> {
    this.rateLog.push({ senderKeyHex: bytesToHex(senderKey), kind, at: nowEpochS });
  }

  async upsertSos(params: {
    msgIdUuid: string;
    msgPrefixBigInt: bigint;
    senderKey: Uint8Array;
    priority: Priority;
    createdAt: number;
    lat: number | null;
    lon: number | null;
    accuracyM: number;
    people: number;
    injured: number;
    expiresAt: number;
    flags: number;
    note: string;
    hops: number;
    isTest: boolean;
  }): Promise<void> {
    const existing = this.reports.get(params.msgIdUuid);
    if (existing) {
      existing.hops = Math.min(existing.hops, params.hops);
      return;
    }
    const senderKeyHex = bytesToHex(params.senderKey);
    let lat = params.lat;
    let lon = params.lon;
    let accuracyM = params.accuracyM;
    const pend = this.pendingUpdates.get(params.msgIdUuid);
    if (pend && pend.senderKeyHex === senderKeyHex) {
      if (lat === null || lon === null || pend.accuracyM < accuracyM) {
        lat = pend.lat;
        lon = pend.lon;
        accuracyM = pend.accuracyM;
      }
      this.pendingUpdates.delete(params.msgIdUuid);
    }
    this.reports.set(params.msgIdUuid, {
      msgIdUuid: params.msgIdUuid,
      msgPrefixBigInt: params.msgPrefixBigInt,
      senderKeyHex,
      priority: params.priority,
      createdAt: params.createdAt,
      lat,
      lon,
      accuracyM,
      people: params.people,
      injured: params.injured,
      expiresAt: params.expiresAt,
      flags: params.flags,
      note: params.note,
      hops: params.hops,
      isTest: params.isTest,
      status: "new",
      ackedAt: null,
      closedAt: null,
    });
  }

  async applyLocationUpdate(params: {
    refMsgIdUuid: string;
    senderKey: Uint8Array;
    lat: number | null;
    lon: number | null;
    accuracyM: number;
    expiresAt: number;
  }): Promise<"updated" | "pending" | "rejected"> {
    if (params.lat === null || params.lon === null) return "rejected";
    const senderKeyHex = bytesToHex(params.senderKey);
    const parent = this.reports.get(params.refMsgIdUuid);
    if (!parent) {
      this.pendingUpdates.set(params.refMsgIdUuid, {
        senderKeyHex,
        lat: params.lat,
        lon: params.lon,
        accuracyM: params.accuracyM,
        expiresAt: params.expiresAt,
      });
      return "pending";
    }
    if (parent.senderKeyHex !== senderKeyHex) return "rejected";
    if (parent.lat === null || parent.lon === null || params.accuracyM < parent.accuracyM) {
      parent.lat = params.lat;
      parent.lon = params.lon;
      parent.accuracyM = params.accuracyM;
    }
    return "updated";
  }

  async getReply(refMsgIdUuid: string, kind: Kind.RECEIPT | Kind.ACK, ackStatus: number): Promise<StoredReply | null> {
    return this.replies.get(this.replyKey(refMsgIdUuid, kind, ackStatus)) ?? null;
  }

  async saveReply(reply: StoredReply): Promise<void> {
    const k = this.replyKey(reply.refMsgIdUuid, reply.kind, reply.ackStatus);
    if (!this.replies.has(k)) this.replies.set(k, reply);
  }

  async listRepliesForPrefixes(prefixes: bigint[]): Promise<StoredReply[]> {
    const set = new Set(prefixes);
    return Array.from(this.replies.values()).filter((r) => set.has(r.refPrefixBigInt));
  }

  async listAckableReports(prefixes: bigint[], cutoffEpochS: number): Promise<AckableReport[]> {
    const set = new Set(prefixes);
    const out: AckableReport[] = [];
    for (const r of this.reports.values()) {
      if (!set.has(r.msgPrefixBigInt)) continue;
      const ackStatus = statusStringToAckStatus(r.status);
      if (ackStatus === null) continue;
      const ts = r.status === "acked" ? r.ackedAt : (r.closedAt ?? r.ackedAt);
      if (ts === null || ts > cutoffEpochS) continue;
      out.push({
        msgIdUuid: r.msgIdUuid,
        msgPrefixBigInt: r.msgPrefixBigInt,
        priority: r.priority,
        expiresAt: r.expiresAt,
        ackStatus,
        eventAt: ts,
      });
    }
    return out;
  }
}
