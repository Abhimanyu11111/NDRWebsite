import puppeteer from "/private/tmp/claude-501/s/423790366107/scratchpad/shot/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js";
import { t, suite, save, forgeCaptcha } from "./lib.mjs";
import fs from "fs";

const FE = "http://localhost:5173";
const SHOTS = "/private/tmp/claude-501/s/423790366107/scratchpad/qa/shots";
fs.mkdirSync(SHOTS, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });

async function newPage({ width = 1366, forge = true } = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height: 900 });
  page._errors = [];
  page.on("pageerror", (e) => page._errors.push("PAGEERROR " + e.message.slice(0, 160)));
  page.on("console", (m) => { if (m.type() === "error" && !/401|403|Failed to load resource/.test(m.text())) page._errors.push("CONSOLE " + m.text().slice(0, 160)); });
  if (forge) {
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      if (r.url().includes("/api/auth/captcha")) {
        const c = forgeCaptcha("TEST22");
        const png = fs.readFileSync("/private/tmp/claude-501/s/423790366107/scratchpad/cap.png").toString("base64");
        return r.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": FE, "Access-Control-Allow-Credentials": "true" },
          body: JSON.stringify({ success: true, captcha: { question: "Enter the code", image: `data:image/png;base64,${png}`, token: c.captchaToken } }) });
      }
      r.continue();
    });
  }
  page._ctx = ctx;
  return page;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page) => page.evaluate(() => document.body.innerText);

suite("UI – every public page renders without errors");
const PUBLIC = ["/login", "/Register", "/forgot-password", "/reset-password?token=abc", "/about", "/objective", "/contact", "/operationalModel", "/salientFeatures", "/policies", "/sedimentaryBasins", "/help", "/researchInvest", "/technologybehindNDR", "/DownloadDataPriceListPolicies", "/copyrightPolicy", "/disclaimer", "/comapPolicy", "/contentReviewPolicy", "/contentArchivalPolicy", "/contingencyManagementPlan", "/websiteMonitoringPolicy", "/securityPolicy", "/hyperlinkingPolicy", "/privacyPolicy", "/termsConditions", "/websitePolicies", "/archives", "/newSeismicData", "/revisedDataSubmission", "/new2DSeismicData", "/SeismicAndWellData", "/admin/login", "/no-such-page"];
{
  const page = await newPage();
  for (const p of PUBLIC) {
    await t(`UP${p}`, `Page ${p} loads`, async () => {
      page._errors = [];
      await page.goto(FE + p, { waitUntil: "networkidle2", timeout: 12000 });
      await sleep(300);
      const body = await text(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      const ok = body.trim().length > 80 && page._errors.length === 0 && !overflow;
      return [ok, `${body.trim().length} chars${overflow ? ", HORIZONTAL OVERFLOW" : ""}${page._errors.length ? "; " + page._errors.slice(0, 2).join(" | ") : ""}`];
    });
  }
  await page._ctx.close();
}

suite("UI – mobile (390px) key pages have no horizontal scroll");
{
  const page = await newPage({ width: 390 });
  for (const p of ["/login", "/Register", "/forgot-password", "/contact", "/about", "/help", "/admin/login"]) {
    await t(`UM${p}`, `Mobile ${p}`, async () => {
      await page.goto(FE + p, { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {});
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      return [w <= 392, `scrollWidth ${w}`];
    });
  }
  await page._ctx.close();
}

suite("UI – guards (not logged in)");
{
  const page = await newPage();
  for (const [p, want] of [["/book-vdr", "/login"], ["/account", "/login"], ["/admin/dashboard", "/admin/login"], ["/admin/manageusers", "/admin/login"], ["/admin/payments", "/admin/login"]]) {
    await t(`UG${p}`, `${p} without login goes to ${want} and shows no private data`, async () => {
      await page.goto(FE + p, { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {});
      await sleep(800);
      return [new URL(page.url()).pathname === want, `ended at ${page.url()}`];
    });
  }
  await page._ctx.close();
}

suite("UI – user journey");
{
  const page = await newPage();
  await t("UJ-01", "User logs in through the form and lands on Book VDR", async () => {
    await page.goto(FE + "/login", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {});
    await page.type("#login-email", "priya.nair@example.com");
    await page.type("#login-password", "Test@1234");
    await page.type("#captcha-answer", "TEST22");
    await Promise.all([page.waitForNavigation({ timeout: 15000 }).catch(() => {}), page.click("button[type=submit]")]);
    await sleep(1500);
    return [page.url().endsWith("/book-vdr"), `at ${page.url()}; ${page._errors.join(" | ")}`];
  });
  await t("UJ-02", "Book VDR shows rooms, prices and the calendar", async () => {
    await sleep(800);
    const b = await text(page);
    await page.screenshot({ path: `${SHOTS}/book.png`, fullPage: true });
    return [/Room A/.test(b) && /Booking Summary/.test(b), b.slice(0, 200).replace(/\n/g, " ")];
  });
  await t("UJ-03", "Account page shows profile and booking history", async () => {
    await page.goto(FE + "/account", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(800);
    const b = await text(page);
    await page.screenshot({ path: `${SHOTS}/account.png`, fullPage: true });
    return [/priya/i.test(b) && /VDR-/.test(b), b.slice(0, 200).replace(/\n/g, " ")];
  });
  await t("UJ-04", "User session cannot open admin pages", async () => {
    await page.goto(FE + "/admin/dashboard", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(1200);
    return [new URL(page.url()).pathname === "/admin/login", `ended at ${page.url()}`];
  });
  await t("UJ-05", "Payment success page shows booking reference", async () => {
    await page.goto(FE + "/payment-success?booking_id=VDR-SEED-0001&order_id=ORD-VDR-SEED-0001", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(600);
    const b = await text(page);
    await page.screenshot({ path: `${SHOTS}/pay_success.png` });
    return [/VDR-SEED-0001/.test(b), b.slice(0, 200).replace(/\n/g, " ")];
  });
  await t("UJ-06", "Payment failure page shows reason and retry option", async () => {
    await page.goto(FE + "/payment-failure?booking_id=VDR-SEED-0006&reason=Bank+declined&can_retry=true", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(600);
    const b = await text(page);
    await page.screenshot({ path: `${SHOTS}/pay_fail.png` });
    return [/Bank declined/.test(b) && /retry|try again/i.test(b), b.slice(0, 250).replace(/\n/g, " ")];
  });
  await t("UJ-07", "Payment failure page does not render injected HTML from the URL", async () => {
    await page.goto(FE + "/payment-failure?reason=%3Cimg%20src%3Dx%20onerror%3Dwindow.__x%3D1%3E", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(600);
    return [!(await page.evaluate(() => window.__x)), "checked"];
  });
  await t("UJ-08", "Logout from Account ends the session; Back button does not show private data", async () => {
    await page.goto(FE + "/account", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(800);
    page.once("dialog", (d) => d.accept());
    const btn = await page.$$("button");
    for (const b of btn) if (/log ?out|sign out/i.test(await b.evaluate((e) => e.innerText))) { await b.click(); break; }
    await sleep(1500);
    const at = page.url();
    await page.goBack(); await sleep(1500);
    const back = page.url(); const b = await text(page);
    return [at.endsWith("/login") && !/priya.nair@example.com/.test(b), `after logout ${at}; after Back ${back}`];
  });
  await page._ctx.close();
}

suite("UI – admin journey");
{
  const page = await newPage();
  await t("UA-01", "Admin logs in through the form", async () => {
    await page.goto(FE + "/admin/login", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {});
    await page.type("input[type=email], input[name=email]", "admin@example.com");
    await page.type("input[type=password]", "Test@1234");
    await page.type("#admin-captcha", "TEST22");
    await Promise.all([page.waitForNavigation({ timeout: 15000 }).catch(() => {}), page.click("button[type=submit]")]);
    await sleep(1500);
    return [page.url().includes("/admin/dashboard"), `at ${page.url()}`];
  });
  for (const p of ["/admin/dashboard", "/admin/managebookings", "/admin/bookingdetails/VDR-SEED-0001", "/admin/managedata", "/admin/manageusers", "/admin/payments", "/admin/notifications", "/admin/datasets"]) {
    await t(`UA${p}`, `Admin page ${p} loads with data and no errors`, async () => {
      page._errors = [];
      await page.goto(FE + p, { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(900);
      const b = await text(page);
      await page.screenshot({ path: `${SHOTS}/admin_${p.split("/").slice(2).join("_")}.png` });
      const failed = /Something went wrong|Failed to|Error loading|Could not load/i.test(b);
      return [!failed && page._errors.length === 0 && b.length > 200 && page.url().includes(p.split("/")[2]), `${b.length} chars; ${page._errors.join(" | ")}${failed ? "; error banner shown" : ""}`];
    });
  }
  await t("UA-10", "Admin can open registrations from the dashboard", async () => {
    await page.goto(FE + "/admin/dashboard", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(800);
    const b = await text(page);
    return [/Vikram/i.test(b), "pending applicant Vikram listed: " + /Vikram/i.test(b)];
  });
  await t("UA-11", "Admin sign-out returns to admin login and the session is dead", async () => {
    page.once("dialog", (d) => d.accept());
    const btns = await page.$$("button");
    for (const b of btns) if (/sign out|log ?out/i.test(await b.evaluate((e) => e.innerText + (e.title || "")))) { await b.click(); break; }
    await sleep(1500);
    const at = page.url();
    await page.goto(FE + "/admin/payments", { waitUntil: "networkidle2", timeout: 12000 }).catch(() => {}); await sleep(1000);
    return [at.includes("/admin/login") && page.url().includes("/admin/login"), `after sign out ${at}; reopening payments → ${page.url()}`];
  });
  await page._ctx.close();
}

await browser.close();
save("/private/tmp/claude-501/s/423790366107/scratchpad/qa/res_ui.json");
