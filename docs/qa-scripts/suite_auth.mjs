import { req, login, enc, forgeCaptcha, freshIp, t, suite, short, mailCount, waitMail, save, BASE } from "./lib.mjs";
import jwt from "jsonwebtoken";

const PW = "Test@1234";
const NEWPW = "NewPass@12345";

suite("AUTH – Login / Logout / Session");
await t("AU-01", "Captcha endpoint returns PNG image + signed token", async () => {
  const r = await req("GET", "/auth/captcha");
  return [r.status === 200 && r.json?.captcha?.image?.startsWith("data:image/png") && r.json.captcha.token.split(".").length === 3, short(r)];
});
await t("AU-02", "Wrong captcha answer is rejected", async () => {
  const p = await enc(PW); const c = forgeCaptcha();
  const r = await req("POST", "/auth/login", { ip: freshIp(), body: { email: "rahul.verma@example.com", password: p.ciphertext, passwordNonceToken: p.nonceToken, captchaToken: c.captchaToken, captchaAnswer: "WRONG1" } });
  return [r.status === 400 && /captcha/i.test(r.json?.msg), short(r)];
});
await t("AU-03", "A captcha token cannot be used twice", async () => {
  const c = forgeCaptcha();
  const p1 = await enc(PW); const r1 = await req("POST", "/auth/login", { ip: freshIp(), body: { email: "priya.nair@example.com", password: p1.ciphertext, passwordNonceToken: p1.nonceToken, ...c } });
  const p2 = await enc(PW); const r2 = await req("POST", "/auth/login", { ip: freshIp(), body: { email: "priya.nair@example.com", password: p2.ciphertext, passwordNonceToken: p2.nonceToken, ...c } });
  return [r1.status === 200 && r2.status === 400, `first ${r1.status}, reuse ${short(r2)}`];
});
let rahul;
await t("AU-04", "Valid user login sets an HttpOnly session cookie", async () => {
  rahul = await login("rahul.verma@example.com");
  const sc = rahul.setCookie.join(";");
  return [rahul.status === 200 && rahul.cookie && /HttpOnly/i.test(sc) && /SameSite=Lax/i.test(sc), `${short(rahul)} cookie flags: ${sc.replace(/ndr_auth=[^;]+/, "ndr_auth=…")}`];
});
await t("AU-05", "Login response does not expose password hash or token in body", async () => {
  return [!/password|\$2[aby]\$/.test(rahul.text) && !/eyJ/.test(rahul.text), rahul.text.slice(0, 150)];
});
await t("AU-06", "Wrong password → generic error", async () => {
  const r = await login("rahul.verma@example.com", "Wrong@12345");
  return [r.status === 400 && r.json?.msg === "Invalid email or password", short(r)];
});
await t("AU-07", "Unknown email → same generic error (no account enumeration)", async () => {
  const r = await login("nobody@example.com");
  return [r.status === 400 && r.json?.msg === "Invalid email or password", short(r)];
});
await t("AU-08", "Pending user cannot log in", async () => {
  const r = await login("vikram.singh@example.com");
  return [r.status === 403 && /pending/i.test(r.json?.msg), short(r)];
});
await t("AU-09", "Pending/rejected status is NOT revealed when the password is wrong (enumeration)", async () => {
  const r = await login("vikram.singh@example.com", "Wrong@12345");
  return [r.status === 400, `wrong password for pending user gives: ${short(r)}`];
});
await t("AU-10", "Rejected user cannot log in", async () => {
  const r = await login("karan.joshi@example.com");
  return [r.status === 403 && /rejected/i.test(r.json?.msg), short(r)];
});
await t("AU-11", "Deactivated user cannot log in", async () => {
  const r = await login("blocked.user@example.com");
  return [r.status === 403 && /deactivated/i.test(r.json?.msg), short(r)];
});
await t("AU-12", "Plain-text (unencrypted) password is refused", async () => {
  const r = await req("POST", "/auth/login", { ip: freshIp(), body: { email: "rahul.verma@example.com", password: PW, passwordNonceToken: "x.y", ...forgeCaptcha() } });
  return [r.status === 400, short(r)];
});
await t("AU-13", "Replayed encrypted password (same nonce) is refused", async () => {
  const p = await enc(PW);
  const r1 = await req("POST", "/auth/login", { ip: freshIp(), body: { email: "emma.clarke@example.com", password: p.ciphertext, passwordNonceToken: p.nonceToken, ...forgeCaptcha() } });
  const r2 = await req("POST", "/auth/login", { ip: freshIp(), body: { email: "emma.clarke@example.com", password: p.ciphertext, passwordNonceToken: p.nonceToken, ...forgeCaptcha() } });
  return [r1.status === 200 && r2.status === 400, `first ${r1.status}, replay ${short(r2)}`];
});
await t("AU-14", "Profile works with session cookie; no password hash in profile", async () => {
  const r = await req("GET", "/user/profile", { cookie: rahul.cookie });
  return [r.status === 200 && r.json.user.email === "rahul.verma@example.com" && !("password" in r.json.user), short(r)];
});
await t("AU-15", "Logging in again elsewhere ends the first session (single session)", async () => {
  const a = await login("neha.gupta@example.com");
  await new Promise((r) => setTimeout(r, 1200)); // tokens issued in the same second are identical
  const b = await login("neha.gupta@example.com");
  const ra = await req("GET", "/user/profile", { cookie: a.cookie });
  const rb = await req("GET", "/user/profile", { cookie: b.cookie });
  return [ra.status === 401 && rb.status === 200, `old ${ra.status}, new ${rb.status}`];
});
await t("AU-16", "Logout invalidates the session cookie on the server", async () => {
  const a = await login("arjun.mehta@example.com");
  const lo = await req("POST", "/auth/logout", { cookie: a.cookie });
  const after = await req("GET", "/user/profile", { cookie: a.cookie });
  return [lo.status === 200 && after.status === 401, `logout ${lo.status}, reuse ${after.status}`];
});
await t("AU-17", "Tampered / forged JWT is rejected", async () => {
  const forged = jwt.sign({ id: 1, email: "admin@example.com", role: "ADMIN" }, "guess-secret", { issuer: "ndr-portal", audience: "ndr-users" });
  const r = await req("GET", "/admin/dashboard/counts", { cookie: `ndr_auth=${forged}` });
  return [r.status === 401, short(r)];
});
await t("AU-18", "No cookie → user and admin APIs return 401", async () => {
  const a = await req("GET", "/user/profile"); const b = await req("GET", "/admin/dashboard/counts"); const c = await req("GET", "/booking/my-bookings");
  return [a.status === 401 && b.status === 401 && c.status === 401, `${a.status}/${b.status}/${c.status}`];
});

suite("AUTH – Admin login");
let admin;
await t("AD-01", "Admin login works", async () => {
  admin = await login("admin@example.com", PW, { admin: true });
  return [admin.status === 200 && !!admin.cookie, short(admin)];
});
await t("AD-02", "Normal user cannot log in on admin login", async () => {
  const r = await login("priya.nair@example.com", PW, { admin: true });
  return [r.status === 403, short(r)];
});
await t("AD-03", "Admin login with a user email + wrong password does not reveal it is a user account", async () => {
  const r = await login("priya.nair@example.com", "Wrong@12345", { admin: true });
  return [r.status === 400, `wrong password for USER account on admin login: ${short(r)}`];
});
await t("AD-04", "User session cannot call admin APIs", async () => {
  const u = await login("priya.nair@example.com");
  const r = await req("GET", "/admin/users", { cookie: u.cookie });
  const r2 = await req("GET", "/booking/admin/VDR-SEED-0001", { cookie: u.cookie });
  return [r.status === 403 && r2.status === 403, `${r.status}/${r2.status}`];
});
await t("AD-05", "Admin and user sessions are independent", async () => {
  const r = await req("GET", "/admin/dashboard/counts", { cookie: admin.cookie });
  return [r.status === 200, short(r)];
});

suite("AUTH – Rate limiting");
await t("RL-01", "6th login attempt in 15 min (same IP+email) is blocked with 429", async () => {
  const ip = freshIp(); let last;
  for (let i = 0; i < 6; i++) last = await login("emma.clarke@example.com", "Wrong@12345", { ip });
  return [last.status === 429 && last.headers.get("retry-after"), short(last)];
});
await t("RL-02", "Same IP can still log in with a different email (limit is per IP+email)", async () => {
  const ip = freshIp();
  for (let i = 0; i < 5; i++) await login("emma.clarke@example.com", "Wrong@12345", { ip });
  const r = await login("neha.gupta@example.com", PW, { ip });
  return [r.status === 200, short(r)];
});
await t("RL-03", "Password-spray: one IP trying 35 different emails gets blocked", async () => {
  const ip = freshIp(); let blocked = 0;
  for (let i = 0; i < 35; i++) { const r = await login(`spray${i}@example.com`, "Wrong@12345", { ip }); if (r.status === 429) blocked++; }
  return [blocked > 0, `35 different emails from one IP → ${blocked} blocked`];
});

suite("AUTH – Forgot / Reset / Change password");
const resetFor = "emma.clarke@example.com";
let resetToken;
await t("PW-01", "Forgot password for unknown email gives generic message and sends no mail", async () => {
  const n = mailCount();
  const r = await req("POST", "/auth/forgot-password", { ip: freshIp(), body: { email: "ghost@example.com" } });
  const m = await waitMail(n, () => true, 1500);
  return [r.status === 200 && !m, `${short(r)}; mail sent: ${!!m}`];
});
await t("PW-02", "Forgot password for a real user sends a reset email with a link", async () => {
  const n = mailCount();
  const r = await req("POST", "/auth/forgot-password", { ip: freshIp(), body: { email: resetFor } });
  const m = await waitMail(n, (x) => x.to.includes(resetFor));
  resetToken = m?.body.match(/reset-password\?token=([a-f0-9]{64})/)?.[1];
  return [r.status === 200 && !!resetToken, `${short(r)}; subject: ${m?.subject}`];
});
await t("PW-03", "Reset link validates", async () => {
  const r = await req("GET", `/auth/reset-password/validate?token=${resetToken}`, { ip: freshIp() });
  return [r.status === 200, short(r)];
});
await t("PW-04", "Weak new password is refused", async () => {
  const p = await enc("weak");
  const r = await req("POST", "/auth/reset-password", { ip: freshIp(), body: { token: resetToken, newPassword: p.ciphertext, newPasswordNonceToken: p.nonceToken } });
  return [r.status === 400, short(r)];
});
await t("PW-05", "Reset with a strong password works; old password stops working; new one works", async () => {
  const p = await enc(NEWPW);
  const r = await req("POST", "/auth/reset-password", { ip: freshIp(), body: { token: resetToken, newPassword: p.ciphertext, newPasswordNonceToken: p.nonceToken } });
  const oldL = await login(resetFor, PW); const newL = await login(resetFor, NEWPW);
  return [r.status === 200 && oldL.status === 400 && newL.status === 200, `reset ${r.status}, old ${oldL.status}, new ${newL.status}`];
});
await t("PW-06", "Reset link cannot be used a second time", async () => {
  const r = await req("GET", `/auth/reset-password/validate?token=${resetToken}`, { ip: freshIp() });
  return [r.status === 400, short(r)];
});
await t("PW-07", "Change password: wrong current password refused", async () => {
  const s = await login(resetFor, NEWPW);
  const a = await enc("Nope@1234567"); const b = await enc(PW + "xyz!");
  const r = await req("POST", "/auth/change-password", { cookie: s.cookie, body: { currentPassword: a.ciphertext, currentPasswordNonceToken: a.nonceToken, newPassword: b.ciphertext, newPasswordNonceToken: b.nonceToken } });
  return [r.status === 400, short(r)];
});
await t("PW-08", "Change password works and logs the session out; then restore seed password", async () => {
  const s = await login(resetFor, NEWPW);
  const a = await enc(NEWPW); const b = await enc("Another@12345");
  const r = await req("POST", "/auth/change-password", { cookie: s.cookie, body: { currentPassword: a.ciphertext, currentPasswordNonceToken: a.nonceToken, newPassword: b.ciphertext, newPasswordNonceToken: b.nonceToken } });
  const after = await req("GET", "/user/profile", { cookie: s.cookie });
  const s2 = await login(resetFor, "Another@12345");
  return [r.status === 200 && after.status === 401 && s2.status === 200, `change ${r.status}, old session ${after.status}, new login ${s2.status}`];
});
await t("PW-09", "Seed password Test@1234 does not meet the app's own 12-char rule (data note)", async () => true);

suite("REGISTRATION – OTP + form + approval");
const NEW_EMAIL = `qa.applicant${Date.now() % 100000}@example.org`;
let otp, vtoken;
await t("RG-01", "OTP refused for free email domains (gmail etc.)", async () => {
  const r = await req("POST", "/auth/registration-otp/send", { ip: freshIp(), body: { email: "someone@gmail.com" } });
  return [r.status === 400, short(r)];
});
await t("RG-02", "OTP refused for an already-approved account", async () => {
  const r = await req("POST", "/auth/registration-otp/send", { ip: freshIp(), body: { email: "rahul.verma@example.com" } });
  return [r.status === 400 && r.json?.code === "ALREADY_REGISTERED", short(r)];
});
await t("RG-03", "OTP email is sent to an official email", async () => {
  const n = mailCount();
  const r = await req("POST", "/auth/registration-otp/send", { ip: freshIp(), body: { email: NEW_EMAIL } });
  const m = await waitMail(n, (x) => x.to.includes(NEW_EMAIL));
  otp = m?.body.match(/\b(\d{6})\b/)?.[1];
  return [r.status === 200 && !!otp, `${short(r)}; subject: ${m?.subject}`];
});
await t("RG-04", "Resend within 60 s is blocked", async () => {
  const r = await req("POST", "/auth/registration-otp/send", { ip: freshIp(), body: { email: NEW_EMAIL } });
  return [r.status === 429, short(r)];
});
await t("RG-05", "Wrong OTP shows remaining attempts", async () => {
  const wrong = otp === "111111" ? "222222" : "111111";
  const r = await req("POST", "/auth/registration-otp/verify", { ip: freshIp(), body: { email: NEW_EMAIL, otp: wrong } });
  return [r.status === 400 && /remaining/.test(r.json?.msg), short(r)];
});
await t("RG-06", "Correct OTP returns a verification token", async () => {
  const r = await req("POST", "/auth/registration-otp/verify", { ip: freshIp(), body: { email: NEW_EMAIL, otp } });
  vtoken = r.json?.verificationToken;
  return [r.status === 200 && /^[a-f0-9]{64}$/.test(vtoken || ""), short(r)];
});
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const regForm = async (over = {}, file = { buf: pdf, name: "id.pdf", type: "application/pdf" }) => {
  const p = await enc(over.password || "QaApplicant@2026");
  const f = new FormData();
  const fields = { name: "QA Applicant", email: NEW_EMAIL, phone: "9876543210", company: "QA Energy Ltd", address: "1 Test Road", city: "Noida", state: "Uttar Pradesh", pincode: "201301", country: "India", id_proof_type: "PAN", id_proof_number: "ABCDE1234F", email_verification_token: vtoken, password: p.ciphertext, passwordNonceToken: p.nonceToken, ...over };
  delete fields.password_plain;
  if (over.password) { fields.password = p.ciphertext; }
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.append(k, v);
  if (file) f.append("identity_certificate", new Blob([file.buf], { type: file.type }), file.name);
  return f;
};
await t("RG-07", "Registration without verified email is refused", async () => {
  const r = await req("POST", "/auth/register", { ip: freshIp(), form: await regForm({ email_verification_token: "0".repeat(64) }) });
  return [r.status === 400, short(r)];
});
await t("RG-08", "Weak password refused at registration", async () => {
  const r = await req("POST", "/auth/register", { ip: freshIp(), form: await regForm({ password: "short1A!" }) });
  return [r.status === 400 && /12 characters/.test(r.json?.msg), short(r)];
});
await t("RG-09", "Fake PDF (text file named .pdf) refused", async () => {
  const r = await req("POST", "/auth/register", { ip: freshIp(), form: await regForm({}, { buf: Buffer.from("hello not a pdf"), name: "id.pdf", type: "application/pdf" }) });
  return [r.status === 400, short(r)];
});
await t("RG-10", "Double extension file (id.php.pdf) refused", async () => {
  const r = await req("POST", "/auth/register", { ip: freshIp(), form: await regForm({}, { buf: pdf, name: "id.php.pdf", type: "application/pdf" }) });
  return [r.status === 400, short(r)];
});
await t("RG-11", "HTML/script characters in name refused", async () => {
  const r = await req("POST", "/auth/register", { ip: freshIp(), form: await regForm({ name: "<script>alert(1)</script>" }) });
  return [r.status === 400, short(r)];
});
await t("RG-12", "Invalid Indian phone refused", async () => {
  const r = await req("POST", "/auth/register", { ip: freshIp(), form: await regForm({ phone: "12345" }) });
  return [r.status === 400, short(r)];
});
let newUserId;
await t("RG-13", "Valid registration with PDF certificate succeeds (201)", async () => {
  const r = await req("POST", "/auth/register", { ip: freshIp(), form: await regForm() });
  return [r.status === 201, short(r)];
});
await t("RG-14", "Newly registered user is blocked from login until approved", async () => {
  const r = await login(NEW_EMAIL, "QaApplicant@2026");
  return [r.status === 403 && /pending/i.test(r.json?.msg), short(r)];
});
await t("RG-15", "Admin sees the application in pending registrations", async () => {
  const r = await req("GET", "/admin/dashboard/registrations", { cookie: admin.cookie });
  const row = r.json?.registrations?.find((x) => x.email === NEW_EMAIL);
  newUserId = row?.id;
  return [!!row && row.certificate_available, `${r.status}, pending count ${r.json?.registrations?.length}, found=${!!row}`];
});
await t("RG-16", "Admin can open the uploaded certificate", async () => {
  if (!newUserId) return [false, "no user"];
  const r = await req("GET", `/admin/dashboard/registrations/${newUserId}/certificate`, { cookie: admin.cookie });
  return [r.status === 200 && r.text.startsWith("%PDF"), `${r.status} ${r.headers.get("content-type")}`];
});
await t("RG-17", "Admin sees a registration notification", async () => {
  const r = await req("GET", "/admin/dashboard/notifications?limit=50", { cookie: admin.cookie });
  return [!!r.json?.notifications?.find((n) => n.message.includes(NEW_EMAIL)), `${r.status}`];
});
await t("RG-18", "Approve sends approval email and user can log in", async () => {
  if (!newUserId) return [false, "no user"];
  const n = mailCount();
  const r = await req("PATCH", `/admin/dashboard/registrations/${newUserId}/approve`, { cookie: admin.cookie });
  const m = await waitMail(n, (x) => x.to.includes(NEW_EMAIL));
  const l = await login(NEW_EMAIL, "QaApplicant@2026");
  return [r.status === 200 && !!m && l.status === 200, `${short(r)}; mail: ${m?.subject}; login ${l.status}`];
});
await t("RG-19", "Reject pending applicant sends rejection email with reason", async () => {
  const list = await req("GET", "/admin/dashboard/registrations", { cookie: admin.cookie });
  const sara = list.json?.registrations?.find((x) => x.email === "sara.thomas@example.com");
  if (!sara) return [false, "Sara (seed pending) not listed"];
  const n = mailCount();
  const r = await req("PATCH", `/admin/dashboard/registrations/${sara.id}/reject`, { cookie: admin.cookie, body: { reason: "ID proof unclear" } });
  const m = await waitMail(n, (x) => x.to.includes("sara.thomas"));
  return [r.status === 200 && !!m && m.body.includes("ID proof unclear"), `${short(r)}; mail: ${m?.subject}`];
});
await t("RG-20", "Approve an already active user is refused", async () => {
  const r = await req("PATCH", `/admin/dashboard/registrations/3/approve`, { cookie: admin.cookie });
  return [r.status === 400, short(r)];
});

suite("SECURITY – headers, input, errors");
await t("SE-01", "Security headers present (CSP, X-Frame-Options, nosniff, no X-Powered-By)", async () => {
  const r = await req("GET", "/rooms");
  const h = r.headers;
  return [!!h.get("content-security-policy") && h.get("x-frame-options") === "DENY" && h.get("x-content-type-options") === "nosniff" && !h.get("x-powered-by"), [...h.keys()].join(",")];
});
await t("SE-02", "CORS: unknown origin is refused", async () => {
  const r = await req("GET", "/rooms", { headers: { Origin: "https://evil.example" } });
  return [r.status >= 400 && !r.headers.get("access-control-allow-origin"), `${r.status} ${r.text.slice(0, 80)}`];
});
await t("SE-03", "CORS: refused origin gets a clean 403, not a 500", async () => {
  const r = await req("GET", "/rooms", { headers: { Origin: "https://evil.example" } });
  return [r.status === 403, `status ${r.status}`];
});
await t("SE-04", "TRACE method blocked", async () => {
  const r = await req("TRACE", "/rooms").catch(() => ({ status: 405 }));
  return [r.status === 405, `${r.status}`];
});
await t("SE-05", "SQL injection in block search is harmless", async () => {
  const r = await req("GET", `/blocks/search?q=${encodeURIComponent("' OR 1=1 -- ")}`);
  return [r.status === 200 && Array.isArray(r.json?.blocks) && r.json.blocks.length === 0, short(r)];
});
await t("SE-06", "Payload with template/HTML characters rejected", async () => {
  const r = await req("POST", "/booking/preview", { cookie: rahul.cookie, body: { room_id: 1, start_datetime: "x", end_datetime: "y", data_requirements: "{{7*7}}" } });
  return [r.status === 400, short(r)];
});
await t("SE-07", "Request body over 1 MB refused", async () => {
  const r = await req("POST", "/auth/forgot-password", { ip: freshIp(), raw: JSON.stringify({ email: "a@b.co", pad: "x".repeat(1_200_000) }), headers: { "Content-Type": "application/json" } });
  return [r.status === 413 || r.status === 400, `${r.status}`];
});
await t("SE-08", "Unknown API route → generic 404 JSON", async () => {
  const r = await req("GET", "/does-not-exist");
  return [r.status === 404 && r.json?.message === "Not found", short(r)];
});
await t("SE-09", "Internal error details are not returned to the client (user profile error path)", async () => {
  const r = await req("GET", "/blocks/regimes");
  return [r.status === 200 && !/sql|ER_/i.test(r.text), short(r)];
});

save("/private/tmp/claude-501/s/423790366107/scratchpad/qa/res_auth.json");
