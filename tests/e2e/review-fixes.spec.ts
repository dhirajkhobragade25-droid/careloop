import { test, expect } from "@playwright/test";

/**
 * Checks for the 26 Nov 2026 review fixes, with phone-size screenshots:
 * voice typing in the patient chat, clean approval cards, and the page title.
 */

const PHONE = { width: 390, height: 844 };

async function signInPatient(page: import("@playwright/test").Page, code: string, name: string) {
  await page.goto("http://localhost:3000");
  await page.click("text=I am a Patient");
  await page.fill('input[placeholder*="RK6281"]', code);
  await page.fill('input[placeholder*="Ramesh"]', name);
  await page.click('button:has-text("Enter My CareLoop")');
}

test.describe("Review fixes (26 Nov 2026)", () => {
  test("page title is CareLoop, not the Next.js default", async ({ page }) => {
    await page.goto("http://localhost:3000");
    await expect(page).toHaveTitle(/CareLoop/);
  });

  test("patient chat has a voice typing mic in the patient's language", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await signInPatient(page, "AD4829", "Anjali");
    await expect(page.locator("text=Anjali Das").first()).toBeVisible({ timeout: 25000 });
    await page.screenshot({ path: "docs/screenshots/review-patient-home-390px.png" });

    await page.click('button:has-text("Chat")');
    const mic = page.getByTestId("patient-voice-typing");
    await expect(mic).toBeVisible();
    await expect(mic).toHaveAttribute("aria-label", /Bengali/);
    await page.screenshot({ path: "docs/screenshots/review-patient-chat-390px.png" });
  });

  test("doctor approval cards list each reason once", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.addInitScript(() => {
      sessionStorage.setItem("careloop_user_session_v1", JSON.stringify({ role: "doctor", isDemo: true }));
    });
    await page.goto("http://localhost:3000");
    await expect(page.locator("text=Triage Queue").first()).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: "docs/screenshots/review-doctor-queue-390px.png" });

    await page.click('button:has-text("Doctor Approvals")');
    await page.waitForTimeout(500);
    await page.screenshot({ path: "docs/screenshots/review-doctor-approvals-390px.png", fullPage: true });

    const lists = page.locator("ul.list-disc");
    const count = await lists.count();
    for (let i = 0; i < count; i++) {
      const items = (await lists.nth(i).locator("li").allInnerTexts()).map((t) => t.trim().toLowerCase());
      expect(new Set(items).size).toBe(items.length);
    }
    await expect(page.locator("text=agent tools 4")).toHaveCount(0);
  });
});
