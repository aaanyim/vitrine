/**
 * Ouvrir une page de la production comme un telephone (AZ 24/12, 21 h 45 : la vitrine d'Alimentation Andre ne s'ouvre
 * pas sur son iPhone 16, meme apres avoir ferme l'application). Lecture seule : aucun compte, aucun secret, aucune
 * ecriture. Ouvre la page avec WebKit (iPhone) et Chromium (Android), deux fois de suite (la seconde avec ce que la
 * premiere a garde : service worker, copies), et dit ce qui casse : erreurs de la page, fichiers refuses, texte montre.
 *
 * Usage : NOM="Alimentation Andre" node scripts/ouvrir-page.mjs   ou   CHEMIN=/mon-commerce node scripts/ouvrir-page.mjs
 */
import { chromium, webkit, devices } from "playwright";
import fs from "node:fs";

const APP = (process.env.APP || "https://app.aaanyim.net").replace(/\/+$/, "");
const API = (process.env.API || "https://api.aaanyim.net/api/v1").replace(/\/+$/, "");
const OUT = process.env.OUT || "captures";
fs.mkdirSync(OUT, { recursive: true });
const mask = (s) => String(s ?? "").replace(/\d{6,}/g, (d) => `${"•".repeat(d.length - 2)}${d.slice(-2)}`);
const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

async function slugFor(name) {
    const url = `${API}/public/marketplace?lang=fr&q=${encodeURIComponent(name)}`;
    const r = await fetch(url, { headers: { Accept: "application/json" } });
    const body = await r.json().catch(() => ({}));
    const d = body?.data ?? body;
    const list = Array.isArray(d) ? d : (d?.content || d?.tenants || d?.shops || d?.results || []);
    const want = fold(name);
    const hit = list.find((x) => fold(x.companyName || x.name).includes(want)) || list[0];
    console.log(`recherche « ${name} » : ${list.length} commerce(s) ; pris : ${hit ? (hit.companyName || hit.name) + " /" + (hit.slug || hit.tenantSlug) : "aucun"}`);
    return hit ? (hit.slug || hit.tenantSlug) : null;
}

async function visit(browserType, device, label, path) {
    const browser = await browserType.launch();
    const context = await browser.newContext({ ...device, serviceWorkers: "allow" });
    const page = await context.newPage();
    const events = [];
    page.on("pageerror", (e) => events.push(`ERREUR PAGE : ${mask(e.message).slice(0, 300)}`));
    page.on("console", (m) => { if (m.type() === "error") events.push(`console : ${mask(m.text()).slice(0, 300)}`); });
    page.on("requestfailed", (r) => events.push(`refuse : ${r.url().replace(APP, "")} (${r.failure()?.errorText})`));
    page.on("response", (r) => {
        if (r.status() >= 400 && (r.url().startsWith(APP) || r.url().startsWith(API))) events.push(`${r.status()} : ${mask(r.url().replace(APP, "").replace(API, "API"))}`);
    });
    for (const round of [1, 2, 3]) {
        events.length = 0;
        const t0 = Date.now();
        try {
            if (round === 3) { await page.goto(APP + "/", { waitUntil: "domcontentloaded", timeout: 45000 }); await page.waitForTimeout(3000); }
            await page.goto(APP + path, { waitUntil: "domcontentloaded", timeout: 45000 });
        } catch (e) { events.push(`ouverture : ${e.message.split("\n")[0]}`); }
        await page.waitForTimeout(12000);
        const text = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
        const sw = await page.evaluate(async () => {
            try { const r = await navigator.serviceWorker?.getRegistration(); return r ? (r.active ? "actif" : "en attente") : "aucun"; } catch { return "?"; }
        }).catch(() => "?");
        const stuck = /ne s.ouvre pas|Recharger la page|Une erreur s.est produite|errorPage\./i.test(text);
        const name = `${OUT}/${label}-${round}.png`;
        await page.screenshot({ path: name, fullPage: false }).catch(() => {});
        console.log(`\n== ${label}, passage ${round}${round === 3 ? " (accueil puis la page)" : round === 2 ? " (avec ce qui est garde)" : ""} : ${stuck ? "BLOQUEE" : "ouverte"} en ${Math.round((Date.now() - t0) / 1000)} s · service worker ${sw} · adresse ${page.url().replace(APP, "")}`);
        console.log(`   texte : ${mask(text.replace(/\s+/g, " ").slice(0, 300))}`);
        for (const e of [...new Set(events)].slice(0, 25)) console.log(`   ${e}`);
    }
    await browser.close();
}

const name = process.env.NOM;
let path = process.env.CHEMIN || "";
if (!path && name) {
    const slug = await slugFor(name);
    if (!slug) { console.log("Commerce introuvable par son nom : donnez CHEMIN."); process.exit(1); }
    path = "/" + slug;
}
if (!path.startsWith("/")) path = "/" + path;
const v = await fetch(`${APP}/version.json?_t=${Date.now()}`, { cache: "no-store" }).then((r) => r.text()).catch((e) => e.message);
console.log(`version en ligne vue d'ici : ${v}`);
console.log(`page : ${path}`);
await visit(webkit, devices["iPhone 15 Pro"], "iphone", path);
await visit(chromium, devices["Pixel 7"], "android", path);
