// Optional browser regression tests for the standalone demo (no game connection).
// Run with node --test tests/layout.cjs after installing Playwright and Chromium.
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const demo = pathToFileURL(path.resolve(__dirname, '../demo.html')).href;
let browser;
before(async () => { browser = await chromium.launch({channel:process.env.DCR_BROWSER || undefined,ignoreDefaultArgs:['--hide-scrollbars']}); });
after(async () => { await browser?.close(); });

async function openDemo(t,width=1440,height=900) {
  const page=await browser.newPage({viewport:{width,height},offline:true});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  t.after(async()=>{ await page.close(); assert.deepEqual(errors,[]); });
  await page.goto(demo);
  await page.locator('#dcr-settings').waitFor();
  return page;
}

for (const layout of ['classic','modern']) {
  test(layout+' settings use the dashboard, preserve preferences and leave navigation usable',async t=>{
    const page=await openDemo(t);
    await page.selectOption('#layout',layout);
    const menu=page.locator('#dcr-settings');
    const pane=page.locator('#DashboardContent > #dcr-settings-pane');
    await menu.click();
    assert.equal(await page.locator('dialog[open]').count(),0);
    assert.ok(await pane.isVisible());
    assert.match(await pane.locator('#scriptVersion').innerText(),/Version \d+\.\d+\.\d+/);
    assert.ok(await pane.getByRole('radio',{name:'Centered'}).isChecked());
    await pane.getByRole('radio',{name:'Next to ship panel'}).check();
    await pane.locator('[value=cyan]').check();
    await pane.locator('#fighters').check();
    await pane.locator('#purchase').check();
    await pane.locator('[value=custom]').check();
    await pane.locator('#custom').fill('40');
    await pane.locator('#custom').press('Tab');
    await pane.locator('summary').click();
    await pane.locator('#receiptList p').waitFor();
    await page.locator('#overview').click();
    assert.equal(await pane.count(),0);
    await menu.click();
    for (const selector of ['[value=cyan]','#fighters','#purchase','[value=custom]'])
      assert.ok(await pane.locator(selector).isChecked());
    assert.equal(await pane.locator('#custom').inputValue(),'40');
    assert.ok(await pane.getByRole('radio',{name:'Next to ship panel'}).isChecked());
    assert.equal(await pane.locator('#receiptManager[open]').count(),0);
    await page.locator('#overview').click();
    await page.selectOption('#example','fighter');
    await page.locator('#dcr-transfer-button').click();
    await checkAlignment(page,true);
    const initial=await positions(page);
    await page.locator('[data-key=fighters]').fill('100');
    assert.deepEqual(await positions(page),initial);
    assert.match(await page.locator('#plan').innerText(),/Purchased 80/);
  });
}

async function openBesideShip(page) {
  await page.locator('#dcr-settings').click();
  await page.getByRole('radio',{name:'Next to ship panel'}).check();
  await page.locator('#overview').click();
  await page.locator('#dcr-transfer-button').click();
}

async function checkAlignment(page,beside) {
  const dialog=page.locator('dialog[open]');
  await page.waitForFunction(expected=>{
    const modal=document.getElementById('darian-direct-cargo-relay').shadowRoot.querySelector('dialog[open]');
    const box=modal?.getBoundingClientRect();
    const right=document.getElementById('LeftContent').getBoundingClientRect().right;
    return expected ? box?.top===0 && Math.abs(box.left-right)<0.1 :
      box?.top===10 && Math.abs(box.left+box.width/2-document.documentElement.clientWidth/2)<0.1;
  },beside);
  const box=await dialog.boundingBox();
  assert.equal(box.width,860);
  assert.ok(box.y+box.height<=page.viewportSize().height-10);
}

test('the last available pixel determines alignment without changing the order or preference',async t=>{
  const page=await openDemo(t,1440,720);
  await openBesideShip(page);
  await checkAlignment(page,true);
  const initial=await positions(page);
  const amount=page.locator('[data-key=duranium]');
  await amount.fill('1300');
  assert.ok(await page.locator('#confirmRisk').isVisible());
  assert.deepEqual(await positions(page),initial);
  const scrollbar=await page.evaluate(()=>innerWidth-document.documentElement.clientWidth);
  const exact=400+860+scrollbar;
  for (const width of [exact,exact-1,1024,exact,1920]) {
    await page.setViewportSize({width,height:720});
    await checkAlignment(page,width>=exact);
    assert.equal(await amount.inputValue(),'1300');
    assert.ok(await page.locator('#confirmRisk').isVisible());
  }
  await page.locator('#close').click();
  await page.locator('#dcr-settings').click();
  assert.ok(await page.getByRole('radio',{name:'Next to ship panel'}).isChecked());
  await page.getByRole('radio',{name:'Centered'}).check();
  await page.locator('#overview').click();
  await page.locator('#dcr-transfer-button').click();
  await checkAlignment(page,false);
});

test('scaling the ship panel, hiding it and rotating the viewport use the visible panel edge',async t=>{
  const page=await openDemo(t,1440,900);
  await openBesideShip(page);
  for(const scale of [1.25,1.5,0.875,1]) {
    await page.evaluate(factor=>{
      document.getElementById('LeftContent').style.transform='scale('+factor+')';
      window.dispatchEvent(new Event('vgap:scalechange'));
    },scale);
    await checkAlignment(page,scale!==1.5);
  }
  await page.evaluate(()=>{ document.getElementById('LeftContent').style.display='none'; });
  await checkAlignment(page,false);
  await page.evaluate(()=>{ document.getElementById('LeftContent').style.display=''; });
  await checkAlignment(page,true);
  await page.setViewportSize({width:1440,height:1500});
  await checkAlignment(page,false);
  await page.setViewportSize({width:1440,height:900});
  await checkAlignment(page,true);
});

test('position options wrap in a narrow dashboard and remain independent of transfer options',async t=>{
  const page=await openDemo(t,1440,900);
  await page.locator('#dcr-settings').click();
  const group=page.getByRole('radiogroup',{name:'Transfer dialog position'});
  const centered=group.getByRole('radio',{name:'Centered'});
  const beside=group.getByRole('radio',{name:'Next to ship panel'});
  assert.ok(await centered.isChecked());
  assert.equal((await centered.boundingBox()).y,(await beside.boundingBox()).y);
  assert.ok((await group.boundingBox()).y>(await page.locator('#choices').boundingBox()).y);
  await page.locator('#megacredits').check();
  const stored=()=>page.evaluate(()=>Array.from(samples.entries()));
  const before=await stored();
  await page.setViewportSize({width:320,height:800});
  assert.ok((await beside.boundingBox()).y>(await centered.boundingBox()).y);
  await beside.check();
  assert.deepEqual(await stored(),[...before,['darian-direct-cargo-relay.dialogPosition','ship']]);
  assert.ok(await page.locator('#megacredits').isChecked());
});

async function positions(page) {
  return page.locator('dialog[open], #rows button').evaluateAll(nodes=>nodes.map(node=>{
    const {x,y}=node.getBoundingClientRect();
    return [x,y];
  }));
}

test('step buttons share width and font size through resizing, including locked rows',async t=>{
  const page=await openDemo(t);
  await page.locator('#dcr-settings').click();
  await page.locator('#torpedoes').check();
  await page.locator('#overview').click();
  await page.locator('#dcr-transfer-button').click();
  assert.ok(await page.locator('#rows .locked').count());
  for(const width of [1280,821,820,550,500,441,440,420,400,390,360,320,500,1280]) {
    await page.setViewportSize({width,height:800});
    const rows=await page.locator('#rows .row').evaluateAll(nodes=>nodes.map(row=>{
      const buttons=[...row.querySelectorAll('.step button')];
      const rects=buttons.map(b=>b.getBoundingClientRect());
      const size=buttons.map(b=>parseFloat(getComputedStyle(b).fontSize));
      const available=row.clientWidth-parseFloat(getComputedStyle(row).paddingInlineStart)*2;
      return {
        available, count:buttons.length, stacked:rects[4].top>rects[0].top,
        widths:rects.map(r=>r.width),heights:rects.map(r=>r.height),size,
        clipped:buttons.some(b=>b.scrollWidth>b.clientWidth),
        overlap:rects.some((r,i)=>i && rects[i-1].bottom>r.top && rects[i-1].right>r.left)
      };
    }));
    for(const row of rows) {
      const message=width+' px viewport';
      assert.equal(row.count,8);
      assert.ok(Math.max(...row.widths)-Math.min(...row.widths)<0.1,message);
      assert.equal(new Set(row.size).size,1,message);
      assert.ok(row.size[0]>=11 && row.size[0]<=13,message);
      assert.ok(row.heights.every(h=>Math.abs(h-34)<0.5),message);
      assert.equal(row.clipped,false,message);
      assert.equal(row.overlap,false,message);
      assert.equal(row.stacked,row.available<344,message);
      if(width===420) assert.ok(row.size[0]>11 && row.size[0]<13,message);
      if(width>=500) assert.equal(row.size[0],13,message);
    }
  }
});

for (const [width,height] of [[1920,1080],[1366,768],[1024,680],[800,900],[520,800],[400,800],[320,800]]) {
  test(width+'x'+height+' step and Max buttons stay put through warnings and clearing',async t=>{
    const page=await openDemo(t,width,height);
    await page.selectOption('#example','unknown');
    await page.locator('#dcr-transfer-button').click();
    const before=await positions(page);
    assert.equal(before.length,1+6*9);
    assert.equal(before[0][1],10);
    const button=page.getByRole('button',{name:'Duranium +100',exact:true});
    const {x,y,width:w,height:h}=await button.boundingBox();
    for(let i=1;i<=13;i++) {
      await page.mouse.click(x+w/2,y+h/2);
      assert.equal(await page.locator('[data-key=duranium]').inputValue(),String(i*100));
      assert.deepEqual(await positions(page),before);
      assert.equal(await page.locator('#confirmRisk').isVisible(),i>12);
    }
    await page.locator('[data-key=neutronium]').fill('600');
    assert.match(await page.locator('#capacityNote').innerText(),/cargo hold and fuel tank/);
    assert.deepEqual(await positions(page),before);
    await page.locator('[data-key=duranium]').fill('0');
    await page.locator('[data-key=neutronium]').fill('0');
    assert.equal(await page.locator('#capacityNote').innerText(),'');
    assert.deepEqual(await positions(page),before);
  });
}

test('cloak advice follows target selection below the rows without shifting transfer buttons',async t=>{
  const page=await openDemo(t);
  await page.evaluate(()=>{
    const getHull=vgap.getHull;
    vgap.getHull=id=>id===a.t.hullid ? {...getHull(id),cancloak:true} : getHull(id);
    a.t.iscloaked=true;
    a.u.hullid=3;
    a.rst.ships.push(a.u);
    vgap.plugin.processload();
  });
  await page.locator('#dcr-transfer-button').click();
  const advice=page.locator('#advice');
  await page.selectOption('#target','91');
  const before=await positions(page);
  assert.ok(await advice.isHidden());
  await page.selectOption('#target','88');
  assert.match(await advice.innerText(),/target ship is cloaked/);
  const rows=await page.locator('#rows').boundingBox();
  assert.ok((await advice.boundingBox()).y>=rows.y+rows.height);
  assert.deepEqual(await positions(page),before);
  await page.getByRole('button',{name:'Duranium +1',exact:true}).click();
  assert.ok(await page.locator('#apply').isEnabled());
  assert.deepEqual(await positions(page),before);
  await page.selectOption('#target','91');
  assert.ok(await advice.isHidden());
});

test('the dialog uses all but 10 px at each edge before it needs to scroll',async t=>{
  const page=await openDemo(t,1280,1440);
  await page.selectOption('#example','unknown');
  await page.locator('#dcr-transfer-button').click();
  await page.locator('[data-key=duranium]').fill('1300');
  await page.locator('[data-key=neutronium]').fill('123');
  const dialog=page.locator('dialog[open]');
  const overflowing=()=>dialog.evaluate(node=>node.scrollHeight>node.clientHeight);
  const natural=await dialog.boundingBox();
  assert.equal(natural.y,10);
  const center=()=>page.evaluate(()=>document.documentElement.clientWidth/2);
  assert.equal(natural.x+natural.width/2,await center());
  assert.equal(await overflowing(),false);

  // The full warning and footer fit with just the two margins left over.
  await page.setViewportSize({width:1280,height:Math.ceil(natural.height)+20});
  const fit=await dialog.boundingBox();
  assert.equal(fit.y,10);
  assert.equal(fit.height,natural.height);
  // Resizing can add a page scrollbar behind the modal.
  assert.equal(fit.x+fit.width/2,await center());
  assert.equal(await overflowing(),false);

  await page.setViewportSize({width:1280,height:680});
  const short=await dialog.boundingBox();
  assert.equal(short.y,10);
  assert.equal(short.y+short.height,670);
  assert.equal(await overflowing(),true);
});

test('removing a warning at the bottom of a scrolled dialog keeps the clicked row in place',async t=>{
  const page=await openDemo(t,1280,660);
  await page.locator('#dcr-transfer-button').click();
  await page.locator('[data-key=duranium]').fill('1201');
  const dialog=page.locator('dialog[open]');
  await dialog.evaluate(node=>{node.scrollTop=node.scrollHeight;});
  const before=await positions(page);
  assert.ok(await dialog.evaluate(node=>node.scrollTop>0));
  const minus=page.getByRole('button',{name:'Duranium −1',exact:true});
  await minus.click();
  assert.equal(await page.locator('[data-key=duranium]').inputValue(),'1200');
  assert.deepEqual(await positions(page),before);
  await dialog.evaluate(node=>{node.scrollTop=0;});
  await page.locator('#close').click();
  await page.locator('#dcr-transfer-button').click();
  assert.equal(await dialog.evaluate(node=>node.scrollTop),0);
});

test('dashboard replacement updates the client pane and preserves the receipt review',async t=>{
  const page=await openDemo(t);
  await page.selectOption('#example','invalid');
  await page.evaluate(()=>{
    const content=document.querySelector('#DashboardContent');
    vgap.dash={content:{
      0:content,
      empty(){content.replaceChildren();},
      children(selector){return content.querySelectorAll(selector);}
    }};
  });
  await page.locator('#dcr-settings').click();
  assert.ok(await page.evaluate(()=>vgap.dash.pane[0]===document.querySelector('#dcr-settings-pane')));
  await page.locator('#receiptManager summary').click();
  await page.locator('#receiptList input').first().check();
  await page.locator('#reviewDelete').click();
  assert.ok(await page.locator('#confirmDelete').isVisible());
  await page.locator('#keepReceipts').click();
  assert.ok(await page.locator('#receiptList input').first().isChecked());
  await page.locator('#overview').click();
  assert.equal(await page.locator('#dcr-settings-pane').count(),0);
});

test('the compact overview shortcut expands and collapses settings without replacing the overview',async t=>{
  const page=await openDemo(t);
  await page.selectOption('#layout','classic');
  await page.addStyleTag({content:'#DashboardMenu{display:none}'});
  await page.setViewportSize({width:720,height:800});
  const shortcut=page.locator('#TurnSummary > #dcr-settings');
  await shortcut.click();
  const pane=page.locator('#TurnSummary > #dcr-settings-pane');
  assert.ok(await pane.isVisible());
  await shortcut.click();
  assert.equal(await pane.count(),0);
  assert.ok(await shortcut.isVisible());
});

test('optional rows stay fixed when ammunition and money notices appear together',async t=>{
  const page=await openDemo(t,1366,768);
  await page.selectOption('#example','torp');
  await page.locator('#dcr-settings').click();
  await page.locator('#megacredits').check();
  await page.locator('#torpedoes').check();
  await page.locator('#overview').click();
  await page.locator('#dcr-transfer-button').click();
  const initial=await positions(page);
  await page.locator('[data-key=torpedoes]').fill('100');
  await page.locator('[data-key=megacredits]').fill('10000');
  const advice=await page.locator('#advice').innerText();
  assert.match(advice,/Unknown target torpedo type/);
  assert.match(advice,/Target MC balance unknown/);
  assert.deepEqual(await positions(page),initial);
});
