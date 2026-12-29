"""Check the model metrics against the downloaded series and inspect report links."""
import csv
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

def run(browser, url, output=None):
    ctx = browser.new_context(viewport={"width":1366,"height":920}, accept_downloads=True)
    p = ctx.new_page()
    p.set_default_timeout(90000)
    errors = []
    p.on("pageerror", lambda exc: errors.append(str(exc)))
    p.on("response", lambda r: errors.append((r.status, r.url)) if r.status >= 400 else None)
    url = url.split("#", 1)[0]
    p.goto(url+"#model")
    card = p.locator(".modelStats > div").filter(has_text="Максимум сигнала")
    def check_series():
        with p.expect_download() as downloaded:
            p.click("#csv")
        with downloaded.value.path().open(encoding="utf-8",newline="") as f:
            data = list(csv.DictReader(f))
        assert len(data)==2000
        for label, fn, field in [("Минимум сигнала", min, "voltage_v"),
                                 ("Максимум сигнала", max, "voltage_v"),
                                 ("Минимум EMA", min, "ema_v")]:
            row = fn(data, key=lambda a:float(a[field]))
            stat = p.locator(".modelStats > div").filter(has_text=label)
            v = f"{float(row[field]):.4f} В".replace(".",",")
            t = f"при t = {float(row['time_s']):.2f} с".replace(".",",")
            assert stat.locator("b").inner_text()==v
            assert stat.locator("small").inner_text()==t
        print("PASS CSV comparison",card.inner_text().replace("\n"," "))
    card.filter(has_text="14,4331 В").wait_for()
    assert "16,16 с" in card.inner_text()
    assert "5,04 с" in p.inner_text(".modelStats")
    p.wait_for_selector("#zoom .main-svg")
    p.evaluate("""() => {
        window.addEventListener("beforeprint", () => {
            const layers = [...document.querySelectorAll(".plot .svg-container > svg.main-svg")];
            window.fitForPrint = layers.length > 0 && layers.every(layer =>
                layer.viewBox.baseVal.width === Number(layer.getAttribute("width")) &&
                layer.viewBox.baseVal.height === Number(layer.getAttribute("height")));
        }, {once: true});
    }""")
    pdf = p.pdf(format="A4", print_background=True,
                margin={x:"10mm" for x in ("top","bottom","left","right")})
    assert pdf.startswith(b"%PDF") and p.evaluate("window.fitForPrint")
    assert not p.locator(".plot .svg-container > svg.main-svg[viewBox]").count()
    print("PASS print scaling and screen layout restoration")
    if output:
        p.screenshot(path=output/"desktop.png")
        (output/"model.pdf").write_bytes(pdf)
    check_series()
    p.fill("[name=seed]","43")
    p.wait_for_function('!document.querySelector(".modelStats").innerText.includes("14,4331 В")')
    check_series()
    for name in ["sigma","rest","low","high"]:
        p.fill("[name="+name+"]", "0" if name=="sigma" else "12")
    card.filter(has_text="12,0000 В").wait_for()
    assert "0,00 с" in card.inner_text()
    check_series()
    p.click("#settings button[type=reset]")
    card.filter(has_text="14,4331 В").wait_for()
    p.click(".sourceLink")
    p.wait_for_selector("#about details[open]")
    for gallery in p.locator(".plans").all():
        gallery.scroll_into_view_if_needed()
    p.wait_for_function('''document.querySelectorAll(".plans img").length === 11 &&
        [...document.querySelectorAll(".plans img")].every(i => i.naturalWidth>0 && i.src===i.parentElement.href)''')
    if output: p.locator("#about").screenshot(path=output/"about.png")
    p.click("#about summary")
    p.wait_for_function("location.hash === '#model'")
    p.goto(url+"#about")
    p.wait_for_selector("#about details[open]")
    p.reload()
    p.wait_for_selector("#about details[open]")
    card.filter(has_text="14,4331 В").wait_for()
    for width in [1366,1024,900,768,390,320]:
        p.set_viewport_size({"width":width,"height":844})
        p.wait_for_timeout(350)
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"),width
        assert p.evaluate("[...document.querySelectorAll('.modelStats > div')].every(e=>e.scrollWidth<=e.clientWidth)"),width
        if output and width in [320,390,1024]:
            p.locator(".modelStats").screenshot(path=output/("stats%d.png"%width))
    assert not errors,errors
    print("PASS reset, 11 report images, deep link, 6 viewport sizes")
    ctx.close()

if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("BROWSER"))
        run(browser,sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:8752/",
            Path(sys.argv[2]) if len(sys.argv)>2 else None)
        browser.close()
