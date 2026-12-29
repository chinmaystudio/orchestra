import { chromium } from "@playwright/test";
const b = await chromium.launch({ channel: "chrome", headless: true });
try {
  const p = await b.newPage({ viewport: { width: 1333, height: 887 } });
  p.setDefaultTimeout(12000);
  p.on("pageerror", (e) => console.log("PAGE_ERROR", e.message));
  await p.goto("http://127.0.0.1:5173/demo/projects/brightdesk");
  await p.getByRole("button", { name: "New task", exact: true }).click();
  await p
    .getByRole("dialog")
    .getByLabel("Task title", { exact: true })
    .fill("QA sample");
  await p
    .getByRole("dialog")
    .getByLabel("Description", { exact: true })
    .fill("Synthetic.");
  console.log(await p.getByRole("dialog").ariaSnapshot());
  console.log(
    await p
      .locator("select")
      .evaluateAll((els) =>
        els.map((el) => [
          el.name,
          [...el.options].map((o) => [o.value, o.label]),
        ]),
      ),
  );
} finally {
  await b.close();
}
