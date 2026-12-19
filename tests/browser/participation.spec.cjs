const {test,expect} = require('@playwright/test');
test.use({hasTouch:true,isMobile:true,viewport:{width:320,height:640}});

async function openSurvey(page) {
  await page.goto('/');
  const row = page.locator('details[data-tournament=newyear]');
  await row.locator('summary').tap();
  const open = row.getByRole('button',{name:'調整さん'});
  await open.tap();
  const dialog = page.getByRole('dialog',{name:'調整さん'});
  const input = dialog.getByLabel('集計用 URL');
  await expect(input).toBeEnabled();
  return {open,dialog,input,save:dialog.locator('#link'),link:dialog.locator('#event-page')};
}
const url = 'https://chouseisan.com/s?h='+'b'.repeat(32);

test('mobile survey offers only official creation and a validated results URL',async({page})=>{
  const {open,dialog,input,save,link} = await openSurvey(page);
  await expect(page.locator('body')).not.toContainText(/CSV|生成AI|下書き|取り込み|確定済みの回答/);
  await expect(dialog.locator('textarea,input[type=file]')).toHaveCount(0);
  await expect(dialog.getByRole('link',{name:/作成画面/})).toHaveAttribute('href','https://chouseisan.com/');
  await expect(link).toBeHidden();
  await input.fill(url+'#edit');
  await save.tap();
  await expect(dialog.getByRole('alert')).toContainText('参加者用');
  await expect(link).toBeHidden();
  await input.fill(url);
  await save.tap();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href',url);
  await expect(link).toHaveAttribute('rel','noopener noreferrer');
  expect(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth)).toBe(true);
  await dialog.locator('#dismiss').tap();
  await expect(page.locator('a[href*="chouseisan.com"]')).toHaveCount(0);
  await open.tap();
  await expect(input).toHaveValue(url);
  await expect(link).toHaveAttribute('href',url);
});

test('mobile survey keeps registered link until a replacement or removal is confirmed',async({page})=>{
  const {dialog,input,save,link} = await openSurvey(page);
  await input.fill(url);
  await save.tap();
  await expect(link).toHaveAttribute('href',url);
  const next = url.replace(/b+$/,'c'.repeat(32));
  await input.fill(next);
  page.once('dialog',d=>d.dismiss());
  await dialog.locator('#dismiss').tap();
  await expect(input).toHaveValue(next);
  await expect(link).toHaveAttribute('href',url);
  await save.tap();
  await expect(link).toHaveAttribute('href',next);
  await input.fill('');
  page.once('dialog',d=>d.dismiss());
  await save.tap();
  await expect(link).toHaveAttribute('href',next);
  page.once('dialog',d=>d.accept());
  await save.tap();
  await expect(link).toBeHidden();
  await expect(link).not.toHaveAttribute('href',next);
});

test('mobile survey preserves the entered URL when offline',async({page})=>{
  const {dialog,input,save,link} = await openSurvey(page);
  await input.fill(url);
  await page.context().setOffline(true);
  await save.tap();
  await expect(dialog.getByRole('alert')).toContainText('通信');
  await expect(link).toBeHidden();
  await page.context().setOffline(false);
  await dialog.locator('#refresh').tap();
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue(url);
  await save.tap();
  await expect(link).toHaveAttribute('href',url);
});
