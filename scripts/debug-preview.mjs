import { chromium } from "playwright";

const PREVIEW_URL = "https://careloop-rakz2zt5g-dhirajkhobragade25-2622.vercel.app";
const BYPASS_HEADER = {
  "x-vercel-protection-bypass": "HS5z1pwTkRgmUmnEpOBtaUVyICmZN11A",
};

async function testDoctor(browser) {
  console.log("\n=================== TESTING DEMO DOCTOR ===================");
  const context = await browser.newContext({ extraHTTPHeaders: BYPASS_HEADER });
  const page = await context.newPage();
  const logs = [];
  const network = [];

  page.on("console", (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
  page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}`));
  page.on("response", async (resp) => {
    const url = resp.url();
    if (url.includes("/api/") || url.includes("identitytoolkit")) {
      let body = "";
      try { body = await resp.text(); } catch (e) { body = e.message; }
      network.push({ url, status: resp.status(), body: body.slice(0, 500) });
    }
  });

  await page.goto(PREVIEW_URL, { waitUntil: "networkidle", timeout: 30000 });
  console.log("Landing page title:", await page.title());

  const docBtn = page.locator('button:has-text("Demo Doctor")');
  console.log("Demo Doctor button visible:", await docBtn.isVisible());
  await docBtn.click();
  await page.waitForTimeout(5000);

  const postClickText = await page.locator("body").innerText();
  console.log("Doctor View or Error visible in body snippet:");
  console.log(postClickText.slice(0, 500).replace(/\n+/g, " "));

  console.log("Network calls during doctor click:", network);
  console.log("Console logs during doctor click:", logs.slice(-15));
  await context.close();
}

async function testPatient(browser) {
  console.log("\n=================== TESTING DEMO PATIENT ===================");
  const context = await browser.newContext({ extraHTTPHeaders: BYPASS_HEADER });
  const page = await context.newPage();
  const logs = [];
  const network = [];

  page.on("console", (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
  page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}`));
  page.on("response", async (resp) => {
    const url = resp.url();
    if (url.includes("/api/") || url.includes("identitytoolkit")) {
      let body = "";
      try { body = await resp.text(); } catch (e) { body = e.message; }
      network.push({ url, status: resp.status(), body: body.slice(0, 500) });
    }
  });

  await page.goto(PREVIEW_URL, { waitUntil: "networkidle", timeout: 30000 });

  const patBtn = page.locator('button:has-text("Demo Patient")');
  console.log("Demo Patient button visible:", await patBtn.isVisible());
  await patBtn.click();
  await page.waitForTimeout(5000);

  const postClickText = await page.locator("body").innerText();
  console.log("Patient View, Consent, or Error visible in body snippet:");
  console.log(postClickText.slice(0, 500).replace(/\n+/g, " "));

  console.log("Network calls during patient click:", network);
  console.log("Console logs during patient click:", logs.slice(-15));
  await context.close();
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    await testDoctor(browser);
    await testPatient(browser);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
