const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}
function getSecret(env, ...keys) {
  for (const key of keys) if (env[key]) return env[key];
  return "";
}
async function fetchStaticAsset(context, path) {
  const url = new URL(path, context.request.url);
  if (context.env.ASSETS && typeof context.env.ASSETS.fetch === "function") {
    const response = await context.env.ASSETS.fetch(new Request(url.toString(), { headers: { accept: "*/*" } }));
    if (response.status !== 404) return response;
  }
  return fetch(url);
}
function readProductImage(markdown) {
  const front = markdown.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (!front) return "";
  const match = front[1].match(/^image:\s*(.*?)\s*$/m);
  if (!match) return "";
  const value = match[1].trim().replace(/^["']|["']$/g, "");
  return value.startsWith("/") && !value.startsWith("//") ? value : "";
}
async function addProductImages(context, orders) {
  const slugs = [...new Set(orders.flatMap(order => (order.order_items || []).map(item => item.product_slug).filter(Boolean)))];
  const images = new Map();
  await Promise.all(slugs.map(async slug => {
    if (typeof slug !== "string" || !slug || slug.length > 150 || /[\s/\\?#]/u.test(slug)) return;
    try {
      const response = await fetchStaticAsset(context, "/content/products/" + encodeURIComponent(slug) + ".md");
      if (response.ok) images.set(slug, readProductImage(await response.text()));
    } catch {}
  }));
  return orders.map(order => ({ ...order, order_items: (order.order_items || []).map(item => ({ ...item, product_image: images.get(item.product_slug) || "" })) }));
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromBase64url(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
async function signRecoveryPayload(payload, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))));
}
async function verifyRecoveryToken(token, secrets) {
  const parts = String(token || "").split(".");
  const keys = (Array.isArray(secrets) ? secrets : [secrets]).filter(Boolean);
  if (parts.length !== 2 || !keys.length) return null;
  let valid = false;
  for (const secret of keys) {
    try { if (await signRecoveryPayload(parts[0], secret) === parts[1]) { valid = true; break; } } catch {}
  }
  if (!valid) return null;
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(fromBase64url(parts[0]))); } catch { return null; }
  if (!payload.email || !Number.isFinite(payload.exp) || payload.exp < Date.now()) return null;
  return payload;
}
async function verifyDeviceToken(token, secrets) {
  const parts = String(token || "").split(".");
  const keys = (Array.isArray(secrets) ? secrets : [secrets]).filter(Boolean);
  if (parts.length !== 2 || !keys.length) return null;
  let valid = false;
  for (const secret of keys) {
    try { if (await signRecoveryPayload(parts[0], secret) === parts[1]) { valid = true; break; } } catch {}
  }
  if (!valid) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromBase64url(parts[0])));
    if (payload.purpose !== "phoneya2_device_orders" || !payload.email ||
        !Number.isFinite(payload.exp) || payload.exp < Date.now() || !Array.isArray(payload.order_numbers)) return null;
    return {
      email: String(payload.email).trim().toLowerCase(),
      order_numbers: [...new Set(payload.order_numbers.map(String).filter(x => /^[A-Za-z0-9_-]{3,100}$/.test(x)))].slice(-100)
    };
  } catch { return null; }
}
function getSigningSecrets(env) {
  return [...new Set([env.PHONEYA2_ADMIN_PASSWORD].map(value => String(value || "")).filter(value => value.length >= 8))];
}
function getCookie(request, name) {
  const prefix = name + "=";
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const item = part.trim();
    if (item.startsWith(prefix)) return item.slice(prefix.length);
  }
  return "";
}
async function createRememberToken(email, secret) {
  const payload = base64url(new TextEncoder().encode(JSON.stringify({
    purpose: "phoneya2_customer_remember",
    email: String(email || "").trim().toLowerCase(),
    exp: Date.now() + 180 * 24 * 60 * 60 * 1000
  })));
  return payload + "." + await signRecoveryPayload(payload, secret);
}
async function verifyRememberToken(token, secret) {
  const payload = await verifyRecoveryToken(token, secret);
  if (!payload || payload.purpose !== "phoneya2_customer_remember") return null;
  const email = String(payload.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { ...payload, email };
}

function minorToMoney(value) { return Number(value || 0) / 100; }
async function fetchD1Orders(env, options = {}) {
  if (!env.DB) return [];
  let rows;
  if (options.orderNumbers?.length) {
    const valid = [...new Set(options.orderNumbers)].filter(value => /^[A-Za-z0-9_-]{3,100}$/.test(value)).slice(-100);
    if (!valid.length) return [];
    const marks = valid.map(() => "?").join(",");
    rows = await env.DB.prepare("SELECT * FROM orders WHERE lower(customer_email)=lower(?) AND order_number IN (" + marks + ") ORDER BY created_at DESC LIMIT 100")
      .bind(options.email || "", ...valid).all();
  } else {
    rows = await env.DB.prepare("SELECT * FROM orders WHERE lower(customer_email)=lower(?) ORDER BY created_at DESC LIMIT 100")
      .bind(options.email || "").all();
  }
  const orders = rows.results || [];
  if (!orders.length) return [];
  const ids = orders.map(row => row.id);
  const marks = ids.map(() => "?").join(",");
  const items = await env.DB.prepare("SELECT * FROM order_items WHERE order_id IN (" + marks + ") ORDER BY rowid ASC").bind(...ids).all();
  const grouped = new Map();
  for (const item of items.results || []) {
    if (!grouped.has(item.order_id)) grouped.set(item.order_id, []);
    grouped.get(item.order_id).push({
      id: item.id, order_id: item.order_id, product_slug: item.product_slug,
      product_name: item.product_name, quantity: item.quantity,
      unit_price: minorToMoney(item.unit_price_minor), line_total: minorToMoney(item.line_total_minor)
    });
  }
  return orders.map(row => ({
    id: row.id, order_number: row.order_number, customer_name: row.customer_name,
    customer_email: row.customer_email, customer_phone: row.customer_phone,
    delivery_address: row.delivery_address, customer_note: row.customer_note || "",
    status: row.status, total_amount: minorToMoney(row.total_amount_minor),
    currency: row.currency || "ZMW", created_at: row.created_at,
    updated_at: row.updated_at, order_items: grouped.get(row.id) || []
  }));
}
function mergeOrdersByNumber(...lists) {
  const map = new Map();
  for (const list of lists) for (const order of list || []) {
    if (order?.order_number) map.set(String(order.order_number), order);
  }
  return [...map.values()].sort((a,b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
}

async function fetchOrdersForDevice(env, context, email, orderNumbers) {
  const valid = [...new Set(orderNumbers)].filter(value => /^[A-Za-z0-9_-]{3,100}$/.test(value)).slice(-100);
  const orders = valid.length ? await fetchD1Orders(env, { email, orderNumbers: valid }) : [];
  return {
    customer: { email, name: orders[0]?.customer_name || "" },
    orders: await addProductImages(context, orders),
    deviceRecognized: true
  };
}

async function fetchOrdersForEmail(env, context, email) {
  if (!env.DB) throw new Error("PhoneYa2 D1 database binding DB is not configured.");
  const orders = await fetchD1Orders(env, { email });
  return {
    customer: { email, name: orders[0]?.customer_name || "" },
    orders: await addProductImages(context, orders),
    recovery: true
  };
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const signingSecrets = getSigningSecrets(env);
  const recoverySecret = signingSecrets[0] || "";
  if (request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Enter the email address used for your PhoneYa2 orders." }, 400); }
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: "Enter a valid order email address." }, 400);
    const apiKey = env.BREVO_API_KEY;
    const from = env.BREVO_FROM_EMAIL;
    if (!recoverySecret || !apiKey || !from) return json({ error: "Email order recovery is temporarily unavailable. Check Brevo configuration and try again shortly." }, 503);
    try {
      const payload = base64url(new TextEncoder().encode(JSON.stringify({ email, exp: Date.now() + 15 * 60 * 1000 })));
      const signature = await signRecoveryPayload(payload, recoverySecret);
      const link = new URL("/account.html?restore=" + encodeURIComponent(payload + "." + signature), request.url).toString();
      const html = "<div style=\"font-family:Arial,sans-serif;color:#172033;max-width:560px;margin:auto;padding:24px\"><h2 style=\"color:#128c4b\">Restore your PhoneYa2 orders</h2><p>Someone requested access to the order history associated with this email address.</p><p>Tap below to securely restore your orders. This link expires in 15 minutes and does not require a password.</p><p style=\"margin:26px 0\"><a href=\"" + link.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + "\" style=\"display:inline-block;padding:13px 20px;background:#159447;color:white;text-decoration:none;border-radius:9px;font-weight:bold\">Restore my orders</a></p><p>If you did not request this, ignore this email.</p><p>PhoneYa2 Team</p></div>";
      const sent = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": apiKey, "content-type": "application/json" }, body: JSON.stringify({ sender: { name: env.BREVO_FROM_NAME || "PhoneYa2 Accessories", email: from }, to: [{ email }], subject: "Restore your PhoneYa2 order history", htmlContent: html }) });
      if (!sent.ok) {
        console.error("PhoneYa2 recovery email failed:", sent.status, (await sent.text()).slice(0, 240));
        return json({ error: "We could not send the recovery email right now. Please try again shortly." }, 502);
      }
      return json({ ok: true, message: "If orders exist for that email, a secure recovery link has been sent. Check your inbox and Spam/Junk folder." });
    } catch (error) {
      console.error("PhoneYa2 email recovery request failed:", String(error).slice(0, 200));
      return json({ error: "Email order recovery is temporarily unavailable. Please try again." }, 503);
    }
  }
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
  const recoveryToken = url.searchParams.get("restore") || "";
  if (recoveryToken) {
    const payload = await verifyRecoveryToken(recoveryToken, signingSecrets);
    if (!payload) return json({ error: "This recovery link is invalid or has expired. Request a new email link." }, 401);
    try {
      const email = String(payload.email).trim().toLowerCase();
      const result = await fetchOrdersForEmail(env, context, email);
      if (!result) return json({ error: "We could not retrieve your order history right now. Please try again." }, 503);
      // Only a successful, signed email recovery can establish a remembered device.
      const rememberToken = await createRememberToken(email, recoverySecret);
      return json(result, 200, {
        "set-cookie": "py2_customer_remember=" + rememberToken + "; Max-Age=15552000; Path=/api/customer; HttpOnly; Secure; SameSite=Lax"
      });
    } catch (error) {
      console.error("PhoneYa2 verified order recovery failed:", String(error).slice(0, 200));
      return json({ error: "Order recovery is temporarily unavailable. Please try again." }, 503);
    }
  }
  // A verified customer-account session takes precedence over legacy device recognition.
  const customerSessionToken = getCookie(request, "__Host-py2_customer");
  if (customerSessionToken && customerSessionToken.length <= 100 && env.DB) {
    try {
      const sessionHash = base64url(new Uint8Array(await crypto.subtle.digest(
        "SHA-256", new TextEncoder().encode(customerSessionToken)
      )));
      const now = new Date().toISOString();
      const account = await env.DB.prepare(
        "SELECT a.id,a.email,a.display_name FROM customer_sessions s " +
        "JOIN customer_accounts a ON a.id=s.customer_id " +
        "WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND a.status='active' LIMIT 1"
      ).bind(sessionHash, now).first();
      if (account) {
        await env.DB.prepare("UPDATE customer_sessions SET last_seen_at=? WHERE token_hash=?")
          .bind(now, sessionHash).run();
        const result = await fetchOrdersForEmail(env, context, String(account.email).trim().toLowerCase());
        return json({
          ...result,
          signedIn: true,
          customer: {
            email: String(account.email).trim().toLowerCase(),
            name: account.display_name || result.customer?.name || ""
          }
        });
      }
    } catch (error) {
      console.error("PhoneYa2 signed-in customer order lookup failed:", String(error).slice(0, 200));
      return json({ error: "Your signed-in order history is temporarily unavailable." }, 503);
    }
  }
  // First preference: a customer who verified their inbox can load all orders for that email.
  const remembered = await verifyRememberToken(getCookie(request, "py2_customer_remember"), signingSecrets);
  if (remembered) {
    try {
      const result = await fetchOrdersForEmail(env, context, remembered.email);
      if (!result) return json({ error: "We could not load your remembered order history. Please try again." }, 503);
      return json({ ...result, remembered: true });
    } catch (error) {
      console.error("PhoneYa2 remembered customer lookup failed:", String(error).slice(0, 200));
      return json({ error: "Your remembered account is temporarily unavailable." }, 503);
    }
  }
  // Without email verification, return only orders this browser actually placed.
  const device = await verifyDeviceToken(getCookie(request, "py2_device_orders"), signingSecrets);
  if (device) {
    try {
      const result = await fetchOrdersForDevice(env, context, device.email, device.order_numbers);
      if (!result) return json({ error: "We could not refresh orders saved on this device." }, 503);
      return json(result);
    } catch (error) {
      console.error("PhoneYa2 device order lookup failed:", String(error).slice(0, 200));
      return json({ error: "Your saved orders are temporarily unavailable." }, 503);
    }
  }
  if (!env.DB) return json({ error: "Customer order history is temporarily unavailable." }, 503);
  return json({ error: "No remembered customer session." }, 401);
}
