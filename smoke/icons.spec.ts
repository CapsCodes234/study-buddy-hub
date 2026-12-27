import { expect, test, visit } from './test';

test('every icon loads, has the size it claims and stays small', async ({ page }) => {
  await visit(page, '/', { signedIn: false });
  const linked = await page.locator('link[rel=icon], link[rel=apple-touch-icon]').evaluateAll(links => (links as HTMLLinkElement[])
    .map(link => ({ src: link.getAttribute('href'), sizes: link.getAttribute('sizes') ?? link.href.match(/\d+x\d+/)?.[0] })));
  const { icons } = await (await page.request.get('/manifest.webmanifest')).json();
  expect(linked).toHaveLength(2);
  expect(icons).toHaveLength(3);
  for (const { src, sizes } of [...linked, ...icons]) {
    const shown = await page.evaluate(async address => {
      const image = new Image();
      image.src = address;
      await image.decode();
      return image.naturalWidth + 'x' + image.naturalHeight;
    }, src);
    expect(shown, src).toBe(sizes);
    const file = await (await page.request.get(src)).body();
    expect(file.length, src).toBeLessThan(sizes === '1024x1024' ? 300_000 : 70_000);
  }
});

test('the service worker stores only the icon for the tab and reminders', async ({ page }) => {
  const worker = await (await page.request.get('/sw.js')).text();
  expect(worker.match(/[\w/-]+\.(?:png|ico|svg|jpe?g|webp)/g)).toEqual(['icons/icon-192.png']);
});
