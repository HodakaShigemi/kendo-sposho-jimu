const {test, expect} = require('@playwright/test');
test.use({viewport:{width:320,height:540},hasTouch:true,isMobile:true});

test('one tap opens only the form and both exit paths return to the scrolled task', async ({page}) => {
  await page.goto('/');
  const row = page.locator('details[data-task=judges]');
  const heading = row.locator('summary');
  await heading.tap();
  const edit = row.getByText('概要を更新');
  await edit.scrollIntoViewIfNeeded();
  expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(0);
  for (const action of ['キャンセル','保存']) {
    await edit.tap();
    await expect(row.locator('form')).toBeFocused();
    const state = row.locator('[name=state]');
    await expect(state).toHaveValue('完了');
    await expect(state).not.toBeFocused();
    await state.tap();
    await expect(state).toBeFocused();
    await page.keyboard.press('Escape');
    await state.selectOption('対応中');
    await row.getByRole('button',{name:action,exact:true}).tap();
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ratio:1});
    await expect(heading).toContainText(action==='保存'?'対応中':'完了');
  }
});

test('templates keep custom text editable and priority sorting preserves other phases', async ({page}) => {
  await page.goto('/');
  const row = page.locator('details[data-task=equipment]');
  const form = page.locator('form');
  await row.locator('summary').tap();
  await row.getByText('概要を更新').tap();
  await expect(form.getByLabel('今の状況')).toHaveValue('共用備品を確認中');
  await form.getByText('回答を取りまとめ中').tap();
  await expect(form.getByLabel('今の状況')).toHaveValue('回答を取りまとめ中');
  for (const name of ['準備中','先生に相談する','引率担当']) await form.getByRole('button',{name,exact:true}).tap();
  await form.getByLabel('要注意').tap();
  await form.getByText('保存',{exact:true}).tap();
  await page.getByText(/先に表示/).tap();
  await expect(page.locator('details[data-task]').first()).toHaveAttribute('data-task','equipment');
  await expect(page.locator('details[data-task]')).toHaveCount(6);
  await expect(page.getByText('待ち：参加確認の完了')).toBeVisible();
  await expect(row.locator('summary')).toContainText('次：先生に相談する');
  await expect(row.getByRole('img',{name:'要注意'})).toBeVisible();
  await row.getByText('概要を更新').tap();
  for (const [field,value] of Object.entries({summary:'準備中',next:'先生に相談する',owner:'引率担当'}))
    await expect(form.locator('[name='+field+']')).toHaveValue(value);
  await form.getByLabel('要注意').tap();
  await form.getByText('保存',{exact:true}).tap();
  await expect(row.locator('summary')).not.toContainText('★');
  const second = page.locator('details[data-tournament=newyear]');
  await second.locator('summary').tap();
  await second.getByText('概要を更新').tap();
  await expect(form.locator('textarea,[name=state]')).toHaveCount(0);
  await expect(form.getByText('引率担当')).toHaveCount(0);
  await form.getByText('会計担当').tap();
  await expect(form.locator('[name=owner]')).toHaveValue('会計担当');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
