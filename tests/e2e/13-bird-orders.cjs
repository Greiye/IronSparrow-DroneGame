// "Sparrow · awaiting orders": on foot with a bird out, a box says what the parked Sparrow is doing and which
// orders it takes. O (or a tap on the box) toggles Sentry; flying hides the box. This is the Classic HUD:
// the default Field HUD keeps the screen blank on foot and leaves the box out (src/ui/fieldHud.css).
module.exports = async (t) => {
  const { page, errors } = await t.open({ mobile: !!process.env.MOBILE, storage: { 'skydrone.settings': { hudStyle: 'classic' } } }); // MOBILE=1 runs it on the phone profile
  await t.startGame(page);
  const box = () => page.evaluate(() => { const el = document.querySelector('#bird-orders'); return { shown: !el.hidden && getComputedStyle(el).display !== 'none', text: el.textContent, cls: el.className }; });
  const b0 = await box();
  t.check(!b0.shown, 'no box before a Sparrow is out', b0);
  await page.evaluate(() => window.__launch());
  await page.waitForFunction(() => window.__game.controlMode === 'drone' && window.__game.bot, null, { timeout: 10000 });
  await page.waitForTimeout(600);
  const b1 = await box();
  t.check(!b1.shown, 'the box hides while you fly', b1);
  await page.evaluate(() => window.__launch && document.querySelector('#bird-orders')); await page.keyboard.press('KeyT'); // hood down: the bird stays parked
  await page.waitForFunction(() => window.__game.controlMode === 'human', null, { timeout: 5000 });
  await page.waitForTimeout(600);
  const b2 = await box();
  t.log('parked', b2);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  t.check(b2.shown && /Sparrow · (on sentry|awaiting orders|engaging)/i.test(b2.text) && /fly/i.test(b2.text), 'on foot the box names the parked Sparrow and its orders', b2);
  const armed = await page.evaluate(() => window.__game.bot.tools.some((x) => x.kind === 'gun'));
  if (armed) {
    await page.keyboard.press('KeyO'); await page.waitForTimeout(300);
    const b3 = await box();
    t.check(/awaiting orders/i.test(b3.text) && /O sentry/i.test(b3.text), 'O stands the Sentry down: awaiting orders', b3);
    await page.click('#bird-orders'); await page.waitForTimeout(300);
    const b4 = await box();
    t.check(/on sentry|engaging/i.test(b4.text), 'a click on the box puts it back on sentry', b4);
  }
  // The class is reset every frame, so read the box in the same call that sets it.
  const inField = await page.evaluate(() => { document.body.classList.add('field'); return getComputedStyle(document.querySelector('#bird-orders')).display; });
  t.check(inField === 'none', 'the Field HUD leaves the box out', inField);
  t.noErrors(errors);
};
