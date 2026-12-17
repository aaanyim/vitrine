/**
 * Verifier les liens et les QR d'AAANYIM sur la production (AZ 17/12, 11 h 13 : « On doit s'assurer que tous les
 * liens, tous les QR codes marchent »). Lecture seule : aucun compte, aucun secret, aucune ecriture.
 *
 * Une ligne par sorte de lien (codes de docs/liens-et-qr.json de l'application) : on ouvre une vraie adresse d'un
 * commerce public (jamais un lien prive d'un vrai client : un jeton invente pour les liens prives, la page doit dire
 * « introuvable » elle-meme), on suit les redirections et on verifie qu'on arrive sur une vraie page (pas la 404 de
 * l'application, pas « errorPage. »). Un QR se verifie en lisant l'image servie par le serveur (scripts/lire-qr.py).
 * Les ecrans du gerant et du proprietaire : sans session, ils doivent mener a la connexion, jamais a la 404.
 *
 * Usage : node scripts/verifier-liens.mjs [APP=https://app.aaanyim.net API=https://api.aaanyim.net/api/v1]
 * Aucun numero n'est ecrit au journal (les chiffres de wa.me sont masques).
 */
import { chromium, devices } from "playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const APP = (process.env.APP || "https://app.aaanyim.net").replace(/\/+$/, "");
const API = (process.env.API || "https://api.aaanyim.net/api/v1").replace(/\/+$/, "");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "liens-"));
const ANDROID_UA = devices["Pixel 7"].userAgent;
const FAKE = "verif-0000-introuvable";
/** Sortes notees cassees dans docs/liens-et-qr.json (« broken ») : dites, sans faire echouer la verification. */
const KNOWN_BROKEN = new Set(["QUOTE_VIEW", "GROUP_BUY"]);

const rows = [];
const mask = (s) => String(s ?? "").replace(/\d{5,}/g, (d) => `${"•".repeat(d.length - 2)}${d.slice(-2)}`);
function note(code, what, ok, detail = "") {
    rows.push({ code, what, ok, detail: mask(detail) });
    console.log(`${ok ? "ok    " : KNOWN_BROKEN.has(code) ? "connu " : "CASSE "} ${code.padEnd(16)} ${what}${detail ? ` -> ${mask(detail)}` : ""}`);
}

async function json(url, headers = {}) {
    const r = await fetch(url, { headers: { Accept: "application/json", ...headers } });
    const body = await r.json().catch(() => ({}));
    return body?.data ?? body;
}

async function download(url, name) {
    const r = await fetch(url);
    if (!r.ok) return { status: r.status, file: null, type: r.headers.get("content-type") };
    const file = path.join(TMP, name);
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    return { status: r.status, file, type: r.headers.get("content-type") };
}

function readQr(file) {
    try {
        return execFileSync("python3", ["-I", path.resolve("scripts/lire-qr.py"), file], { encoding: "utf8" }).trim();
    } catch {
        return "";
    }
}

async function redirectOf(url, ua) {
    const r = await fetch(url, { redirect: "manual", headers: ua ? { "User-Agent": ua } : {} });
    return { status: r.status, location: r.headers.get("location") || "" };
}

/** La page montree a une personne : texte, adresse finale, et si c'est la 404 de l'application. */
async function look(page, address) {
    let error = "";
    const read = () => page.evaluate(() => document.body?.innerText || "").catch(() => "");
    try {
        await page.goto(address, { waitUntil: "domcontentloaded", timeout: 30000 });
    } catch (e) {
        error = String(e?.message || e).split("\n")[0];
    }
    // La page peut changer d'adresse en chemin (connexion, vitrine) : on relit jusqu'a voir du texte, 30 s au plus
    for (let waited = 0; waited < 30000 && !error; waited += 1000) {
        await page.waitForTimeout(1000);
        if ((await read()).trim().length > 30) break;
    }
    await page.waitForTimeout(1500);
    const text = await read();
    const notFound = /errorPage\./.test(text)
        || (/\b404\b/.test(text) && /(Page introuvable|Page not found|n'existe pas|does not exist)/i.test(text));
    return { url: page.url(), text, notFound, empty: text.trim().length < 20, error };
}

async function checkPage(context, code, address, { expect } = {}) {
    const page = await context.newPage();
    try {
        const r = await look(page, `${APP}${address}`);
        const finalPath = r.url.replace(APP, "");
        let ok = !r.notFound && !r.empty && !r.error;
        let detail = finalPath !== address ? `arrive sur ${finalPath}` : "";
        if (r.notFound) detail = `page 404 (${finalPath})`;
        else if (r.empty) detail = `page vide (${finalPath})`;
        else if (r.error) detail = r.error;
        if (ok && expect && !expect.test(finalPath)) {
            ok = false;
            detail = `attendu ${expect}, arrive sur ${finalPath}`;
        }
        note(code, address, ok, detail);
        return r;
    } finally {
        await page.close();
    }
}

async function inBatches(items, size, fn) {
    for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

async function main() {
    console.log(`Liens et QR : ${APP} (serveur ${API})`);
    // 1. Un commerce public de la marketplace
    let shops = (await json(`${API}/public/marketplace?lang=fr`, { "X-Device-Country": "CM" }))?.tenants || [];
    if (!shops.length) shops = (await json(`${API}/public/marketplace?lang=fr`))?.tenants || [];
    const shop = shops.find((s) => s.slug && s.tenantId);
    if (!shop) {
        note("STOREFRONT", "commerce public", false, "aucun commerce dans /public/marketplace");
        return finish();
    }
    console.log(`Commerce public lu : ${shop.name} (/${shop.slug})`);
    const cat = await json(`${API}/public/catalogue/${shop.slug}`);
    const product = (cat?.products || []).find((p) => p.slug);

    // 2. QR de la vitrine : image, affiche, autocollant (le QR porte /q/{code})
    let shortUrl = "";
    for (const f of ["qr.png", "qr/poster.pdf", "qr/sticker.pdf"]) {
        const d = await download(`${API}/public/shops/${shop.slug}/${f}`, `shop-${f.replace("/", "-")}`);
        const content = d.file ? readQr(d.file) : "";
        const ok = new RegExp(`^${APP.replace(/[.]/g, "\\.")}/q/[a-z0-9-]+$`).test(content);
        if (ok && !shortUrl) shortUrl = content;
        note("SHOP_QR_FILES", `/public/shops/{slug}/${f}`, ok, ok ? `QR = ${content.replace(APP, "")}` : `HTTP ${d.status}, QR lu « ${content} »`);
    }
    // 3. QR d'AAANYIM : image, affiche, autocollant, image de partage (le QR porte /w)
    for (const f of ["qr.png", "poster.pdf", "sticker.pdf", "share.png"]) {
        const d = await download(`${API}/public/w/${f}?lang=fr`, `w-${f}`);
        const content = d.file ? readQr(d.file) : "";
        const ok = content === `${APP}/w` || content.startsWith(`${APP}/w?`);
        note("ENTRY_FILES", `/public/w/${f}`, ok, ok ? `QR = ${content.replace(APP, "")}` : `HTTP ${d.status}, QR lu « ${content} »`);
    }

    // 4. Functions : /q/{code} ouvre la vitrine ; /w au telephone ouvre WhatsApp
    const code = shortUrl.split("/q/")[1] || "";
    if (code) {
        const q = await redirectOf(`${APP}/q/${code}`);
        note("SHOP_QR", "/q/{code} (redirection)", q.status >= 300 && q.status < 400 && q.location.includes(`/${shop.slug}`),
            `${q.status} ${q.location.replace(APP, "")}`);
    } else {
        note("SHOP_QR", "/q/{code}", false, "aucun QR lu : adresse courte inconnue");
    }
    for (const p of ["/w", code ? `/w/${code}` : null].filter(Boolean)) {
        const w = await redirectOf(`${APP}${p}`, ANDROID_UA);
        const wa = /^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(w.location);
        note("ENTRY", `${p} au telephone (Android)`, wa, `${w.status} ${w.location.split("?")[0]}`);
        if (wa) {
            const r = await fetch(w.location, { redirect: "follow" }).catch(() => null);
            note("BOT_WA", `lien WhatsApp de ${p}`, !!r && r.status < 400, r ? `HTTP ${r.status}` : "injoignable");
        }
    }
    const botDigits = String(cat?.whatsappBotNumber || "").replace(/\D/g, "");
    if (botDigits) {
        const r = await fetch(`https://wa.me/${botDigits}?text=MENU-${shop.slug}`).catch(() => null);
        note("BOT_WA", "lien WhatsApp de la vitrine (MENU-…)", !!r && r.status < 400, r ? `HTTP ${r.status}` : "injoignable");
    }

    // 5. Adresses du serveur servies telles quelles (jetons inventes : 4xx attendu, jamais 5xx)
    for (const [kind, p] of [["PAY_PAGE", `/public/pay/${FAKE}`], ["COLLAB_DECK", `/public/collaborator-deck/${FAKE}`]]) {
        const r = await fetch(`${API}${p}`).catch(() => null);
        note(kind, `${p.replace(FAKE, "{jeton}")} (serveur)`, !!r && r.status < 500, r ? `HTTP ${r.status}` : "injoignable");
    }
    for (const f of ["/images/pwa-192x192.png", "/images/pwa-512x512.png", "/images/favicon.ico"]) {
        const r = await fetch(`${APP}${f}`).catch(() => null);
        const type = r?.headers.get("content-type") || "";
        note("STATIC", f, !!r && r.ok && /image|icon|octet/.test(type), r ? `HTTP ${r.status} ${type}` : "injoignable");
    }

    // 6. Pages de l'application (navigateur d'ordinateur, sans session)
    const browser = await chromium.launch();
    const desktop = await browser.newContext({ locale: "fr-FR" });
    const pages = [
        ["STOREFRONT", `/${shop.slug}`],
        product ? ["STOREFRONT", `/${shop.slug}/p/${product.slug}`] : null,
        code ? ["SHOP_QR", `/q/${code}`, { expect: new RegExp(`^/${shop.slug}`) }] : null,
        ["ENTRY", "/w"],
        code ? ["ENTRY", `/w/${code}`] : null,
        ["MENU_PUBLIC", `/public/menu/${shop.slug}`],
        ["PUBLIC_CATALOGUE", `/public/catalogue/${shop.tenantId}`],
        ["ORDER_TRACK", `/suivi/${FAKE}`], ["ORDER_TRACK", `/public/suivi/${FAKE}`],
        ["TRACE", `/public/trace/${FAKE}`],
        ["PAY_LINK", `/payer/${FAKE}`],
        ["TAB", `/addition/${FAKE}`],
        ["PAYMENT_CALLBACK", "/payment/callback"],
        ["INVITE", `/rejoindre/${FAKE}`],
        ["LOGIN", "/login"], ["LOGIN", "/login?equipe=1"], ["LOGIN", "/register"], ["LOGIN", "/forgot-password"],
        ["WA_LOGIN", `/wa/confirm/${FAKE}`],
        ["REPORT", `/compte-rendu/${FAKE}`],
        ["STAGED_QUOTE", `/devis-en-ligne/${FAKE}`],
        ["QUOTE_VIEW", "/public/quotes/0/view"],
        ["GROUP_BUY", "/public/groupements/0/bilan"],
        ["RECEIPT", "/recu/0"], ["RECEIPT", "/doc/0"],
        ["AGENT_BADGE", "/verify/agent/verif00000"],
        ["DEMO_VIEW", `/demo/${FAKE}`],
        ["COURSE", `/course/${FAKE}`],
        ["BOUTIQUE_RELEVE", `/releve/${FAKE}`],
        ["POINTAGE", "/pointage/scan?t=verif"],
        ["UNSUBSCRIBE", "/desinscription?t=verif"],
        ["JOBS", "/public/jobs"], ["JOBS", `/public/jobs/${FAKE}`],
        ["LABO", `/labo-demande?tenant=${shop.slug}`],
        ["CLIENT_SPACE", "/mes-commandes"], ["CLIENT_SPACE", "/mon-carnet"], ["CLIENT_SPACE", "/suivi-colis"],
        ["MARKETPLACE", "/marketplace"], ["MARKETPLACE", "/marketplace?q=eau"],
        ["PUBLIC_SERVICES", "/reserver"], ["PUBLIC_SERVICES", "/devis"], ["PUBLIC_SERVICES", "/envoyer-colis"],
        ["PUBLIC_SERVICES", "/demande-service"],
        ["NOTIFICATIONS", "/notifications"],
    ].filter(Boolean);
    await inBatches(pages, 4, ([kind, p, opts]) => checkPage(desktop, kind, p, opts));

    // 7. Ecrans de l'equipe : sans session, la connexion (jamais la 404)
    // Liste : scripts/liens-ecrans.txt (sortes SCREEN_* de docs/liens-et-qr.json de l'application)
    const screens = (process.env.SCREENS || fs.readFileSync(path.resolve("scripts/liens-ecrans.txt"), "utf8"))
        .split(/\s+/).filter(Boolean);
    await inBatches(screens.map((s) => s.split("=")), 6, ([kind, p]) => checkPage(desktop, kind, p, { expect: /^\/login/ }));

    // 8. Telephone Android avec l'application deja ouverte une fois (service worker installe) : le QR imprime
    const android = await browser.newContext({ ...devices["Pixel 7"], locale: "fr-FR" });
    const warm = await android.newPage();
    await warm.goto(`${APP}/`, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    const sw = await warm.evaluate(() => Promise.race([
        navigator.serviceWorker?.ready.then(() => true) ?? Promise.resolve(false),
        new Promise((r) => setTimeout(() => r(false), 25000)),
    ])).catch(() => false);
    await warm.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    await warm.close();
    note("SHOP_QR", "service worker installe (Android)", sw, sw ? "" : "aucun service worker actif");
    const after = [
        code ? ["SHOP_QR", `/q/${code}`, { expect: new RegExp(`^/${shop.slug}`) }] : null,
        ["STOREFRONT", `/${shop.slug}`],
        ["ORDER_TRACK", `/suivi/${FAKE}`],
        ["PAY_LINK", `/payer/${FAKE}`],
    ].filter(Boolean);
    for (const [kind, p, opts] of after) {
        const page = await android.newPage();
        const r = await look(page, `${APP}${p}`);
        const finalPath = r.url.replace(APP, "");
        const ok = !r.notFound && !r.empty && (!opts?.expect || opts.expect.test(finalPath));
        note(kind, `${p} (Android, apres une 1re visite)`, ok, r.notFound ? `page 404 (${finalPath})` : `arrive sur ${finalPath}`);
        await page.close();
    }
    await browser.close();
    return finish();
}

function finish() {
    const broken = rows.filter((r) => !r.ok && !KNOWN_BROKEN.has(r.code));
    const known = rows.filter((r) => !r.ok && KNOWN_BROKEN.has(r.code));
    console.log(`\n${rows.length} verifications : ${rows.filter((r) => r.ok).length} ok, ${broken.length} cassees, ${known.length} cassees connues`);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) {
        const lines = ["| Sorte | Adresse | Resultat |", "|---|---|---|",
            ...rows.map((r) => `| ${r.code} | \`${r.what}\` | ${r.ok ? "ok" : KNOWN_BROKEN.has(r.code) ? "cassee (connue)" : "**CASSEE**"} ${r.detail ? `: ${r.detail}` : ""} |`)];
        fs.appendFileSync(summary, `${lines.join("\n")}\n`);
    }
    process.exitCode = broken.length ? 1 : 0;
}

main().catch((e) => {
    console.error(`Verification interrompue : ${e?.message || e}`);
    process.exitCode = 2;
});
