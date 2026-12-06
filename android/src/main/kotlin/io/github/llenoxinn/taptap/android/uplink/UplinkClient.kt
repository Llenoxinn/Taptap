package io.github.llenoxinn.taptap.android.uplink

import android.util.Base64
import io.github.llenoxinn.taptap.android.util.toHexString
import io.github.llenoxinn.taptap.mesh.IdPrefix
import io.github.llenoxinn.taptap.mesh.UplinkBatch
import io.github.llenoxinn.taptap.mesh.UplinkResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder

data class HttpResponse(val code: Int, val body: String)

interface HttpTransport {
    suspend fun postJson(url: String, headers: Map<String, String>, body: String): HttpResponse
}

class UrlConnectionHttpTransport : HttpTransport {
    override suspend fun postJson(url: String, headers: Map<String, String>, body: String): HttpResponse =
        withContext(Dispatchers.IO) {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10_000
                readTimeout = 15_000
                doOutput = true
                headers.forEach { (k, v) -> setRequestProperty(k, v) }
            }
            try {
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
                val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                HttpResponse(code, text)
            } finally {
                conn.disconnect()
            }
        }
}

class UplinkClient(private val transport: HttpTransport = UrlConnectionHttpTransport()) {
    suspend fun upload(url: String, anonKey: String, batch: UplinkBatch): Result<UplinkResult> =
        runCatching {
            val payload = encodeBatchJson(batch)
            val headers = buildMap {
                put("Content-Type", "application/json")
                if (anonKey.isNotBlank()) {
                    put("apikey", anonKey.trim())
                    put("Authorization", "Bearer ${anonKey.trim()}")
                }
            }
            val resp = transport.postJson(url.trim(), headers, payload)
            check(resp.code in 200..299) { "HTTP ${resp.code}: ${resp.body.take(120)}" }
            decodeResultJson(resp.body)
        }

    companion object {
        fun prefixToHex(prefix: IdPrefix): String {
            val bytes = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(prefix.value).array()
            return bytes.toHexString()
        }

        fun encodeBatchJson(batch: UplinkBatch): String {
            val envArr = JSONArray()
            batch.envelopes.forEach { envArr.put(Base64.encodeToString(it, Base64.NO_WRAP)) }
            val sumArr = JSONArray()
            batch.summary.sortedBy { it.value }.forEach { sumArr.put(prefixToHex(it)) }
            return JSONObject()
                .put("envelopes", envArr)
                .put("summary", sumArr)
                .toString()
        }

        fun decodeResultJson(json: String): UplinkResult {
            val obj = JSONObject(json)
            val arr = obj.optJSONArray("envelopes") ?: JSONArray()
            val out = ArrayList<ByteArray>(arr.length())
            for (i in 0 until arr.length()) {
                val b64 = arr.optString(i, "")
                if (b64.isNotEmpty()) {
                    out += Base64.decode(b64, Base64.DEFAULT)
                }
            }
            return UplinkResult(out)
        }
    }
}
