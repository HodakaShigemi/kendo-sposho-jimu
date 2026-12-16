const {test,expect} = require('@playwright/test');

test('mobile CSV preview, sibling mapping, correction and private saved results',async({page})=>{
  await page.setViewportSize({width:320,height:700});
  await page.goto('/');
  const row = page.locator('details[data-tournament=newyear]');
  await row.locator('summary').click();
  const open = row.getByText('出欠・CSV 取り込み');
  await open.click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel(/対象者名簿/).fill('仮名A\n仮名B\n仮名C\n仮名D');
  await modal.locator('input[type=file]').setInputFiles({name:'sample.csv',mimeType:'text/csv',
    buffer:Buffer.from('大会\n日程,仮名A,兄弟\n1/16,○,△\n1/17,×,○\nコメント,<img src=x>,連絡事項')});
  await modal.getByText('取り込み内容を確認').click();
  await expect(modal.getByRole('alert')).toContainText('日程');
  await modal.locator('#date').selectOption({index:1});
  await modal.getByText('取り込み内容を確認').click();
  await expect(modal.getByRole('alert')).toContainText('対応');
  for(const i of [1,2]) await modal.locator('#assign select').nth(i).selectOption({index:2});
  await modal.getByText('取り込み内容を確認').click();
  await expect(modal.locator('#totals')).toHaveText('○ 1人・△ 2人・× 0人・未回答 1人');
  await expect(modal.locator('img')).toHaveCount(0);
  await expect(row).not.toContainText('未回答 1人');
  expect(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth)).toBe(true);
  await modal.locator('#date').selectOption({index:2});
  await expect(modal.locator('#confirm')).toBeHidden();
  await modal.getByText('取り込み内容を確認').click();
  await modal.locator('#confirm').click();
  await expect(row).toContainText('○ 2人・△ 0人・× 1人・未回答 1人');
  await expect(page.locator('body')).not.toContainText('仮名D');
  await open.click();
  await expect(modal.locator('#saved')).toContainText('連絡事項');
  await expect(modal.locator('#saved')).toContainText('未回答　仮名D');
  await expect(modal.locator('#saved')).toContainText('1/17');
  await modal.getByText('閉じる').click();
  await expect(modal).toHaveCount(0);
});
