import { chromium } from "playwright";

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    extraHTTPHeaders: {
      "x-vercel-protection-bypass": "HS5z1pwTkRgmUmnEpOBtaUVyICmZN11A",
    },
  });
  const page = await context.newPage();

  const logs = [];
  const network = [];
  const failed = [];

  page.on("console", (msg) => {
    logs.push({ type: msg.type(), text: msg.text() });
  });

  page.on("pageerror", (err) => {
    logs.push({ type: "pageerror", text: err.message, stack: err.stack });
  });

  page.on("requestfailed", (req) => {
    failed.push({
      url: req.url(),
      method: req.method(),
      failure: req.failure()?.errorText,
    });
  });

  page.on("response", async (resp) => {
    const url = resp.url();
    if (url.includes("/api/") || url.includes("identitytoolkit") || url.includes("googleapis.com") || url.includes("vercel")) {
      let body = "";
      try {
        body = await resp.text();
      } catch (e) {
        body = `[Could not read body: ${e.message}]`;
      }
      network.push({
        url,
        status: resp.status(),
        statusText: resp.statusText(),
        headers: resp.headers(),
        body: body.slice(0, 1000),
      });
    }
  });

  console.log("Navigating to preview URL...");
  const response = await page.goto("https://careloop-qj6ehuyma-dhirajkhobragade25-2622.vercel.app", {
    waitUntil: "networkidle",
    timeout: 30000,
  });

  console.log("Initial page status:", response?.status());
  console.log("Page title:", await page.title());
  console.log("Page URL after redirect:", page.url());

  // Check if Vercel protection is blocking or if page loaded
  const bodyText = await page.locator("body").innerText();
  console.log("Body snippet:", bodyText.slice(0, 300).replace(/\n/g, " "));

  // Look for Demo Doctor button
  const docBtn = page.locator('button:has-text("Demo Doctor")');
  const docCount = await docBtn.count();
  console.log("Demo Doctor button count:", docCount);

  if (docCount > 0) {
    console.log("Clicking Demo Doctor...");
    await docBtn.first().click();
    await page.waitForTimeout(4000);
  }

  // Look for Demo Patient button
  const patBtn = page.locator('button:has-text("Demo Patient")');
  const patCount = await patBtn.count();
  console.log("Demo Patient button count:", patCount);

  if (patCount > 0) {
    console.log("Clicking Demo Patient...");
    await patBtn.first().click();
    await page.waitForTimeout(4000);
  }

  console.log("\n=== CONSOLE LOGS ===");
  console.log(JSON.stringify(logs, null, 2));

  console.log("\n=== FAILED REQUESTS ===");
  console.log(JSON.stringify(failed, null, 2));

  console.log("\n=== KEY NETWORK RESPONSES ===");
  console.log(JSON.stringify(network, null, 2));

  await browser.close();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
