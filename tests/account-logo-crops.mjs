// Run against the checked-in dist. Pin each digest after reviewing its public crop.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve, sep } from "node:path";
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const expected = new Map([
  [
    "余额宝",
    "9f8402a80b395512a3cfc1fc97790cc274886d055d1ce3eabf089ee5f082bcf4",
  ],
  [
    "ABA Bank",
    "913498e0bf654e2ad016123ed21c373213c5e238a65477714aed8c265b966831",
  ],
]);
// Both bank pickers place the 114-device-pixel badge at (0, 36) in the
// captured row. Scan its two diameters in the composited screenshot.
async function checkBankEdges(page, shot, theme, name) {
  const [horizontal, vertical] = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = "data:image/png;base64," + png;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const px = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
    return [
      Array.from({ length: 114 }, (_, i) => px(i, 93)),
      Array.from({ length: 114 }, (_, i) => px(57, 36 + i)),
    ];
  }, shot.toString("base64"));
  const ring = theme === "dark" ? 68 : 218;
  const side = [29, 76, 106];
  for (const [edge, art] of [
    [horizontal, side],
    [[...horizontal].reverse(), side],
    [vertical, [33, 90, 133]],
    [[...vertical].reverse(), [28, 64, 83]],
  ]) {
    assert.deepEqual(edge[5], [ring, ring, ring], name);
    // Allow the first art pixel to blend slightly into the ring.
    assert.ok(
      edge[6].every((v, i) => Math.abs(v - art[i]) <= 6),
      name,
    );
    assert.deepEqual(edge[7], art, name);
  }
}
const dist = resolve("dist");
const evidence = process.env.LOGO_EVIDENCE;
const failures = [];
const browser = await chromium.launch({
  executablePath: process.env.REPORT_CHROMIUM,
  chromiumSandbox: false,
});
try {
  for (const prefix of ["/", "/ibookkeeping/"]) {
    const entry = new URL(prefix, "https://fixture.test");
    for (const colorScheme of ["dark", "light"]) {
      const page = await browser.newPage({
        colorScheme,
        viewport: { width: 393, height: 852 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true,
        locale: "zh-CN",
        serviceWorkers: "block",
      });
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== entry.origin || !url.pathname.startsWith(prefix))
          return route.abort();
        const path = decodeURIComponent(url.pathname.slice(prefix.length));
        if (path.startsWith("api/")) {
          assert.notEqual(path.split("/").pop(), "write");
          const responses = {
            session: { user: "sample", profileId: 7 },
            state: {
              books: [{ id: 1, name: "Fixture" }],
              accounts: [
                {
                  id: 1,
                  name: "Fixture Custom",
                  kind: "银行",
                  subtype: "储蓄卡",
                  visible: true,
                  currency: "USD",
                  accountDisplay: { bank: "ABA Bank", icon: "receipt" },
                },
              ],
              events: [],
              settings: {},
            },
            "state-version": { version: "1" },
            month: { rows: [], days: {}, expense: 0, income: 0, received: 0 },
            assetSummary: { balances: {}, net: 0 },
          };
          return route.fulfill({
            json: responses[path.split("/").pop()] || {},
          });
        }
        const file = resolve(dist, path || "index.html");
        assert.ok(file.startsWith(dist + sep));
        return route.fulfill({ path: file });
      });
      await page.goto(entry.href + "#assets");
      assert.equal(
        await page.evaluate(
          () => matchMedia("(prefers-color-scheme: dark)").matches,
        ),
        colorScheme === "dark",
      );
      const button = (name) => page.getByRole("button", { name, exact: true });
      const custom = button("Fixture Custom详情")
        .locator("xpath=ancestor::div[@class='row'][1]")
        .first();
      const customBadge = custom.locator(".account-badge");
      assert.equal(await customBadge.getAttribute("data-user-icon"), "receipt");
      assert.equal(await customBadge.locator("img").count(), 0);
      await button("添加账户").click();
      assert.equal(
        await page.locator("html").getAttribute("data-theme"),
        colorScheme,
      );
      for (const [section, type] of [
        ["preset", null],
        ["savings", "储蓄卡"],
        ["credit", "信用卡"],
      ]) {
        const label = type ? "ABA Bank" : "余额宝";
        if (type) {
          await button(type).click();
          await page.getByRole("searchbox").fill(label);
        }
        const row = page
          .locator(type ? '[data-bank="ABA Bank"]' : '[data-template="余额宝"]')
          .first();
        await row.scrollIntoViewIfNeeded();
        const badge = row.locator(".account-badge");
        const dom = await badge.evaluate((el) => el.outerHTML);
        const name = [
          prefix === "/" ? "root" : "prefix",
          colorScheme,
          section,
        ].join("-");
        await badge
          .locator("img")
          .evaluateAll(async (images) =>
            Promise.all(images.map((img) => img.decode())),
          );
        const shot = await row.screenshot();
        if (evidence) {
          writeFileSync(resolve(evidence, name + ".png"), shot);
          writeFileSync(resolve(evidence, name + ".html"), dom + "\n");
        }
        const img = badge.locator("img");
        if ((await img.count()) !== 1) {
          failures.push(
            name + " " + label + " expected one branded image, saw " + dom,
          );
        } else {
          assert.ok(await img.isVisible(), label);
          assert.equal(
            await img.getAttribute("src"),
            prefix +
              "account-logos/" +
              (type
                ? "reference-bank-e009291a38b3dab7.png"
                : "reference-preset-69baf2d83ee49404.png"),
          );
          const paint = await badge.evaluate((el) => {
            const style = getComputedStyle(el);
            return [
              style.backgroundColor,
              style.borderTopColor,
              style.overflow,
              getComputedStyle(el.querySelector("img")).borderTopLeftRadius,
            ];
          });
          assert.deepEqual(paint, [
            colorScheme === "dark" ? "rgb(68, 68, 68)" : "rgb(218, 218, 218)",
            colorScheme === "dark" ? "rgb(68, 68, 68)" : "rgb(218, 218, 218)",
            "hidden",
            "0px",
          ]);
          if (type) await checkBankEdges(page, shot, colorScheme, name);
          const bytes = await img.evaluate(async (el) => {
            await el.decode();
            const url = new URL(el.currentSrc);
            if (
              el.naturalWidth !== 104 ||
              el.naturalHeight !== 104 ||
              url.origin !== location.origin
            )
              throw new Error("Expected a decoded same-origin image");
            const response = await fetch(url, { redirect: "error" });
            if (
              !response.ok ||
              response.headers.get("content-type")?.split(";")[0] !==
                "image/png"
            )
              throw new Error("Image fetch failed");
            return [...new Uint8Array(await response.arrayBuffer())];
          });
          assert.equal(
            createHash("sha256").update(Buffer.from(bytes)).digest("hex"),
            expected.get(label),
            label + " trusted crop SHA-256",
          );
        }
        if (type) await page.keyboard.press("Escape");
      }
      await page.close();
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
} finally {
  await browser.close();
}
