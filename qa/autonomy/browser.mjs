import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const artifactDir = process.env.STOCKTRACE_BROWSER_OUTPUT;
if (artifactDir) await mkdir(artifactDir, { recursive: true });
const base = process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/#autonomy";
async function screenshot(page, name, options = {}) {
  if (artifactDir) await page.screenshot({ ...options, path: join(artifactDir, `stocktrace-${name}.png`) });
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.STOCKTRACE_CHROMIUM,headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];
    page.on("console", message => {
      if (message.type() === "error" && !message.text().includes("ERR_FAILED")) errors.push(message.text());
    });
    page.on('pageerror', e=>errors.push(e.message));
    page.on('response', r => {if(r.status()>=400) errors.push(r.status()+" "+r.url())});
    await page.goto(base, {waitUntil:'networkidle'});
    const heading = page.getByRole('heading',{name:'Autonomous restock'});
    await heading.waitFor();
    assert(await heading.evaluate(el => el.getBoundingClientRect().top >= document.querySelector("header").getBoundingClientRect().bottom));
    await page.waitForFunction(() => { const c = document.querySelector('.auton-world'); return c.width > 400 && !c.hidden }, null, {timeout:30000});
    await screenshot(page, 'floor');
    await page.getByRole('button',{name:'Follow',exact:true}).click();
    await page.waitForTimeout(450);
    await screenshot(page, 'follow');
    await page.getByRole('button',{name:'Cart CAD',exact:true}).click();
    await page.getByRole('heading',{name:'Mini cart assembly'}).waitFor();
    await page.getByRole('button',{name:'Exploded view'}).waitFor();
    await page.waitForTimeout(650);
    await screenshot(page, 'cad');
    await page.getByRole('button',{name:'Pi 5, Active Cooler, ESP32, 2 × HX711'}).click();
    assert.equal(await page.locator('[data-part="4"]').getAttribute('aria-pressed'), 'true');
    await page.getByRole('button',{name:'Floor',exact:true}).click();
    await page.locator('[data-option="scenario"]').selectOption('detour');
    await page.locator('[data-option="speed"]').selectOption('4');
    await page.getByRole('button',{name:'Start mission',exact:true}).click();
    await page.getByRole('button',{name:'Pause',exact:true}).click();
    await page.getByRole('button',{name:/Start mission|Resume/,exact:true}).click();
    await page.waitForFunction(() => document.querySelector('[data-field="phase"]').textContent === 'Verified', null, {timeout:70000});
    assert.equal(await page.locator('[data-field="verdict"]').textContent(),'VERIFIED');
    assert.equal(await page.locator('[data-field="replans"]').textContent(),'1 replan');
    assert.equal(await page.locator('[data-result="pass"]').count(),4);
    await screenshot(page, 'verified');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button',{name:'Download log'}).click()]);
    const evidence = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(evidence.status,'VERIFIED');
    assert.equal(evidence.latestQr.length,3);
    const [qr] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name:'Save frame'}).click()]);
    const qrFrame = await readFile(await qr.path());
    assert.equal(qrFrame.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    if (artifactDir) await qr.saveAs(join(artifactDir, 'stocktrace-detour-qr.png'));
    await page.locator('#tabs a[href="#lab"]').click();
    await page.getByRole('heading',{name:'Simulation lab',exact:true}).first().waitFor();
    await page.locator('#tabs a[href="#autonomy"]').click();
    assert.equal(await page.locator('[data-field="verdict"]').textContent(),'VERIFIED');
    await page.locator('[data-option="scenario"]').selectOption('wrong');
    await page.getByRole('button',{name:'Start mission',exact:true}).click();
    await page.waitForFunction(() => document.querySelector('[data-field="phase"]').textContent === 'Review needed', null, {timeout:45000});
    assert.match(await page.locator('[data-field="verdict"]').textContent(),/HELD.*LOADED/);
    const mobile = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
    await mobile.goto(base,{waitUntil:'networkidle'});
    await mobile.getByRole('heading',{name:'Autonomous restock'}).waitFor();
    await mobile.waitForFunction(() => document.querySelector('.auton-world').width > 330);
    await screenshot(mobile, 'mobile', {fullPage:true});
    const overflow=await mobile.evaluate(()=>document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow,false,'mobile horizontal overflow');
    assert.deepEqual(errors,[]);
    console.log('Browser passed: 3D, exploded CAD, detour evidence, pause/resume, export, navigation, wrong bay, and mobile.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
