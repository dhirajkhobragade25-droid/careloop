"""Films the live CareLoop demo as JPEG frames for the BUILD 2036 demo video.

Uses only the fictional demo patients. Writes frames and a log to OUT_DIR.
"""
import json
import os
import time

from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "https://careloop-plum.vercel.app")
OUT = os.environ.get("OUT_DIR", "demo-out")
os.makedirs(f"{OUT}/frames", exist_ok=True)
LOG = []
STATE = {}
N = [0]
T0 = time.time()

RED_FLAG = "Seene mein dard ho raha hai aur saans phool rahi hai"


def note(msg):
    LOG.append({"t": round(time.time() - T0, 1), "note": msg})
    print(msg, flush=True)


SCROLL_JS = """() => { document.querySelectorAll('*').forEach(el => { const s = getComputedStyle(el);
  if (el === document.documentElement || el === document.body || el.clientHeight >= window.innerHeight * 0.9) return;
  if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 10) el.scrollTop = el.scrollHeight; }); }"""


def snap(page, name, el=None):
    N[0] += 1
    path = f"{OUT}/frames/{N[0]:03d}_{name}.jpg"
    try:
        (el or page).screenshot(path=path, type="jpeg", quality=92)
        buttons = page.locator("button:visible").all_inner_texts()[:60]
        LOG.append({"t": round(time.time() - T0, 1), "frame": path, "buttons": [b.strip()[:60] for b in buttons]})
    except Exception as e:  # keep filming even if one shot fails
        note(f"snap {name} failed: {e}")


def step(name, fn):
    try:
        fn()
        note(f"ok: {name}")
    except Exception as e:
        note(f"FAILED: {name}: {str(e)[:300]}")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
        doc_ctx = browser.new_context(viewport={"width": 1440, "height": 810}, device_scale_factor=4 / 3, timezone_id="Asia/Kolkata", locale="en-IN",
                                      reduced_motion="reduce")
        pat_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, timezone_id="Asia/Kolkata", locale="en-IN",
                                      has_touch=True, permissions=["microphone"], reduced_motion="reduce")
        doc = doc_ctx.new_page()
        pat = pat_ctx.new_page()

        # ---- Doctor sign-in (demo) ----
        def doc_login():
            doc.goto(BASE, wait_until="domcontentloaded", timeout=60000)
            doc.locator("text=Demo Doctor").wait_for(timeout=60000)
            time.sleep(2)
            snap(doc, "doc_landing")
            doc.click("text=Demo Doctor")
            doc.locator("text=Triage Queue").first.wait_for(timeout=30000)
            time.sleep(3)
            doc.on("dialog", lambda d: d.accept())
            doc.locator('button:has-text("Reset Demo"):visible').last.click()
            note("reset demo clicked")
            for _ in range(20):
                if doc.locator("text=Resetting").count() > 0:
                    break
                time.sleep(0.5)
            for _ in range(120):
                if doc.locator("text=Resetting").count() == 0:
                    break
                time.sleep(2)
            note("reset finished")
            doc.wait_for_load_state("domcontentloaded")
            time.sleep(5)
            doc.locator("text=Triage Queue").first.wait_for(timeout=120000)
            doc.locator("text=Mohammed Iqbal").first.wait_for(timeout=120000)
            doc.locator("text=Sunita Devi").first.wait_for(timeout=60000)
            time.sleep(6)
            snap(doc, "doc_queue_before")
        step("doctor login", doc_login)

        # ---- Patient sign-in (demo, Ramesh Kumar) ----
        def pat_login():
            pat.goto(BASE, wait_until="domcontentloaded", timeout=60000)
            pat.locator("text=Demo Patient").wait_for(timeout=60000)
            time.sleep(2)
            snap(pat, "pat_landing")
            pat.click("text=Demo Patient")
            time.sleep(3)
            agree = pat.locator('button:has-text("Agree & Continue")').first
            if agree.is_visible():
                snap(pat, "pat_consent")
                agree.click()
                time.sleep(2)
            pat.locator('nav[aria-label="CareLoop sections"]').wait_for(timeout=30000)
            time.sleep(3)
            snap(pat, "pat_messages")
        step("patient login", pat_login)

        def tab(name):
            pat.click(f'nav[aria-label="CareLoop sections"] button:has-text("{name}")')
            time.sleep(2.5)

        def pat_tour():
            tab("Medicines")
            snap(pat, "pat_medicines")
            taken = pat.locator('button:has-text("Taken"):enabled').first
            if taken.is_visible():
                taken.click()
                time.sleep(2.5)
                snap(pat, "pat_medicines_ticked")
            tab("Readings")
            snap(pat, "pat_readings")
            pat.mouse.wheel(0, 700)
            time.sleep(1.5)
            snap(pat, "pat_readings_scrolled")
            tab("More")
            pat.click('button:has-text("Weekly & family")')
            time.sleep(3)
            snap(pat, "pat_weekly")
            tab("Voice")
            snap(pat, "pat_voice")
        step("patient tour", pat_tour)

        def pat_voice():
            pat.click('button:has-text("Start voice check-in")')
            time.sleep(7)
            snap(pat, "pat_voice_live")
            end = pat.get_by_role("button", name="End check-in", exact=True)
            if end.is_visible():
                end.click()
                time.sleep(2)
            snap(pat, "pat_voice_after")
        step("patient voice", pat_voice)

        # ---- Doctor: patient profile, weekly review, tests, agent (before the red flag) ----
        def doc_profile():
            doc.locator("text=Ramesh Kumar").first.click()
            time.sleep(4)
            snap(doc, "doc_profile_messages")
            for t in ["Weekly Review", "Reports Brief", "Tests", "Agent Log"]:
                btn = doc.locator(f'button:has-text("{t}")').last
                if btn.is_visible():
                    btn.click()
                    time.sleep(4)
                    snap(doc, "doc_profile_" + t.lower().replace(" ", "_"))
                    if t == "Weekly Review":
                        for k in range(3):
                            doc.mouse.wheel(0, 550)
                            time.sleep(1.5)
                            snap(doc, f"doc_profile_weekly_scrolled_{k}")
        step("doctor profile tabs", doc_profile)

        def doc_agent():
            doc.click('button:has-text("Run Agent Now")')
            time.sleep(2)
            snap(doc, "doc_agent_running")
            for _ in range(45):
                if doc.locator("text=Running Agent...").count() == 0:
                    break
                time.sleep(2)
            time.sleep(3)
            snap(doc, "doc_agent_done")
            doc.reload(wait_until="domcontentloaded")
            doc.locator("text=Triage Queue").first.wait_for(timeout=60000)
            time.sleep(5)
            snap(doc, "doc_queue_ready")
        step("doctor agent", doc_agent)

        # ---- Red flag typed in romanized Hindi ----
        def red_flag():
            tab("Messages")
            # Close an emergency card left from an earlier run, so the typing starts from a calm screen
            ok_btn = pat.get_by_role("button", name="ठीक है")
            if ok_btn.count() and ok_btn.first.is_visible():
                ok_btn.first.click()
                time.sleep(1.5)
                note("closed an earlier emergency card")
            pat.evaluate(SCROLL_JS)
            box = pat.locator('input[placeholder*="Hindi, Bengali or English"]').first
            box.click()
            snap(pat, "pat_type_00")
            words = RED_FLAG.split(" ")
            for i in range(len(words)):
                box.fill(" ".join(words[: i + 1]))
                snap(pat, f"pat_type_{i + 1:02d}")
            pat.get_by_role("button", name="Send", exact=True).click()
            for i, wait in enumerate([0.4, 1.0, 2.0, 4.0]):
                time.sleep(wait)
                pat.evaluate("document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0)")
                time.sleep(0.2)
                snap(pat, f"pat_after_send_{i}")
            STATE["from_doctor"] = pat.locator("text=From your doctor").count()
        step("red flag", red_flag)

        # ---- Doctor sees it: wait until Ramesh turns red ----
        def doc_after():
            snap(doc, "doc_queue_after_0")
            card = doc.locator(".rounded-2xl.border").filter(has_text="Ramesh Kumar").first
            for k in range(40):
                if card.is_visible() and "Urgent" in card.inner_text():
                    note(f"Ramesh urgent after ~{k * 2}s")
                    break
                time.sleep(2)
            time.sleep(4)
            doc.evaluate("window.scrollTo(0, 0)")
            snap(doc, "doc_queue_after")
            if card.is_visible():
                snap(doc, "doc_ramesh_card", el=card)
        step("doctor queue after", doc_after)

        def doc_reply():
            doc.click('button:has-text("Doctor Approvals")')
            time.sleep(3)
            snap(doc, "doc_approvals")
            card = doc.locator("div").filter(has_text="Ramesh Kumar").filter(has_text="chest pain").filter(
                has=doc.locator('button:has-text("Go to hospital now / Call 108")')).last
            card.scroll_into_view_if_needed()
            time.sleep(1)
            snap(doc, "doc_approval_ramesh")
            snap(doc, "doc_approval_ramesh_card", el=card)
            card.locator('button:has-text("Go to hospital now / Call 108")').first.click()
            time.sleep(2)
            for _ in range(40):
                if doc.locator("text=Sending...").count() == 0 and doc.locator("text=Translating and sending").count() == 0:
                    break
                time.sleep(1.5)
            time.sleep(2)
            snap(doc, "doc_after_reply")
            done = doc.locator("div").filter(has_text="Resolved by").filter(has_text="chest pain").last
            if done.count() and done.is_visible():
                done.scroll_into_view_if_needed()
                time.sleep(1)
                snap(doc, "doc_resolved_card", el=done)
        step("doctor reply", doc_reply)

        def pat_hears():
            before = STATE.get("from_doctor", 0)
            for _ in range(40):
                if pat.locator("text=From your doctor").count() > before:
                    break
                time.sleep(1.5)
            note(f"from-doctor count {before} -> {pat.locator('text=From your doctor').count()}")
            time.sleep(2)
            ok_btn = pat.get_by_role("button", name="ठीक है")
            if ok_btn.count() and ok_btn.first.is_visible():
                snap(pat, "pat_reply_arrived")
                ok_btn.first.click()
                time.sleep(1.5)
            pat.evaluate(SCROLL_JS)
            time.sleep(1)
            snap(pat, "pat_from_doctor")
        step("patient hears back", pat_hears)

        def doc_weekly_list():
            doc.click('button:has-text("Weekly Reviews")')
            time.sleep(4)
            snap(doc, "doc_weekly_reviews")
        step("doctor weekly reviews", doc_weekly_list)

        browser.close()

    with open(f"{OUT}/log.json", "w") as f:
        json.dump(LOG, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
