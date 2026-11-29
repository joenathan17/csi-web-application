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
    await adminPool.query(`CREATE SCHEMA "${schema}"`);for(const file of ['001_audit_events.sql','002_application.sql','003_distributor_numbering.sql','004_staff_usernames.sql'])await pool.query(await readFile(new URL(`../migrations/${file}`,import.meta.url),'utf8'));
    await mkdir(temporary,{recursive:true});
    const config={...loadConfig(),encryptionKey:randomBytes(32),emailDriver:'local',storageDriver:'local',emailDirectory:path.join(temporary,'mail'),storageDirectory:path.join(temporary,'files')};
    const userId=randomUUID(),password='Synthetic browser test password 123!';await pool.query('INSERT INTO staff_users(id,username,email,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5,$6)',[userId,'browser.test','browser@example.com','Browser Test',await hashPassword(password),'admin']);
    const approver=randomUUID(),archived=randomUUID(),longProfile=randomUUID();
    await pool.query('INSERT INTO staff_users(id,username,email,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5,$6)',[approver,'review.approver','long-staff-address-for-reflow-checks@example.com','Separate Approver',await hashPassword(password),'approver']);
    for(const[id,code,deleted]of [[archived,'REFLOW-ARCHIVED',true],[longProfile,'REFLOW-ACTIVE',false]])await pool.query(`INSERT INTO distributors(id,external_code,name,country,pic_name,pic_email,storage_folder,deleted_at,status) VALUES($1::uuid,$2,$3,$4,$5,$6,($1::uuid)::text,CASE WHEN $7 THEN now() END,CASE WHEN $7 THEN 'inactive' ELSE 'active' END)`,[id,code,'International Distribution '+('LongName'.repeat(15)),'United Arab Emirates','International Contact With A Long Name','long-distributor-mailbox-for-responsive-table-testing@example.com',deleted]);
    await pool.query('INSERT INTO deletion_requests(id,target_id,requester_id,reason) VALUES($1,$2,$3,$4)',[randomUUID(),archived,approver,'Synthetic deletion request with a long reason. '+('UnbrokenContent'.repeat(12))]);
    await pool.query(`INSERT INTO outbox_jobs(id,kind,source_id,distributor_id,deduplication_key,status,error_code) VALUES($1::uuid,'email',$2,$3,($1::uuid)::text,'failed','SYNTHETIC_RETRY_CHECK')`,[randomUUID(),randomUUID(),archived]);
    instance=await buildApp(config,{database:pool,quiet:true});const address=await instance.app.listen({host:'127.0.0.1',port:0});config.publicBaseUrl=`${address}/CSI/`;
    browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL??(process.platform==='win32'?'msedge':'chromium'),headless:true});
    const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
    const releaseVersions=[...(await readFile(new URL('../CHANGELOG.md',import.meta.url),'utf8')).matchAll(/^## \[([\d.]+)\]/gm)].map(match=>match[1]);
    async function checkReleaseHistory(target,screenshot){
      const badge=await target.locator('.topbar-brand').isVisible()?target.locator('.topbar-brand').getByRole('button',{name:`Version ${version}, view release history`,exact:true}):target.getByRole('button',{name:`Version ${version}, view release history`,exact:true}).first();
      await badge.waitFor();await badge.focus();await target.keyboard.press('Enter');
      const dialog=target.getByRole('dialog',{name:'Release history',exact:true});await dialog.waitFor();
      assert.deepEqual(await dialog.locator('article h3').allTextContents(),releaseVersions.map(value=>'v'+value));
      assert.equal(await dialog.getByText('Current version',{exact:true}).count(),1);
      assert.ok(await dialog.getByRole('article',{name:`Version ${version}`,exact:true}).getByRole('listitem').count()>0);
      assert.ok(await dialog.evaluate(element=>{const rect=element.getBoundingClientRect();return rect.left>=0&&rect.right<=innerWidth&&element.scrollWidth<=element.clientWidth;}),'Release history must fit the viewport');
      if(screenshot)await target.screenshot({path:path.join(root,screenshot),fullPage:true});
      await target.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(await badge.evaluate(element=>element===document.activeElement),true);
      await badge.click();await target.getByRole('dialog',{name:'Release history',exact:true}).getByRole('button',{name:'Close release history',exact:true}).click();
    }
    const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(config.publicBaseUrl);await checkReleaseHistory(page);await page.getByRole('textbox',{name:'Username',exact:true}).fill('BROWSER.TEST');await page.getByRole('textbox',{name:'Password',exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('heading',{name:'Latest submissions'}).waitFor();
    await checkReleaseHistory(page,'releases-desktop.png');
    await page.setViewportSize({width:320,height:844});await checkReleaseHistory(page,'releases-mobile.png');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Version branding must fit at 320px');
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('link',{name:'Staff accounts',exact:true}).click();await page.getByRole('button',{name:'Add staff account'}).click();
    const staffPassword='Test123!';const staffDialog=page.getByRole('dialog');await staffDialog.getByRole('textbox',{name:'Username',exact:true}).fill('Logistics.New');await staffDialog.getByRole('textbox',{name:'Full name',exact:false}).fill('New Logistics');await staffDialog.getByRole('textbox',{name:'Contact email',exact:false}).fill('new-logistics@example.com');await staffDialog.getByRole('textbox',{name:'Initial password',exact:false}).fill(staffPassword);assert.equal(await staffDialog.getByRole('textbox',{name:'Initial password',exact:false}).getAttribute('minlength'),'8');await staffDialog.getByRole('button',{name:'Create account',exact:true}).click();
    await page.getByText('@logistics.new',{exact:true}).waitFor();await page.getByRole('row').filter({hasText:'New Logistics'}).getByRole('button',{name:'Manage access'}).click();await page.getByRole('dialog').getByRole('textbox',{name:'Username',exact:true}).fill('logistics.renamed');await page.getByRole('dialog').getByRole('button',{name:'Update access'}).click();await page.getByText('@logistics.renamed',{exact:true}).waitFor();
    const staffContext=await browser.newContext(),staffPage=await staffContext.newPage();await staffPage.goto(config.publicBaseUrl);await staffPage.getByRole('textbox',{name:'Username',exact:true}).fill('LOGISTICS.RENAMED');await staffPage.getByRole('textbox',{name:'Password',exact:true}).fill(staffPassword);await staffPage.getByRole('button',{name:'Sign in',exact:true}).click();await staffPage.getByRole('heading',{name:'Latest submissions'}).waitFor();assert.equal(await staffPage.getByRole('link',{name:'Staff accounts',exact:true}).count(),0);
    await staffPage.getByTitle('Change your password').click();
    const passwordDialog=staffPage.getByRole('dialog'),newPassword=passwordDialog.getByRole('textbox',{name:'New password (at least 8 characters)',exact:false});
    assert.equal(await newPassword.getAttribute('minlength'),'8');assert.equal(await newPassword.getAttribute('maxlength'),'128');
    await passwordDialog.getByRole('textbox',{name:'Current password',exact:true}).fill(staffPassword);await newPassword.fill('Next123!');await passwordDialog.getByRole('button',{name:'Update password',exact:true}).click();await passwordDialog.waitFor({state:'hidden'});
    await staffPage.getByRole('button',{name:'Sign out',exact:true}).click();await staffPage.getByRole('textbox',{name:'Username',exact:true}).fill('logistics.renamed');await staffPage.getByRole('textbox',{name:'Password',exact:true}).fill('Next123!');await staffPage.getByRole('button',{name:'Sign in',exact:true}).click();await staffPage.getByRole('heading',{name:'Latest submissions'}).waitFor();await staffContext.close();
    await page.getByRole('link',{name:'Settings',exact:true}).click();await page.getByRole('textbox',{name:'Last distributor number in the existing app'}).fill('007');await page.getByRole('button',{name:'Initialize numbering'}).click();await page.getByText('008',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Distributors',exact:true}).click();await page.getByRole('button',{name:'Add distributor'}).click();
    const dialog=page.getByRole('dialog');await dialog.getByRole('textbox',{name:'Company name',exact:false}).fill('Browser Demo Company');await dialog.getByRole('textbox',{name:'Country',exact:false}).fill('Singapore');await dialog.getByRole('textbox',{name:'PIC name',exact:false}).fill('Demo Contact');await dialog.getByRole('textbox',{name:'PIC email',exact:false}).fill('pic@example.com');await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Create distributor',exact:true}).click();
    await page.getByRole('link',{name:'BR Browser Demo Company',exact:false}).click();await page.getByText('008',{exact:true}).waitFor();await page.getByRole('button',{name:'Create invitation',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Create invitation',exact:true}).click();
    const invitation=page.getByRole('link',{name:'Open form'});await invitation.waitFor();const inviteUrl=await invitation.getAttribute('href');
    const publicContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});const customer=await publicContext.newPage();customer.on('pageerror',error=>errors.push(error.message));await customer.goto(inviteUrl);
    await customer.getByRole('heading',{name:'Check your inbox'}).waitFor();await checkReleaseHistory(customer);assert.match(new URL(customer.url()).pathname,/\/CSI\/invite$/);
    await page.getByRole('dialog').getByRole('button',{name:'Close dialog'}).click();await page.getByRole('link',{name:'Development mail DEV'}).click();
    const mail=page.locator('.mail-card').filter({has:page.getByRole('heading',{name:'Your CSI verification code'})});await mail.waitFor({timeout:15000}).catch(async()=>{await page.getByRole('button',{name:'Refresh',exact:true}).click();await mail.waitFor();});const message=await mail.locator('pre').textContent();const code=message.match(/\b\d{6}\b/)[0];
    await customer.getByRole('textbox',{name:'Verification code'}).fill(code);await customer.getByRole('button',{name:'Verify email',exact:true}).click();await customer.getByRole('heading',{name:'Your shipping information'}).waitFor();
    const dimensions=await customer.evaluate(()=>({viewport:innerWidth,content:document.documentElement.scrollWidth}));assert.equal(dimensions.viewport,390);assert.ok(dimensions.content<=390,'Public form must not overflow the mobile viewport');
    assert.equal(await customer.getByRole('textbox',{name:'Verified email address *'}).getAttribute('readonly'),'');
    await customer.getByRole('textbox',{name:'Shipping address *'}).fill('123 Browser Test Street');await customer.getByRole('textbox',{name:'Phone number (with country code) *'}).fill('+65 6123 4567');await customer.getByRole('textbox',{name:'Port of discharge *'}).fill('Singapore');await customer.getByRole('checkbox',{name:'I confirm that this shipping information is accurate.'}).check();
    await customer.screenshot({path:path.join(root,'customer-mobile.png'),fullPage:true});
    await customer.getByRole('button',{name:'Submit shipping information'}).click();await customer.getByRole('heading',{name:'Thank you. You’re all set.'}).waitFor();await customer.reload();await customer.getByRole('heading',{name:'Thank you. You’re all set.'}).waitFor();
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
        await page.goto(address+'/CSI/');const card=page.getByRole('link',{name:new RegExp('^'+label+' ')});await card.waitFor();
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
