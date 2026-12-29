// Browser verification of the real application entry point with synthetic HTTP responses.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = new URL(process.env.ORCHESTRA_QA_WEB || "http://127.0.0.1:5189");
if (
  !["http:", "https:"].includes(base.protocol) ||
  !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname) ||
  base.pathname !== "/" ||
  base.username ||
  base.password ||
  base.search ||
  base.hash
)
  throw Error("Clean loopback origin required");
const out = new URL("../test-results/", import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.ORCHESTRA_QA_BROWSER === "chrome"
    ? { channel: "chrome" }
    : {}),
});
const paths = ["/invite#synthetic-invitation"];
const email = "qa@example.invalid";
const password = "synthetic-only-not-a-real-credential";
const rawError = "Internal example provider details should never appear.";
try {
  for (const { width, height, colorScheme, exercise } of [
    { width: 1333, height: 887, colorScheme: "light", exercise: true },
    { width: 441, height: 887, colorScheme: "dark", exercise: true },
    { width: 320, height: 568, colorScheme: "light", exercise: false },
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      colorScheme,
      serviceWorkers: "block",
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      let sessionOpened = false;
      let loginAttempts = 0;
      let afterLoginSession = 0;
      let releaseFirst;
      const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
      const faults = [];
      const outside = [];
      page.on("pageerror", () => faults.push("Browser exception"));
      await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (["http:", "https:"].includes(url.protocol) && url.origin !== base.origin) {
          outside.push(url.origin);
          return route.abort();
        }
        if (!url.pathname.startsWith("/api/")) return route.continue();
        const respond = (status, body) => route.fulfill({
          status, contentType: "application/json", body: JSON.stringify(body),
        });
        if (url.pathname === "/api/v1/session") {
          if (!sessionOpened)
            return respond(401, { error: { code: "UNAUTHORIZED", message: "Sign in" } });
          afterLoginSession++;
          return respond(200, { data: {
            user: { id: "qa-user", email, displayName: "QA Person" },
            csrfToken: "synthetic-csrf",
            theme: colorScheme,
          } });
        }
        if (url.pathname === "/api/v1/auth/login") {
          loginAttempts++;
          if (request.method() !== "POST" ||
              request.headers()["content-type"] !== "application/json" ||
              request.headers().origin !== base.origin ||
              request.headers()["x-csrf-token"] ||
              request.url().includes("synthetic-invitation") ||
              request.postDataJSON()?.email !== email ||
              request.postDataJSON()?.password !== password ||
              Object.keys(request.postDataJSON() || {}).sort().join(",") !== "email,password")
            faults.push("Unexpected login request shape");
          if (loginAttempts === 1) await firstGate;
          const failure = [401, 429, 503][loginAttempts - 1];
          if (failure)
            return respond(failure, { error: { code: "SIGN_IN_FAILED", message: rawError } });
          sessionOpened = true;
          return respond(200, { data: { signedIn: true } });
        }
        if (url.pathname === "/api/v1/workspaces") return respond(200, { data: [] });
        faults.push("Unexpected API path");
        return respond(404, { error: { code: "NOT_FOUND", message: "Not found" } });
      });
      const path = paths[0];
      const initialURL = new URL(path, base).href;
      await page.goto(initialURL);
      const emailField = page.getByLabel("Email", { exact: true });
      const passwordField = page.getByLabel("Password", { exact: true });
      const submit = page.getByRole("button", { name: "Sign in", exact: true });
      await emailField.waitFor();
      assert.equal(await emailField.getAttribute("type"), "email");
      assert.equal(await emailField.getAttribute("autocomplete"), "username");
      assert.equal(await passwordField.getAttribute("type"), "password");
      assert.equal(await passwordField.getAttribute("autocomplete"), "current-password");
      assert.equal(await page.getByRole("button", { name: /Google/i }).count(), 0);
      for (const control of [emailField, passwordField, submit]) {
        const bounds = await control.boundingBox();
        assert.ok(bounds && bounds.height >= 44 && bounds.x >= 0 && bounds.x + bounds.width <= width + 1, "Accessible, viewport-contained control");
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "No horizontal overflow");
      await page.screenshot({ path: fileURLToPath(new URL(`email-login-${width}-${colorScheme}.png`, out)), fullPage: true });
      console.log(`PASS login form ${width}px ${colorScheme}: labels, password manager, responsive layout`);
      if (!exercise) continue;
      await emailField.fill(email);
      await passwordField.fill(password);
      await passwordField.press("Enter");
      const signingIn = page.getByRole("button", { name: /Signing in/ });
      await signingIn.waitFor();
      assert.equal(await signingIn.isDisabled(), true);
      releaseFirst();
      await page.getByRole("alert").waitFor();
      assert.match(await page.getByRole("alert").textContent(), /^Sign-in failed/);
      assert.equal(page.url(), initialURL, "Failed credentials do not reload the page");
      assert.equal(await emailField.inputValue(), email);
      assert.equal(await passwordField.inputValue(), "");
      for (const message of [
        "Too many sign-in attempts. Please wait and try again.",
        "Sign-in is temporarily unavailable. Please try again later.",
      ]) {
        await passwordField.fill(password);
        await submit.click();
        await page.getByText(message, { exact: true }).waitFor();
        assert.equal(await passwordField.inputValue(), "");
        assert.equal(page.url(), initialURL);
      }
      assert.equal(await page.getByText(rawError, { exact: true }).count(), 0);
      await passwordField.fill(password);
      await submit.click();
      await page.getByRole("heading", { name: "Workspace invitation" }).waitFor();
      assert.equal(page.url(), initialURL, "Successful login preserves invitation link");
      assert.equal(afterLoginSession, 1, "Signed session is refetched");
      assert.equal(loginAttempts, 4);
      assert.equal(await page.locator("input[type=password]").count(), 0);
      const noStoredCredentials = await page.evaluate(({ email, password }) =>
        ![localStorage, sessionStorage].some((storage) =>
          Object.keys(storage).some((key) => {
            const value = storage.getItem(key) || "";
            return value.includes(email) || value.includes(password);
          })),
        { email, password },
      );
      assert.ok(noStoredCredentials);
      assert.deepEqual(outside, []);
      assert.deepEqual(faults, []);
      console.log(`PASS ${width}px: keyboard submit, pending state, sanitized errors, password clearing, successful session refetch and invitation preserved`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
