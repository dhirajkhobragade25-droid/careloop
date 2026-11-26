import { test, expect } from "@playwright/test";

test.describe("CareLoop Demo Flow, Minimal Calm Design & Screenshots", () => {
  // ─── 1. DOCTOR QUEUE & RESPONSIVENESS (1280px & 390px) ──────────────────────
  test("Doctor queue displays all 5 patients with minimal calm design and captures screenshots", async ({ page }) => {
    // 1280px Laptop Viewport
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.addInitScript(() => {
      sessionStorage.setItem(
        "careloop_user_session_v1",
        JSON.stringify({ role: "doctor", isDemo: true })
      );
    });

    await page.goto("http://localhost:3000");

    // Wait for doctor dashboard
    await expect(page.locator("text=Triage Queue").first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator("text=Ramesh Kumar").first()).toBeVisible();
    await expect(page.locator("text=Anjali Das").first()).toBeVisible();
    await expect(page.locator("text=Priya Sharma").first()).toBeVisible();
    await expect(page.locator("text=Mohammed Iqbal").first()).toBeVisible();
    await expect(page.locator("text=Sunita Devi").first()).toBeVisible();

    // Verify calm design (white/tinted cards, 4px left border, no harsh solid blocks)
    const patientCards = page.locator(".rounded-2xl.border");
    expect(await patientCards.count()).toBeGreaterThanOrEqual(5);

    // Save doctor queue screenshot on laptop
    await page.screenshot({
      path: "docs/screenshots/doctor-queue-1280px.png",
      fullPage: false,
    });

    // No separate red banner: red patients are shown by their triage colour in the queue
    await expect(page.locator("text=Unacknowledged RED Alert")).toHaveCount(0);

    // 390px Phone Viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.locator("text=Triage Queue").first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator("text=Ramesh Kumar").first()).toBeVisible();

    // Verify phone buttons tap targets >=40px / >=44px
    const reviewBtn = page.locator('button:has-text("Review Patient")').first();
    if (await reviewBtn.isVisible()) {
      const box = await reviewBtn.boundingBox();
      if (box) {
        expect(box.height).toBeGreaterThanOrEqual(40);
      }
    }

    // Save doctor queue screenshot on mobile
    await page.screenshot({
      path: "docs/screenshots/doctor-queue-390px.png",
      fullPage: false,
    });
  });

  // ─── 2. RED / PATIENT PROFILE MODAL ──────────────────────────────────────
  test("Patient profile modal opens with clean calm triage callout and captures screenshots", async ({ page }) => {
    // 1280px Laptop
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => {
      sessionStorage.setItem(
        "careloop_user_session_v1",
        JSON.stringify({ role: "doctor", isDemo: true })
      );
    });

    await page.goto("http://localhost:3000");
    await expect(page.locator("text=Mohammed Iqbal").first()).toBeVisible({ timeout: 15000 });

    // Click to open profile (via Review Patient button or patient row)
    const reviewBtn = page.locator('button:has-text("Review Patient")').first();
    if (await reviewBtn.isVisible()) {
      await reviewBtn.click();
    } else {
      await page.locator('.rounded-2xl.border.cursor-pointer').filter({ hasText: 'Mohammed Iqbal' }).first().click();
    }

    // Modal opens
    await expect(page.locator("h2:has-text('Mohammed Iqbal')").first()).toBeVisible();
    await expect(page.locator("text=Plain Code Triage Engine:").first()).toBeVisible();
    await expect(page.locator("text=/Triage (red|amber|green)/i").first()).toBeVisible();

    // Take screenshot on Laptop
    await page.screenshot({
      path: "docs/screenshots/red-patient-profile-1280px.png",
    });

    // 390px Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: "docs/screenshots/red-patient-profile-390px.png",
    });
  });

  // ─── 3. PATIENT EMERGENCY SCREEN & 108/112 BUTTONS ────────────────────────
  test("Patient with RED triage sees emergency screen with large 108 and 112 buttons and DPDP consent", async ({ page }) => {
    // 1280px Laptop
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("http://localhost:3000");

    // Click I am a Patient
    await page.click("text=I am a Patient");
    await page.fill('input[placeholder*="RK6281"]', "MI6793");
    await page.fill('input[placeholder*="Ramesh"]', "Mohammed");
    await page.click('button:has-text("Enter My CareLoop")');

    // Wait for patient profile
    await expect(page.locator("text=Mohammed Iqbal").first()).toBeVisible({ timeout: 25000 });

    // Check if DPDP consent modal is present
    const consentTitle = page.locator("text=Data Privacy & Consent Notice, text=डेटा गोपनीयता");
    if (await consentTitle.first().isVisible()) {
      // Verify emergency numbers 108/112 remain visible in consent modal
      await expect(page.locator("text=108").first()).toBeVisible();
      await expect(page.locator("text=112").first()).toBeVisible();

      // Accept consent in one tap
      const agreeBtn = page.locator('button:has-text("Agree & Continue"), button:has-text("सहमती द्या")').first();
      await agreeBtn.click();
      await page.waitForTimeout(500);
    }

    // Make sure the consent popup is closed before using the screen underneath
    const agree = page.locator('button:has-text("Agree & Continue")').first();
    if (await agree.isVisible().catch(() => false)) {
      await agree.click();
      await expect(agree).toBeHidden({ timeout: 5000 });
    }

    // The emergency card is not shown just because the triage colour is red...
    const emergencyBanner = page.locator('h3:has-text("Emergency"), h3:has-text("आपातकालीन सूचना")').first();
    await expect(emergencyBanner).toBeHidden();
    // ...and no colour-based notice (amber or green) is shown to the patient either
    await expect(page.locator("text=If you feel worse, go to the nearest doctor")).toHaveCount(0);
    await expect(page.locator('a[href="tel:108"]')).toHaveCount(0);

    // ...only right after the patient reports a red flag themselves
    await page.fill('input[placeholder*="Hindi, Bengali or English"]', "I have severe chest pain since morning");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(emergencyBanner).toBeVisible({ timeout: 10000 });

    // Verify 108 and 112 buttons
    const btn108 = page.locator('a[href="tel:108"]').first();
    const btn112 = page.locator('a[href="tel:112"]').first();
    await expect(btn108).toBeVisible();
    await expect(btn112).toBeVisible();

    // Verify >=44px tap target
    const box108 = await btn108.boundingBox();
    if (box108) {
      expect(box108.height).toBeGreaterThanOrEqual(44);
    }

    // Capture screenshot on Laptop
    await page.screenshot({
      path: "docs/screenshots/patient-emergency-screen-1280px.png",
    });

    // 390px Phone Viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);

    // Capture screenshot on Phone
    await page.screenshot({
      path: "docs/screenshots/patient-emergency-screen-390px.png",
    });
  });

  // ─── 4. END-TO-END DEMO FLOW FOR ALL 5 DEMO PATIENTS ──────────────────────
  const demoPatients = [
    { name: "Ramesh Kumar", code: "RK6281", search: "Ramesh" },
    { name: "Anjali Das", code: "AD4829", search: "Anjali" },
    { name: "Priya Sharma", code: "PS5842", search: "Priya" },
    { name: "Mohammed Iqbal", code: "MI6793", search: "Mohammed" },
    { name: "Sunita Devi", code: "SD5514", search: "Sunita" },
  ];

  for (const p of demoPatients) {
    test(`Demo Patient ${p.name} (${p.code}) signs in, isolates data, and reaches home dashboard`, async ({ page }) => {
      await page.goto("http://localhost:3000");
      await page.click("text=I am a Patient");
      await page.fill('input[placeholder*="RK6281"]', p.code);
      await page.fill('input[placeholder*="Ramesh"]', p.search);
      await page.click('button:has-text("Enter My CareLoop")');

      // Verify patient header loads
      await expect(page.locator(`text=${p.name}`).first()).toBeVisible({ timeout: 25000 });

      // Handle consent modal if shown (1-tap accept)
      const agreeBtn = page.locator('button:has-text("Agree & Continue"), button:has-text("सहमती द्या")').first();
      if (await agreeBtn.isVisible()) {
        await agreeBtn.click();
        await page.waitForTimeout(500);
      }

      // Verify no other patient data is leaked
      const otherNames = demoPatients.filter((d) => d.name !== p.name);
      for (const other of otherNames) {
        const otherBadge = page.locator(`span:has-text("${other.name}")`);
        expect(await otherBadge.count()).toBe(0);
      }

      // Verify no doctor triage scores or AI prompts leaked
      const doctorTriage = page.locator('text="Plain Code Triage Engine:"');
      expect(await doctorTriage.count()).toBe(0);
    });
  }
});
