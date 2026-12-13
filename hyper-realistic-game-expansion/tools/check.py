"""Browser smoke/visual check. Use with a running app and Python Playwright."""

import sys, time, os
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path("previews")
out.mkdir(exist_ok=True)
args = sys.argv[1:]
with sync_playwright() as p:
    b = p.chromium.launch(
        args=["--no-sandbox", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"]
        + (["--disable-webgl"] if "chart" in args else [])
    )
    w = b.new_page(viewport={"width": 1366, "height": 768}, device_scale_factor=1)
    w.on(
        "console",
        lambda m: (
            print("console", m.type, m.text[:4200], flush=True)
            if m.type in ["warning", "error", "info"]
            else None
        ),
    )
    w.on("pageerror", lambda e: print("ERROR", e, flush=True))
    w.on("response", lambda r: print("HTTP", r.status, r.url, flush=True) if r.status >= 400 else None)
    w.set_default_timeout(60000)
    start = time.monotonic()
    w.goto(os.environ.get("APP_URL", "http://localhost:3000/"), wait_until="networkidle")

    def snap(name, wait=310):
        w.wait_for_timeout(wait)
        w.screenshot(path=str(out / (name + ".jpg")), type="jpeg", quality=93, timeout=50000)
        print(name, round(time.monotonic() - start, 2), flush=True)

    def press(k):
        w.keyboard.press(k)
        w.wait_for_timeout(275)

    if "title" in args:
        snap("menu", 640)
        for a, h, name in [
            (1536, 960, "wide"),
            (390, 844, "phone"),
            (844, 390, "side"),
            (1024, 768, "tablet"),
        ]:
            w.set_viewport_size({"width": a, "height": h})
            snap(name)
        w.set_viewport_size({"width": 1366, "height": 768})
        w.get_by_text("Settings", exact=True).click()
        snap("options")
        press("Escape")
        w.mouse.move(2, 2)
    if any(q in args for q in ["play", "flow", "chart", "ultra"]):
        if "ultra" in args:
            w.get_by_text("Settings", exact=True).click()
            w.locator("select").select_option("Cinematic")
            press("Escape")
        w.get_by_text("New Game", exact=True).click()
        w.mouse.move(5, 5)
        try:
            w.locator(".hud").wait_for(state="visible", timeout=90000)
        except Exception:
            snap("problem")
            print(w.locator("body").inner_text())
            raise
        print(
            "launched",
            round(time.monotonic() - start, 2),
            w.locator(".world canvas").evaluate("(c)=>[c.width,c.height]"),
            flush=True,
        )
        snap("ultra" if "ultra" in args else "chartview" if "chart" in args else "play", 1190)
        if "flow" in args:
            press("m")
            snap("map")
            press("Escape")
            press("i")
            snap("pack")
            press("Escape")
            press("j")
            snap("journal")
            press("Escape")
            press("p")
            snap("pause")
            press("Escape")
            w.keyboard.down("w")
            try:
                w.locator(".action-call").filter(has_text="Talk to Naira").wait_for(
                    state="visible", timeout=46000
                )
            finally:
                w.keyboard.up("w")
            snap("overlook")
            press("e")
            snap("talk")
            w.get_by_text("I will defend the shore").click()
            press("Escape")
            w.get_by_text("Save & quit").click()
            snap("return")
            w.wait_for_timeout(380)
            print(
                "persisted",
                w.evaluate(
                    'async()=>{const res=await (await fetch("/api/journey")).json(); return [res.save?.met,res.save?.z,localStorage.length]}'
                ),
            )
            w.reload(wait_until="networkidle")
            w.get_by_text("Continue", exact=True).click()
            w.locator(".hud").wait_for(state="visible")
            snap("resume")
    b.close()
