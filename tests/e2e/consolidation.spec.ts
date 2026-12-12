import {expect,test} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('shared van plan, capacity conflict and two separate proofs',async({page})=>{
 test.setTimeout(50000);page.setDefaultTimeout(5500);
 await page.addInitScript(()=>localStorage.setItem('freightos-account-language','en'));
 await page.setViewportSize({width:1440,height:950});
 await page.goto('/app/jobs');
 const panel=page.getByTestId('manifest');
 const capture=async(name:string)=>{
   if(process.env.CAPTURE_115==='1')await page.screenshot({path:'docs/screenshots/sprint-11.5/'+name+'.png',animations:'disabled'});
 };
 const button=(name:string)=>panel.getByRole('button',{name,exact:true});
 await panel.getByLabel('Motor vehicle').selectOption('75000000-0000-4000-8000-000000000114');
 for(const city of ['Bursa','Gemlik','Nilüfer'])await panel.getByRole('checkbox',{name:new RegExp(city)}).check();
 await button('Calculate plan').click();
 await expect(panel.getByRole('alert')).toContainText('Payload exceeded');
 await capture('01-capacity');
 await panel.getByRole('checkbox',{name:/Nilüfer/}).uncheck();
 await button('Calculate plan').click();
 await expect(panel.locator('li')).toHaveCount(4);
 await capture('02-legs');
 const result=await new AxeBuilder({page}).include('[data-testid="manifest"]').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
 expect.soft(result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
 await button('Reserve capacity').click();
 await panel.getByLabel('Route, duty and loading review').fill('Synthetic dispatch check');
 await button('Confirm plan').click();
 await button('Dispatch').click();
 await button('Record pickup').click();
 await expect(panel.locator('.ml-event')).toContainText('600 kg');
 await button('Record pickup').click();
 await expect(button('Record delivery')).toBeDisabled();
 await capture('03-dispatch');
 for(const width of [1280,820,390]){
   await page.setViewportSize({width,height:900});
   expect.soft(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 }
 for(let i=0;i<2;i++){
   await panel.locator('.ml-event summary').first().click();
   const pod=panel.getByTestId('epod-panel');
   await pod.locator('[name=recipientName]').fill('Demo '+(i+1));
   if(i===0){
     await pod.locator('h3').first().scrollIntoViewIfNeeded();
     await capture('04-mobile-proof');
     expect.soft(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
   }
   await pod.locator('.epod-submit-bar button').click();
   await expect(button('Record delivery')).toBeEnabled();
   await button('Record delivery').click();
   if(i===0)await expect(panel.locator('.ml-event')).toContainText('400 kg');
 }
 await button('Close trip').click();
 await expect(panel.locator('.ml-route header')).toContainText('Complete');
 await page.setViewportSize({width:1280,height:940});
 await page.getByRole('button',{name:'Light theme',exact:true}).click();
 await panel.scrollIntoViewIfNeeded();
 await capture('05-light');
});
