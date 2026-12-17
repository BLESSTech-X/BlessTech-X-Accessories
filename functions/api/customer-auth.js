const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, no-cache, must-revalidate",
  "x-content-type-options": "nosniff"
};
const COOKIE = "__Host-py2_customer";
const SESSION_SECONDS = 90 * 24 * 60 * 60;

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...HEADERS, ...extra } });
}
function fail(message, status = 400) {
  return json({ ok: false, error: message }, status);
}
function clean(value, max = 254) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}
function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
function readCookie(request) {
  const prefix = COOKIE + "=";
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const item = part.trim();
    if (item.startsWith(prefix)) return item.slice(prefix.length);
  }
  return "";
}
function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  try { return new URL(origin).host === new URL(request.url).host; }
  catch { return false; }
}
function sessionCookie(token) {
  return COOKIE + "=" + token + "; Path=/; Max-Age=" + SESSION_SECONDS + "; HttpOnly; Secure; SameSite=Lax";
}
function clearCookie() {
  return COOKIE + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax";
}
function randomToken() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
async function sendLoginEmail(env, email, token, requestUrl) {
  if (!env.BREVO_API_KEY || !env.BREVO_FROM_EMAIL) throw new Error("Brevo is not configured.");
  const link = new URL("/account.html?login=" + encodeURIComponent(token), requestUrl).toString();
  const safeLink = link.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const html = "<div style=\"font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:26px;color:#172033;line-height:1.6\">" +
    "<h2 style=\"color:#142b52\">Sign in to PhoneYa2</h2>" +
    "<p>Use the secure button below to verify your email and open your PhoneYa2 customer account.</p>" +
    "<p style=\"margin:26px 0\"><a href=\"" + safeLink + "\" style=\"display:inline-block;padding:14px 22px;background:#1266d5;color:#fff;text-decoration:none;border-radius:10px;font-weight:700\">Sign in to PhoneYa2</a></p>" +
    "<p>This link works once and expires in 15 minutes. If you did not request it, you can ignore this email.</p>" +
    "<p>PhoneYa2 Accessories<br>Smart CHOICES. Better CONNECTED 💙</p></div>";
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: env.BREVO_FROM_NAME || "PhoneYa2 Accessories", email: env.BREVO_FROM_EMAIL },
      to: [{ email }],
      subject: "Your secure PhoneYa2 sign-in link",
      htmlContent: html,
      textContent: "Sign in to PhoneYa2 using this one-time link: " + link + "\nThis link expires in 15 minutes."
    })
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("PhoneYa2 customer login email failed:", response.status, detail.slice(0, 200));
    throw new Error("Brevo could not send the sign-in email.");
  }
}
async function currentCustomer(request, env) {
  const raw = readCookie(request);
  if (!raw || raw.length > 100) return null;
  const tokenHash = base64url(await digest(raw));
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    "SELECT a.id,a.email,a.display_name,a.phone,a.email_verified_at,s.last_seen_at FROM customer_sessions s " +
    "JOIN customer_accounts a ON a.id=s.customer_id " +
    "WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND a.status='active' LIMIT 1"
  ).bind(tokenHash, now).first();
  if (!row) return null;

  /* Keep device recognition active without writing last_seen_at on every page/API request. */
  const lastSeen = Date.parse(row.last_seen_at || "");
  if (!Number.isFinite(lastSeen) || Date.now() - lastSeen >= 15 * 60 * 1000) {
    await env.DB.prepare(
      "UPDATE customer_sessions SET last_seen_at=? WHERE token_hash=? AND revoked_at IS NULL"
    ).bind(now, tokenHash).run();
  }
  delete row.last_seen_at;
  return row;
}
// PBKDF2 password hashing uses 100000 iterations with SHA-256.
const PASSWORD_HASH_ITERATIONS = 100000;
async function passwordHash(password) {
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations:100000},key,256);
 return "pbkdf2$"+PASSWORD_HASH_ITERATIONS+"$"+base64url(salt)+"$"+base64url(new Uint8Array(bits));
}
async function passwordMatches(password,stored) {
 const parts=String(stored||"").split("$");
 const iterations=Number(parts[1]);
 if(parts.length!==4||parts[0]!=="pbkdf2"||iterations!==PASSWORD_HASH_ITERATIONS)return false;
 try {
  const text=parts[2].replace(/-/g,"+").replace(/_/g,"/");
  const salt=Uint8Array.from(atob(text+"=".repeat((4-text.length%4)%4)),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations},key,256);
  return base64url(new Uint8Array(bits))===parts[3];
 } catch { return false; }
}
function normalisePhone(value){return clean(value,30).replace(/[\s().-]/g,"");}
function validPhone(value){return /^\+?[0-9]{7,15}$/.test(value);}
async function createCustomerSession(customerId,env){
 const raw=randomToken(),hash=base64url(await digest(raw)),expires=new Date(Date.now()+SESSION_SECONDS*1000).toISOString();
 await env.DB.prepare("INSERT INTO customer_sessions(id,customer_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(crypto.randomUUID(),customerId,hash,expires).run();
 const customer=await env.DB.prepare("SELECT id,email,display_name,phone,email_verified_at FROM customer_accounts WHERE id=? LIMIT 1").bind(customerId).first();
 return json({ok:true,authenticated:true,customer},200,{"set-cookie":sessionCookie(raw)});
}
async function registerCustomer(request,env,body){
 const name=clean(body.name,100),phone=normalisePhone(body.phone),email=clean(body.email).toLowerCase(),password=String(body.password||""),confirm=String(body.confirm_password||"");
 if(name.length<2)return fail("Enter your full name.");if(!validPhone(phone))return fail("Enter a valid phone number, including the country code if needed.");
 if(!validEmail(email))return fail("Enter a valid email address.");if(password.length<8||password.length>128)return fail("Your password must be at least 8 characters.");
 if(password!==confirm)return fail("Your passwords do not match.");
 const [byEmail,byPhone]=await Promise.all([
  env.DB.prepare("SELECT id,status,display_name,phone FROM customer_accounts WHERE email=? COLLATE NOCASE LIMIT 1").bind(email).first(),
  env.DB.prepare("SELECT id,status FROM customer_accounts WHERE phone=? LIMIT 1").bind(phone).first()
 ]);
 if(byPhone&&byPhone.id!==byEmail?.id)return fail("That phone number is already linked to another account. Sign in or use a different number.",409);
 if(byEmail?.status==="disabled")return fail("This customer account is currently unavailable. Contact PhoneYa2 support.",403);
 const customerId=byEmail?.id||crypto.randomUUID(),now=new Date().toISOString();
 if(byEmail){
  const old=await env.DB.prepare("SELECT customer_id FROM customer_password_credentials WHERE customer_id=? LIMIT 1").bind(customerId).first();
  if(old)return fail("An account with this email already exists. Please sign in instead.",409);
  if(String(byEmail.display_name||"").trim().toLowerCase()!==name.toLowerCase()||normalisePhone(byEmail.phone||"")!==phone)return fail("This email already has an account. The name and phone number must match its existing profile to set a password.",409);
 }else{
  await env.DB.prepare("INSERT INTO customer_accounts(id,email,display_name,phone,email_verified_at) VALUES(?,?,?,?,?)").bind(customerId,email,name,phone,now).run();
 }
 const hash=await passwordHash(password);
 if(byEmail)await env.DB.prepare("UPDATE customer_accounts SET email_verified_at=COALESCE(email_verified_at,?),updated_at=? WHERE id=?").bind(now,now,customerId).run();
 await env.DB.prepare("INSERT INTO customer_password_credentials(customer_id,password_hash,updated_at) VALUES(?,?,?)").bind(customerId,hash,now).run();
 return createCustomerSession(customerId,env);
}
async function loginCustomer(request,env,body){
 const identifier=clean(body.identifier,254),password=String(body.password||"");if(!identifier||!password)return fail("Enter your email or phone number and password.");
 const emailKey=identifier.includes("@")?identifier.toLowerCase():normalisePhone(identifier);
 const ip=clean(request.headers.get("cf-connecting-ip")||"unknown",80);
 const [ipHash,emailHash]=await Promise.all([digest(ip),digest(emailKey)]);
 const ipKey=base64url(ipHash),emailKeyHash=base64url(emailHash),windowStart=Math.floor(Date.now()/1000)-900;
 const recent=await env.DB.prepare("SELECT COUNT(*) AS total FROM customer_auth_attempts WHERE attempted_at>? AND (ip_hash=? OR email_hash=?)").bind(windowStart,ipKey,emailKeyHash).first();
 if(Number(recent?.total||0)>=10)return fail("Too many sign-in attempts. Please wait 15 minutes and try again.",429);
 await env.DB.prepare("INSERT INTO customer_auth_attempts(ip_hash,email_hash,attempted_at) VALUES(?,?,?)").bind(ipKey,emailKeyHash,Math.floor(Date.now()/1000)).run();
 const customer=identifier.includes("@")
  ?await env.DB.prepare("SELECT id,email,status FROM customer_accounts WHERE email=? COLLATE NOCASE LIMIT 1").bind(identifier.toLowerCase()).first()
  :await env.DB.prepare("SELECT id,email,status FROM customer_accounts WHERE phone=? LIMIT 1").bind(normalisePhone(identifier)).first();
 if(!customer||customer.status!=="active")return fail("The email/phone number or password is incorrect.",401);

 const credential=await env.DB.prepare("SELECT password_hash FROM customer_password_credentials WHERE customer_id=? LIMIT 1").bind(customer.id).first();
 if(!credential||!await passwordMatches(password,credential.password_hash))return fail("The email/phone number or password is incorrect.",401);
 return createCustomerSession(customer.id,env);
}
export async function onRequest({ request, env }) {
  if (!env.DB) return fail("PhoneYa2 customer accounts are temporarily unavailable.", 503);
  try {
    if (request.method === "GET") {
      const customer = await currentCustomer(request, env);
      return json({ ok: true, authenticated: !!customer, customer: customer || null });
    }
    if (request.method !== "POST") return fail("Method not allowed.", 405);
    if (!sameOrigin(request)) return fail("Cross-origin request blocked.", 403);
    const rawBody = await request.text();
    if (rawBody.length > 4000) return fail("Invalid sign-in request.", 413);
    let body;
    try { body = JSON.parse(rawBody); } catch { return fail("Invalid sign-in request."); }
    const action = String(body.action || "");
    if (action === "register") return await registerCustomer(request, env, body);
    if (action === "login") return await loginCustomer(request, env, body);
    if (action === "update-profile") {
      const customer = await currentCustomer(request, env);
      if (!customer) return fail("Your customer session has expired. Please sign in again.", 401);
      const displayName = clean(body.display_name, 100);
      const phone = normalisePhone(body.phone);
      if (displayName.length < 2) return fail("Enter your name using at least 2 characters.");
      if (phone && !validPhone(phone)) return fail("Enter a valid phone number, or leave the field blank.");
      if (phone) {
        const duplicate = await env.DB.prepare("SELECT id FROM customer_accounts WHERE phone=? AND id<>? LIMIT 1").bind(phone, customer.id).first();
        if (duplicate) return fail("That phone number is already linked to another customer account.", 409);
      }
      const now = new Date().toISOString();
      await env.DB.prepare("UPDATE customer_accounts SET display_name=?,phone=?,updated_at=? WHERE id=? AND status='active'")
        .bind(displayName, phone, now, customer.id).run();
      const updated = await env.DB.prepare("SELECT id,email,display_name,phone,email_verified_at FROM customer_accounts WHERE id=? LIMIT 1")
        .bind(customer.id).first();
      return json({ ok: true, customer: updated });
    }
    if (action === "session-list" || action === "session-revoke" || action === "session-revoke-others") {
      const customer = await currentCustomer(request, env);
      if (!customer) return fail("Sign in to manage your active sessions.", 401);
      const raw = readCookie(request);
      const currentHash = raw ? base64url(await digest(raw)) : "";
      if (!currentHash) return fail("Your current session could not be verified.", 401);
      if (action === "session-revoke") {
        const id = clean(body.id, 80);
        if (!id) return fail("Choose a session to sign out.");
        const result = await env.DB.prepare(
          "UPDATE customer_sessions SET revoked_at=? WHERE id=? AND customer_id=? AND token_hash<>? AND revoked_at IS NULL"
        ).bind(new Date().toISOString(), id, customer.id, currentHash).run();
        if (!result.meta?.changes) return fail("That session could not be revoked. The current session cannot be revoked here.", 404);
      } else if (action === "session-revoke-others") {
        await env.DB.prepare(
          "UPDATE customer_sessions SET revoked_at=? WHERE customer_id=? AND token_hash<>? AND revoked_at IS NULL"
        ).bind(new Date().toISOString(), customer.id, currentHash).run();
      }
      const now = new Date().toISOString();
      const rows = await env.DB.prepare(
        "SELECT id,created_at,last_seen_at,expires_at,CASE WHEN token_hash=? THEN 1 ELSE 0 END AS is_current FROM customer_sessions WHERE customer_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY last_seen_at DESC LIMIT 20"
      ).bind(currentHash, customer.id, now).all();
      return json({ ok: true, sessions: rows.results || [] });
    }
    if (action === "preferences-get" || action === "preferences-update") {
      const customer = await currentCustomer(request, env);
      if (!customer) return fail("Sign in to manage your communication preferences.", 401);
      if (action === "preferences-update") {
        const promotional = body.promotional_email_opt_in === true || body.promotional_email_opt_in === 1 ? 1 : 0;
        const personalised = body.personalised_recommendations === false || body.personalised_recommendations === 0 ? 0 : 1;
        await env.DB.prepare(
          "INSERT INTO customer_preferences(customer_id,promotional_email_opt_in,personalised_recommendations,updated_at) VALUES(?,?,?,?) " +
          "ON CONFLICT(customer_id) DO UPDATE SET promotional_email_opt_in=excluded.promotional_email_opt_in,personalised_recommendations=excluded.personalised_recommendations,updated_at=excluded.updated_at"
        ).bind(customer.id, promotional, personalised, new Date().toISOString()).run();
      }
      const prefs = await env.DB.prepare(
        "SELECT promotional_email_opt_in,personalised_recommendations,updated_at FROM customer_preferences WHERE customer_id=? LIMIT 1"
      ).bind(customer.id).first();
      return json({ ok: true, preferences: prefs || { promotional_email_opt_in: 0, personalised_recommendations: 1 } });
    }
    if (action === "rewards-summary") {
      const customer = await currentCustomer(request, env);
      if (!customer) return fail("Sign in to view your PhoneYa2 rewards.", 401);
      // Award points for delivered orders before reading the ledger. The unique
      // order reference index makes this safe to run on every rewards refresh.
      // 1 point per K10 (1,000 ngwee); cancelled and undelivered orders are excluded.
      await env.DB.prepare(
        "INSERT OR IGNORE INTO customer_reward_ledger " +
        "(id,customer_id,entry_type,points,reference_type,reference_id,description,created_at) " +
        "SELECT lower(hex(randomblob(16))),?, 'earn', CAST(o.total_amount_minor / 1000 AS INTEGER), " +
        "'order',o.id,'Points earned from delivered order ' || o.order_number,COALESCE(o.updated_at,o.created_at) " +
        "FROM orders o WHERE lower(trim(o.customer_email))=lower(trim(?)) " +
        "AND lower(trim(o.status))='delivered' AND o.total_amount_minor>=1000 " +
        "AND NOT EXISTS (SELECT 1 FROM customer_reward_ledger l WHERE l.entry_type='earn' " +
        "AND l.reference_type='order' AND l.reference_id=o.id)"
      ).bind(customer.id, customer.email).run();
      const balance = await env.DB.prepare("SELECT COALESCE(SUM(points),0) AS points FROM customer_reward_ledger WHERE customer_id=?")
        .bind(customer.id).first();
      const rows = await env.DB.prepare(
        "SELECT id,entry_type,points,description,created_at FROM customer_reward_ledger WHERE customer_id=? ORDER BY created_at DESC LIMIT 30"
      ).bind(customer.id).all();
      const redemptionTrigger = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name='trg_customer_rewards_prevent_overdraft'").first();
      const redemptionIndex = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_customer_reward_order_redeem_once'").first();
      return json({ ok: true, active: true, points_balance: Number(balance?.points || 0), points_per_10_kwacha: 1, redemption_points: 100, redemption_value_minor: 1000, redemption_available: Boolean(redemptionTrigger && redemptionIndex), entries: rows.results || [] });
    }
    if (action === "notification-list" || action === "notification-read" || action === "notification-read-all" || action === "notification-dismiss" || action === "notification-clear-read") {
      const customer = await currentCustomer(request, env);
      if (!customer) return fail("Sign in to view your PhoneYa2 notifications.", 401);
      const now = new Date().toISOString();
      if (action === "notification-dismiss") {
        const id = clean(body.id, 80);
        if (!id) return fail("Choose a notification to dismiss.");
        await env.DB.prepare("DELETE FROM customer_notifications WHERE id=? AND customer_id=?").bind(id, customer.id).run();
      } else if (action === "notification-clear-read") {
        await env.DB.prepare("DELETE FROM customer_notifications WHERE customer_id=? AND is_read=1").bind(customer.id).run();
      } else if (action === "notification-read") {
        const id = clean(body.id, 80);
        if (!id) return fail("Choose a notification to mark as read.");
        await env.DB.prepare("UPDATE customer_notifications SET is_read=1,read_at=? WHERE id=? AND customer_id=?")
          .bind(now, id, customer.id).run();
      } else if (action === "notification-read-all") {
        await env.DB.prepare("UPDATE customer_notifications SET is_read=1,read_at=? WHERE customer_id=? AND is_read=0")
          .bind(now, customer.id).run();
      } else {
        const orders = await env.DB.prepare(
          "SELECT id,order_number,status FROM orders WHERE lower(customer_email)=lower(?) ORDER BY created_at DESC LIMIT 50"
        ).bind(customer.email).all();
        for (const order of orders.results || []) {
          const status = clean(order.status || "pending", 40).toLowerCase();
          const previous = await env.DB.prepare(
            "SELECT last_status FROM customer_order_status_checkpoints WHERE customer_id=? AND order_id=? LIMIT 1"
          ).bind(customer.id, String(order.id)).first();
          if (!previous) {
            await env.DB.prepare(
              "INSERT OR IGNORE INTO customer_order_status_checkpoints(customer_id,order_id,last_status,checked_at) VALUES(?,?,?,?)"
            ).bind(customer.id, String(order.id), status, now).run();
          } else if (previous.last_status !== status) {
            const orderNumber = clean(order.order_number || order.id, 100);
            const readable = status.replace(/[_-]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
            const dedupeKey = "order-status:" + String(order.id) + ":" + status;
            await env.DB.prepare(
              "INSERT OR IGNORE INTO customer_notifications(id,customer_id,notification_type,title,message,target_url,dedupe_key,created_at) VALUES(?,?,?,?,?,?,?,?)"
            ).bind(crypto.randomUUID(), customer.id, "order_status", "Order status updated", "Your order " + orderNumber + " is now " + readable + ".", "/account.html", dedupeKey, now).run();
            await env.DB.prepare(
              "UPDATE customer_order_status_checkpoints SET last_status=?,checked_at=? WHERE customer_id=? AND order_id=?"
            ).bind(status, now, customer.id, String(order.id)).run();
          }
        }
      }
      const rows = await env.DB.prepare(
        "SELECT id,notification_type,title,message,target_url,is_read,created_at,read_at FROM customer_notifications WHERE customer_id=? ORDER BY created_at DESC LIMIT 50"
      ).bind(customer.id).all();
      const unread = await env.DB.prepare("SELECT COUNT(*) AS total FROM customer_notifications WHERE customer_id=? AND is_read=0")
        .bind(customer.id).first();
      return json({ ok: true, notifications: rows.results || [], unread_count: Number(unread?.total || 0) });
    }
    if (action === "address-list" || action === "address-create" || action === "address-update" || action === "address-delete") {
      const customer = await currentCustomer(request, env);
      if (!customer) return fail("Sign in to manage your saved delivery addresses.", 401);
      const cleanField = (value, max) => clean(value, max);
      if (action === "address-create" || action === "address-update") {
        const id = action === "address-update" ? cleanField(body.id, 80) : crypto.randomUUID();
        const label = cleanField(body.label || "Home", 40) || "Home";
        const recipient = cleanField(body.recipient_name, 100);
        const phone = cleanField(body.phone, 30);
        const line = cleanField(body.address_line, 220);
        const area = cleanField(body.area, 100);
        const city = cleanField(body.city || "Lusaka", 100);
        const instructions = cleanField(body.delivery_instructions, 300);
        const makeDefault = body.is_default === true || body.is_default === 1;
        if (recipient.length < 2) return fail("Enter the recipient's name.");
        if (!/^\+?[0-9][0-9\s().-]{6,28}$/.test(phone)) return fail("Enter a valid delivery phone number.");
        if (line.length < 4) return fail("Enter the street, building or delivery address.");
        if (!city) return fail("Enter the delivery city or town.");
        if (action === "address-update") {
          const existing = await env.DB.prepare("SELECT id FROM customer_addresses WHERE id=? AND customer_id=? LIMIT 1").bind(id, customer.id).first();
          if (!existing) return fail("That saved address could not be found.", 404);
        }
        const now = new Date().toISOString();
        if (makeDefault) await env.DB.prepare("UPDATE customer_addresses SET is_default=0 WHERE customer_id=?").bind(customer.id).run();
        if (action === "address-create") {
          const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM customer_addresses WHERE customer_id=?").bind(customer.id).first();
          const isDefault = makeDefault || Number(count?.total || 0) === 0 ? 1 : 0;
          await env.DB.prepare(
            "INSERT INTO customer_addresses(id,customer_id,label,recipient_name,phone,address_line,area,city,delivery_instructions,is_default,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)"
          ).bind(id, customer.id, label, recipient, phone, line, area, city, instructions, isDefault, now, now).run();
        } else {
          const result = await env.DB.prepare(
            "UPDATE customer_addresses SET label=?,recipient_name=?,phone=?,address_line=?,area=?,city=?,delivery_instructions=?,is_default=?,updated_at=? WHERE id=? AND customer_id=?"
          ).bind(label, recipient, phone, line, area, city, instructions, makeDefault ? 1 : 0, now, id, customer.id).run();
          if (!result.meta?.changes) return fail("That saved address could not be found.", 404);
        }
      } else if (action === "address-delete") {
        const id = cleanField(body.id, 80);
        if (!id) return fail("Choose a saved address to remove.");
        await env.DB.prepare("DELETE FROM customer_addresses WHERE id=? AND customer_id=?").bind(id, customer.id).run();
      }
      await env.DB.prepare(
        "UPDATE customer_addresses SET is_default=1 WHERE customer_id=? AND id=(SELECT id FROM customer_addresses WHERE customer_id=? ORDER BY updated_at DESC,created_at DESC LIMIT 1) AND NOT EXISTS(SELECT 1 FROM customer_addresses WHERE customer_id=? AND is_default=1)"
      ).bind(customer.id, customer.id, customer.id).run();
      const rows = await env.DB.prepare(
        "SELECT id,label,recipient_name,phone,address_line,area,city,delivery_instructions,is_default,created_at,updated_at FROM customer_addresses WHERE customer_id=? ORDER BY is_default DESC,updated_at DESC LIMIT 30"
      ).bind(customer.id).all();
      return json({ ok: true, addresses: rows.results || [] });
    }
    if (action === "recently-viewed-sync" || action === "recently-viewed-add" || action === "recently-viewed-list" || action === "recently-viewed-remove" || action === "recently-viewed-clear") {
      const customer = await currentCustomer(request, env);
      if (!customer) return fail("Sign in to sync recently viewed products across devices.", 401);
      const validSlug = value => {
        const slug = clean(value, 180).toLowerCase();
        return /^[a-z0-9][a-z0-9-]{0,179}$/.test(slug) ? slug : "";
      };
      const now = new Date().toISOString();
      if (action === "recently-viewed-remove") {
        const slug = validSlug(body.slug);
        if (!slug) return fail("Choose a valid product to remove from recently viewed.");
        await env.DB.prepare("DELETE FROM customer_recently_viewed WHERE customer_id=? AND product_slug=?").bind(customer.id, slug).run();
      } else if (action === "recently-viewed-clear") {
        await env.DB.prepare("DELETE FROM customer_recently_viewed WHERE customer_id=?").bind(customer.id).run();
      } else if (action === "recently-viewed-add") {
        const slug = validSlug(body.slug);
        if (!slug) return fail("Invalid product in recently viewed history.");
        await env.DB.prepare(
          "INSERT INTO customer_recently_viewed(customer_id,product_slug,last_viewed_at,view_count) VALUES(?,?,?,1) " +
          "ON CONFLICT(customer_id,product_slug) DO UPDATE SET last_viewed_at=excluded.last_viewed_at,view_count=MIN(customer_recently_viewed.view_count+1,1000000)"
        ).bind(customer.id, slug, now).run();
      } else if (action === "recently-viewed-sync") {
        const slugs = [...new Set((Array.isArray(body.slugs) ? body.slugs.slice(0, 40) : []).map(validSlug).filter(Boolean))];
        const oldestFirst = slugs.reverse();
        for (let index = 0; index < oldestFirst.length; index++) {
          const viewedAt = new Date(Date.now() + index).toISOString();
          await env.DB.prepare(
            "INSERT OR IGNORE INTO customer_recently_viewed(customer_id,product_slug,last_viewed_at,view_count) VALUES(?,?,?,1)"
          ).bind(customer.id, oldestFirst[index], viewedAt).run();
        }
      }
      const rows = await env.DB.prepare(
        "SELECT product_slug,last_viewed_at,view_count FROM customer_recently_viewed WHERE customer_id=? ORDER BY last_viewed_at DESC LIMIT 40"
      ).bind(customer.id).all();
      return json({ ok: true, items: rows.results || [] });
    }
    if (action === "wishlist-sync" || action === "wishlist-add" || action === "wishlist-remove" || action === "wishlist-list" || action === "wishlist-clear") {
      const customer = await currentCustomer(request, env);
      if (!customer) return fail("Sign in to sync your wishlist across devices.", 401);
      const validSlug = value => {
        const slug = clean(value, 180).toLowerCase();
        return /^[a-z0-9][a-z0-9-]{0,179}$/.test(slug) ? slug : "";
      };
      if (action === "wishlist-clear") {
        await env.DB.prepare("DELETE FROM customer_wishlist WHERE customer_id=?").bind(customer.id).run();
      } else if (action === "wishlist-sync") {
        const slugs = Array.isArray(body.slugs) ? body.slugs.slice(0, 200).map(validSlug).filter(Boolean) : [];
        for (const slug of [...new Set(slugs)]) {
          await env.DB.prepare("INSERT OR IGNORE INTO customer_wishlist(customer_id,product_slug) VALUES(?,?)").bind(customer.id, slug).run();
        }
      } else if (action === "wishlist-add") {
        const slug = validSlug(body.slug);
        if (!slug) return fail("Invalid product in wishlist.");
        await env.DB.prepare("INSERT OR IGNORE INTO customer_wishlist(customer_id,product_slug) VALUES(?,?)").bind(customer.id, slug).run();
      } else if (action === "wishlist-remove") {
        const slug = validSlug(body.slug);
        if (!slug) return fail("Invalid product in wishlist.");
        await env.DB.prepare("DELETE FROM customer_wishlist WHERE customer_id=? AND product_slug=?").bind(customer.id, slug).run();
      }
      const rows = await env.DB.prepare("SELECT product_slug FROM customer_wishlist WHERE customer_id=? ORDER BY created_at DESC LIMIT 200").bind(customer.id).all();
      return json({ ok: true, slugs: (rows.results || []).map(row => row.product_slug) });
    }
    if (action === "logout") {
      const raw = readCookie(request);
      if (raw) {
        const tokenHash = base64url(await digest(raw));
        await env.DB.prepare("UPDATE customer_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL")
          .bind(new Date().toISOString(), tokenHash).run();
      }
      return json({ ok: true, authenticated: false }, 200, { "set-cookie": clearCookie() });
    }
    return fail("Unknown customer authentication action.", 400);
  } catch (error) {
    const detail = String(error?.message || error || "Unknown server error").replace(/[\\r\\n\\t]+/g, " ").slice(0, 500);
    console.error("PhoneYa2 customer authentication failed:", error?.stack || error);

    /* A failed automatic session check should never expose Cloudflare/D1 internals.
       Treat it as signed out so the customer can use the normal password form. */
    if (request.method === "GET") {
      return json({
        ok: true,
        authenticated: false,
        customer: null,
        manual_login_required: true,
        message: "We couldn't restore your account automatically. Please sign in manually using your email address or phone number and password."
      });
    }

    const quotaIssue = /D1_ERROR|daily.*read|read.*limit|exceeded.*limit|free.*plan/i.test(detail);
    return fail(
      quotaIssue
        ? "PhoneYa2 couldn't complete that request automatically. Please sign in manually using your email address or phone number and password. If the problem continues, please try again later."
        : "We couldn't complete that request right now. Please try again shortly.",
      503
    );
  }
}
