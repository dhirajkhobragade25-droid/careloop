import { chromium } from "playwright";

const PREVIEW_URL = "https://careloop-rakz2zt5g-dhirajkhobragade25-2622.vercel.app";
const BYPASS_HEADER = {
  "x-vercel-protection-bypass": "HS5z1pwTkRgmUmnEpOBtaUVyICmZN11A",
};

async function reproduceBug1(browser) {
  console.log("\n=================== REPRODUCING BUG 1: DOCTOR SEND MESSAGE ===================");
  const context = await browser.newContext({
    extraHTTPHeaders: BYPASS_HEADER,
  });
  const page = await context.newPage();

  const logs = [];
  const network = [];
  const failed = [];

  page.on("console", (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
  page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}`));
  page.on("requestfailed", (req) => failed.push({ url: req.url(), method: req.method(), error: req.failure()?.errorText }));
  page.on("response", async (resp) => {
    const url = resp.url();
    if (url.includes("/api/") || url.includes("google") || url.includes("firebase")) {
      let body = "";
      try { body = await resp.text(); } catch (e) { body = e.message; }
      network.push({ url, status: resp.status(), body: body.slice(0, 300) });
    }
  });

  await page.goto(PREVIEW_URL, { waitUntil: "networkidle" });
  await page.locator('button:has-text("Demo Doctor")').click();
  await page.waitForTimeout(3000);

  // Click on Ramesh Kumar or first patient
  console.log("Looking for patient card...");
  const patientCard = page.locator('text="Ramesh Kumar"').first();
  await patientCard.click();
  await page.waitForTimeout(2000);

  // Click Messages tab
  console.log("Clicking Messages tab in profile modal...");
  const messagesTab = page.locator('button:has-text("Messages")').first();
  await messagesTab.click();
  await page.waitForTimeout(1000);

  // Inspect messages count before send
  const beforeText = await page.locator("body").innerText();
  const matchBefore = beforeText.match(/(\d+)\s+messages/i);
  console.log("Messages count before send:", matchBefore ? matchBefore[0] : "not found");

  // Type message into doctorReplyInput
  const msgInput = page.locator('input[placeholder*="Message to"]');
  console.log("Found message input:", await msgInput.isVisible());
  await msgInput.fill("Please take your morning tablet with warm water.");

  // Click "Send Message"
  console.log("Clicking Send Message button...");
  const sendBtn = page.locator('button:has-text("Send Message")');
  await sendBtn.click();
  await page.waitForTimeout(4000);

  // Inspect messages count after send
  const afterText = await page.locator("body").innerText();
  const matchAfter = afterText.match(/(\d+)\s+messages/i);
  console.log("Messages count after send:", matchAfter ? matchAfter[0] : "not found");
  console.log("Input value after send:", await msgInput.inputValue());

  console.log("\nNetwork calls during Doctor Message Send:");
  console.log(JSON.stringify(network, null, 2));

  console.log("\nFailed requests:");
  console.log(JSON.stringify(failed, null, 2));

  console.log("\nConsole logs during Doctor Message Send:");
  console.log(JSON.stringify(logs, null, 2));

  await context.close();
}

async function reproduceBug2(browser) {
  console.log("\n=================== REPRODUCING BUG 2: MIC & VOICE CHECK-IN ===================");
  const context = await browser.newContext({
    permissions: ["microphone"],
    extraHTTPHeaders: BYPASS_HEADER,
  });
  const page = await context.newPage();

  const logs = [];
  const network = [];
  const failed = [];

  page.on("console", (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
  page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}`));
  page.on("requestfailed", (req) => failed.push({ url: req.url(), method: req.method(), error: req.failure()?.errorText }));
  page.on("response", async (resp) => {
    const url = resp.url();
    if (url.includes("/api/") || url.includes("google") || url.includes("firebase") || url.includes("worklets")) {
      let body = "";
      try { body = await resp.text(); } catch (e) { body = e.message; }
      network.push({ url, status: resp.status(), body: body.slice(0, 300) });
    }
  });

  await page.goto(PREVIEW_URL, { waitUntil: "networkidle" });
  await page.locator('button:has-text("Demo Patient")').click();
  await page.waitForTimeout(2000);

  // Check if DPDP Consent modal is visible
  const consentBtn = page.locator('button:has-text("Agree & Continue"), button:has-text("I Agree & Continue"), button:has-text("Accept"), button:has-text("Consent")').first();
  if (await consentBtn.isVisible()) {
    console.log("Consent modal detected. Clicking accept...");
    await consentBtn.click();
    await page.waitForTimeout(2000);
  }

  // Part A: Click Voice Check-in hero banner button ("Start Voice Check-in")
  console.log("Clicking 'Start Voice Check-in' banner button...");
  const voiceBtn = page.locator('button:has-text("Start Voice Check-in")');
  await voiceBtn.click();
  await page.waitForTimeout(6000);

  const modalContainer = page.locator('.fixed.inset-0.z-50');
  console.log("Modal visible:", await modalContainer.isVisible());
  if (await modalContainer.isVisible()) {
    console.log("Modal innerText:\n", await modalContainer.innerText());
  }

  console.log("\nNetwork calls so far:");
  console.log(JSON.stringify(network, null, 2));

  console.log("\nConsole logs so far:");
  console.log(JSON.stringify(logs, null, 2));

  console.log("\nFailed requests so far:");
  console.log(JSON.stringify(failed, null, 2));

  console.log("\nNetwork calls during Voice / Mic interaction:");
  console.log(JSON.stringify(network, null, 2));

  console.log("\nFailed requests:");
  console.log(JSON.stringify(failed, null, 2));

  console.log("\nConsole logs during Voice / Mic interaction:");
  console.log(JSON.stringify(logs, null, 2));

  await context.close();
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  });

  try {
    // await reproduceBug1(browser);
    await reproduceBug2(browser);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
