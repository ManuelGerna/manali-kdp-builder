import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.EDITORIAL_PLAYWRIGHT_PACKAGE ?? "playwright");
const baseURL = process.env.KDP_BROWSER_BASE ?? "http://localhost:3218";
const book = process.env.KDP_BROWSER_BOOK;
const authState = process.env.KDP_BROWSER_STORAGE_STATE;
const [stage = "after", engine = "chromium"] = process.argv.slice(2);
const folder = resolve(process.env.KDP_BROWSER_SCREENSHOTS ?? "output/ariete-responsive", stage, engine);
const widths = [320, 360, 390, 412, 768, 1024, 1440];
assert.ok(book && authState, "Supply the isolated test book and a browser storage state.");
assert.ok(["before", "after"].includes(stage));
assert.ok(["chromium", "webkit"].includes(engine));
await mkdir(folder, { recursive: true });

const browser = await (engine === "webkit" ? webkit : chromium).launch({
  executablePath: engine === "chromium" ? process.env.KDP_CHROMIUM_PATH : undefined,
});
const routes = {
  dashboard: "/dashboard",
  libreria: "/libri",
  collane: "/collane",
  panoramica: "/libri/" + book,
  dati: "/libri/" + book + "/dati-editoriali",
  contenuti: "/libri/" + book + "/contenuti",
  design: "/libri/" + book + "/impostazioni",
  anteprima: "/libri/" + book + "/anteprima",
  stampa: "/libri/" + book + "/stampa",
  copertina: "/libri/" + book + "/copertina",
  seo: "/libri/" + book + "/kdp",
  pubblicazione: "/libri/" + book + "/pubblicazione",
};
const failures = [];
const geometry = [];

try {
  const context = await browser.newContext({ baseURL, storageState: authState });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const settlePrefetch = async () => {
    if (engine === "webkit") await page.waitForLoadState("networkidle");
  };
  page.on("pageerror", error => failures.push({ path: page.url(), message: error.message }));
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const visit = stage === "before" ? ["contenuti"] : Object.keys(routes);
    for (const name of visit) {
      const response = await page.goto(routes[name]).catch(error => {
        if (!/interrupted by another navigation/i.test(error.message)) throw error;
        return page.goto(routes[name]);
      });
      assert.equal(response?.status(), 200, name);
      assert.equal(new URL(page.url()).pathname, routes[name], name);
      await page.locator("main h1").waitFor();
      await settlePrefetch();
      if (stage === "after" && ["stampa","copertina"].includes(name) && await page.locator("#anteprima-stampa").count()) {
        await page.locator(".print-preview-scroll canvas").first().waitFor();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (overflow > 1) failures.push({ name, width, overflow });
      if (stage === "after" && routes[name].startsWith("/libri/")) {
        const nav = page.getByRole("navigation", { name: "Workspace del libro" });
        assert.deepEqual(await nav.getByRole("link").allTextContents(),
          ["Panoramica", "Dati editoriali", "Contenuti", "Impaginazione", "Copertina", "SEO e metadati", "Pubblicazione"]);
      }
      if (stage === "after" && width <= 640) {
        const nav = page.locator(".book-workspace-links");
        if (await nav.count()) {
          const accessible = await nav.evaluate(element => {
            const bounds = element.getBoundingClientRect();
            return element.scrollWidth <= element.clientWidth + 1 &&
              [...element.querySelectorAll("a")].every(link => {
                const box = link.getBoundingClientRect();
                return box.height >= 44 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
              });
          });
          if (!accessible) failures.push({ name, width, message: "Workspace tab clipped or smaller than 44 px." });
        }
      }
      if (name !== "contenuti") {
        if ([390, 1440].includes(width)) await page.screenshot({path:resolve(folder, name + "-" + width + ".png")});
        continue;
      }
      const summaries = page.locator(".editorial-section-summary");
      await summaries.first().waitFor();
      assert.ok(await summaries.count() > 5);
      const rows = await summaries.evaluateAll(elements => elements.map(summary => {
        const title = summary.querySelector(".editorial-section-title");
        const status = summary.querySelector(".editorial-part-status");
        const range = document.createRange();
        range.selectNodeContents(status);
        const lines = new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top)));
        const box = summary.getBoundingClientRect();
        const text = title.getBoundingClientRect();
        const badge = status.getBoundingClientRect();
        return { title: title.textContent, left: Math.round(text.left - box.left), textWidth: Math.round(text.width),
          statusLines: lines.size, height: Math.round(box.height), overlap: Math.max(0, Math.round(text.right - badge.left)),
          arrowColumn: getComputedStyle(summary, "::before").gridColumnStart };
      }));
      geometry.push({ width, rows });
      if (width <= 640 && stage === "after") {
        assert.ok(rows.every(row => row.statusLines === 1 && row.height >= 44 && row.overlap === 0), JSON.stringify(rows));
        assert.equal(new Set(rows.map(row => row.left)).size, 1);
        assert.equal(new Set(rows.map(row => row.arrowColumn)).size, 1);
      }
      await page.screenshot({ path: resolve(folder, "contenuti-" + width + ".png"), fullPage: true });
      const chapter = summaries.filter({ hasText: "AMORE" }).first();
      await chapter.click();
      await chapter.locator("..").locator(".editorial-section-content").first().waitFor();
      if ([320, 390, 1440].includes(width)) {
        const pane = chapter.locator("..");
        const subsection = pane.locator(".editorial-subsection-summary").first();
        if (await subsection.count()) await subsection.click();
        const content = pane.locator(".editorial-section-content").first();
        const metrics = await content.evaluate(element => ({
          internalOverflow: element.scrollWidth - element.clientWidth,
          viewportOverflow: document.documentElement.scrollWidth - innerWidth,
        }));
        if (Object.values(metrics).some(value => value > 1)) failures.push({ name: "editor", width, ...metrics });
        await chapter.scrollIntoViewIfNeeded();
        await page.screenshot({ path: resolve(folder, "editor-" + width + ".png") });
      }
      await settlePrefetch();
    }
    console.log(engine, stage, width);
  }
} finally {
  await writeFile(resolve(folder, "misure.json"), JSON.stringify({geometry, failures}, null, 2));
  await browser.close();
}
if (stage === "after") assert.deepEqual(failures, []);
