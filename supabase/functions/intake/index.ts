import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { getSodium, hexToBytes, ServerKeySecret } from "./codec.ts";
import { handleIntakeRequest, IntakeRequestBody, SupabaseIntakeStore } from "./handler.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function loadServerConfig(): Promise<{
  secrets: Map<number, ServerKeySecret>;
  currentKeyId: number;
  store: SupabaseIntakeStore;
}> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const keyId = Number(Deno.env.get("TAPTAP_SERVER_KEY_ID") ?? "1");
  const signSecretHex = Deno.env.get("TAPTAP_SERVER_SIGN_SECRET_HEX") ?? "";
  const boxPubHex = Deno.env.get("TAPTAP_SERVER_BOX_PUBLIC_HEX") ?? "";
  const boxSecretHex = Deno.env.get("TAPTAP_SERVER_BOX_SECRET_HEX") ?? "";

  if (!supabaseUrl || !serviceKey || !signSecretHex || !boxPubHex || !boxSecretHex) {
    throw new Error("Missing required Supabase or Taptap server key environment variables");
  }

  const s = await getSodium();
  const signSecret = hexToBytes(signSecretHex);
  const signPub = s.crypto_sign_ed25519_sk_to_pk(signSecret);
  const boxPub = hexToBytes(boxPubHex);
  const boxSecret = hexToBytes(boxSecretHex);

  const secrets = new Map<number, ServerKeySecret>([
    [keyId, { keyId, signPub, signSecret, boxPub, boxSecret }],
  ]);

  const client = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { secrets, currentKeyId: keyId, store: new SupabaseIntakeStore(client) };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const body = (await req.json()) as IntakeRequestBody;
    const { secrets, currentKeyId, store } = await loadServerConfig();
    const res = await handleIntakeRequest(body, store, secrets, currentKeyId);
    return new Response(JSON.stringify(res), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Bad request";
    return new Response(JSON.stringify({ error: msg }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
