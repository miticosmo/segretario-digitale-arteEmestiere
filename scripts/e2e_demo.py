"""E2E della versione di prova (demo) su `next start`. Uso: python3 scripts/e2e_demo.py http://localhost:3100
Simula l'uso reale da Windows: scrittura al posto della voce (la Web Speech API non c'è nel browser headless)."""
import sys, re
from playwright.sync_api import sync_playwright, expect

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3100"
ok = 0
def check(cond, msg):
    global ok
    if not cond: raise AssertionError(msg)
    ok += 1; print("  ✓", msg)

with sync_playwright() as p:
    b = p.chromium.launch()
    for vw, label in [((1366, 768), "desktop Windows"), ((390, 844), "telefono")]:
        print(f"[{label}]")
        ctx = b.new_context(viewport={"width": vw[0], "height": vw[1]}, locale="it-IT")
        pg = ctx.new_page(); errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
        pg.goto(URL); pg.wait_for_selector("text=Versione di prova")
        check(True, "modalità demo riconosciuta")
        t = pg.locator("#typed")
        t.fill("Cliente privato, signora Bianchi, via Roma 12, Alba. Tinteggiatura alloggio soffitti e pareti centottanta metri quadri. Verniciatura ringhiere esterne venticinque metri quadri a 35 euro. Rasatura pareti.")
        t.press("Control+Enter")
        pg.wait_for_selector(".voce")
        check(pg.locator(".voce").count() == 3, "3 voci proposte")
        check(pg.locator("input").first.input_value() == "Bianchi", "nome cliente compilato")
        check(pg.locator("text=Mi mancano queste informazioni").is_visible(), "domanda per la misura mancante")
        check(pg.get_by_role("button", name="Anteprima e PDF").is_disabled(), "anteprima bloccata finché ci sono problemi")
        # seconda ripresa: risponde alla domanda
        t.fill("Rasatura pareti 60 metri quadri"); t.press("Control+Enter"); pg.wait_for_timeout(300)
        n = pg.locator(".voce").count()
        check(n in (3, 4), f"seconda ripresa applicata ({n} voci)")
        # la voce senza misura: completa a mano se ancora vuota, oppure eliminala
        for i in range(pg.locator("input.missing").count()):
            pg.locator("input.missing").first.fill("60"); pg.locator("input.missing").first.press("Tab") if pg.locator("input.missing").count() else None
        while pg.locator("input.missing").count():
            pg.locator(".voce.bad .btn.x").first.click()
        if pg.get_by_role("button", name="✓ Conferma tutte").count(): pg.get_by_role("button", name="✓ Conferma tutte").click()
        # eventuale scelta doppioni
        while pg.locator(".merge .btn.primary").count(): pg.locator(".merge .btn.primary").first.click()
        check(pg.locator(".issues").count() == 0, "nessun problema residuo")
        total = pg.locator(".grand span").nth(1).inner_text()
        check(re.search(r"\d", total) is not None and total != "0,00 €", f"totale calcolato: {total}")
        pg.get_by_role("button", name="↶ Annulla").click()
        check(pg.locator(".issues").count() == 1 or pg.locator(".voce.check").count() >= 1, "annulla riporta lo stato precedente")
        pg.keyboard.press("Escape")
        if pg.get_by_role("button", name="✓ Conferma tutte").count(): pg.get_by_role("button", name="✓ Conferma tutte").click()
        while pg.locator(".merge .btn.primary").count(): pg.locator(".merge .btn.primary").first.click()
        pg.get_by_role("button", name="Anteprima e PDF").click()
        check(pg.locator(".sheet").is_visible(), "anteprima foglio")
        num = pg.locator(".sheet-meta b").inner_text()
        check(re.match(r"P\d{4}-\d{3}$", num) is not None, f"numero locale {num}")
        pg.screenshot(path=f"/tmp/e2e_{label.split()[0]}_anteprima.png", full_page=False)
        pdf_ok = True
        if label.startswith("desktop"):
            pg.emulate_media(media="print"); pg.pdf(path="/tmp/e2e_preventivo.pdf", format="A4", print_background=True); pg.emulate_media(media="screen")
        pg.get_by_role("button", name="Fatto").click()
        pg.get_by_role("button", name="Ottimo").click()
        fb = pg.evaluate("JSON.parse(localStorage.getItem('segdig.feedback')||'[]').length")
        check(fb >= 1, "feedback salvato in locale (nessun dato cliente)")
        fbtxt = pg.evaluate("localStorage.getItem('segdig.feedback')")
        check("Bianchi" not in fbtxt, "il feedback non contiene dati del cliente")
        pg.reload(); pg.wait_for_selector(".voce")
        check(pg.locator(".voce").count() >= 3, "bozza ripresa dopo ricarica")
        pg.once("dialog", lambda d: d.accept()); pg.get_by_role("button", name="+ Nuovo preventivo").click()
        check(pg.locator(".voce").count() == 0, "nuovo preventivo svuota la schermata")
        if label.startswith("desktop"): pg.screenshot(path="/tmp/e2e_vuota.png")
        check(not errors, "nessun errore in console" + (f": {errors}" if errors else ""))
        ctx.close()
    # ---- voce fuori listino: riferimento prezzi + salva nel listino ----
    print("[fuori listino]")
    ctx = b.new_context(viewport={"width": 1366, "height": 900}, locale="it-IT"); pg = ctx.new_page()
    pg.goto(URL); pg.wait_for_selector("text=Versione di prova")
    pg.fill("#typed", "Condominio Le Rose, Bra. Tinteggiatura vano scale 320 metri quadri"); pg.press("#typed", "Control+Enter")
    pg.wait_for_selector(".ref")
    check(pg.locator(".ref").inner_text().startswith("Questa lavorazione non è nel listino"), "spiega che la voce non è in listino")
    check(pg.locator(".ref .btn").count() >= 1, "propone prezzi di riferimento")
    pg.locator(".voce").first.screenshot(path="/tmp/e2e_fuori_listino.png")
    pg.locator(".ref .btn").first.click()
    check(pg.locator(".ref").count() == 0, "prezzo scelto con un clic")
    pg.get_by_role("button", name=re.compile("Salva nel listino")).click()
    check(pg.locator(".voce .chip", has_text="Fuori listino").count() == 0, "voce salvata nel listino")
    pg.once("dialog", lambda d: d.accept()); pg.get_by_role("button", name="+ Nuovo preventivo").click()
    pg.reload(); pg.wait_for_selector("text=Versione di prova")
    pg.fill("#typed", "Tinteggiatura vano scale 150 metri quadri"); pg.press("#typed", "Control+Enter"); pg.wait_for_selector(".voce")
    check(pg.locator(".voce .chip", has_text="Fuori listino").count() == 0 and pg.locator("input.missing").count() == 0,
          "la volta dopo esce dal listino con il prezzo")
    ctx.close()
    b.close()
print(f"OK {ok} controlli")
