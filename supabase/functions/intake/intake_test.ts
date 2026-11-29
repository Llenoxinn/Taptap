import {
  assert,
  assertEquals,
  assertNotEquals,
} from "jsr:@std/assert@1";
import {
  AckStatus,
  bytesToBase64,
  base64ToBytes,
  bytesToHex,
  decodeEnvelope,
  getSodium,
  HEADER_SIZE,
  hexToBytes,
  HOPS_OFFSET,
  Kind,
  MSG_ID_SIZE,
  openSosBody,
  openUpdateBody,
  Priority,
  ServerKeySecret,
  SIG_SIZE,
  TTL_SECONDS,
  uuidToMsgId,
  verifyEnvelopeSignature,
} from "./codec.ts";
import { handleIntakeRequest, InMemoryIntakeStore } from "./handler.ts";

async function loadGoldenVectors(): Promise<Map<string, string>> {
  const url = new URL("../../../mesh-core/src/test/resources/vectors/envelope-v1.txt", import.meta.url);
  const text = await Deno.readTextFile(url);
  const map = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) map.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  return map;
}

async function serverSecretsFromVectors(v: Map<string, string>): Promise<Map<number, ServerKeySecret>> {
  const s = await getSodium();
  const keyId = parseInt(v.get("server_key_id")!, 16);
  const signKp = s.crypto_sign_seed_keypair(hexToBytes(v.get("server_sign_seed")!));
  const boxPub = hexToBytes(v.get("server_box_pub")!);
  const boxSecret = hexToBytes(v.get("server_box_secret")!);
  assertEquals(bytesToHex(signKp.publicKey), v.get("server_sign_pub")!);
  return new Map([
    [
      keyId,
      {
        keyId,
        signPub: signKp.publicKey,
        signSecret: signKp.privateKey,
        boxPub,
        boxSecret,
      },
    ],
  ]);
}

async function buildSignedSos(params: {
  seedByte: number;
  msgIdByte: number;
  priority: Priority;
  createdAt: number;
  hops?: number;
  latE7?: number | null;
  lonE7?: number | null;
  accuracyM?: number;
  people?: number;
  injured?: number;
  flags?: number;
  note?: string;
  boxPub: Uint8Array;
  keyId: number;
}): Promise<Uint8Array> {
  const s = await getSodium();
  const kp = s.crypto_sign_seed_keypair(new Uint8Array(32).fill(params.seedByte));
  const noteBytes = new TextEncoder().encode(params.note ?? "");
  const plain = new Uint8Array(16 + noteBytes.length);
  const pv = new DataView(plain.buffer);
  pv.setInt32(0, params.latE7 ?? -0x80000000, true);
  pv.setInt32(4, params.lonE7 ?? -0x80000000, true);
  pv.setUint16(8, params.accuracyM ?? 0, true);
  pv.setUint16(10, 0, true);
  plain[12] = params.people ?? 1;
  plain[13] = params.injured ?? 0;
  pv.setUint16(14, params.flags ?? 0, true);
  plain.set(noteBytes, 16);

  const sealed = s.crypto_box_seal(plain, params.boxPub);
  const msgId = new Uint8Array(16).fill(params.msgIdByte);
  const bytes = new Uint8Array(125 + sealed.length);
  const bv = new DataView(bytes.buffer);
  bytes[0] = 1;
  bytes[1] = Kind.SOS;
  bytes.set(msgId, 2);
  bytes[18] = params.priority;
  bv.setUint32(19, params.createdAt >>> 0, true);
  bv.setUint32(23, (params.createdAt + TTL_SECONDS[params.priority]) >>> 0, true);
  bytes[HOPS_OFFSET] = params.hops ?? 0;
  bytes.set(kp.publicKey, 28);
  bytes[60] = params.keyId;
  bytes.set(sealed, HEADER_SIZE);

  const signed = new Uint8Array(bytes.length - 1 - SIG_SIZE);
  signed.set(bytes.subarray(0, HOPS_OFFSET), 0);
  signed.set(bytes.subarray(HOPS_OFFSET + 1, bytes.length - SIG_SIZE), HOPS_OFFSET);
  const sig = s.crypto_sign_detached(signed, kp.privateKey);
  bytes.set(sig, bytes.length - SIG_SIZE);
  return bytes;
}

async function buildSignedUpdate(params: {
  seedByte: number;
  msgIdByte: number;
  refMsgIdByte: number;
  priority: Priority;
  createdAt: number;
  expiresAt: number;
  latE7: number;
  lonE7: number;
  accuracyM: number;
  boxPub: Uint8Array;
  keyId: number;
}): Promise<Uint8Array> {
  const s = await getSodium();
  const kp = s.crypto_sign_seed_keypair(new Uint8Array(32).fill(params.seedByte));
  const plain = new Uint8Array(12);
  const pv = new DataView(plain.buffer);
  pv.setInt32(0, params.latE7, true);
  pv.setInt32(4, params.lonE7, true);
  pv.setUint16(8, params.accuracyM, true);
  pv.setUint16(10, 0, true);
  const sealed = s.crypto_box_seal(plain, params.boxPub);

  const bytes = new Uint8Array(125 + 16 + sealed.length);
  const bv = new DataView(bytes.buffer);
  bytes[0] = 1;
  bytes[1] = Kind.UPDATE;
  bytes.set(new Uint8Array(16).fill(params.msgIdByte), 2);
  bytes[18] = params.priority;
  bv.setUint32(19, params.createdAt >>> 0, true);
  bv.setUint32(23, params.expiresAt >>> 0, true);
  bytes[HOPS_OFFSET] = 1;
  bytes.set(kp.publicKey, 28);
  bytes[60] = params.keyId;
  bytes.set(new Uint8Array(16).fill(params.refMsgIdByte), HEADER_SIZE);
  bytes.set(sealed, HEADER_SIZE + 16);

  const signed = new Uint8Array(bytes.length - 1 - SIG_SIZE);
  signed.set(bytes.subarray(0, HOPS_OFFSET), 0);
  signed.set(bytes.subarray(HOPS_OFFSET + 1, bytes.length - SIG_SIZE), HOPS_OFFSET);
  bytes.set(s.crypto_sign_detached(signed, kp.privateKey), bytes.length - SIG_SIZE);
  return bytes;
}

Deno.test("golden vectors verify, open bodies, and tolerate hop increments", async () => {
  const v = await loadGoldenVectors();
  const secrets = await serverSecretsFromVectors(v);
  const serverSignPub = hexToBytes(v.get("server_sign_pub")!);

  const sosMaxBytes = hexToBytes(v.get("sos_max")!);
  const sosMax = decodeEnvelope(sosMaxBytes)!;
  assert(await verifyEnvelopeSignature(sosMax));

  // Incrementing hops keeps signature valid; flipping another byte breaks it
  const relayed = sosMaxBytes.slice();
  relayed[HOPS_OFFSET] = 5;
  assert(await verifyEnvelopeSignature(decodeEnvelope(relayed)!));
  const tampered = sosMaxBytes.slice();
  tampered[18] = Priority.INFO;
  assert(!(await verifyEnvelopeSignature(decodeEnvelope(tampered)!)));

  const openedMax = (await openSosBody(sosMax, secrets))!;
  assertEquals(openedMax.people, 4);
  assertEquals(openedMax.injured, 1);
  assertEquals(openedMax.flags, 0x0015);
  assertEquals(openedMax.isTest, false);
  assert(openedMax.note.startsWith("Baha na hangtod"));

  const sosNofix = decodeEnvelope(hexToBytes(v.get("sos_nofix")!))!;
  const openedNofix = (await openSosBody(sosNofix, secrets))!;
  assertEquals(openedNofix.latE7, null);
  assertEquals(openedNofix.lonE7, null);
  assertEquals(openedNofix.isTest, true);

  const upd = decodeEnvelope(hexToBytes(v.get("update")!))!;
  assert(await verifyEnvelopeSignature(upd));
  const openedUpd = (await openUpdateBody(upd, secrets))!;
  assertEquals(openedUpd.location.accuracyM, 4);

  const receipt = decodeEnvelope(hexToBytes(v.get("receipt")!))!;
  assertEquals(bytesToHex(receipt.senderKey), bytesToHex(serverSignPub));
  assert(await verifyEnvelopeSignature(receipt));

  const ack = decodeEnvelope(hexToBytes(v.get("ack")!))!;
  assertEquals(bytesToHex(ack.senderKey), bytesToHex(serverSignPub));
  assert(await verifyEnvelopeSignature(ack));
});

Deno.test("intake is idempotent, preserves responder status, and suppresses cached replies in summary", async () => {
  const v = await loadGoldenVectors();
  const secrets = await serverSecretsFromVectors(v);
  const store = new InMemoryIntakeStore();
  const now = 1_800_000_120;

  const sos4 = await buildSignedSos({
    seedByte: 1,
    msgIdByte: 0x11,
    priority: Priority.CRITICAL,
    createdAt: now - 60,
    hops: 4,
    latE7: 103157000,
    lonE7: 1238854000,
    accuracyM: 25,
    people: 3,
    injured: 1,
    boxPub: secrets.get(1)!.boxPub,
    keyId: 1,
  });

  const res1 = await handleIntakeRequest(
    { envelopes: [bytesToBase64(sos4)], summary: [] },
    store,
    secrets,
    1,
    { nowEpochS: now },
  );
  assertEquals(res1.envelopes.length, 1);
  const receiptEnv1 = decodeEnvelope(base64ToBytes(res1.envelopes[0]))!;
  assertEquals(receiptEnv1.kind, Kind.RECEIPT);
  assert(await verifyEnvelopeSignature(receiptEnv1));

  // Simulate responder acknowledging on dashboard
  const stored = store.reports.get(decodeEnvelope(sos4)!.msgIdUuid)!;
  stored.status = "acked";
  stored.ackedAt = now;

  // Duplicate upload with fewer hops keeps min hops, keeps acked status, returns same receipt msgId
  const sos2 = sos4.slice();
  sos2[HOPS_OFFSET] = 2;
  const res2 = await handleIntakeRequest(
    { envelopes: [bytesToBase64(sos2)], summary: [] },
    store,
    secrets,
    1,
    { nowEpochS: now + 2 },
  );
  assertEquals(stored.hops, 2);
  assertEquals(stored.status, "acked");
  const receiptEnv2 = decodeEnvelope(base64ToBytes(res2.envelopes[0]))!;
  assertEquals(receiptEnv2.msgIdUuid, receiptEnv1.msgIdUuid);

  // Once client includes receipt prefix in summary, it is not returned again
  const res3 = await handleIntakeRequest(
    { envelopes: [bytesToBase64(sos2)], summary: [receiptEnv1.prefixHex] },
    store,
    secrets,
    1,
    { nowEpochS: now + 3 },
  );
  assertEquals(res3.envelopes.length, 0);
});

Deno.test("UPDATE attaches coordinates only from same senderKey (including out-of-order)", async () => {
  const v = await loadGoldenVectors();
  const secrets = await serverSecretsFromVectors(v);
  const boxPub = secrets.get(1)!.boxPub;
  const store = new InMemoryIntakeStore();
  const now = 1_800_000_200;

  // Out-of-order UPDATE arrives before parent SOS
  const updEarly = await buildSignedUpdate({
    seedByte: 7,
    msgIdByte: 0x22,
    refMsgIdByte: 0x21,
    priority: Priority.URGENT,
    createdAt: now - 10,
    expiresAt: now - 20 + TTL_SECONDS[Priority.URGENT],
    latE7: 110000000,
    lonE7: 1240000000,
    accuracyM: 12,
    boxPub,
    keyId: 1,
  });
  const rEarly = await handleIntakeRequest(
    { envelopes: [bytesToBase64(updEarly)], summary: [] },
    store,
    secrets,
    1,
    { nowEpochS: now },
  );
  assertEquals(rEarly.envelopes.length, 1);

  const sosNoFix = await buildSignedSos({
    seedByte: 7,
    msgIdByte: 0x21,
    priority: Priority.URGENT,
    createdAt: now - 20,
    boxPub,
    keyId: 1,
  });
  await handleIntakeRequest(
    { envelopes: [bytesToBase64(sosNoFix)], summary: [] },
    store,
    secrets,
    1,
    { nowEpochS: now + 1 },
  );
  const report = store.reports.get(decodeEnvelope(sosNoFix)!.msgIdUuid)!;
  assertEquals(report.accuracyM, 12);
  assertNotEquals(report.lat, null);

  // Spoofed UPDATE from a different device key is rejected
  const spoofed = await buildSignedUpdate({
    seedByte: 99,
    msgIdByte: 0x23,
    refMsgIdByte: 0x21,
    priority: Priority.URGENT,
    createdAt: now + 2,
    expiresAt: now - 20 + TTL_SECONDS[Priority.URGENT],
    latE7: 0,
    lonE7: 0,
    accuracyM: 1,
    boxPub,
    keyId: 1,
  });
  const rSpoof = await handleIntakeRequest(
    { envelopes: [bytesToBase64(spoofed)], summary: [] },
    store,
    secrets,
    1,
    { nowEpochS: now + 3 },
  );
  assertEquals(rSpoof.envelopes.length, 0);
  assertEquals(report.accuracyM, 12);
});

Deno.test("rate limit enforces <= 5 SOS per hour and ACK respects 5s undo grace", async () => {
  const v = await loadGoldenVectors();
  const secrets = await serverSecretsFromVectors(v);
  const boxPub = secrets.get(1)!.boxPub;
  const store = new InMemoryIntakeStore();
  const now = 1_800_000_500;

  let firstReceiptPrefix = "";
  for (let i = 1; i <= 6; i++) {
    const sos = await buildSignedSos({
      seedByte: 5,
      msgIdByte: 0x30 + i,
      priority: Priority.CRITICAL,
      createdAt: now - 10,
      boxPub,
      keyId: 1,
    });
    const res = await handleIntakeRequest(
      { envelopes: [bytesToBase64(sos)], summary: [] },
      store,
      secrets,
      1,
      { nowEpochS: now },
    );
    assertEquals(res.envelopes.length, i <= 5 ? 1 : 0);
    if (i === 1) {
      firstReceiptPrefix = decodeEnvelope(base64ToBytes(res.envelopes[0]))!.prefixHex;
    }
  }

  // Flagged sender is blocked
  const firstReport = Array.from(store.reports.values())[0];
  store.flaggedSenders.add(firstReport.senderKeyHex);
  const blockedSos = await buildSignedSos({
    seedByte: 5,
    msgIdByte: 0x39,
    priority: Priority.CRITICAL,
    createdAt: now + 4000,
    boxPub,
    keyId: 1,
  });
  const blockedRes = await handleIntakeRequest(
    { envelopes: [bytesToBase64(blockedSos)], summary: [] },
    store,
    secrets,
    1,
    { nowEpochS: now + 4000 },
  );
  assertEquals(blockedRes.envelopes.length, 0);

  // ACK grace window (5s) prevents premature ACK during responder Undo window
  firstReport.status = "acked";
  firstReport.ackedAt = now + 4010;
  const prefixHex = bytesToHex(uuidToMsgId(firstReport.msgIdUuid).subarray(0, 8));

  const withinGrace = await handleIntakeRequest(
    { envelopes: [], summary: [prefixHex, firstReceiptPrefix] },
    store,
    secrets,
    1,
    { nowEpochS: now + 4013, ackGraceS: 5 },
  );
  assertEquals(withinGrace.envelopes.length, 0);

  const afterGrace = await handleIntakeRequest(
    { envelopes: [], summary: [prefixHex, firstReceiptPrefix] },
    store,
    secrets,
    1,
    { nowEpochS: now + 4016, ackGraceS: 5 },
  );
  assertEquals(afterGrace.envelopes.length, 1);
  const ackEnv = decodeEnvelope(base64ToBytes(afterGrace.envelopes[0]))!;
  assertEquals(ackEnv.kind, Kind.ACK);
  assert(await verifyEnvelopeSignature(ackEnv));

  // Subsequent poll carrying ACK prefix suppresses duplicate ACK
  const repeatPoll = await handleIntakeRequest(
    { envelopes: [], summary: [prefixHex, firstReceiptPrefix, ackEnv.prefixHex] },
    store,
    secrets,
    1,
    { nowEpochS: now + 4020, ackGraceS: 5 },
  );
  assertEquals(repeatPoll.envelopes.length, 0);
});
