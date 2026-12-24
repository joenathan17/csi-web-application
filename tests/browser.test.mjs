import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile,mkdir,rm} from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import {chromium} from '@playwright/test';
import {buildApp} from '../src/server/app.ts';
import {loadConfig} from '../src/server/config.ts';
import {hashPassword} from '../src/server/security.ts';

test('desktop and mobile staff/customer workflow reaches a saved CSI and downloadable PDF',{timeout:120000},async()=>{
  if(process.env.NODE_ENV==='production')throw new Error('Browser fixtures require a development database');
  const schema=`csi_browser_${randomUUID().replaceAll('-','')}`,root=path.resolve('.local/browser-tests'),temporary=path.join(root,schema);
  const adminPool=new pg.Pool({connectionString:process.env.DATABASE_URL}),pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema},public`,max:8});
  let instance,browser;
  try{
    await adminPool.query(`CREATE SCHEMA "${schema}"`);for(const file of ['001_audit_events.sql','002_application.sql','003_distributor_numbering.sql','004_staff_usernames.sql','005_shipment_instruction.sql','006_shipment_routing.sql','007_upgrade_open_invitations.sql','008_tt_advance.sql','009_automatic_ocean_freight.sql','010_distributor_team_contacts.sql','011_tt_payment_detail.sql','012_performance_indexes.sql'])await pool.query(await readFile(new URL(`../migrations/${file}`,import.meta.url),'utf8'));
    await mkdir(temporary,{recursive:true});
    const config={...loadConfig(),encryptionKey:randomBytes(32),emailDriver:'local',storageDriver:'local',emailDirectory:path.join(temporary,'mail'),storageDirectory:path.join(temporary,'files')};
    const userId=randomUUID(),password='Synthetic browser test password 123!';await pool.query('INSERT INTO staff_users(id,username,email,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5,$6)',[userId,'browser.test','browser@example.com','Browser Test',await hashPassword(password),'admin']);
    const approver=randomUUID(),archived=randomUUID(),longProfile=randomUUID();
    await pool.query('INSERT INTO staff_users(id,username,email,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5,$6)',[approver,'review.approver','long-staff-address-for-reflow-checks@example.com','Separate Approver',await hashPassword(password),'approver']);
    for(const[id,code,deleted]of [[archived,'REFLOW-ARCHIVED',true],[longProfile,'REFLOW-ACTIVE',false]])await pool.query(`INSERT INTO distributors(id,external_code,name,country,pic_name,pic_email,storage_folder,deleted_at,status) VALUES($1::uuid,$2,$3,$4,$5,$6,($1::uuid)::text,CASE WHEN $7 THEN now() END,CASE WHEN $7 THEN 'inactive' ELSE 'active' END)`,[id,code,'International Distribution '+('LongName'.repeat(15)),'United Arab Emirates','International Contact With A Long Name','long-distributor-mailbox-for-responsive-table-testing@example.com',deleted]);
    await pool.query('INSERT INTO deletion_requests(id,target_id,requester_id,reason) VALUES($1,$2,$3,$4)',[randomUUID(),archived,approver,'Synthetic deletion request with a long reason. '+('UnbrokenContent'.repeat(12))]);
    await pool.query(`INSERT INTO outbox_jobs(id,kind,source_id,distributor_id,deduplication_key,status,error_code) VALUES($1::uuid,'email',$2,$3,($1::uuid)::text,'failed','SYNTHETIC_RETRY_CHECK')`,[randomUUID(),randomUUID(),archived]);
    for(const kind of ['email','pdf'])await pool.query(`INSERT INTO outbox_jobs(id,kind,source_id,distributor_id,deduplication_key,status,error_code) VALUES($1::uuid,$2,$3,$4,($1::uuid)::text,'uncertain','SYNTHETIC_UNCERTAIN')`,[randomUUID(),kind,randomUUID(),archived]);
    instance=await buildApp(config,{database:pool,quiet:true});const address=await instance.app.listen({host:'127.0.0.1',port:0});config.publicBaseUrl=`${address}/CSI/`;
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL??(process.platform==='win32'?'msedge':'chromium'),headless:true});
    const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
    const releaseVersions=[...(await readFile(new URL('../CHANGELOG.md',import.meta.url),'utf8')).matchAll(/^## \[([\d.]+)\]/gm)].map(match=>match[1]);
    async function waitReady(target){await target.locator('dialog.activity-dialog[open]').waitFor({state:'hidden'});}
    async function checkReleaseHistory(target,screenshot){
      await target.locator('dialog.activity-dialog[open]').waitFor({state:'hidden'});
      const badge=await target.locator('.topbar-brand').isVisible()?target.locator('.topbar-brand').getByRole('button',{name:`Version ${version}, view release history`,exact:true}):target.getByRole('button',{name:`Version ${version}, view release history`,exact:true}).first();
      await badge.waitFor();await badge.focus();await target.keyboard.press('Enter');
      const dialog=target.getByRole('dialog',{name:'Release history',exact:true});await dialog.waitFor();
      assert.deepEqual(await dialog.locator('article h3').allTextContents(),releaseVersions.map(value=>'v'+value));
      assert.equal(await dialog.getByText('Current version',{exact:true}).count(),1);
      assert.ok(await dialog.getByRole('article',{name:`Version ${version}`,exact:true}).getByRole('listitem').count()>0);
      assert.ok(await dialog.evaluate(element=>{const rect=element.getBoundingClientRect();return rect.left>=0&&rect.right<=innerWidth&&element.scrollWidth<=element.clientWidth;}),'Release history must fit the viewport');
      if(screenshot)await target.screenshot({path:path.join(root,screenshot),fullPage:true});
      await target.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await badge.evaluate(element=>element===document.activeElement),true);
      await badge.click();await target.getByRole('dialog',{name:'Release history',exact:true}).getByRole('button',{name:'Close release history',exact:true}).click();await dialog.waitFor({state:'hidden'});
    }
    const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(config.publicBaseUrl);await checkReleaseHistory(page);await waitReady(page);await page.getByRole('textbox',{name:'Username',exact:true}).fill('BROWSER.TEST');await waitReady(page);await page.getByRole('textbox',{name:'Password',exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('heading',{name:'Latest submissions'}).waitFor();
    await checkReleaseHistory(page,'releases-desktop.png');
    await page.setViewportSize({width:320,height:844});await checkReleaseHistory(page,'releases-mobile.png');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Version branding must fit at 320px');
    await page.setViewportSize({width:1440,height:1000});
    await page.emulateMedia({reducedMotion:'no-preference'});
    const motionBadge=page.locator('.sidebar').getByRole('button',{name:`Version ${version}, view release history`,exact:true});
    await motionBadge.click();
    const motionDialog=page.getByRole('dialog',{name:'Release history',exact:true});await motionDialog.waitFor();
    assert.ok(await motionDialog.evaluate(element=>element.getAnimations().some(animation=>animation.effect?.getTiming().duration===320)),'Normal motion must animate the entrance');
    await page.waitForFunction(()=>document.querySelector('dialog[open]')?.getAttribute('data-phase')==='open');
    assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden');
    await page.keyboard.press('Tab');assert.equal(await motionDialog.evaluate(element=>element.contains(document.activeElement)),true,'Keyboard focus stays in the dialog');
    await page.keyboard.press('Escape');
    assert.equal(await motionDialog.getAttribute('data-phase'),'closing');assert.equal(await motionDialog.evaluate(element=>element.matches(':modal')),true,'Exit retains the modal barrier');
    assert.ok(await motionDialog.evaluate(element=>element.getAnimations().some(animation=>animation.effect?.getTiming().duration===220)),'Normal motion must animate the exit');
    await motionDialog.waitFor({state:'hidden'});assert.equal(await motionBadge.evaluate(element=>element===document.activeElement),true);assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
    // Escape during entrance and repeated close requests must not leave an orphaned backdrop.
    for(let attempt=0;attempt<2;attempt++){await motionBadge.click();await page.keyboard.press('Escape');await page.keyboard.press('Escape');await motionDialog.waitFor({state:'hidden'});assert.equal(await page.locator('dialog[open]').count(),0);}
    await motionBadge.click();await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(()=>document.querySelector('dialog[open]')?.getAttribute('data-phase')==='open');
    assert.equal(await motionDialog.evaluate(element=>element.getAnimations().filter(animation=>animation.playState==='running').length),0,'Reduced motion stops in-flight animation');
    await page.keyboard.press('Escape');await motionDialog.waitFor({state:'hidden'});
    await checkReleaseHistory(page);
    // Routine reads/navigation stay interactive; only a noticeable network wait shows progress.
    await page.emulateMedia({reducedMotion:'no-preference'});
    let finishSettings,finishNumbering;
    const settingsGate=new Promise(resolve=>finishSettings=resolve),numberingGate=new Promise(resolve=>finishNumbering=resolve);
    const holdSettings=async route=>{await settingsGate;await route.continue();},holdNumbering=async route=>{await numberingGate;await route.continue();};
    await page.route('**/CSI/api/settings',holdSettings);await page.route('**/CSI/api/settings/distributor-numbering',holdNumbering);
    await Promise.all([page.waitForRequest(request=>new URL(request.url()).pathname==='/CSI/api/settings'),page.waitForRequest(request=>new URL(request.url()).pathname==='/CSI/api/settings/distributor-numbering'),page.getByRole('link',{name:'Settings',exact:true}).click()]);
    assert.equal(await page.locator('dialog.activity-dialog[open]').count(),0,'Read requests must not install an input barrier');
    assert.equal(await page.locator('#main').getAttribute('data-direction'),'below');
    assert.notEqual(await page.locator('#main').evaluate(element=>getComputedStyle(element).opacity),'0','Arriving content must not wait for network responses');
    const progress=page.getByRole('progressbar',{name:'Loading progress',exact:true});await progress.waitFor();assert.equal(await progress.getAttribute('aria-valuenow'),null,'Unknown server work must not show a fictional percentage');
    await page.getByRole('link',{name:'Overview',exact:true}).click();await page.getByRole('heading',{name:'Latest submissions'}).waitFor();assert.ok(page.url().endsWith('/CSI/'),'Navigation must work during slow reads');
    assert.equal(await page.locator('#main').getAttribute('data-direction'),'above');
    await page.screenshot({path:path.join(root,'loading-progress.png'),fullPage:true});
    const firstResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/CSI/api/settings');finishSettings();await firstResponse;assert.equal(await progress.isVisible(),true,'One completed request must not hide another slow read');
    const lastResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/CSI/api/settings/distributor-numbering');finishNumbering();await lastResponse;await progress.waitFor({state:'hidden'});
    await page.unroute('**/CSI/api/settings',holdSettings);await page.unroute('**/CSI/api/settings/distributor-numbering',holdNumbering);
    // An instantly fulfilled read and menu motion never flash a progress bar.
    await page.route('**/CSI/api/jobs?*',route=>route.fulfill({json:{jobs:[]}}));
    await page.evaluate(()=>{window.__progressFlashed=false;window.__progressObserver=new MutationObserver(()=>{if(document.querySelector('[role="progressbar"]'))window.__progressFlashed=true;});window.__progressObserver.observe(document.body,{childList:true,subtree:true});});
    await page.getByRole('link',{name:'Processing',exact:true}).click();await page.getByRole('heading',{name:'No processing work yet'}).waitFor();await page.waitForTimeout(400);
    assert.equal(await page.evaluate(()=>{window.__progressObserver.disconnect();return window.__progressFlashed;}),false,'Fast work and motion must never flash progress');
    await page.unroute('**/CSI/api/jobs?*');
    await page.getByRole('link',{name:'Overview',exact:true}).click();await page.getByRole('heading',{name:'Latest submissions'}).waitFor();await waitReady(page);assert.equal(await page.locator('#main').getAttribute('data-direction'),'above');
    const hoverMenu=page.getByRole('link',{name:'Settings',exact:true});await hoverMenu.hover();await page.waitForTimeout(240);assert.notEqual(await hoverMenu.evaluate(element=>getComputedStyle(element).transform),'matrix(1, 0, 0, 1, 0, 0)','Fine-pointer hover should gently enlarge the menu target');
    await page.screenshot({path:path.join(root,'sidebar-motion.png'),fullPage:true});
    await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await hoverMenu.evaluate(element=>getComputedStyle(element).transform),'none');
    // A failed request must release the barrier and leave navigation usable.
    const failJobs=route=>route.abort('failed');await page.route('**/CSI/api/jobs?*',failJobs);
    await page.getByRole('link',{name:'Processing',exact:true}).click();await page.getByRole('alert').waitFor();await waitReady(page);assert.equal(await page.locator('dialog.activity-dialog[open]').count(),0);
    await page.unroute('**/CSI/api/jobs?*',failJobs);await page.getByRole('link',{name:'Overview',exact:true}).click();await page.getByRole('heading',{name:'Latest submissions'}).waitFor();await waitReady(page);
    await page.getByRole('link',{name:'Staff accounts',exact:true}).click();await page.getByRole('button',{name:'Add staff account'}).click();
    const staffPassword='Test123!';const staffDialog=page.getByRole('dialog');await waitReady(page);await staffDialog.getByRole('textbox',{name:'Username',exact:true}).fill('Logistics.New');await waitReady(page);await staffDialog.getByRole('textbox',{name:'Full name',exact:false}).fill('New Logistics');await waitReady(page);await staffDialog.getByRole('textbox',{name:'Contact email',exact:false}).fill('new-logistics@example.com');await waitReady(page);await staffDialog.getByRole('textbox',{name:'Initial password',exact:false}).fill(staffPassword);assert.equal(await staffDialog.getByRole('textbox',{name:'Initial password',exact:false}).getAttribute('minlength'),'8');let finishCreation,creationRequests=0;const creationGate=new Promise(resolve=>finishCreation=resolve);const holdCreation=async route=>{if(route.request().method()==='POST'){creationRequests++;await creationGate;}await route.continue();};await page.route('**/CSI/api/users',holdCreation);
    await staffDialog.locator('form').evaluate(form=>{form.requestSubmit();form.requestSubmit();});await page.getByRole('progressbar',{name:'Loading progress',exact:true}).waitFor();
    await page.keyboard.press('Enter');await staffDialog.locator('form').evaluate(form=>form.requestSubmit());assert.equal(creationRequests,1,'Repeated commands while saving must send only one request');
    finishCreation();
    await page.getByText('@logistics.new',{exact:true}).waitFor();await waitReady(page);await page.unroute('**/CSI/api/users',holdCreation);await page.getByRole('row').filter({hasText:'New Logistics'}).getByRole('button',{name:'Manage access'}).click();await waitReady(page);await page.getByRole('dialog').getByRole('textbox',{name:'Username',exact:true}).fill('logistics.renamed');await page.getByRole('dialog').getByRole('button',{name:'Update access'}).click();await page.getByText('@logistics.renamed',{exact:true}).waitFor();
    const staffContext=await browser.newContext(),staffPage=await staffContext.newPage();await staffPage.goto(config.publicBaseUrl);await waitReady(staffPage);await staffPage.getByRole('textbox',{name:'Username',exact:true}).fill('LOGISTICS.RENAMED');await waitReady(staffPage);await staffPage.getByRole('textbox',{name:'Password',exact:true}).fill(staffPassword);await staffPage.getByRole('button',{name:'Sign in',exact:true}).click();await staffPage.getByRole('heading',{name:'Latest submissions'}).waitFor();assert.equal(await staffPage.getByRole('link',{name:'Staff accounts',exact:true}).count(),0);
    await staffPage.getByTitle('Change your password').click();
    const passwordDialog=staffPage.getByRole('dialog'),newPassword=passwordDialog.getByRole('textbox',{name:'New password (at least 8 characters)',exact:false});
    assert.equal(await newPassword.getAttribute('minlength'),'8');assert.equal(await newPassword.getAttribute('maxlength'),'128');
    await waitReady(staffPage);await passwordDialog.getByRole('textbox',{name:'Current password',exact:true}).fill(staffPassword);await waitReady(staffPage);await newPassword.fill('Next123!');await passwordDialog.getByRole('button',{name:'Update password',exact:true}).click();await passwordDialog.waitFor({state:'hidden'});
    await staffPage.getByRole('button',{name:'Sign out',exact:true}).click();await waitReady(staffPage);await staffPage.getByRole('textbox',{name:'Username',exact:true}).fill('logistics.renamed');await waitReady(staffPage);await staffPage.getByRole('textbox',{name:'Password',exact:true}).fill('Next123!');await staffPage.getByRole('button',{name:'Sign in',exact:true}).click();await staffPage.getByRole('heading',{name:'Latest submissions'}).waitFor();await staffContext.close();
    await page.getByRole('link',{name:'Settings',exact:true}).click();await waitReady(page);await page.getByRole('textbox',{name:'Last distributor number in the existing app'}).fill('006');await page.getByRole('button',{name:'Initialize numbering'}).click();await page.getByText('007',{exact:true}).waitFor();
    await waitReady(page);await page.getByRole('textbox',{name:'Last distributor number in the existing app'}).fill('007');await page.getByRole('button',{name:'Update numbering'}).click();await page.getByText('008',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Distributors',exact:true}).click();await page.getByRole('button',{name:'Add distributor'}).click();
    const dialog=page.getByRole('dialog');await waitReady(page);await dialog.getByRole('textbox',{name:'Company name',exact:false}).fill('Browser Demo Company');await waitReady(page);await dialog.getByRole('textbox',{name:'Country',exact:false}).fill('Singapore');await waitReady(page);await dialog.getByRole('textbox',{name:'PIC name',exact:false}).fill('Demo Contact');await waitReady(page);await dialog.getByRole('textbox',{name:'PIC email',exact:false}).fill('pic@example.com');await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Create distributor',exact:true}).click();
    await page.getByRole('link',{name:'BR Browser Demo Company',exact:false}).click();await page.getByText('008',{exact:true}).waitFor();await page.getByRole('button',{name:'Create invitation',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Create invitation',exact:true}).click();
    const invitation=page.getByRole('link',{name:'Open form'});await invitation.waitFor();const inviteUrl=await invitation.getAttribute('href');
    const stale=await browser.newContext(),staleTab=await stale.newPage();
    await staleTab.goto(`${config.publicBaseUrl}invite#${'x'.repeat(43)}`);await staleTab.getByRole('heading',{name:'Unable to open this form'}).waitFor();
    await staleTab.goto(new URL(inviteUrl,config.publicBaseUrl).href);await staleTab.getByRole('heading',{name:'Check your inbox'}).waitFor();await stale.close();
    const publicContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});const customer=await publicContext.newPage();customer.on('pageerror',error=>errors.push(error.message));await customer.goto(inviteUrl);
    await customer.getByRole('heading',{name:'Check your inbox'}).waitFor();await checkReleaseHistory(customer);assert.match(new URL(customer.url()).pathname,/\/CSI\/invite$/);assert.equal(new URL(customer.url()).hash,'');
    await page.getByRole('dialog').getByRole('button',{name:'Close dialog'}).click();await page.getByRole('link',{name:'Development mail DEV'}).click();
    const mail=page.locator('.mail-card').filter({has:page.getByRole('heading',{name:'Your CSI verification code'})});await mail.waitFor({timeout:15000}).catch(async()=>{await page.getByRole('button',{name:'Refresh',exact:true}).click();await mail.waitFor();});const message=await mail.locator('pre').textContent();const code=message.match(/\b\d{6}\b/)[0];
    // Opening the link again in a second tab of the same browser must leave the first tab usable.
    const secondTab=await publicContext.newPage();await secondTab.goto(inviteUrl);await secondTab.getByRole('heading',{name:'Check your inbox'}).waitFor();await secondTab.close();
    await waitReady(customer);await customer.getByRole('textbox',{name:'Verification code'}).fill(code);await customer.getByRole('button',{name:'Verify email',exact:true}).click();await customer.getByRole('heading',{name:'Customer Shipment Instruction',exact:true}).waitFor();
    const dimensions=await customer.evaluate(()=>({viewport:innerWidth,content:document.documentElement.scrollWidth}));assert.equal(dimensions.viewport,390);assert.ok(dimensions.content<=390,'Public form must not overflow the mobile viewport');
    assert.equal(await customer.getByRole('textbox',{name:'Verified email address *'}).getAttribute('readonly'),'');
    assert.equal(await customer.locator('.public-section').count(),16,'All fifteen template sections plus confirmation must appear');
    await customer.getByRole('textbox',{name:'Building / Street Name *',exact:true}).fill('123 Browser Test Street');
    await customer.getByRole('textbox',{name:'City / Municipality, State / Province *',exact:true}).fill('Singapore');
    await customer.getByRole('textbox',{name:'Postal Code, Country *',exact:true}).fill('123456, Singapore');
    const route=customer.locator('.public-section').nth(4);
    assert.equal(await route.getByText(/Port of Loading/i).count(),0);
    const tolling=route.getByRole('switch',{name:'Tolling'});
    await tolling.check();
    assert.equal(await route.getByRole('textbox').count(),1);
    assert.equal(await route.locator('textarea[required]').count(),1);
    await tolling.uncheck();
    assert.equal(await route.getByRole('textbox').count(),4);
    assert.equal(await route.locator('input[required]').count(),2);
    const firstPort=route.getByRole('textbox',{name:'Port of Discharge (1) *',exact:true});
    const firstDestination=route.getByRole('textbox',{name:'Final Destination (1) *',exact:true});
    const firstMissing=customer.locator('.public-section :required:invalid').first();
    const firstMissingId=await firstMissing.getAttribute('id');
    await customer.getByRole('button',{name:'Submit shipping information'}).click();
    assert.equal(await customer.locator(':focus').getAttribute('id'),firstMissingId);
    assert.equal(await firstPort.getAttribute('aria-invalid'),'true');
    assert.equal(await firstDestination.getAttribute('aria-invalid'),'true');
    await firstPort.fill('Singapore');
    assert.equal(await firstPort.getAttribute('aria-invalid'),'false');
    assert.equal(await firstDestination.getAttribute('aria-invalid'),'true');
    await customer.getByRole('textbox',{name:'Final Destination (1) *',exact:true}).fill('Singapore');
    const recipient=customer.locator('.public-section').nth(6);await recipient.getByRole('textbox',{name:'Name *',exact:true}).fill('Document Recipient Ltd');await recipient.getByRole('textbox',{name:'Address *',exact:true}).fill('456 Document Street, Singapore');await recipient.getByRole('textbox',{name:'E-mail',exact:true}).fill('documents@example.com');
    await customer.getByRole('combobox',{name:'Payment Term *',exact:true}).selectOption('T/T');await customer.getByRole('spinbutton',{name:'T/T days after invoice date *',exact:true}).fill('30');
    const advanced=customer.getByRole('checkbox',{name:'T/T Advanced',exact:true});
    const percentage=customer.getByRole('spinbutton',{name:'T/T Advanced (%) *',exact:true});
    assert.equal(await percentage.count(),0);
    await advanced.check();
    await percentage.fill('25.5');
    await advanced.uncheck();
    assert.equal(await percentage.count(),0);
    await advanced.check();
    assert.equal(await percentage.inputValue(),'');
    await customer.getByRole('combobox',{name:'Payment Term *',exact:true}).selectOption('L/C');assert.equal(await customer.getByRole('spinbutton').count(),0,'L/C must hide T/T days');
    await customer.getByRole('combobox',{name:'Payment Term *',exact:true}).selectOption('T/T');assert.equal(await customer.getByRole('spinbutton').inputValue(),'');await customer.getByRole('spinbutton').fill('30');await advanced.check();await percentage.fill('25.5');
    const days=customer.getByRole('spinbutton',{name:'T/T days after invoice date *',exact:true});
    await customer.setViewportSize({width:1440,height:844});
    assert.equal(Math.round((await days.boundingBox()).y),Math.round((await percentage.boundingBox()).y));
    await customer.setViewportSize({width:390,height:844});
    await customer.getByText('Remaining balance: 74.5% after T/T advance.',{exact:true}).waitFor();
    const detailToggle=customer.getByRole('switch',{name:'Use payment detail instead of days'});
    const detail=customer.getByRole('textbox',{name:'Detail *',exact:true});
    await detailToggle.check();assert.equal(await days.count(),0);
    await detail.fill('Balance against shipping documents');
    await detailToggle.uncheck();assert.equal(await detail.count(),0);
    await days.fill('30');
    const pricing=customer.getByRole('combobox',{name:'Pricing Term *',exact:true});
    const freight=customer.getByRole('textbox',{name:'Ocean Freight *',exact:true});
    assert.equal(await freight.getAttribute('readonly'),'');
    await pricing.selectOption('FOB');assert.equal(await freight.inputValue(),'Collect');
    await pricing.selectOption('CNF');assert.equal(await freight.inputValue(),'Prepaid');
    await customer.getByRole('combobox',{name:'Bill of Lading Requirement *',exact:true}).selectOption('Original');
    await customer.getByRole('checkbox',{name:'Invoice',exact:true}).check();await customer.getByRole('checkbox',{name:'Health Certificate',exact:true}).check();await customer.getByRole('textbox',{name:'Buyer Bank Information',exact:true}).fill('Example Bank - TEST ACCOUNT');
    await customer.getByRole('checkbox',{name:'I confirm that this shipping information is accurate. *'}).check();
    for(const width of [1440,320,390]){
      await customer.setViewportSize({width,height:844});assert.ok(await customer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Shipment form must fit at ${width}px`);
      if(width===320){await customer.locator('.public-section').nth(7).screenshot({path:path.join(root,'shipment-payment-320.png')});await customer.locator('.public-section').nth(12).screenshot({path:path.join(root,'shipment-documents-320.png')});}
    }
    await customer.screenshot({path:path.join(root,'customer-mobile.png'),fullPage:true});
    await customer.getByRole('button',{name:'Submit shipping information'}).click();await customer.getByRole('heading',{name:'Thank you. You’re all set.'}).waitFor();await customer.reload();await customer.getByRole('heading',{name:'Thank you. You’re all set.'}).waitFor();
    const saved=(await pool.query('SELECT payment_days,pricing_term,shipping_documents,recipient_email FROM csi_shipment_details')).rows[0];assert.equal(saved.payment_days,30);assert.equal(saved.pricing_term,'CNF');assert.deepEqual(saved.shipping_documents,['Invoice','Health Certificate']);assert.equal(saved.recipient_email,'documents@example.com');
    await page.getByRole('link',{name:'Distributors',exact:true}).click();await page.getByRole('link',{name:'BR Browser Demo Company',exact:false}).click();
    const pdfLink=page.getByRole('link',{name:'Download PDF',exact:true});for(let i=0;i<12&&!await pdfLink.count();i++){await page.getByRole('button',{name:'Refresh history'}).click();await page.waitForTimeout(400);}await pdfLink.waitFor();
    const pdf=await context.request.get(new URL(await pdfLink.getAttribute('href'),address).href);assert.equal(pdf.status(),200);assert.equal((await pdf.body()).subarray(0,5).toString(),'%PDF-');
    await page.getByRole('button',{name:'View answers'}).click();await page.getByRole('dialog').getByText('Singapore',{exact:true}).first().waitFor();await page.getByRole('dialog').getByRole('button',{name:'Close dialog'}).click();
    const profilePath=new URL(page.url()).pathname;
    await page.getByRole('link',{name:'Overview',exact:true}).click();await page.getByRole('heading',{name:'Latest submissions'}).waitFor();await page.screenshot({path:path.join(root,'staff-desktop.png'),fullPage:true});
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:1000});
      for(const [label,target,filter,value]of [
        ['Active distributors','/CSI/distributors?status=active','Filter distributor status','active'],
        ['CSI received','/CSI/distributors?csi=present','Filter CSI presence','present'],
        ['Awaiting first CSI','/CSI/reports?csi=missing','Filter CSI presence','missing'],
        ['Processing attention','/CSI/jobs?status=attention','Filter processing status','attention'],
      ]){
        await page.goto(address+'/CSI/');const card=page.getByRole('link',{name:new RegExp('^'+label+' ')});await card.waitFor();await waitReady(page);
        const expected=Number((await card.locator('strong').textContent()).replaceAll(',',''));
        assert.equal(await card.getAttribute('href'),target);
        if(width===1440){await card.focus();await page.keyboard.press('Enter');}else await card.click();
        await page.getByRole('combobox',{name:filter,exact:true}).waitFor();
        assert.equal(await page.getByRole('combobox',{name:filter,exact:true}).inputValue(),value);
        if(label==='Processing attention'){
          if(expected===0)await page.getByText('No jobs need attention',{exact:true}).waitFor();
          else await page.locator('table tbody tr').first().waitFor();
          assert.equal(await page.locator('table tbody tr').count(),expected);
        }else{
          await page.getByText(new RegExp(`^${expected} distributors?`)).waitFor();
          assert.equal(await page.locator('table tbody tr').count(),expected);
          const response=await context.request.get(address+'/CSI/api/distributors?'+target.split('?')[1]);assert.equal(response.status(),200);assert.equal((await response.json()).total,expected);
        }
        await page.reload();await page.getByRole('combobox',{name:filter,exact:true}).waitFor();assert.equal(await page.getByRole('combobox',{name:filter,exact:true}).inputValue(),value);
        await page.goBack();await page.locator('a.stat-link').first().waitFor();
      }
    }
    await page.setViewportSize({width:1440,height:1000});await page.goto(address+'/CSI/');
    for(const [link,heading]of [['Active CSI report','Active CSI report'],['Processing','Document & email processing'],['Deletion approvals','Deletion approvals'],['Settings','Workspace settings'],['Staff accounts','Staff accounts'],['Audit trail','Audit trail']]){await page.getByRole('link',{name:link,exact:true}).click();await page.getByRole('heading',{name:heading,exact:true}).waitFor();assert.equal(await page.getByRole('alert').count(),0);}
    await page.setViewportSize({width:390,height:844});await page.reload();await page.getByRole('button',{name:'Toggle navigation'}).click();await page.getByRole('link',{name:'Distributors',exact:true}).click();await page.getByRole('heading',{name:'Distributor directory'}).waitFor();await page.screenshot({path:path.join(root,'staff-mobile.png'),fullPage:true});const layout=await page.evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth,containers:[...document.querySelectorAll('.table-wrap,.panel,main,body,#root,.workspace-body')].map(element=>({name:element.className||element.tagName,width:element.clientWidth,scroll:element.scrollWidth,overflow:getComputedStyle(element).overflowX})),overflow:[...document.querySelectorAll('body *')].filter(element=>element.getBoundingClientRect().right>innerWidth+1).map(element=>({tag:element.tagName,className:element.className})).slice(0,15)}));assert.ok(layout.content<=layout.width,JSON.stringify(layout));
    await page.setViewportSize({width:1440,height:1000});await page.goto(address+'/CSI/reports');await page.getByRole('heading',{name:'Active CSI report',exact:true}).waitFor();await waitReady(page);
    let finishDownload,downloadRequests=0;const downloadGate=new Promise(resolve=>finishDownload=resolve);
    const exportUrl=url=>url.pathname==='/CSI/api/reports/active/export';
    const holdDownload=async route=>{downloadRequests++;await downloadGate;await route.continue();};await page.route(exportUrl,holdDownload);
    const downloaded=page.waitForEvent('download');await page.getByRole('link',{name:'CSV',exact:true}).click();await progress.waitFor();
    await page.getByRole('link',{name:'CSV',exact:true}).evaluate(element=>element.click());assert.equal(downloadRequests,1,'A second download click must be blocked');finishDownload();
    assert.equal((await downloaded).suggestedFilename(),'active-distributors.csv');await waitReady(page);await page.unroute(exportUrl,holdDownload);
    const failDownload=route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Synthetic download failure'})});await page.route(exportUrl,failDownload);
    await page.getByRole('link',{name:'Excel',exact:true}).click();await page.getByRole('alert').waitFor();await waitReady(page);assert.equal(await page.locator('dialog.activity-dialog[open]').count(),0);await page.unroute(exportUrl,failDownload);
    // Staff can close uncertain work and withdraw an approved deletion.
    const uncertain=async()=>(await pool.query(`SELECT kind,status FROM outbox_jobs WHERE deduplication_key IN (SELECT id::text FROM outbox_jobs WHERE distributor_id=$1) AND (error_code='SYNTHETIC_UNCERTAIN' OR status IN ('completed','queued')) AND distributor_id=$1 ORDER BY kind`,[archived])).rows;
    await page.goto(address+'/CSI/jobs?status=attention');await page.getByRole('button',{name:'Resolve',exact:true}).waitFor();
    const reconcileBox=await page.getByRole('button',{name:'Reconcile file',exact:true}).boundingBox(),uploadBox=await page.getByRole('button',{name:'Upload again',exact:true}).boundingBox();assert.ok(Math.max(uploadBox.x-(reconcileBox.x+reconcileBox.width),uploadBox.y-(reconcileBox.y+reconcileBox.height))>=8,'Actions for an uncertain PDF should not run together');
    await page.getByRole('button',{name:'Resolve',exact:true}).click();
    await page.getByRole('dialog').getByRole('combobox').selectOption('delivered');await page.getByRole('dialog').getByRole('button',{name:'Resolve email'}).click();
    await page.getByRole('button',{name:'Resolve',exact:true}).waitFor({state:'detached'});await page.getByRole('dialog').waitFor({state:'detached'});
    await page.getByRole('button',{name:'Upload again',exact:true}).click();await page.getByRole('dialog').getByRole('checkbox').check();await page.getByRole('dialog').getByRole('button',{name:'Upload again'}).click();
    await page.getByRole('dialog').waitFor({state:'detached'});await page.getByRole('button',{name:'Upload again',exact:true}).waitFor({state:'detached'});
    assert.deepEqual(await uncertain(),[{kind:'email',status:'completed'},{kind:'pdf',status:'queued'}]);
    await page.goto(address+'/CSI/approvals');await page.getByRole('button',{name:'Approve',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirm decision'}).click();await page.getByRole('dialog').waitFor({state:'detached'});
    await page.getByRole('button',{name:'Cancel deletion',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Cancel deletion'}).click();await page.getByRole('dialog').waitFor({state:'detached'});
    await page.getByRole('button',{name:'Cancel deletion',exact:true}).waitFor({state:'detached'});assert.equal((await pool.query('SELECT status FROM deletion_requests WHERE target_id=$1',[archived])).rows[0].status,'rejected');
    // 320 CSS pixels also exercises the layout space of a 1280px window at 400% zoom.
    const tableRoutes=['/CSI/','/CSI/distributors',profilePath,'/CSI/reports','/CSI/jobs','/CSI/approvals','/CSI/users','/CSI/activity'];
    for(const route of tableRoutes){
      await page.setViewportSize({width:1440,height:1000});await page.goto(address+route);await page.getByRole('table').first().waitFor();await page.locator('table tbody tr').first().waitFor();
      const originalValues=await page.locator('table .cell-value').allTextContents();
      assert.ok((await page.locator('table').evaluateAll(tables=>tables.every(table=>getComputedStyle(table).display==='table'))),`Desktop should retain tables: ${route}`);
      assert.ok(await page.locator('.table-wrap').evaluateAll(wrappers=>wrappers.every(wrapper=>wrapper.scrollWidth<=wrapper.clientWidth+1)),`Desktop values should wrap within tables: ${route}`);
      for(const width of [960,800,390,320]){
        await page.setViewportSize({width,height:1000});
        const tables=await page.locator('table').evaluateAll(tables=>tables.map(table=>({
          label:table.getAttribute('aria-label'),display:getComputedStyle(table).display,
          wrapperFits:table.parentElement.scrollWidth<=table.parentElement.clientWidth+1,
          cells:[...table.querySelectorAll('td')].filter(cell=>cell.querySelector('.cell-value')?.textContent?.trim()).map(cell=>{
            const value=cell.querySelector('.cell-value'),label=cell.querySelector('.cell-label'),header=document.getElementById(cell.getAttribute('headers'));
            const bounds=value.getBoundingClientRect();return{label:label?.textContent,visible:getComputedStyle(label).display!=='none',headerMatches:table.contains(header)&&header?.getAttribute('scope')==='col',fits:bounds.left>=0&&bounds.right<=innerWidth+1&&value.scrollWidth<=value.clientWidth+1};
          }),
          actions:[...table.querySelectorAll('a,button')].filter(element=>element.getClientRects().length).every(element=>{const bounds=element.getBoundingClientRect();return bounds.left>=0&&bounds.right<=innerWidth+1;}),
        })));
        assert.ok(tables.every(table=>table.label&&(table.display==='block'||(width===960&&table.display==='table'))&&table.wrapperFits&&table.actions&&table.cells.every(cell=>cell.label&&cell.visible===(table.display==='block')&&cell.headerMatches&&cell.fits)),`${route} at ${width}px: ${JSON.stringify(tables)}`);
        assert.deepEqual(await page.locator('table .cell-value').allTextContents(),originalValues,'Reflow must preserve every value and action');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${route} must fit at ${width}px`);
        if(route===profilePath&&width===320){await page.getByRole('button',{name:'View answers'}).click();await page.getByRole('dialog').getByRole('button',{name:'Close dialog'}).click();await page.screenshot({path:path.join(root,'history-reflow-320.png'),fullPage:true});}
        if(route==='/CSI/distributors'&&width===800)await page.screenshot({path:path.join(root,'directory-reflow-800.png'),fullPage:true});
      }
    }
    assert.deepEqual(errors,[]);
    await publicContext.close();await context.close();
  }finally{
    if(browser)await browser.close();if(instance)await instance.app.close();await pool.end();
    if(!/^csi_browser_[a-f0-9]{32}$/.test(schema))throw new Error('Unsafe browser schema');await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await adminPool.end();
    if(!temporary.startsWith(root+path.sep)||path.basename(temporary)!==schema)throw new Error('Unsafe browser fixture directory');await rm(temporary,{recursive:true,force:true});
  }
});
