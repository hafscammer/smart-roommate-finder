const GRAPH_VERSION_RE = /^v\d+\.\d+$/;

export async function sendWhatsAppOtp(env, phoneE164, code) {
  const version = String(env.WHATSAPP_GRAPH_API_VERSION || "").trim();
  const phoneNumberId = String(env.WHATSAPP_PHONE_NUMBER_ID || "").trim();
  const accessToken = String(env.WHATSAPP_ACCESS_TOKEN || "").trim();
  const templateName = String(env.WHATSAPP_OTP_TEMPLATE_NAME || "").trim();
  const language = String(env.WHATSAPP_OTP_TEMPLATE_LANGUAGE || "en_US").trim();

  if (!GRAPH_VERSION_RE.test(version) || !phoneNumberId || !accessToken || !templateName) {
    return { ok: false, configured: false, error: "WhatsApp OTP delivery is not configured." };
  }
  if (!/^\+[1-9]\d{7,14}$/.test(String(phoneE164 || "")) || !/^\d{6}$/.test(String(code || ""))) {
    return { ok: false, configured: true, error: "Invalid WhatsApp OTP destination or code." };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: phoneE164.replace("+", ""),
          type: "template",
          template: {
            name: templateName,
            language: { code: language },
            components: [
              {
                type: "body",
                parameters: [{ type: "text", text: code }]
              },
              {
                type: "button",
                sub_type: "url",
                index: "0",
                parameters: [{ type: "text", text: code }]
              }
            ]
          }
        }),
        signal: controller.signal
      }
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Never return provider payloads: they can contain internal identifiers or diagnostics.
      console.error("WhatsApp OTP delivery rejected", {
        status: response.status,
        providerCode: payload?.error?.code || null,
        providerType: payload?.error?.type || null
      });
      return { ok: false, configured: true, error: "WhatsApp could not deliver the verification message." };
    }
    return {
      ok: true,
      configured: true,
      messageId: String(payload?.messages?.[0]?.id || "")
    };
  } catch (error) {
    console.error("WhatsApp OTP delivery failed", {
      error: error?.name === "AbortError" ? "timeout" : "network"
    });
    return { ok: false, configured: true, error: "WhatsApp delivery is temporarily unavailable." };
  } finally {
    clearTimeout(timeout);
  }
}
