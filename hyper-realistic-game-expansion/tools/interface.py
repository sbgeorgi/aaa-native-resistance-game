"""UI transaction and small-screen regression checks using chart mode for speed."""

import os, json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

out = Path("previews")
out.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--disable-webgl"])
    page = browser.new_page(viewport={"width": 1216, "height": 768})
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    url = os.environ.get("APP_URL", "http://localhost:3000/")
    page.goto(url, wait_until="networkidle")
    press = page.keyboard.press

    def click(text):
        page.get_by_text(text, exact=True).first.click()

    def check(text):
        expect(page.get_by_text(text, exact=False).first).to_be_visible()

    def snap(name):
        page.wait_for_timeout(430)
        page.screenshot(path=str(out / (name + ".jpg")), type="jpeg", quality=94)

    click("Controls")
    click("Touch")
    check("Spirit abilities")
    press("Escape")
    click("Settings")
    page.get_by_role("switch", name="Show frame rate").click()
    click("Gameplay")
    page.get_by_role("switch", name="Invert vertical look").click()
    press("Escape")
    click("New Game")
    page.locator(".hud").wait_for()
    check("FPS")
    page.wait_for_timeout(570)
    base = json.loads(page.evaluate("localStorage.getItem('araya.archipelago.v1')"))

    def begin(x, z):
        press("p")
        click("Save & quit")
        page.wait_for_timeout(520)
        page.evaluate(
            "([x,z])=>{let a=JSON.parse(localStorage.getItem('araya.archipelago.v1'));Object.assign(a,{x,z,met:true,boat:-1,savedAt:Date.now()+2000});localStorage.setItem('araya.archipelago.v1',JSON.stringify(a))}",
            [x, z],
        )
        page.reload(wait_until="networkidle")
        click("Continue")
        page.locator(".hud").wait_for()
        page.wait_for_timeout(630)

    begin(-6, 4)
    press("e")
    check("Storehouse")
    click("Store")
    check("1 wild guava stored.")
    page.get_by_role("button", name="Storehouse", exact=True).click()
    click("Withdraw")
    check("1 wild guava withdrawn.")
    press("Escape")
    begin(8, 5)
    press("e")
    check("Village market")
    press("Escape")
    begin(29, 82)
    press("e")
    check("Stormsong unlocked")
    press("3")
    press("i")
    check("Stormsong")
    press("Escape")
    begin(-9, -50)
    press("e")
    check("Disembark")
    press("e")
    check("Board canoe")
    press("m")
    page.get_by_role("button", name="Aroa", exact=True).click()
    click("Track port")
    check("Custom waypoint")
    press("m")
    click("Clear waypoint")
    press("Escape")
    press("p")
    click("Save & quit")
    click("New Game")
    click("Cancel")
    click("Continue")
    page.locator(".hud").wait_for()
    page.wait_for_timeout(510)
    page.evaluate("localStorage.removeItem('araya.archipelago.v1')")
    page.reload(wait_until="networkidle")
    check("Continue")
    print("Options, storage, market, gate, sailing, chart, database-only resume OK", flush=True)
    phone = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    phone.on("pageerror", lambda err: errors.append(str(err)))
    phone.goto(url, wait_until="networkidle")
    phone.get_by_text("New Game", exact=True).tap()
    phone.locator(".thumb").wait_for()
    rect = phone.locator(".thumb").bounding_box()
    x = rect["x"] + rect["width"] * 0.5
    y = rect["y"] + rect["height"] * 0.5
    phone.mouse.move(x, y)
    phone.mouse.down()
    phone.mouse.move(x, y - 34)
    phone.locator(".action-call").filter(has_text="Talk to Naira").wait_for()
    phone.mouse.up()
    phone.locator(".action-call").tap()
    phone.locator(".speech").wait_for()
    phone.wait_for_timeout(330)
    phone.screenshot(path=str(out / "portrait-talk.jpg"))
    phone.get_by_text("I will defend the shore").tap()
    phone.get_by_label("Satchel").tap()
    phone.locator(".slots").wait_for()
    phone.wait_for_timeout(330)
    phone.screenshot(path=str(out / "portrait-pack.jpg"))
    print("Touch layout and dialogue OK", flush=True)
    assert not errors, errors
    browser.close()
