import { expect, test } from '@playwright/test';
import { api, isLocal, testAccounts } from './accounts';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';

// A small, fully synthetic one-page text PDF, including real xref byte offsets.
function coursePDF(lines:string[]){
  const body='BT /F1 12 Tf 60 710 Td 19 TL '+lines.map(line=>'('+line+") Tj T*").join(' ')+' ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+body.length+' >>\nstream\n'+body+'\nendstream'];
  let content='%PDF-1.4\n',xref='xref\n0 6\n0000000000 65535 f \n';
  objects.forEach((item,i)=>{xref+=String(content.length).padStart(10,'0')+' 00000 n \n';content+=(i+1)+' 0 obj\n'+item+'\nendobj\n';});
  return Buffer.from(content+xref+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+content.length+'\n%%EOF');
}

test('global actions, independent CSV sections and local PDF review persist for the right account',async({page:p})=>{
  const qa=testAccounts();
  const button=(name:string)=>p.getByRole('button',{name,exact:true});
  const link=(name:string)=>p.getByRole('link',{name,exact:true});
  const file=p.locator('input[type=file]');
  const upload=(name:string,buffer:Buffer)=>file.setInputFiles({name,mimeType:name.endsWith('.pdf')?'application/pdf':'text/csv',buffer});
  const dialog=p.getByRole('dialog');
  const subject=(name:string)=>p.locator('main').getByRole('link',{name:new RegExp('^'+name)}).first();
  const errors:string[]=[];
  p.on('pageerror',e=>errors.push(e.name));
  try {
    const a=await qa.create(), b=await qa.create();
    await p.addInitScript(()=>{
      if(!localStorage.getItem('prefs-tested')){
        localStorage.setItem('study-tracker:theme','physics');
        localStorage.setItem('subject-theme-enabled','true');
        localStorage.setItem('prefs-tested','1');
      }
    });
    await p.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
    await p.goto('/login');
    await p.locator('#email').fill(a.email);
    await p.locator('#password').fill(a.password);
    await p.locator('button[type=submit]').click();
    await button('Get started').click();
    await button('Subjects').click();
    await p.getByRole('menuitem',{name:'All subjects'}).click();
    await expect(p.getByText('No active subjects yet')).toBeVisible();
    await link('Dashboard').click();
    for(const name of ['Information Technology','Mathematics']) await p.getByLabel(name,{exact:true}).click();
    await button('Confirm selection').click();
    await link('Open syllabus').click();
    await expect(p.getByRole('heading',{name:'Choose a subject'})).toBeVisible();
    await subject('Mathematics').click();
    await expect(p).toHaveURL(/\/math\/syllabus$/);
    await p.goBack();
    await expect(p.getByRole('heading',{name:'Choose a subject'})).toBeVisible();
    await p.goForward();
    await button('Import CSV or PDF').click();
    expect(await p.evaluate(()=>localStorage.getItem('study-tracker:theme'))).toBe('system');
    await expect(p.locator('html')).toHaveClass(/dark/);
    await expect(p.locator('html')).not.toHaveAttribute('data-subject-theme',/.+/);
    await upload('bad.pdf',Buffer.from('invalid document'));
    await expect(dialog.getByRole('alert')).toContainText('readable PDF');
    const csv='Chapter,,Objective,Outcome,Subject,Assessment,Marks,Time (minutes),Weight\nGraphs,,Ignore,Find a slope,Algebra,Practice,55,40,38.50%';
    await upload('combined.csv',Buffer.from(csv));
    await expect(dialog.getByRole('alert')).toContainText('one column');
    await p.getByLabel('Column 3 Objective').selectOption('');
    await button('Apply mapping').click();
    await expect(button('Import rows')).toBeDisabled();
    await dialog.getByRole('checkbox',{name:/The file says/}).check();
    if(isLocal){
      await p.setViewportSize({width:320,height:780});
      expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      const axe=await new AxeBuilder({page:p}).include('[role="dialog"]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
      expect.soft(axe.violations.map(v=>v.id)).toEqual([]);
      await p.setViewportSize({width:1280,height:820});
      let failed=false;
      await p.route(api+'/rest/v1/custom_components**',route=>{
        if(!failed && route.request().method()==='POST'){
          failed=true;
          return route.fulfill({status:503,json:{code:'temporary'}});
        }
        return route.continue();
      });
      await button('Import rows').click();
      await expect(dialog.getByRole('alert')).toContainText('batches');
      await expect(p.getByText('1 new · 1 duplicates skipped')).toBeVisible();
    }
    await button('Import rows').click();
    await expect(dialog).toHaveCount(0);
    await expect(p.getByText('Find a slope',{exact:true})).toBeVisible();
    await button('Import CSV or PDF').click();
    await upload('outline.pdf',coursePDF(['Chapter 2 Functions','2.1 Inverses','- Test an inverse','- Compare functions']));
    await expect(p.getByText('2 new · 0 duplicates skipped')).toBeVisible();
    await button('Edit outcome 1').click();
    await dialog.getByRole('textbox',{name:'Learning outcome',exact:true}).fill('=2×π and prove the inverse');
    await p.getByLabel('Include outcome 2').uncheck();
    const download=p.waitForEvent('download');
    await button('Download reviewed CSV').click();
    const csvFile=await download;
    expect(csvFile.suggestedFilename()).toBe('reviewed-study-data.csv');
    await button('Import rows').click();
    await expect(dialog).toHaveCount(0);
    await p.reload();
    const topics=p.getByLabel('Jump to topic');
    await expect(topics).toContainText('Chapter 2 Functions (1)');
    await topics.selectOption({label:'2. Chapter 2 Functions (1)'});
    await expect(button('Graphs 1')).toHaveAttribute('aria-expanded','false');
    await expect(p.getByText('=2×π and prove the inverse',{exact:true})).toBeVisible();
    await expect(p.getByText('Compare functions',{exact:true})).toHaveCount(0);
    await button('Import CSV or PDF').click();
    await upload('reviewed.csv',await readFile(await csvFile.path()));
    await expect(p.getByText('0 new · 1 duplicates skipped')).toBeVisible();
    await button('Cancel').click();
    await link('Notes').click();
    await expect(link('Choose an outcome to annotate')).toBeVisible();
    await link('Dashboard').click();
    await link('Past papers').click();
    await subject('Mathematics').click();
    await p.getByText('Components (1)').click();
    await expect(p.getByText(/38.5% weighting/)).toBeVisible();
    await link('Dashboard').click();
    await link('Study progress').click();
    await expect(p.getByText(/0 of 2 rated/)).toBeVisible();
    await p.goto('/invalid-subject/syllabus');
    await expect(p.getByText('Subject unavailable')).toBeVisible();
    const other=qa.client();
    expect((await other.auth.signInWithPassword({email:b.email,password:b.password})).error).toBeNull();
    for(const table of ['custom_syllabus_nodes','custom_components']){
      const check=await other.from(table).select('id').eq('user_id',a.id);
      expect(check.error).toBeNull();expect(check.data).toEqual([]);
    }
    await other.auth.signOut({scope:'local'});
    expect(errors).toEqual([]);
    console.log('Verified mapped CSV, PDF correction, download replay, navigation and isolation');
  } finally {
    await p.context().close();await qa.cleanup();
  }
});
