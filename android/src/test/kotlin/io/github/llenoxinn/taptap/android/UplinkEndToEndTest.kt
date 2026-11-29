package io.github.llenoxinn.taptap.android

import android.content.Context
import android.util.Base64
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import io.github.llenoxinn.taptap.android.crypto.PinnedServerKeys
import io.github.llenoxinn.taptap.android.db.TaptapDatabase
import io.github.llenoxinn.taptap.android.mesh.MeshRuntime
import io.github.llenoxinn.taptap.android.nearby.NearbyCallbacks
import io.github.llenoxinn.taptap.android.nearby.NearbyClient
import io.github.llenoxinn.taptap.android.nearby.NearbySessionDriver
import io.github.llenoxinn.taptap.android.uplink.HttpResponse
import io.github.llenoxinn.taptap.android.uplink.HttpTransport
import io.github.llenoxinn.taptap.android.uplink.UplinkClient
import io.github.llenoxinn.taptap.android.uplink.UplinkConfig
import io.github.llenoxinn.taptap.android.uplink.UplinkCoordinator
import io.github.llenoxinn.taptap.android.util.hexToBytes
import io.github.llenoxinn.taptap.crypto.SodiumJvmCrypto
import io.github.llenoxinn.taptap.mesh.AckStatus
import io.github.llenoxinn.taptap.mesh.Clock
import io.github.llenoxinn.taptap.mesh.Envelope
import io.github.llenoxinn.taptap.mesh.EnvelopeCodec
import io.github.llenoxinn.taptap.mesh.Kind
import io.github.llenoxinn.taptap.mesh.MsgId
import io.github.llenoxinn.taptap.mesh.Priority
import io.github.llenoxinn.taptap.mesh.ServerCodec
import io.github.llenoxinn.taptap.mesh.ServerSecret
import io.github.llenoxinn.taptap.mesh.SosRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import kotlin.random.Random

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class UplinkEndToEndTest {
    private lateinit var dbA: TaptapDatabase
    private lateinit var dbB: TaptapDatabase
    private val crypto = SodiumJvmCrypto()

    @Before
    fun setUp() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        dbA = Room.inMemoryDatabaseBuilder(ctx, TaptapDatabase::class.java).allowMainThreadQueries().build()
        dbB = Room.inMemoryDatabaseBuilder(ctx, TaptapDatabase::class.java).allowMainThreadQueries().build()
    }

    @After
    fun tearDown() {
        dbA.close()
        dbB.close()
    }

    @Test
    fun offlineSosRelaysToOnlinePhoneUploadsToServerAndReturnsAckToOrigin() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        val clock = object : Clock {
            override fun now(): Long = 1_800_000_000L + testScheduler.currentTime / 1000L
        }
        val server = ServerCodec(
            crypto = crypto,
            secrets = mapOf(
                1 to ServerSecret(
                    sign = crypto.signKeypair("202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f".hexToBytes()),
                    box = crypto.boxKeypair("404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f".hexToBytes()),
                ),
            ),
            currentKeyId = 1,
            random = Random(77),
        )
        val fakeBackend = FakeIntakeHttpServer(server, clock)

        val runtimeA = MeshRuntime(
            db = dbA,
            crypto = crypto,
            identityKeys = crypto.signKeypair(ByteArray(32) { 11 }),
            keyring = PinnedServerKeys.keyring(),
            clock = clock,
            random = Random(11),
            meshDispatcher = dispatcher,
        )
        val runtimeB = MeshRuntime(
            db = dbB,
            crypto = crypto,
            identityKeys = crypto.signKeypair(ByteArray(32) { 22 }),
            keyring = PinnedServerKeys.keyring(),
            clock = clock,
            random = Random(22),
            meshDispatcher = dispatcher,
        )

        val wire = FakeWire()
        val clientA = wire.endpoint("ep-A")
        val clientB = wire.endpoint("ep-B")
        val scopeA = CoroutineScope(dispatcher + SupervisorJob())
        val scopeB = CoroutineScope(dispatcher + SupervisorJob())
        val uplinkScope = CoroutineScope(dispatcher + SupervisorJob())

        val driverA = NearbySessionDriver(runtimeA, clientA, scopeA)
        val driverB = NearbySessionDriver(runtimeB, clientB, scopeB)
        val uplinkB = UplinkCoordinator(
            runtime = runtimeB,
            client = UplinkClient(fakeBackend),
            configProvider = { UplinkConfig("https://example.supabase.co/functions/v1/intake", "anon-key") },
            hasValidatedInternet = { false },
            scope = uplinkScope,
        )

        try {
            // 1. Offline Phone A sends SOS
            val outboxInitial = runtimeA.sendSos(
                SosRequest(Priority.CRITICAL, 103157000, 1238854000, 15, 2, 4, 1, 1, "Flooding"),
            )
            assertFalse(outboxInitial.isDelivered)
            assertFalse(outboxInitial.isAcknowledged)

            // 2. Phone A relays to Phone B over Nearby (airplane mode)
            driverA.start()
            driverB.start()
            runCurrent()
            clientA.callbacks!!.onEndpointFound("ep-B", clientB.advertisedName!!)
            clientB.callbacks!!.onEndpointFound("ep-A", clientA.advertisedName!!)
            advanceTimeBy(2_000)
            runCurrent()

            assertEquals(1, dbA.outboxDao().get(outboxInitial.msgIdHex)!!.passedCount)
            assertEquals(1, runtimeB.runSerialized { it.store.all().size })

            // 3. Phone B enters signal and uploads over /intake -> receives RECEIPT
            val receiptCount = uplinkB.syncOnce()
            assertEquals(1, receiptCount)
            assertEquals(1, fakeBackend.reports.size)
            assertNull(runtimeB.runSerialized { it.store.get(MsgId(outboxInitial.msgIdHex.hexToBytes())) })
            assertTrue(runtimeB.runSerialized { it.store.isTombstoned(MsgId(outboxInitial.msgIdHex.hexToBytes())) })

            // 4. Cooldown passes, Phone B syncs RECEIPT back to Phone A
            advanceTimeBy(125_000)
            runCurrent()
            clientA.callbacks!!.onEndpointFound("ep-B", clientB.advertisedName!!)
            clientB.callbacks!!.onEndpointFound("ep-A", clientA.advertisedName!!)
            advanceTimeBy(2_000)
            runCurrent()

            val afterReceipt = dbA.outboxDao().get(outboxInitial.msgIdHex)!!
            assertTrue(afterReceipt.isDelivered)
            assertFalse(afterReceipt.isAcknowledged)

            // 5. Responder clicks Acknowledge on dashboard; Phone B polls /intake and fetches ACK
            fakeBackend.acknowledge(outboxInitial.msgIdHex)
            val ackCount = uplinkB.syncOnce()
            assertEquals(1, ackCount)

            // 6. Cooldown passes, Phone B relays ACK back to Phone A -> "Help is coming."
            advanceTimeBy(125_000)
            runCurrent()
            clientA.callbacks!!.onEndpointFound("ep-B", clientB.advertisedName!!)
            clientB.callbacks!!.onEndpointFound("ep-A", clientA.advertisedName!!)
            advanceTimeBy(2_000)
            runCurrent()

            val afterAck = dbA.outboxDao().get(outboxInitial.msgIdHex)!!
            assertNotNull(afterAck.ackAt)
            assertTrue(afterAck.isAcknowledged)
        } finally {
            uplinkB.stop()
            driverA.stop()
            driverB.stop()
            runCurrent()
            uplinkScope.cancel()
            scopeA.cancel()
            scopeB.cancel()
        }
    }

    private class FakeIntakeHttpServer(
        private val codec: ServerCodec,
        private val clock: Clock,
    ) : HttpTransport {
        val reports = LinkedHashMap<String, Envelope>()
        private val receipts = LinkedHashMap<String, Envelope>()
        private val acks = LinkedHashMap<String, Envelope>()

        fun acknowledge(msgIdHex: String) {
            val ref = reports.getValue(msgIdHex)
            acks[msgIdHex] = codec.ack(ref, AckStatus.ACKNOWLEDGED, clock.now())
        }

        override suspend fun postJson(url: String, headers: Map<String, String>, body: String): HttpResponse {
            val req = JSONObject(body)
            val envArr = req.getJSONArray("envelopes")
            val sumArr = req.getJSONArray("summary")
            val summary = HashSet<String>()
            for (i in 0 until sumArr.length()) summary += sumArr.getString(i)

            val out = JSONArray()
            for (i in 0 until envArr.length()) {
                val raw = Base64.decode(envArr.getString(i), Base64.DEFAULT)
                val env = EnvelopeCodec.decode(raw) ?: continue
                if (!codec.verify(env)) continue
                if (env.kind == Kind.SOS && codec.openSos(env) != null) {
                    val key = env.msgId.toString()
                    reports.putIfAbsent(key, env)
                    val receipt = receipts.getOrPut(key) { codec.receipt(env, clock.now()) }
                    val prefix = UplinkClient.prefixToHex(receipt.msgId.prefix)
                    if (prefix !in summary) out.put(Base64.encodeToString(receipt.bytes, Base64.NO_WRAP))
                }
            }
            for ((msgIdHex, ack) in acks) {
                val refPrefix = UplinkClient.prefixToHex(reports.getValue(msgIdHex).msgId.prefix)
                val ackPrefix = UplinkClient.prefixToHex(ack.msgId.prefix)
                if (refPrefix in summary && ackPrefix !in summary) {
                    out.put(Base64.encodeToString(ack.bytes, Base64.NO_WRAP))
                }
            }
            return HttpResponse(200, JSONObject().put("envelopes", out).toString())
        }
    }

    private class FakeWire {
        private val endpoints = HashMap<String, FakeClient>()
        private var nextPayloadId = 1L

        fun endpoint(id: String): FakeClient = FakeClient(id, this).also { endpoints[id] = it }

        fun request(fromId: String, localName: String, targetId: String) {
            endpoints[targetId]?.callbacks?.onConnectionInitiated(fromId, localName)
        }

        fun accept(fromId: String, peerId: String) {
            val from = endpoints[fromId] ?: return
            val peer = endpoints[peerId] ?: return
            peer.acceptedPeers += fromId
            if (fromId in peer.acceptedPeers && peerId in from.acceptedPeers) {
                from.callbacks?.onConnectionResult(peerId, true)
                peer.callbacks?.onConnectionResult(fromId, true)
            } else {
                peer.callbacks?.onConnectionInitiated(fromId, from.advertisedName ?: "")
            }
        }

        fun send(fromId: String, targetId: String, bytes: ByteArray): Long {
            val id = nextPayloadId++
            endpoints[targetId]?.callbacks?.onBytesReceived(fromId, bytes)
            endpoints[fromId]?.callbacks?.onPayloadSent(targetId, id, true)
            return id
        }

        fun disconnect(fromId: String, targetId: String) {
            endpoints[targetId]?.callbacks?.onDisconnected(fromId)
        }
    }

    private class FakeClient(private val selfId: String, private val wire: FakeWire) : NearbyClient {
        var advertisedName: String? = null
        var callbacks: NearbyCallbacks? = null
        val acceptedPeers = HashSet<String>()

        override fun startAdvertising(endpointName: String, serviceId: String, callbacks: NearbyCallbacks) {
            advertisedName = endpointName
            this.callbacks = callbacks
        }

        override fun stopAdvertising() {}
        override fun startDiscovery(serviceId: String, callbacks: NearbyCallbacks) {
            this.callbacks = callbacks
        }

        override fun stopDiscovery() {}
        override fun requestConnection(localName: String, endpointId: String, callbacks: NearbyCallbacks) {
            this.callbacks = callbacks
            acceptedPeers += endpointId
            wire.request(selfId, localName, endpointId)
        }

        override fun acceptConnection(endpointId: String, callbacks: NearbyCallbacks) {
            this.callbacks = callbacks
            acceptedPeers += endpointId
            wire.accept(selfId, endpointId)
        }

        override fun rejectConnection(endpointId: String) {}
        override fun sendBytes(endpointId: String, bytes: ByteArray): Long = wire.send(selfId, endpointId, bytes)
        override fun disconnect(endpointId: String) {
            acceptedPeers -= endpointId
            wire.disconnect(selfId, endpointId)
        }

        override fun stopAll() {
            acceptedPeers.clear()
        }
    }
}
