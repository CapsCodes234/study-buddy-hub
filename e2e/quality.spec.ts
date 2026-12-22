import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { testAccounts, isLocal } from './accounts';

const sizes = [320,375,390,540,768,820,1024,1180,1366,1440,1920];
async function widths(p: Page, screen: string) {
  for (const width of sizes) {
    await p.setViewportSize({width,height:width === 820 ? 1180 : width === 768 ? 1024 : width === 1024 ? 768 : width === 1180 ? 820 : width < 600 ? 812 : 940});
    const excess = await p.evaluate(() => Math.max(0, ...Array.from(document.querySelectorAll('main, header, [role=dialog]')).map(el => el.scrollWidth - el.clientWidth)));
    expect.soft(excess, screen + ' layout at ' + width).toBeLessThanOrEqual(1);
    if (width === 375 || width === 820 || width === 1440) await p.screenshot({path:'.qa/' + screen + '-' + width + '.png',fullPage:true});
  }
}
async function checkAxe(p: Page, name: string) {
  const results = await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  const issues = results.violations.map(v => [v.id,v.impact,v.nodes.length, v.nodes.slice(0,2).map(node => node.target.join(' '))]);
  console.log('Axe', name, JSON.stringify(issues).slice(0,700));
  expect.soft(issues.length, name + ' accessibility').toBe(0);
}

test('responsive layouts, custom subject lifecycle and keyboard navigation',async ({page:p}) => {
  test.skip(!isLocal);
  test.setTimeout(360000);
  const qa = testAccounts();
  const button = (name:string) => p.getByRole('button',{name,exact:true});
  const link = (name:string) => p.getByRole('link',{name,exact:true});
  const label = (name:string) => p.getByLabel(name,{exact:true});
  const close = async () => expect(p.getByRole('dialog')).toHaveCount(0);
  try {
    await p.emulateMedia({colorScheme:'light', reducedMotion:'reduce'});
    await p.goto('/');
    await expect(p.getByTestId('hero-product-preview')).toBeVisible();
    await widths(p,'landing');
    await checkAxe(p,'landing');
    await p.goto('/exams');
    await expect(p.locator('#email')).toBeVisible();
    await p.locator('#email').fill('qa-invalid@example.com');
    await p.locator('#password').fill('invalid-testing-only');
    await p.locator('button[type=submit]').click();
    await expect(p.getByText(/Check your email and password/)).toBeVisible();
    const account = await qa.create();
    await p.locator('#email').fill(account.email);
    await p.locator('#password').fill(account.password);
    await p.locator('button[type=submit]').click();
    await button('Get Started').click({timeout:30000});
    await p.setViewportSize({width:320,height:800});
    await p.getByRole('tab',{name:'Custom subject',exact:true}).click();
    await p.locator('#custom-name').fill('Test Literature');
    await p.locator('#custom-qualification').fill('AS Level');
    await button('Add Custom Subject').click();
    await expect(p.getByRole('heading',{name:'Planner',exact:true})).toBeVisible();
    await widths(p,'planner');
    await link('Dashboard').click();
    await expect(p.getByText('Test Literature')).toBeVisible();
    await widths(p,'dashboard');
    await checkAxe(p,'dashboard');
    await link('Open syllabus').click();
    await button('Import CSV or PDF').click();
    const csv = 'Main Topic,Subtopic,Bullet,Level\nDrama,Comedy,Identify the protagonist,AS\nDrama,Comedy,Analyse dialogue,A2';
    await p.locator('input[type=file]').setInputFiles({name:'study.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await expect(p.getByText('2 new · 0 duplicates skipped')).toBeVisible();
    await button('Import rows').click();
    await close();
    await expect(p.getByText('Analyse dialogue')).toBeVisible();
    await widths(p,'syllabus');
    await checkAxe(p,'syllabus');
    await link('Papers').click();
    await button('Log a paper').click();
    await widths(p,'paper-dialog');
    await p.keyboard.press('Escape');
    await close();
    await p.getByText('Components (0)').click();
    await button('Add component').click();
    await label('Component name').fill('Essay');
    await label('Total marks').fill('25');
    await button('Save component').click();
    await close();
    await expect(p.getByText('Essay · 25 marks')).toBeVisible();
    await link('Settings').click();
    await label('Display name').fill('Reader');
    await button('Save profile').click();
    await expect(p.getByText('Profile saved.')).toBeVisible();
    await p.getByRole('combobox',{name:'Theme',exact:true}).selectOption('dark');
    await expect(p.locator('html')).toHaveClass(/dark/);
    await p.reload();
    await expect(label('Display name')).toHaveValue('Reader');
    await expect(p.locator('html')).toHaveClass(/dark/);
    await p.getByText('Categories, timing and quiet hours').click();
    await p.getByLabel('Quiet hours',{exact:true}).check();
    await widths(p,'settings-dark');
    await checkAxe(p,'settings-dark');
    await button('Edit Test Literature').click();
    await p.locator('#custom-name').fill('Drama studies');
    await button('Save changes').click();
    await close();
    await button('Archive Drama studies').click();
    await button('Restore Drama studies').click();
    await expect(button('Archive Drama studies')).toBeVisible();
    await p.setViewportSize({width:320,height:812});
    await button('Subjects').click();
    await p.getByRole('menuitem',{name:'Drama studies'}).click();
    await link('Syllabus').click();
    await expect(p.getByText('Analyse dialogue')).toBeVisible();
    await p.reload();
    await expect(p.getByText('Analyse dialogue')).toBeVisible();
    await p.keyboard.press('Tab');
    await expect(link('Skip to content')).toBeFocused();
    await p.keyboard.press('Enter');
    await expect(p.locator('main')).toBeFocused();
    await button('Open account menu').click();
    const finished = p.waitForResponse(r => r.url().includes('/auth/v1/logout') && r.request().method() === 'POST');
    await p.getByRole('menuitem',{name:'Sign out'}).click();
    expect((await finished).ok()).toBe(true);
    await expect(p.locator('#email')).toBeVisible();
    await expect(button('Open account menu')).toHaveCount(0);
  } finally {
    await p.context().close();
    await qa.cleanup();
  }
});
