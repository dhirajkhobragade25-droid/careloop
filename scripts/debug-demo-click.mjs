import { chromium } from "playwright";

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-vercel-protection-bypass": "HS5z1pwTkRgmUmnEpOBtaUVyICmZN11A" },
  });
  const page = await context.newPage();

  page.on("console", (m) => console.log(`[Browser ${m.type()}]`, m.text()));
  page.on("pageerror", (err) => console.error("[Page Error Stack]\n", err.stack || err.message));

  await page.goto("http://localhost:3000", { waitUntil: "networkidle" });

  const btn = page.locator('button:has-text("Demo Doctor")');
  await btn.click();
  await page.waitForTimeout(3000);

  const innerText = await page.locator("body").innerText();
  console.log("Visible inner text length:", innerText.length);
  console.log("First 500 chars of visible inner text:\n", innerText.slice(0, 500));

  const patientCards = await page.locator('text="Ramesh Kumar"').all();
  console.log("Found Ramesh Kumar elements:", patientCards.length);

  await browser.close();
}

main().catch(console.error);
