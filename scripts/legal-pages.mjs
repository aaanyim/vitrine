// Pages legales du site (CGU, confidentialite, mentions legales ; francais et anglais) generees depuis les textes du
// serveur (GET /terms/latest?doc=terms|privacy|notice&lang=fr|en, V677) : les memes mots que l'application et le bot.
// A relancer apres tout changement des textes ou des ages legaux (Conformite -> AAANYIM -> Ages legaux).
// Usage : node scripts/legal-pages.mjs [https://dev.api.aaanyim.net/api/v1]
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const API = (process.argv[2] || "https://api.aaanyim.net/api/v1").replace(/\/$/, "");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const PAGES = [
  { doc: "terms", lang: "fr", file: "cgu.html", other: "terms.html" },
  { doc: "privacy", lang: "fr", file: "confidentialite.html", other: "privacy.html" },
  { doc: "notice", lang: "fr", file: "mentions-legales.html", other: "legal-notice.html" },
  { doc: "terms", lang: "en", file: "terms.html", other: "cgu.html" },
  { doc: "privacy", lang: "en", file: "privacy.html", other: "confidentialite.html" },
  { doc: "notice", lang: "en", file: "legal-notice.html", other: "mentions-legales.html" },
];

const UI = {
  fr: {
    home: "Accueil", back: "← Retour à l'accueil", other: "English version",
    links: [["confidentialite.html", "Confidentialité"], ["cgu.html", "CGU"], ["mentions-legales.html", "Mentions légales"]],
    desc: { terms: "Conditions générales d'utilisation d'AAANYIM : site, application et assistant WhatsApp.",
      privacy: "Politique de confidentialité d'AAANYIM : ce que nous recevons, pourquoi, combien de temps, vos droits.",
      notice: "Mentions légales d'AAANYIM : éditeur, exploitation par pays, hébergement, contact." },
    title: { terms: "Conditions générales d'utilisation", privacy: "Politique de confidentialité", notice: "Mentions légales" },
  },
  en: {
    home: "Home", back: "← Back to home", other: "Version française",
    links: [["privacy.html", "Privacy"], ["terms.html", "Terms"], ["legal-notice.html", "Legal notice"]],
    desc: { terms: "AAANYIM terms of use: website, app and WhatsApp assistant.",
      privacy: "AAANYIM privacy policy: what we receive, why, for how long, your rights.",
      notice: "AAANYIM legal notice: publisher, operation by country, hosting, contact." },
    title: { terms: "Terms of use", privacy: "Privacy policy", notice: "Legal notice" },
  },
};

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Liens du site en adresse relative ; texte en gras ; tout le reste echappe. */
function inline(text) {
  let out = "";
  const re = /\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    out += esc(text.slice(last, m.index));
    if (m[1]) {
      const href = m[2].replace(/^https:\/\/www\.aaanyim\.net\//, "/");
      out += `<a href="${esc(href)}">${esc(m[1])}</a>`;
    } else {
      out += `<strong>${esc(m[3])}</strong>`;
    }
    last = re.lastIndex;
  }
  return out + esc(text.slice(last));
}

/** Markdown des textes legaux (titres, listes, paragraphes) en HTML ; la ligne de version devient la date. */
export function toHtml(md) {
  const lines = md.replace(/\r/g, "").split("\n");
  const html = [];
  let list = null;
  let para = [];
  let version = null;
  const flushPara = () => { if (para.length) { html.push(`    <p>${inline(para.join(" "))}</p>`); para = []; } };
  const flushList = () => { if (list) { html.push("    <ul>", ...list.map((li) => `      <li>${inline(li)}</li>`), "    </ul>"); list = null; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    if (line.startsWith("# ")) { flushPara(); flushList(); continue; }
    const v = line.match(/^\*\*(Version [^*]+)\*\*$/);
    if (v && !version) { flushPara(); flushList(); version = v[1]; continue; }
    if (line.startsWith("## ")) { flushPara(); flushList(); html.push(`    <h2>${inline(line.slice(3))}</h2>`); continue; }
    if (line.startsWith("- ")) { flushPara(); (list ||= []).push(line.slice(2)); continue; }
    flushList();
    para.push(line);
  }
  flushPara(); flushList();
  return { body: html.join("\n"), version };
}

function page({ doc, lang, file, other }, body, version) {
  const ui = UI[lang];
  const title = ui.title[doc];
  const nav = ui.links.filter(([f]) => f !== file).map(([f, l]) => `      <a href="/${f}">${l}</a>`).join("\n");
  const foot = ui.links.map(([f, l]) => `<a href="/${f}">${l}</a>`).join(" &middot;\n        ");
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)} — AAANYIM</title>
  <meta name="robots" content="noindex">
  <meta name="description" content="${esc(ui.desc[doc])}">
  <meta property="og:title" content="${esc(title)} — AAANYIM">
  <meta property="og:description" content="${esc(ui.desc[doc])}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="https://www.aaanyim.net/${file}">
  <link rel="canonical" href="https://www.aaanyim.net/${file}">
  <link rel="alternate" hreflang="${lang === "fr" ? "en" : "fr"}" href="https://www.aaanyim.net/${other}">
  <!-- Genere par scripts/legal-pages.mjs depuis les textes du serveur (V677) : ne pas modifier a la main -->
  <link rel="icon" type="image/svg+xml" href="/img/favicon-site.svg?v=5">
  <link rel="icon" type="image/png" sizes="32x32" href="/img/favicon-site-32.png?v=5">
  <link rel="apple-touch-icon" href="/img/apple-touch-icon-site.png?v=5">
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/style.css">
</head>
<body>

<nav class="navbar">
  <div class="nav-inner">
    <a href="/" class="nav-logo">AAANYIM</a>
    <div class="nav-links">
      <a href="/">${ui.home}</a>
${nav}
    </div>
  </div>
</nav>

<section class="legal-page">
  <div class="container container-narrow">
    <a href="/" class="legal-back">${esc(ui.back)}</a>
    <h1>${esc(title)}</h1>
    <p class="legal-date">${esc(version || "")} · <a href="/${other}" hreflang="${lang === "fr" ? "en" : "fr"}">${ui.other}</a></p>

${body}
  </div>
</section>

<footer class="footer">
  <div class="container">
    <div class="footer-bottom">
      <span>&copy; 2026 AAANYIM TOGO SARLU &middot; AAANYIM Cameroon SARL</span>
      <span class="footer-legal-links">
        ${foot}
      </span>
    </div>
  </div>
</footer>
<script src="/js/config.js"></script>

</body>
</html>
`;
}

async function main() {
  for (const p of PAGES) {
    const res = await fetch(`${API}/terms/latest?doc=${p.doc}&lang=${p.lang}`);
    if (!res.ok) throw new Error(`${p.doc} ${p.lang} : HTTP ${res.status}`);
    const json = await res.json();
    const data = json?.data ?? json;
    if (!data?.content || data.doc !== p.doc || data.locale !== p.lang) {
      throw new Error(`${p.doc} ${p.lang} : texte absent ou d'une autre langue (${data?.doc} ${data?.locale})`);
    }
    if (/\{\{\s*\w+\s*}}/.test(data.content)) throw new Error(`${p.doc} ${p.lang} : variable non remplie`);
    const { body, version } = toHtml(data.content);
    writeFileSync(join(ROOT, p.file), page(p, body, version));
    console.log(`${p.file} : ${data.title} v${data.version}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
