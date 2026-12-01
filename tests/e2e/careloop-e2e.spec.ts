import { test, expect } from "@playwright/test";

/** First sign-in shows the DPDP consent popup; accept it so the screen underneath can be used. */
async function acceptConsentIfShown(page: import("@playwright/test").Page) {
  const agree = page.locator('button:has-text("Agree & Continue"), button:has-text("सहमती द्या")').first();
  await agree.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  if (await agree.isVisible().catch(() => false)) {
    await agree.click();
    await expect(agree).toBeHidden({ timeout: 5000 });
  }
}

test.describe("CareLoop Senior Evaluator End-to-End Test Suite", () => {
  // ─── SCENARIO 1: PATIENT DATA PRIVACY & ISOLATION ─────────────────────────
  test("Patient joins with code, sees only own data with zero triage leakage", async ({ page }) => {
    await page.goto("http://localhost:3000");

    // Click 'I am a Patient'
    await page.click("text=I am a Patient");

    // Fill Join Code for Ramesh Kumar
    await page.fill('input[placeholder*="RK6281"]', "RK6281");
    await page.fill('input[placeholder*="Ramesh"]', "Ramesh");
    await page.click('button:has-text("Enter My CareLoop")');

    // Verify patient profile loaded
    await expect(page.locator("text=Ramesh Kumar").first()).toBeVisible({ timeout: 25000 });
    await acceptConsentIfShown(page);

    // CRITICAL CLINICAL PRIVACY CHECKS:
    // 1. Patient MUST NOT see doctor-facing triage score or internal red-flag reasoning
    const triageDoctorBadge = page.locator('span:has-text("TRIAGE: RED"), span:has-text("TRIAGE: AMBER")');
    await expect(triageDoctorBadge).toHaveCount(0);

    // 2. Patient MUST NOT see Test Suggestions card
    const testsCardForDoc = page.locator('text="May be needed this week"');
    await expect(testsCardForDoc).toHaveCount(0);

    // 3. Patient sees their active prescription medicines in Weekly & Family sheet
    await page.click('nav[aria-label="CareLoop sections"] button:has-text("More")');
    await page.click('button:has-text("Weekly & family")');
    await expect(page.locator("text=Telmisartan").first()).toBeVisible();
    await expect(page.locator("text=Amlodipine").first()).toBeVisible();
  });

  // ─── SCENARIO 2: PATIENT MULTILINGUAL CHECK-IN & CHAT ────────────────────
  test("Patient accesses chat and sees sample messages", async ({ page }) => {
    await page.goto("http://localhost:3000");
    await page.click("text=I am a Patient");
    await page.fill('input[placeholder*="RK6281"]', "RK6281");
    await page.fill('input[placeholder*="Ramesh"]', "Ramesh");
    await page.click('button:has-text("Enter My CareLoop")');

    await expect(page.locator("text=Ramesh Kumar").first()).toBeVisible({ timeout: 25000 });
    await acceptConsentIfShown(page);

    // Messages is the first tab and opens by default
    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Messages")');

    // Verify Chat input is visible
    const chatInput = page.locator('input[placeholder*="Hindi, Bengali or English"]');
    await expect(chatInput).toBeVisible();

    // Sample messages are one-tap suggestion chips in a single row (no tap-to-send banner)
    await expect(page.getByRole("button", { name: /186\/112/ })).toBeVisible();
    await expect(page.locator('button:has-text("Tap to Send")')).toHaveCount(0);
  });

  // ─── SCENARIO 3: VOICE CHECK-IN UI & GEMINI LIVE TRIGGER ──────────────────
  test("Patient Voice Check-in trigger opens live modal with safety controls", async ({ page }) => {
    await page.goto("http://localhost:3000");
    await page.click("text=I am a Patient");
    await page.fill('input[placeholder*="RK6281"]', "RK6281");
    await page.fill('input[placeholder*="Ramesh"]', "Ramesh");
    await page.click('button:has-text("Enter My CareLoop")');

    await expect(page.locator("text=Ramesh Kumar").first()).toBeVisible({ timeout: 25000 });
    await acceptConsentIfShown(page);

    // Voice is the second tab
    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Voice")');
    const voiceBannerBtn = page.locator('button:has-text("Start voice check-in")');
    await expect(voiceBannerBtn).toBeVisible();

    // Click to open voice modal
    await voiceBannerBtn.click();

    // Verify Voice Check-in modal appears with safety controls
    await expect(page.locator("text=CareLoop Voice Check-in")).toBeVisible();
    await expect(page.getByRole("button", { name: "End check-in", exact: true })).toBeVisible();
    await expect(page.locator('button:has-text("Prefer text chat?")')).toBeVisible();

    // Close modal
    await page.getByRole("button", { name: "End check-in", exact: true }).click();
  });

  // ─── SCENARIO 4: DOCTOR PORTAL LIVE QUEUE & CLINICAL AUDIT ────────────────
  test("Doctor portal displays triaged patient queue with clean reasons and voice cards", async ({ page }) => {
    // Set doctor session before navigating
    await page.addInitScript(() => {
      sessionStorage.setItem("careloop_user_session_v1", JSON.stringify({ role: "doctor" }));
    });

    await page.goto("http://localhost:3000");

    // Verify Doctor dashboard loaded
    await expect(page.locator("text=Patients").first()).toBeVisible({ timeout: 10000 });

    // Verify queue lists patients
    await expect(page.locator("text=Ramesh Kumar").first()).toBeVisible();
    await expect(page.locator("text=Anjali Das").first()).toBeVisible();

    // Click on Ramesh Kumar to open patient profile modal
    await page.click("text=Ramesh Kumar");

    // Verify Doctor modal tabs
    await expect(page.getByRole("button", { name: "Weekly Review", exact: true })).toBeVisible();
    await expect(page.locator('button:has-text("Tests")').first()).toBeVisible();
    await expect(page.locator('button:has-text("Voice")').first()).toBeVisible();

    // Click on Voice tab
    await page.locator('button:has-text("Voice")').first().click();
    await expect(page.locator("text=Voice Check-in Sessions").first()).toBeVisible();

    // Click on Tests tab
    await page.locator('button:has-text("Tests")').first().click();
    await expect(page.locator("text=Recent Tests")).toBeVisible();
  });

  // ─── SCENARIO 5: RESET DEMO & DAILY ROUND ACTIONS ─────────────────────────
  test("Doctor app contains Reset Demo and Run Daily Round actions", async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("careloop_user_session_v1", JSON.stringify({ role: "doctor" }));
    });

    await page.goto("http://localhost:3000");

    await expect(page.locator("text=Patients").first()).toBeVisible({ timeout: 10000 });

    // Check Run daily round and Reset demo buttons
    const runRoundBtn = page.locator('button:has-text("Run daily round"), button:has-text("Daily Round")');
    await expect(runRoundBtn.first()).toBeVisible();

    const resetDemoBtn = page.locator('button:has-text("Reset demo"), button:has-text("Reset Demo")');
    await expect(resetDemoBtn.first()).toBeVisible();
  });
});
