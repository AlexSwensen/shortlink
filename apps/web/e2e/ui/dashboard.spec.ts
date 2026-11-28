import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

const ADMIN = { name: "Admin User", email: "admin@example.com", password: "password123" };
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

test.describe.configure({ mode: "serial" });

const row = (slug: string) => page.getByRole("row").filter({ hasText: `/${slug}` });
const statValue = (label: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({
      has: page.locator('[data-slot="card-title"]', { hasText: new RegExp(`^${label}$`) }),
    })
    .locator(".text-2xl");

// One browser context for the whole flow: signing up in the first test signs every later test in.
let page: Page;

test.describe("Admin dashboard", () => {
  test.beforeAll(async ({ browser, baseURL }) => {
    page = await (await browser.newContext({ baseURL })).newPage();
  });

  test.afterAll(async () => {
    await page.context().close();
  });

  test("redirects visitors without a session to the login page", async () => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("the first visitor creates the admin account", async () => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Create Admin Account" })).toBeVisible();

    await page.getByLabel("Name").fill(ADMIN.name);
    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill(ADMIN.password);
    await page.getByRole("button", { name: "Sign Up" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await expect(page.getByText("No links yet")).toBeVisible();
  });

  test("creates a short link and shows it in the table", async () => {
    await page.goto("/dashboard");
    await page.getByLabel("Destination URL").fill("https://example.com/landing");
    await page.getByLabel("Custom slug (optional)").fill("ui-demo");
    await page.getByRole("button", { name: "Create", exact: true }).click();

    await expect(page.getByText("Created http://localhost:3101/ui-demo")).toBeVisible();
    await expect(row("ui-demo")).toContainText("https://example.com/landing");
    await expect(page.getByLabel("Destination URL")).toHaveValue("");
  });

  test("creates a link with a generated slug", async () => {
    await page.goto("/dashboard");
    await page.getByLabel("Destination URL").fill("https://example.com/generated");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("row").filter({ hasText: "example.com/generated" })).toHaveCount(1);
  });

  test("explains why a duplicate slug is rejected", async () => {
    await page.goto("/dashboard");
    await page.getByLabel("Destination URL").fill("https://example.com/again");
    await page.getByLabel("Custom slug (optional)").fill("ui-demo");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByText("That slug is already in use")).toBeVisible();
  });

  test("shows scan analytics, devices and locations for one link", async ({
    playwright,
    baseURL,
  }) => {
    const scan = async (userAgent: string, ip: string, times: number) => {
      const visitor = await playwright.request.newContext({
        baseURL,
        extraHTTPHeaders: { "user-agent": userAgent, "x-forwarded-for": ip },
      });
      for (let i = 0; i < times; i++) {
        expect((await visitor.get("/ui-demo", { maxRedirects: 0 })).status()).toBe(307);
      }
      await visitor.dispose();
    };
    // Same visitor twice (new, then returning) from the UK on a phone, plus a US desktop visitor.
    await scan(IPHONE, "81.2.69.142", 2);
    await scan(DESKTOP, "8.8.8.8", 1);

    await page.goto("/dashboard");
    await expect(row("ui-demo").getByRole("cell").nth(2)).toHaveText("3");
    await expect(row("ui-demo").getByRole("cell").nth(3)).toHaveText("2");

    await row("ui-demo").getByRole("button", { name: "Analytics" }).click();
    await expect(page.getByLabel("Choose a link")).toHaveValue(/.+/);

    await expect(statValue("Scans")).toHaveText("3");
    await expect(statValue("Unique visitors")).toHaveText("2");
    await expect(statValue("New visitors")).toHaveText("2");
    await expect(statValue("Returning")).toHaveText("1");

    const devices = page.locator('[data-slot="card"]').filter({ hasText: "Devices" });
    await expect(devices).toContainText("mobile");
    await expect(devices).toContainText("desktop");

    const countries = page.locator('[data-slot="card"]').filter({ hasText: "Countries" });
    await expect(countries).toContainText("United Kingdom");
    await expect(countries).toContainText("United States");
    const cities = page.locator('[data-slot="card"]').filter({ hasText: "Top cities" });
    await expect(cities).toContainText("Newmarket, ENG, United Kingdom");

    const recent = page.locator('[data-slot="card"]').filter({ hasText: "Recent scans" });
    await expect(recent.getByRole("row")).toHaveCount(4); // header + 3 scans
    await expect(recent).toContainText("Returning");
  });

  test("renders a QR code that can be downloaded as PNG and SVG", async () => {
    await page.goto("/dashboard");
    await row("ui-demo").getByRole("button", { name: "QR" }).click();

    const qr = page.getByRole("img", { name: "QR code for http://localhost:3101/ui-demo" });
    await expect(qr).toBeVisible();
    await expect
      .poll(() => qr.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);

    const [png] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "PNG" }).click(),
    ]);
    expect(png.suggestedFilename()).toBe("qr-ui-demo.png");
    const pngBytes = readFileSync((await png.path())!);
    expect([...pngBytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const [svg] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "SVG" }).click(),
    ]);
    expect(svg.suggestedFilename()).toBe("qr-ui-demo.svg");
    expect(readFileSync((await svg.path())!, "utf8")).toContain("<svg");
  });

  test("switches between the all-links overview and a single link", async () => {
    await page.goto("/dashboard");
    const picker = page.getByLabel("Choose a link");

    await expect(picker).toHaveValue("");
    await expect(statValue("Scans")).toHaveText("3");
    await expect(page.getByRole("img", { name: /QR code/ })).toHaveCount(0);

    await picker.selectOption({ label: "/ui-demo (3 scans)" });
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();

    await picker.selectOption("");
    await expect(page.getByRole("img", { name: /QR code/ })).toHaveCount(0);
  });

  test("opens a link's analytics on its own page", async () => {
    await page.goto("/dashboard");
    await row("ui-demo").getByRole("button", { name: "Analytics" }).click();
    await page.getByRole("link", { name: "Open full page" }).click();

    await expect(page).toHaveURL(/\/dashboard\/links\/[\w-]+$/);
    await expect(page.getByRole("heading", { name: "/ui-demo" })).toBeVisible();
    await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
    await expect(statValue("Scans")).toHaveText("3");

    await page.getByRole("link", { name: "Back to dashboard" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("disables and re-enables a link", async () => {
    await page.goto("/dashboard");
    const status = row("ui-demo").getByRole("button", { name: /Active|Disabled/ });

    await status.click();
    await expect(status).toHaveText("Disabled");
    expect((await page.request.get("/ui-demo", { maxRedirects: 0 })).status()).toBe(404);

    await status.click();
    await expect(status).toHaveText("Active");
    expect((await page.request.get("/ui-demo", { maxRedirects: 0 })).status()).toBe(307);
  });

  test("deletes a link after confirmation", async () => {
    await page.goto("/dashboard");
    page.once("dialog", (dialog) => dialog.accept());
    await row("ui-demo").getByRole("button", { name: "Delete link" }).click();

    await expect(row("ui-demo")).toHaveCount(0);
    expect((await page.request.get("/ui-demo", { maxRedirects: 0 })).status()).toBe(404);
  });

  test("locks a link permanently after confirmation", async () => {
    await page.goto("/dashboard");
    await page.getByLabel("Destination URL").fill("https://example.com/keep");
    await page.getByLabel("Custom slug (optional)").fill("keep-me");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(row("keep-me")).toBeVisible();
    await expect(row("keep-me").getByRole("img", { name: "Locked" })).toHaveCount(0);

    // Dismissing the confirmation leaves the link unlocked.
    page.once("dialog", (dialog) => dialog.dismiss());
    await row("keep-me").getByRole("button", { name: "Lock link" }).click();
    await expect(row("keep-me").getByRole("img", { name: "Locked" })).toHaveCount(0);

    page.once("dialog", (dialog) => {
      expect(dialog.message()).toContain("can never be unlocked or deleted");
      return dialog.accept();
    });
    await row("keep-me").getByRole("button", { name: "Lock link" }).click();

    await expect(row("keep-me").getByRole("img", { name: "Locked" })).toBeVisible();
    await expect(row("keep-me").getByRole("button", { name: "Lock link" })).toHaveCount(0);
    await expect(row("keep-me").getByRole("button", { name: "Delete link" })).toBeDisabled();
    expect(await page.getByRole("button", { name: /unlock/i }).count()).toBe(0);

    // The lock survives a reload and shows in the link's details.
    await page.reload();
    await expect(row("keep-me").getByRole("img", { name: "Locked" })).toBeVisible();
    await row("keep-me").getByRole("button", { name: "Analytics" }).click();
    await expect(page.getByText("this link can never be unlocked or deleted")).toBeVisible();
  });

  test("signs out, keeps sign-up closed, and signs back in", async () => {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: ADMIN.name }).click();
    await page.getByRole("menuitem", { name: "Sign Out" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: "Welcome Back" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Create Admin Account" })).toHaveCount(0);

    await page.getByLabel("Email").fill(ADMIN.email);
    await page.getByLabel("Password").fill("wrong-password");
    await page.locator("form").getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByText(/invalid/i).first()).toBeVisible();

    await page.getByLabel("Password").fill(ADMIN.password);
    await page.locator("form").getByRole("button", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
