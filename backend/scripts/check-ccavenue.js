// Shows the CCAvenue settings the backend will actually use, without printing
// the working key. Run on the server from the backend folder:
//   node scripts/check-ccavenue.js
import fs from "fs";
import path from "path";
import { backendRoot } from "../src/config/env.js";
import { encrypt, decrypt } from "../utils/ccavenue.js";

// Variables already set in the process (pm2, systemd, shell) win over .env,
// because dotenv never overrides them. Read the file itself to spot that.
const fileVars = {};
const envFile = path.join(backendRoot, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=(.*)$/);
    if (m) fileVars[m[1]] = m[2];
  }
}

const NAMES = ["MERCHANT_ID", "ACCESS_CODE", "WORKING_KEY", "REDIRECT_URL", "CANCEL_URL"];
const problems = [];

const describe = (value, secret) => {
  if (value === undefined) return "(not set)";
  const issues = [];
  if (value !== value.trim()) issues.push("has leading/trailing spaces");
  if (/\r/.test(value)) issues.push("has a Windows line ending (\\r)");
  if (/^["'].*["']$/.test(value.trim())) issues.push("is wrapped in quotes");
  const shown = secret
    ? `${value.trim().slice(0, 2)}...${value.trim().slice(-2)} (${value.trim().length} chars)`
    : JSON.stringify(value);
  return issues.length ? `${shown}  <-- ${issues.join(", ")}` : shown;
};

console.log(`Gateway: CCAVENUE_ENV=${JSON.stringify(process.env.CCAVENUE_ENV)} -> ${
  process.env.CCAVENUE_ENV === "production" ? "LIVE secure.ccavenue.com" : "TEST test.ccavenue.com"}`);

for (const name of NAMES) {
  const longName = `CCAVENUE_${name}`;
  const shortName = `CCA_${name}`;
  // Same rule as paymentController: CCAVENUE_* first, then CCA_*.
  const usedName = process.env[longName] ? longName : shortName;
  const value = process.env[usedName];
  console.log(`${name.padEnd(13)} from ${usedName.padEnd(22)} ${describe(value, name === "WORKING_KEY")}`);

  if (value !== undefined && value !== value.trim()) problems.push(`${usedName} has extra spaces or a \\r`);
  if (value !== undefined && fileVars[usedName] !== undefined && fileVars[usedName].trim() !== value.trim()) {
    problems.push(`${usedName} in the running environment differs from .env (pm2/systemd/shell value wins)`);
  }
  if (process.env[longName] && process.env[shortName] && process.env[longName] !== process.env[shortName]) {
    console.log(`${"".padEnd(13)} note: ${shortName} is also set to a different value and is ignored`);
  }
}

const key = process.env.CCAVENUE_WORKING_KEY || process.env.CCA_WORKING_KEY || "";
if (key && !/^[0-9A-Fa-f]{32}$/.test(key.trim())) problems.push("working key is not 32 hexadecimal characters");
if (key) {
  const sample = "order_id=TEST123&amount=1.00";
  if (decrypt(encrypt(sample, key), key) !== sample) problems.push("encryption round-trip failed");
}

console.log(problems.length ? `\nProblems:\n- ${problems.join("\n- ")}` : "\nNo problems found in the settings themselves.");
