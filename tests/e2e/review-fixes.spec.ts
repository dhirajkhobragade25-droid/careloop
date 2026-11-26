import { test, expect } from "@playwright/test";

/**
 * Checks for the 26 Nov 2026 review fixes, with phone-size screenshots:
 * voice typing in the patient chat, clean approval cards, and the page title.
 */

const PHONE = { width: 390, height: 844 };

/** First sign-in shows the DPDP consent popup; accept it so the screen underneath can be used. */
async function acceptConsentIfShown(page: import("@playwright/test").Page) {
  const agree = page.locator('button:has-text("Agree & Continue"), button:has-text("सहमती द्या")').first();
  await agree.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  if (await agree.isVisible().catch(() => false)) {
    await agree.click();
    await expect(agree).toBeHidden({ timeout: 5000 });
  }
}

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
    await acceptConsentIfShown(page);
    await page.screenshot({ path: "docs/screenshots/review-patient-home-390px.png" });

    // On first view, the chat mic and Send button are tappable: not hidden under the floating tab bar
    for (const target of [page.getByTestId("patient-voice-typing"), page.getByRole("button", { name: "Send", exact: true })]) {
      await expect(target).toBeVisible();
      const hitsItself = await target.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!top && (top === el || el.contains(top));
      });
      expect(hitsItself).toBe(true);
    }

    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Messages")');
    const mic = page.getByTestId("patient-voice-typing");
    await expect(mic).toBeVisible();
    await expect(mic).toHaveAttribute("aria-label", /Bengali/);
    await mic.scrollIntoViewIfNeeded();
    await page.screenshot({ path: "docs/screenshots/review-patient-chat-390px.png" });

    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Voice")');
    await expect(page.locator('button:has-text("Start voice check-in")')).toBeVisible();
    // Only the Voice tab is marked as the current one
    await expect(page.locator('nav[aria-label="CareLoop sections"] [aria-current="page"]')).toHaveCount(1);
    await expect(page.locator('nav[aria-label="CareLoop sections"] [aria-current="page"]')).toHaveText(/Voice/);
    await page.waitForTimeout(400);
    await page.screenshot({ path: "docs/screenshots/review-patient-voice-390px.png" });

    // Patients have no language switch: no "See English" anywhere
    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Messages")');
    await expect(page.locator('button:has-text("See English")')).toHaveCount(0);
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

    // Report anything wider than the phone screen (sideways scrolling)
    const wide = await page.evaluate(() => {
      const out: string[] = [];
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        const r = (el as HTMLElement).getBoundingClientRect();
        if (r.right > window.innerWidth + 1 && r.width > 0) {
          const e = el as HTMLElement;
          out.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 80)} right=${Math.round(r.right)} text=${(e.innerText || "").slice(0, 40).replace(/\s+/g, " ")}`);
        }
      }
      return out.slice(0, 12);
    });
    console.log("WIDE ELEMENTS:\n" + wide.join("\n"));
  });
  test("Hindi patient: safety card only after their own red flag, only on Messages, and it can be closed", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await signInPatient(page, "RK6281", "Ramesh");
    await expect(page.locator("text=Ramesh Kumar").first()).toBeVisible({ timeout: 25000 });
    await acceptConsentIfShown(page);

    const card = page.getByTestId("patient-emergency-card");
    await expect(card).toHaveCount(0);

    await page.fill('input[placeholder*="Hindi, Bengali or English"]', "सीने में दर्द हो रहा है और सांस फूल रही है");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(card).toBeVisible({ timeout: 10000 });
    await expect(card.locator("h3")).toHaveText("आपातकालीन सूचना");
    await expect(card.locator('a[href="tel:108"]')).toBeVisible();
    await page.waitForTimeout(400);
    await card.screenshot({ path: "docs/screenshots/review-emergency-card-hindi-390px.png" });
    await page.screenshot({ path: "docs/screenshots/review-emergency-page-hindi-390px.png" });

    // Not on the other tabs
    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Voice")');
    await expect(card).toHaveCount(0);
    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Messages")');
    await expect(card).toBeVisible();

    // The patient can close it; switching tabs does not bring it back
    await card.getByRole("button", { name: "ठीक है" }).click();
    await expect(card).toHaveCount(0);
    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Voice")');
    await page.click('nav[aria-label="CareLoop sections"] button:has-text("Messages")');
    await expect(card).toHaveCount(0);
  });
});
