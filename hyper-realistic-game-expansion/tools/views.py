"""Capture real, fixed-position gameplay frames through the normal load/save path."""

import os, sys, time, json
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path("previews")
out.mkdir(exist_ok=True)
args = sys.argv[1:]
positions = {
    "town": dict(x=0, z=14, face=-0.4, yaw=0, pitch=0.11, met=True),
    "shore": dict(x=-8, z=-36, yaw=0.27, face=0.27, pitch=0.12, met=True),
    "sail": dict(x=30, z=-96, boat=1, yaw=-2.54, pitch=0.26, face=-2.54, met=True),
    "grove": dict(x=29, z=72, yaw=3.14, face=3.14, pitch=-0.047),
    "night": dict(x=-1, z=12, face=-0.24, yaw=-0.51, pitch=0.17, met=True, sun=21),
    "city": dict(x=486, z=480, yaw=3.68, face=3.68, pitch=0.095, met=True),
    "vista": {},
    "film": {},
    "portrait": {},
    "eyes": {},
    "eyes2": dict(x=-1, z=10, met=True),
}
with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage"])
    w = b.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
    w.set_default_timeout(60000)
    w.on("console", lambda m: print(m.text[:5500], flush=True) if m.type == "error" else None)
    w.on("pageerror", lambda e: print("ERROR", e, flush=True))
    w.add_init_script(
        """(()=>{
 const gl=WebGL2RenderingContext.prototype;
 window.stats={};window.frames=[];
 for(const kind of ['drawElements','drawElementsInstanced','drawArrays','drawArraysInstanced']){
 const raw=gl[kind];gl[kind]=function(...args){let n=kind.includes('Elements')?args[1]:args[2];if(kind.includes('Instanced'))n*=args.at(-1);let key=String(n);window.stats[key]=(window.stats[key]||0)+1;return raw.apply(this,args)};}
 function watch(t){if(Object.keys(window.stats).length>0){let s=Object.entries(window.stats);window.frames.push([Math.floor(t),s.map(a=>a[1]).reduce((a,b)=>a+b),Math.round(s.reduce((a,b)=>a+Number(b[0])*b[1],0)/3),s.map(a=>Number(a[0])/3|0).sort((a,b)=>b-a).slice(0,7)]);window.stats={};}requestAnimationFrame(watch)}requestAnimationFrame(watch);
 })()"""
    )
    url = os.environ.get("APP_URL", "http://localhost:3000/")
    w.goto(url, wait_until="networkidle")

    def session(name):
        start = time.monotonic()
        print("Testing", name, flush=True)
        if name == "portrait":
            w.set_viewport_size({"width": 390, "height": 844})
        w.get_by_text("New Game" if name == "vista" else "Continue", exact=True).click()
        try:
            w.locator(".hud").wait_for(state="visible", timeout=75000)
        except Exception:
            print(w.locator("body").inner_text())
            raise
        print("launch", round(time.monotonic() - start, 2), flush=True)
        w.mouse.move(10, 10)
        w.wait_for_timeout(870)
        w.screenshot(path=str(out / (name + ".jpg")), type="jpeg", quality=95)
        print(
            name,
            "time",
            round(time.monotonic() - start, 2),
            "frames",
            w.evaluate("window.frames.slice(-3)"),
            flush=True,
        )
        w.keyboard.press("p")
        w.wait_for_timeout(90)

    session("vista")
    original = json.loads(w.evaluate("localStorage.getItem('araya.archipelago.v1')"))
    for i, name in enumerate(args):
        changes = positions[name]
        slot = {**original, **changes, "savedAt": original["savedAt"] + (i + 1) * 100000, "seconds": 18}
        w.evaluate(
            "([s,opt])=>{localStorage.setItem('araya.archipelago.v1',JSON.stringify(s));localStorage.setItem('araya.options.v1',JSON.stringify(opt))}",
            [
                slot,
                dict(
                    quality="Cinematic" if name == "film" else "Balanced", first=name.startswith("eyes")
                ),
            ],
        )
        w.reload(wait_until="networkidle")
        session(name)
    b.close()
