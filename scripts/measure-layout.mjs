import { chromium } from "playwright";
const BASE = process.env.MEASURE_BASE ?? "http://localhost:4199";
const routes = ["/", "/about/", "/ai-room-design/", "/acceptable-use/", "/privacy/"];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

for (const route of routes) {
  await page.goto(BASE + route, { waitUntil: "networkidle" });
  const data = await page.evaluate(() => {
    const main = document.querySelector("main");
    const out = { widths: {}, big: [], small: [], gaps: [], figs: 0, tables: 0, outbound: [] };
    const h1 = document.querySelector("main h1");
    if (h1) out.h1 = getComputedStyle(h1).fontSize;
    main.querySelectorAll("p, li, h2, h3, td").forEach((el) => {
      const cs = getComputedStyle(el);
      const w = el.getBoundingClientRect().width;
      const text = el.textContent.trim();
      if (!text) return;
      const maxw = cs.maxWidth;
      const key = `${Math.round(w)}`;
      out.widths[key] = (out.widths[key] || 0) + 1;
      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.top > document.body.scrollHeight) return;
      // chars per line: use Range over first/last client rect
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 5);
      if (rects.length === 0) return;
      const widest = Math.max(...rects.map((r) => r.width));
      const lines = rects.filter((r) => r.width > widest * 0.8).length;
      const cpl = Math.round((text.length / lines) * (widest / (rect.width || widest)));
      const tag = el.tagName;
      const entry = { t: tag, w: Math.round(w), cpl, x: text.slice(0, 36), maxw };
      if (cpl > 90 && tag !== "TD") out.big.push(entry);
      if (cpl < 45 && text.length > 30 && ["P", "LI"].includes(tag)) out.small.push(entry);
    });
    out.figs = main.querySelectorAll("figure, svg, img, picture").length;
    out.tables = main.querySelectorAll("table").length;
    main.querySelectorAll('a[href^="http"]').forEach((a) => {
      if (!a.href.includes(location.host)) out.outbound.push(a.href);
    });
    // section gaps
    const secs = [...main.querySelectorAll("section")];
    let prevBottom = null, prevText = null;
    secs.forEach((s) => {
      const r = s.getBoundingClientRect();
      if (r.height < 10) return;
      if (prevBottom !== null) {
        out.gaps.push({ g: Math.round(r.top - prevBottom), a: (s.querySelector("h2,h1")?.textContent ?? "").slice(0, 28) });
      }
      prevBottom = r.bottom; prevText = s.textContent;
    });
    return out;
  });
  console.log(`\n=== ${route} ===`);
  console.log("h1:", data.h1);
  console.log("outbound:", data.outbound.length, data.outbound.join(" | ").slice(0, 200));
  console.log("figs:", data.figs, "tables:", data.tables);
  console.log(">90cpl:", data.big.length, JSON.stringify(data.big));
  console.log("<45cpl P/LI:", data.small.length, JSON.stringify(data.small));
  console.log("widths:", JSON.stringify(data.widths));
  console.log("gaps:", JSON.stringify(data.gaps));
}
await browser.close();
