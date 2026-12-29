import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const out = path.resolve('tests/.artifacts/visual');
const desktop = '/demo/projects/brightdesk';
const thread = '/demo/tasks/launch-email';
const titles = ['Draft the launch email','Review faculty feedback','Prepare onboarding guide','Write the press release','Plan Instagram posts','Compare campus pilots'];

test.beforeEach(async ({ context }) => {
  // Prevent fixtures or browser tests from transmitting data to third parties.
  await context.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (['http:', 'https:'].includes(u.protocol) && !['localhost','127.0.0.1','[::1]'].includes(u.hostname)) return route.abort('blockedbyclient');
    return route.continue();
  });
});
async function stable(page: Page) {
  await page.evaluate(async () => { await document.fonts.ready; });
}
async function noOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({content:document.documentElement.scrollWidth, viewport:document.documentElement.clientWidth}));
  expect(sizes.content, 'No horizontal document scroll').toBeLessThanOrEqual(sizes.viewport + 1);
}
test('desktop: six ordered tasks, search, filter and new-task controls', async ({page}) => {
  await page.goto(desktop + '?theme=light'); await expect(page.getByRole('heading',{name:'BrightDesk launch'})).toBeVisible();
  const table=page.getByRole('table'); await expect(table).toBeVisible();
  const rows = table.getByRole('row'); await expect(rows).toHaveCount(7);
  for (let i=0;i<titles.length;i++) await expect(rows.nth(i+1)).toContainText(titles[i]);
  for(const header of ['Task','Assignee','Department','Due']) await expect(table.getByRole('columnheader',{name:header,exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'New task',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Filter',exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Search tasks and people'}).or(page.getByRole('searchbox',{name:'Search tasks and people'})).or(page.getByRole('button',{name:'Search tasks and people'}))).toBeVisible();
  await stable(page); await noOverflow(page); await mkdir(out,{recursive:true}); await page.screenshot({path:path.join(out,'desktop-light.png'),animations:'disabled'});
});
test('mobile: real task permalink, saved example, review action and composer', async ({page})=>{
  await page.setViewportSize({width:441,height:887}); await page.goto(thread+'?theme=dark');
  await expect(page.getByRole('heading',{name:titles[0]})).toBeVisible();
  await expect(page.getByText('Invite faculty to a 20-minute demo on 8 January.',{exact:false}).first()).toBeVisible();
  await expect(page.getByText('See BrightDesk in action',{exact:false}).first()).toBeVisible();
  await expect(page.getByRole('button',{name:'Send for review',exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:/Message Mira/})).toBeVisible();
  await stable(page); await noOverflow(page); await mkdir(out,{recursive:true}); await page.screenshot({path:path.join(out,'mobile-dark.png'),animations:'disabled'});
});
for(const width of [320,375,390,768,1024,1440]) {
  for(const theme of ['light','dark'] as const) {
    test('responsive '+width+' '+theme, async({page})=>{
      await page.emulateMedia({ colorScheme: theme }); await page.setViewportSize({width,height:887}); await page.goto(desktop+'?theme='+theme);
      await expect(page.getByRole('heading',{name:'BrightDesk launch'})).toBeVisible();
      await expect(page.getByText(titles[0],{exact:true}).first()).toBeVisible();
      await stable(page); await noOverflow(page);
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(()=>document.activeElement?.tagName);
      expect(focused).toBeDefined(); expect(focused).not.toBe('BODY');
    });
  }
}
test('mobile navigation restores task list on Back',async({page})=>{
  await page.setViewportSize({width:390,height:844}); await page.goto(desktop+'?theme=dark');
  await page.getByRole('link',{name:new RegExp(titles[0])}).first().click();
  await expect(page).toHaveURL(/\/demo\/tasks\/launch-email/); await expect(page.getByRole('heading',{name:titles[0]})).toBeVisible();
  await page.goBack(); await expect(page.getByRole('heading',{name:'BrightDesk launch'})).toBeVisible();
});