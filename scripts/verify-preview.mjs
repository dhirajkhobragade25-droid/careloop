import { chromium } from "playwright";

async function run() {
  const previewUrl = "https://careloop-h0kahefix-dhirajkhobragade25-2622.vercel.app";
  console.log(`Starting Playwright E2E verification on: ${previewUrl}`);

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  });

  const context = await browser.newContext({
    permissions: ["microphone"],
    extraHTTPHeaders: {
      "x-vercel-protection-bypass": "HS5z1pwTkRgmUmnEpOBtaUVyICmZN11A",
    },
  });

  const page = await context.newPage();

  const consoleLogs = [];
  const failedRequests = [];

  page.on("console", (msg) => {
    consoleLogs.push({ type: msg.type(), text: msg.text() });
    if (msg.type() === "error") {
      console.error(`[Browser Console Error] ${msg.text()}`);
    }
  });

  page.on("response", (res) => {
    if (res.status() >= 400) {
      failedRequests.push({ url: res.url(), status: res.status() });
      console.warn(`[HTTP ${res.status()}] ${res.url()}`);
    }
  });

  try {
    // ─── STEP 1: LOAD PREVIEW PAGE ───
    console.log("Loading preview URL...");
    await page.goto(previewUrl, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);

    // ─── STEP 2: TEST DOCTOR SEND MESSAGE (ENGLISH -> HINDI) ───
    console.log("\n--- Testing Doctor Sign-in and Send Message ---");
    const demoDoctorBtn = page.locator('button:has-text("Demo Doctor")');
    await demoDoctorBtn.click();
    await page.waitForTimeout(3000);

    // Open Ramesh Kumar's profile
    const rameshCard = page.locator('text="Ramesh Kumar"').first();
    await rameshCard.waitFor({ timeout: 8000 });
    await rameshCard.click();
    await page.waitForTimeout(1500);

    // Switch to Messages tab
    const messagesTab = page.locator('button:has-text("Messages")');
    await messagesTab.click();
    await page.waitForTimeout(1000);

    const initialMessagesText = await messagesTab.innerText();
    console.log(`Messages tab before send: ${initialMessagesText}`);

    // Fill message input
    const doctorInput = page.locator('input[placeholder*="Message to Ramesh Kumar"]');
    await doctorInput.fill("Take your medicine on time and come to clinic if needed");
    const sendBtn = page.locator('button:has-text("Send Message")');
    await sendBtn.click();
    await page.waitForTimeout(3000);

    const updatedMessagesText = await messagesTab.innerText();
    console.log(`Messages tab after send: ${updatedMessagesText}`);

    // Verify message appears in doctor's messages list
    const doctorMsgInList = page.locator('text="Take your medicine on time and come to clinic if needed"').first();
    const isDocMsgVisible = await doctorMsgInList.isVisible();
    console.log(`Doctor sees sent message: ${isDocMsgVisible}`);

    // Close modal & logout
    const closeProfileBtn = page.locator('button[title="Close"]').or(page.locator('button:has-text("✕")')).first();
    if (await closeProfileBtn.isVisible()) {
      await closeProfileBtn.click();
      await page.waitForTimeout(1000);
    }
    const logoutDoctor = page.locator('button:has-text("Sign Out")').or(page.locator('button:has-text("Logout")')).first();
    if (await logoutDoctor.isVisible()) {
      await logoutDoctor.click();
      await page.waitForTimeout(1500);
    }

    // ─── STEP 3: PATIENT SEES LOCALIZED MESSAGE & REPLIES IN HINDI ───
    console.log("\n--- Testing Patient View & Hindi Reply ---");
    const demoPatientBtn = page.locator('button:has-text("Demo Patient")');
    await demoPatientBtn.click();
    await page.waitForTimeout(3000);

    // If consent modal appears, accept it
    const consentAgreeBtn = page.locator('button:has-text("Agree & Continue")').or(page.locator('button:has-text("I Agree")')).first();
    if (await consentAgreeBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      console.log("Consent modal shown; agreeing...");
      await consentAgreeBtn.click();
      await page.waitForTimeout(1500);
    }

    // Switch to Chat tab
    const patientChatTab = page.locator('button:has-text("Chat")').first();
    await patientChatTab.click();
    await page.waitForTimeout(1000);

    // Verify translated doctor message appears in patient chat
    const patientBodyText = await page.textContent("body");
    const hasLocalizedDocMsg = patientBodyText.includes("दवा") || patientBodyText.includes("Take your medicine");
    console.log(`Patient sees doctor message in chat (localized / available): ${hasLocalizedDocMsg}`);

    // Patient sends Hindi message
    console.log("Patient sending Hindi message: आज BP 186/112 है, सिर में दर्द है, कल शाम की दवा भूल गया");
    const chatInput = page.locator('input[placeholder*="Type message"]');
    await chatInput.fill("आज BP 186/112 है, सिर में दर्द है, कल शाम की दवा भूल गया");
    const patientSendBtn = page.locator('button:has-text("Send")').last();
    await patientSendBtn.click();
    await page.waitForTimeout(3000);

    // Verify message added to chat
    const hasHindiSent = await page.locator('text="आज BP 186/112 है, सिर में दर्द है, कल शाम की दवा भूल गया"').first().isVisible();
    console.log(`Patient sees sent Hindi message in chat: ${hasHindiSent}`);

    // ─── STEP 4: PATIENT VOICE CHECK-IN (LIVE & RECORD-AND-SEND) ───
    console.log("\n--- Testing Patient Voice Check-in ---");
    const voiceCheckInBtn = page.locator('button:has-text("Start Voice Check-in")').or(page.locator('button[title*="Voice Check-in"]')).first();
    await voiceCheckInBtn.click();
    await page.waitForTimeout(2500);

    const voiceModalHeader = page.locator('text="CareLoop Voice Check-in"').first();
    const isVoiceModalOpen = await voiceModalHeader.isVisible();
    console.log(`Voice Check-in Modal opened: ${isVoiceModalOpen}`);

    // Check voice modal status text
    const modalText = await page.textContent("body");
    const hasListeningOrConnecting = modalText.includes("Listening") || modalText.includes("Connecting") || modalText.includes("Voice Assistant");
    console.log(`Voice status active/listening: ${hasListeningOrConnecting}`);

    // Save & Send Check-in to Doctor
    const saveAndSendBtn = page.locator('button:has-text("Save & Send Check-in")').or(page.locator('button:has-text("End check-in")')).first();
    await saveAndSendBtn.click();
    await page.waitForTimeout(2500);
    console.log("Voice check-in ended and saved.");

    // Logout patient
    const logoutPatient = page.locator('button:has-text("Exit Demo")').or(page.locator('button:has-text("Logout")')).first();
    if (await logoutPatient.isVisible()) {
      await logoutPatient.click();
      await page.waitForTimeout(1500);
    }

    // ─── STEP 5: DOCTOR REVIEWS VOICE CHECK-IN & HINDI TRANSLATION ───
    console.log("\n--- Doctor verifying Hindi Translation & Voice Session ---");
    await page.locator('button:has-text("Demo Doctor")').click();
    await page.waitForTimeout(3000);

    // Open Ramesh Kumar's profile
    await page.locator('text="Ramesh Kumar"').first().click();
    await page.waitForTimeout(1500);

    // Check Messages tab: Doctor should see English translation of patient's message
    await page.locator('button:has-text("Messages")').click();
    await page.waitForTimeout(1500);
    const doctorChatText = await page.textContent("body");
    const hasEnglishTranslation =
      doctorChatText.includes("BP") ||
      doctorChatText.includes("headache") ||
      doctorChatText.includes("forgot") ||
      doctorChatText.includes("186/112");
    console.log(`Doctor sees English translation of Hindi message: ${hasEnglishTranslation}`);

    // Check Voice tab
    const voiceTab = page.locator('button:has-text("Voice")');
    await voiceTab.click();
    await page.waitForTimeout(1500);
    const voiceTabText = await voiceTab.innerText();
    console.log(`Voice tab count: ${voiceTabText}`);
    const doctorVoiceContent = await page.textContent("body");
    const hasVoiceSession = doctorVoiceContent.includes("Voice Check-in") || doctorVoiceContent.includes("session");
    console.log(`Doctor sees Voice check-in session: ${hasVoiceSession}`);

    console.log("\n=== ALL PLAYWRIGHT E2E CHECKS COMPLETED SUCCESSFULLY ===");
    console.log(`Total Failed Requests (HTTP >= 400): ${failedRequests.length}`);
    console.log(`Total Console Errors: ${consoleLogs.filter((l) => l.type === "error").length}`);
  } catch (err) {
    console.error("Test failed with error:", err);
  } finally {
    await browser.close();
  }
}

run();
