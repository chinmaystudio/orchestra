// Use only the explicitly synthetic loopback preview. Never reuse a user's browser profile.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const base = new URL(process.env.ORCHESTRA_QA_WEB || "http://127.0.0.1:5173");
if (
  !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname) ||
  base.pathname !== "/" ||
  base.username ||
  base.password
)
  throw Error("Loopback only");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.ORCHESTRA_QA_BROWSER === "chrome"
    ? { channel: "chrome" }
    : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1333, height: 887 },
});
const page = await ctx.newPage();
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(30000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await ctx.route("**/*", (r) => {
  const u = new URL(r.request().url());
  if (["http:", "https:"].includes(u.protocol) && u.origin !== base.origin)
    return r.abort();
  return r.continue();
});
const goto = (path) => page.goto(new URL("/demo" + path, base).href);
let passed = 0;
const pass = (s) => {
  console.log("PASS " + s);
  passed++;
};
try {
  await goto("/projects/brightdesk?theme=light");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  let d = page.getByRole("dialog");
  await d.getByLabel("Task title", { exact: true }).fill("QA workflow brief");
  await d
    .getByLabel("Description", { exact: true })
    .fill("Synthetic verification only.");
  await d
    .getByRole("combobox", { name: "Assignee", exact: true })
    .selectOption({ label: "Mira AI" });
  await d
    .getByRole("combobox", { name: "Department", exact: true })
    .selectOption({ label: "Marketing" });
  await d
    .getByRole("combobox", { name: "Human reviewer", exact: true })
    .selectOption({ label: "Aarav Shah" });
  await d.getByRole("button", { name: "Create task", exact: true }).click();
  await page
    .getByRole("heading", { name: "QA workflow brief", exact: true })
    .waitFor();
  const url = page.url();
  await page.reload();
  await page
    .getByRole("heading", { name: "QA workflow brief", exact: true })
    .waitFor();
  assert.equal(page.url(), url);
  pass("created/assigned task and persisted across refresh");
  await page
    .getByRole("textbox", { name: "Message Mira", exact: true })
    .fill("Improve this synthetic brief.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  d = page.getByRole("dialog");
  await d.getByRole("button", { name: "Not now" }).click();
  await page
    .getByText("Improve this synthetic brief.", { exact: true })
    .waitFor();
  pass("saved agent conversation without implying inference");
  await goto("/tasks/launch-email");
  await page
    .getByRole("button", { name: "Send for review", exact: true })
    .click();
  d = page.getByRole("dialog");
  await d
    .getByRole("combobox", { name: "Reviewer", exact: true })
    .selectOption({ label: "Aarav Shah" });
  await d.getByRole("button", { name: "Request review" }).click();
  await page.getByRole("button", { name: "Sent for review" }).waitFor();
  await page.getByRole("link", { name: "My work", exact: true }).click();
  await page.getByRole("button", { name: /See BrightDesk in action/ }).click();
  d = page.getByRole("dialog");
  await d
    .getByRole("combobox", { name: "Decision", exact: true })
    .selectOption({ label: "Approve" });
  await d.getByLabel("Reason").fill("Synthetic review accepted.");
  await d.getByRole("button", { name: "Record decision" }).click();
  await page.getByText("No reviews waiting for you.").waitFor();
  pass("same-version demo review posted and left inbox");
  await page.getByRole("link", { name: "Departments", exact: true }).click();
  await page.getByRole("button", { name: "New department" }).click();
  d = page.getByRole("dialog");
  await d.getByLabel("Name", { exact: true }).fill("QA department");
  await d.getByRole("button", { name: "Create department" }).click();
  await page.getByRole("button", { name: /QA department/ }).waitFor();
  pass("new department visible through directory");
  await goto("/projects/brightdesk");
  await page.getByRole("button", { name: "Search tasks and people" }).click();
  d = page.getByRole("dialog");
  await d
    .getByRole("textbox", { name: "Search", exact: true })
    .fill("QA workflow");
  await d.getByRole("button", { name: /QA workflow brief/ }).click();
  await page
    .getByRole("heading", { name: "QA workflow brief", exact: true })
    .waitFor();
  pass("search result deep-links saved task");
  assert.deepEqual(errors, []);
  pass("no unhandled browser errors");
  console.log(JSON.stringify({ fixtureOnly: true, passed }));
} finally {
  await browser.close();
}
