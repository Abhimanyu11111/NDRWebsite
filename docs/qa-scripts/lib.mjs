// QA harness helpers. Secrets are read from backend/.env inside this process and never printed.
import crypto from "crypto";
import fs from "fs";

export const API = "http://localhost:5001/api";
export const BASE = "http://localhost:5001";
export const MAIL_DIR = "/private/tmp/claude-501/s/423790366107/scratchpad/qa/mail";
const envText = fs.readFileSync("/Users/anupamshukla/Downloads/NDRWebsite/backend/.env", "utf8");
export const getEnv = (k) => (envText.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim().replace(/^["']|["']$/g, "");
const SECRET = getEnv("CAPTCHA_SECRET") || getEnv("JWT_SECRET");

let ipCounter = 10;
export const freshIp = () => `10.9.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

export async function req(method, path, { body, cookie, headers = {}, ip, form, raw } = {}) {
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  if (ip) h["X-Forwarded-For"] = ip;
  let payload;
  if (form) payload = form;
  else if (raw !== undefined) payload = raw;
  else if (body !== undefined) { h["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const res = await fetch((path.startsWith("http") ? "" : API) + path, { method, headers: h, body: payload, redirect: "manual" });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers, setCookie: res.headers.getSetCookie?.() || [] };
}

/** A captcha token signed exactly like the backend does, for a known answer. */
export function forgeCaptcha(answer = "TEST22") {
  const expiresAt = Date.now() + 120000;
  const nonce = crypto.randomBytes(16).toString("hex");
  const sig = crypto.createHmac("sha256", SECRET).update(`${answer}.${expiresAt}.${nonce}`).digest("hex");
  return { captchaToken: `${expiresAt}.${nonce}.${sig}`, captchaAnswer: answer };
}

let pubKey = null;
/** Encrypts a password exactly like src/utils/passwordCrypto.js. */
export async function enc(password) {
  if (!pubKey) pubKey = (await req("GET", "/auth/public-key")).json.publicKey;
  const { nonce, token } = (await req("GET", "/auth/encryption-nonce")).json;
  const ct = crypto.publicEncrypt({ key: pubKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
    Buffer.from(JSON.stringify({ password, nonce })));
  return { ciphertext: ct.toString("base64"), nonceToken: token };
}

export const cookieFrom = (r) => (r.setCookie.find((c) => c.startsWith("ndr_auth=")) || "").split(";")[0];

export async function login(email, password = "Test@1234", { admin = false, ip = freshIp() } = {}) {
  const p = await enc(password);
  const r = await req("POST", admin ? "/auth/admin-login" : "/auth/login", {
    ip, body: { email, password: p.ciphertext, passwordNonceToken: p.nonceToken, ...forgeCaptcha() },
  });
  return { ...r, cookie: cookieFrom(r) };
}

/* ---------- mail ---------- */
export const mailCount = () => fs.readdirSync(MAIL_DIR).filter((f) => f.endsWith(".eml")).length;
const decodeQP = (s) => s.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const decodeWord = (s) => s.replace(/=\?utf-8\?([QB])\?(.*?)\?=/gi, (_, e, t) =>
  e.toUpperCase() === "B" ? Buffer.from(t, "base64").toString("utf8") : decodeQP(t.replace(/_/g, " ")));
export function mailsSince(n) {
  return fs.readdirSync(MAIL_DIR).filter((f) => f.endsWith(".eml")).sort().slice(n).map((f) => {
    const raw = fs.readFileSync(`${MAIL_DIR}/${f}`, "utf8");
    const subject = decodeWord(((raw.match(/^Subject: (.*(?:\r\n[ \t].*)*)/m) || [])[1] || "").replace(/\r\n[ \t]/g, ""));
    const to = (raw.match(/^To: (.*)$/m) || [])[1] || "";
    let body = raw;
    if (/quoted-printable/i.test(raw)) body = decodeQP(raw);
    const b64 = [...raw.matchAll(/Content-Transfer-Encoding: base64\r\n(?:.*\r\n)*?\r\n([A-Za-z0-9+/=\r\n]+)/g)];
    for (const m of b64) body += "\n" + Buffer.from(m[1].replace(/\r\n/g, ""), "base64").toString("utf8");
    return { file: f, subject, to, body };
  });
}
export const waitMail = async (n, pred = () => true, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const m = mailsSince(n).find(pred);
    if (m) return m;
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
};

/* ---------- results ---------- */
export const results = [];
let currentSuite = "";
export const suite = (name) => { currentSuite = name; console.log(`\n== ${name}`); };
/** expectation: "pass" means the app behaved correctly. A failing check is a bug. */
export async function t(id, title, fn) {
  let ok = false, detail = "";
  try {
    const out = await fn();
    if (out === true) ok = true;
    else if (Array.isArray(out)) { ok = out[0]; detail = out[1] || ""; }
    else { ok = false; detail = String(out ?? ""); }
  } catch (e) { ok = false; detail = "EXCEPTION " + e.message; }
  results.push({ suite: currentSuite, id, title, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id} ${title}${detail ? " — " + detail : ""}`);
  return ok;
}
export const short = (r) => `${r.status} ${(r.json?.msg || r.json?.message || r.text || "").toString().slice(0, 140)}`;
export const save = (file) => fs.writeFileSync(file, JSON.stringify(results, null, 2));

/* ---------- ccavenue ---------- */
const ccaKey = () => crypto.createHash("md5").update(getEnv("CCA_WORKING_KEY") || "").digest();
const IV = Buffer.from([...Array(16).keys()]);
export const ccaEncrypt = (s) => { const c = crypto.createCipheriv("aes-128-cbc", ccaKey(), IV); return c.update(s, "utf8", "hex") + c.final("hex"); };
export const ccaDecrypt = (s) => { const d = crypto.createDecipheriv("aes-128-cbc", ccaKey(), IV); return d.update(s, "hex", "utf8") + d.final("utf8"); };
