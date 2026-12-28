// Run with node --test tests/transfers.test.cjs from DirectCargoRelay.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8').replace(/\r\n?/g, '\n');
const script = read('DirectCargoRelay.user.js');
const demo = read('demo.html');
const fixture = demo.slice(demo.indexOf('function example()'), demo.indexOf('const a=example()'));

// A shared lock manager lets separate VM contexts behave like browser tabs.
function lockManager() {
  const held=new Set();
  return {async request(name,options,run) {
    assert.equal(options.ifAvailable,true);
    if (held.has(name)) return run(null);
    held.add(name);
    try { return await run({name}); } finally { held.delete(name); }
  }};
}

// Replace only the bootstrap in memory. The production script exposes no test API.
function setup({known = false, local = false, items=new Map(), locks=lockManager(), clock={now:1000000}} = {}) {
  // Drive the timeout deterministically without waiting or making a request.
  let timer;
  const storage = {
    get length(){return items.size},key:i=>Array.from(items.keys())[i],
    getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)
  };
  const box = {Date:{now:()=>clock.now},localStorage:storage,navigator:{locks},document:{body:null},
    setTimeout(fn, ms) { timer = {fn, ms}; return 1; },
    clearTimeout() { timer = null; }
  };
  const hook = 'globalThis.api = {context, snapshot, draft, inspect, transferNotices, commit, cancelTransfer, options, maxAmount, allocation, available, pruneOrders, draftStatus, recoverOrders, lockedSave, receiptList, deleteReceipts, cancellation, boot};';
  const instrumented = script.replace(/^\s*boot\(\);(?=\s*\}\)\(\);)/m, '\n' + hook);
  assert.notEqual(instrumented, script);
  vm.runInNewContext(fixture + '\nglobalThis.state = example();\n' + instrumented, box);
  const {s,t,g,p,rst} = box.state;
  box.vgap = g;
  t.fullinfo = known;
  if (local) {
    g.inHistory = true;
    g.nowTurn = 14;
    const live = {ships:[], planets:[]};
    g.currentTurn = () => ({rst:live});
    g.getCachedRst = () => ({rst});
  }
  const api = box.api;
  function order(cargo, fuel = 0) {
    const draft = api.draft(api.snapshot(api.context(g)), t);
    draft.qty.duranium = cargo;
    draft.qty.neutronium = fuel;
    return draft;
  }
  const apply = (d, accept = false) => api.commit(d, false, accept, () => {});
  return {...box.state, order, apply, ...api,items,storage,clock,timer: () => timer};
}

test('only the Modern dashboard shows the ship icon and native colors follow the menu', () => {
  assert.match(script,/#dcr-settings \.dcr-mark \{display:none\}/);
  assert.match(script,/\.dashboard-modern #dcr-settings \.dcr-mark \{\s*display:inline-flex/);
  assert.match(script,/entry\.toggleAttribute\('data-dcr-native',selected==='native'\)/);
  assert.match(script,/#dcr-settings\.dashboard-link:not\(\[data-dcr-native\]\)/);
  assert.match(script,/#dcr-settings:not\(\[data-dcr-native\]\) \.dcr-mark > i \{color:inherit\}/);
});

test('both DCR buttons share the up arrow, globe and color preference', () => {
  assert.match(script,/const relayIcon = [^;]*fa-long-arrow-alt-up[^;]*fa-globe-americas/);
  assert.match(script,/start\.innerHTML = relayIcon/);
  assert.match(script,/entry\.innerHTML = [^;]*relayIcon/);
  assert.doesNotMatch(script,/fa-long-arrow-alt-down|rotate\(180deg\)|fa-cog/);
  assert.match(script,/for \(const button of \[start,entry\]\)[\s\S]*?button\.style\.setProperty\('--dcr-color',color\)/);
});

test('release files share a single version, code and public description', () => {
  const version = script.match(/@version\s+(\S+)/)[1];
  assert.ok(demo.includes('Offline demo · '+version));
  assert.ok(demo.includes('<script>\n'+script+'</script>'));
  assert.ok(script.includes("installedVersion || '"+version+"'"));
  assert.ok(read('CHANGELOG.md').includes('## '+version+'\n'));
  const shared = read('README.md').match(/<!-- BEGIN GREASY FORK -->([\s\S]*?)<!-- END GREASY FORK -->/);
  assert.ok(shared);
  assert.equal(shared[1].trim(), read('greasyfork.md').trim());
  assert.match(shared[1], /select \*\*DCR Settings\*\* directly below/);
  assert.match(shared[1], /\*\*Transfer dialog position\*\*/);
  assert.match(shared[1], /\*\*Next to ship panel\*\*/);
  assert.match(script, /class="dashboard-link-label">DCR Settings<\/span>/);
  assert.match(script, /#dcr-settings\.dashboard-link\s*\{white-space:nowrap\}/);
  assert.match(shared[1], /always responsible for confirming/);
  assert.match(shared[1], /Manage fighter receipts/);
  assert.match(shared[1], /Enable fighter transfers · BETA/);
  assert.match(shared[1], /Cancel other resources/);
  assert.match(shared[1], /five minutes/);
  assert.match(script, /@description .*fighter transfers and automatic fighter purchases \(BETA\)/);
  assert.match(demo,/Fighters · unresolved purchase/);
  assert.match(demo,/Fighters · inconsistent receipt/);
  assert.match(shared[1], /even one fighter before recovery/);
  assert.match(shared[1], /Delete permanently/);
  assert.match(shared[1], /Web Locks/);
  assert.match(shared[1], /Design philosophy and intended use/);
  assert.match(shared[1], /600 transfers of 2 KT/);
  assert.match(shared[1], /unconfirmed for 60 seconds/);
  assert.doesNotMatch(shared[1], /Annotated Host Order, step/i);
});

for (const [cargo, fuel, cargoGap, fuelGap] of [
  [2,0,0,0], [3,0,1,0], [1200,0,1198,0], [0,5,0,0], [0,6,0,1], [100,100,98,95]
]) {
  test('unknown target with '+cargo+' KT cargo and '+fuel+' KT fuel', () => {
    const {s,order,inspect} = setup();
    s.neutronium = 895;
    const check = inspect(order(cargo,fuel));
    assert.equal(check.over,false);
    assert.equal(check.cargoGap,cargoGap);
    assert.equal(check.fuelGap,fuelGap);
    assert.equal(check.atRisk,Boolean(cargoGap || fuelGap));
    assert.equal(check.confirmRisk,false);
  });
}

test('occupied hold, ammunition and fuel are separate, credits use no space', () => {
  const {s,order,inspect} = setup();
  Object.assign(s,{clans:1,ammo:1,megacredits:10000});
  const d = order(1,1);
  assert.equal(d.cap.relay.room,0);
  assert.equal(d.cap.relay.fuelRoom,850);
  assert.equal(inspect(d).cargoGap,1);
  assert.equal(inspect(d).fuelGap,0);
});

test('ammunition already in an order also needs return space', () => {
  const {s,order,inspect} = setup();
  Object.assign(s,{transferammo:2,transfertargettype:2,transfertargetid:88});
  assert.equal(inspect(order(1)).cargoGap,1);
});

test('unknown relay space is never counted as available or as a numeric loss', () => {
  const {s,order,inspect} = setup();
  delete s.ammo;
  const check = inspect(order(1));
  assert.equal(check.cargoGap,null);
  assert.equal(check.atRisk,true);
  assert.equal(check.confirmRisk,false);
  assert.equal(inspect(order(0,1)).confirmRisk,false);
});

test('known target with room allows 1,200 KT through the 2 KT relay', () => {
  const {order,inspect,apply,g,s,p} = setup({known:true});
  const d = order(1200);
  assert.equal(inspect(d).atRisk,true);
  assert.equal(inspect(d).confirmRisk,false);
  apply(d);
  assert.equal(g.calls,1);
  assert.equal(s.transferduranium,1200);
  assert.equal(p.duranium,600);
});

test('another own order blocks even when the target load is hidden', () => {
  const {rst,order,inspect} = setup();
  rst.ships.push({ownerid:1,transfertargettype:2,transfertargetid:88,transferduranium:1199});
  assert.match(inspect(order(2)).error,/already assigned/);
});

test('known overloaded target still requires confirmation with adequate relay space', () => {
  const {t,order,inspect,apply} = setup({known:true});
  t.duranium=1200;
  const d=order(1);
  assert.equal(inspect(d).atRisk,false);
  assert.throws(()=>apply(d),/confirm the transfer risk/);
});

for (const local of [false,true]) {
  test('commit checks risk before any mutation in '+(local?'simulation':'live mode'), () => {
    const {p,s,g,order,apply} = setup({local});
    const d = order(1201);
    assert.throws(()=>apply(d),/confirm the transfer risk/);
    assert.equal(p.duranium,1800);
    assert.equal(s.transferduranium,0);
    assert.equal(g.calls,0);
    apply(d,true);
    assert.equal(g.calls,local?0:1);
    assert.equal(s.transferduranium,1201);
    assert.equal(p.duranium,599);
  });
}

test('relay occupancy is rechecked even after confirmation', () => {
  const {s,g,order,apply} = setup();
  const d=order(50);
  s.clans=1;
  assert.throws(()=>apply(d,true),/Game data has changed/);
  assert.equal(g.calls,0);
});

test('an order cannot use stale information about the recipient', () => {
  const {t,g,order,apply} = setup({known:true});
  const d=order(500);
  t.fullinfo=false;
  assert.throws(()=>apply(d),/Game data has changed/);
  assert.equal(g.calls,0);
});

for (const local of [false,true]) {
  const mode = local ? 'simulation' : 'live';
  for (const [kind,mc,ammo] of [['goods only',0,0],['MC',300,0],['torpedoes',0,10],['fighters',0,8],['mixed',300,10]]) {
    test(mode+' cancellation preserves native positions and their destination — '+kind, () => {
      const {s,p,g,cancelTransfer,context,snapshot} = setup({local});
      Object.assign(s,{transfertargettype:2,transfertargetid:88,transfermegacredits:mc,
        transferammo:ammo,megacredits:10000,ammo:2,bays:kind==='fighters'?2:0,
        torps:kind==='fighters'?0:2,changed:0});
      const amounts = {duranium:500,neutronium:20,tritanium:4,molybdenum:1,clans:3,supplies:2};
      const original = {...p};
      for (const [k,v] of Object.entries(amounts)) s['transfer'+k] = v;
      const cancel = () => cancelTransfer(snapshot(context(g)),()=>{});
      cancel();
      for (const [k,v] of Object.entries(amounts)) {
        assert.equal(p[k],original[k]+v);
        assert.equal(s['transfer'+k],0);
      }
      assert.equal(s.neutronium,50);
      assert.equal(s.ammo,2);
      assert.equal(s.megacredits,10000);
      assert.equal(s.transferammo,ammo);
      assert.equal(s.transfermegacredits,mc);
      assert.equal(s.transfertargettype,mc||ammo?2:0);
      assert.equal(s.transfertargetid,mc||ammo?88:0);
      assert.equal(s.changed,local?0:1);
      const after = JSON.stringify([p,s]);
      cancel();
      assert.equal(JSON.stringify([p,s]),after);
      assert.equal(g.calls,local?0:1);
    });
  }
}


test('a known target with a full tank still allows cargo but flags any fuel', () => {
  const {t,order,inspect} = setup({known:true});
  t.neutronium = 600;
  assert.equal(inspect(order(1)).confirmRisk,false);
  assert.equal(inspect(order(1,1)).confirmRisk,true);
});

test('missing target data overrides the full information marker', () => {
  const {t,order,inspect} = setup({known:true});
  delete t.clans;
  const d = order(3);
  assert.equal(d.cap.known,false);
  assert.equal(inspect(d).confirmRisk,false);
});

test('a combined return leaves separate gaps of 99 KT and 95 KT in the demo scenario', () => {
  const {s,order,inspect} = setup();
  Object.assign(s,{clans:1,neutronium:895});
  const result = inspect(order(100,100));
  assert.equal(result.cargoGap,99);
  assert.equal(result.fuelGap,95);
  assert.equal(result.atRisk,true);
  assert.equal(result.confirmRisk,false);
});

test('a declined save restores stock and the previous order even with risk accepted', () => {
  const {s,p,g,order,apply} = setup();
  Object.assign(s,{transferduranium:4,transfertargettype:2,transfertargetid:88});
  g.save = () => ({wontSave:true});
  assert.throws(()=>apply(order(200),true),/declined/);
  assert.equal(p.duranium,1800);
  assert.equal(s.transferduranium,4);
  assert.equal(s.transfertargetid,88);
});

for (const known of [false, true]) {
  const title = known ? 'visible load' : 'hidden load';
  for (const local of [false, true]) {
    test(title+' at both limits needs no risk checkbox in '+(local?'simulation':'live play'), () => {
      const {g,s,p,inspect,order,apply} = setup({known,local});
      s.neutronium = 895;
      const d = order(1200,600);
      const check = inspect(d);
      assert.equal(check.cargoGap,1198);
      assert.equal(check.fuelGap,595);
      assert.equal(check.confirmRisk,false);
      apply(d);
      assert.equal(s.transferduranium,1200);
      assert.equal(s.transferneutronium,600);
      assert.equal(p.duranium,600);
      assert.equal(g.calls,local?0:1);
    });
  }

  test(title+' requires confirmation for fuel overflow even with relay space', () => {
    const {g,s,inspect,order,apply} = setup({known});
    const d = order(0,601);
    assert.equal(inspect(d).atRisk,false);
    assert.throws(()=>apply(d),/confirm the transfer risk/);
    assert.equal(g.calls,0);
    apply(d,true);
    assert.equal(s.transferneutronium,601);
  });

  test(title+' blocks a second relay at any amount', () => {
    const {rst,order,inspect} = setup({known});
    rst.ships.push({ownerid:1,transfertargettype:2,transfertargetid:88,
      transferduranium:100,transferneutronium:20});
    for (const [cargo,fuel] of [[1,0],[1100,580],[1101,580],[1100,581]])
      assert.match(inspect(order(cargo,fuel)).error,/already assigned/);
  });
}

test('replacing a saved target still needs separate permission', () => {
  const {s,u,rst,context,g,snapshot,draft,commit} = setup();
  rst.ships.push(u);
  Object.assign(s,{transfertargettype:2,transfertargetid:88,transferduranium:100});
  const d = draft(snapshot(context(g)),u);
  d.qty.duranium = 500;
  assert.throws(()=>commit(d,false,true,()=>{}),/change of target/);
  assert.equal(g.calls,0);
  commit(d,true,false,()=>{});
  assert.equal(s.transfertargetid,u.id);
});

test('a late save error blocks editing and cancellation until fresh game data arrives', () => {
  const {g,s,p,rst,order,apply,commit,context,snapshot,cancelTransfer,timer} = setup();
  let fail;
  const results = [];
  g.save = (ok,error) => {g.calls++;fail=error;return {willCallback:'once'};};
  commit(order(100),false,false,ok=>results.push(ok));
  p.duranium -= 5; // a later edit must not be overwritten
  fail();
  assert.equal(timer(),null);
  assert.deepEqual(results,[false]);
  assert.equal(p.duranium,1695);
  assert.equal(s.transferduranium,100);
  assert.throws(()=>apply(order(200)),/Reload the game/);
  assert.throws(()=>cancelTransfer(snapshot(context(g)),()=>{}),/Reload the game/);
  assert.equal(g.calls,1);
  // A local preview is independent. Returning to the same live turn stays locked.
  const preview = structuredClone(rst);
  g.inHistory = true;
  g.nowTurn = 14;
  g.getCachedRst = () => ({rst:preview});
  function display(data) {
    g.shipScreen.ship = data.ships[0];
    g.getShip = id => data.ships.find(o=>o.id===id);
    g.shipsAt = () => data.ships;
    g.planetAt = () => data.planets[0];
  }
  display(preview);
  cancelTransfer(snapshot(context(g)),()=>{});
  assert.equal(g.calls,1);
  assert.equal(s.transferduranium,100);
  g.inHistory = false;
  g.nowTurn = 15;
  display(rst);
  assert.throws(()=>cancelTransfer(snapshot(context(g)),()=>{}),/Reload the game/);
  const fresh = structuredClone(rst);
  display(fresh);
  g.currentTurn = () => ({rst:fresh});
  g.save = ok => {g.calls++;ok();return {willCallback:'once'};};
  cancelTransfer(snapshot(context(g)),()=>{});
  assert.equal(g.calls,2);
  assert.equal(fresh.ships[0].transferduranium,0);
});

test('a missing callback pauses the live turn and ignores a late success', () => {
  const {g,commit,order,apply,timer} = setup();
  let succeed;
  const results = [];
  g.save = ok => {succeed=ok;return {willCallback:'once'};};
  commit(order(100),false,false,ok=>results.push(ok));
  assert.equal(timer().ms,60000);
  timer().fn();
  succeed();
  assert.deepEqual(results,[false]);
  assert.throws(()=>apply(order(200)),/Reload the game/);
});

test('an immediate refusal restores data and permits retry', () => {
  const {g,order,apply,s,p} = setup();
  const original = g.save;
  g.save = () => ({ok:'No data needs to be saved'});
  assert.throws(()=>apply(order(100)),/declined/);
  assert.equal(p.duranium,1800);
  assert.equal(s.transferduranium,0);
  g.save = original;
  apply(order(200));
  assert.equal(g.calls,1);
});

test('uncertain cancellation also pauses further live changes', () => {
  const {s,g,cancelTransfer,snapshot,context,order,apply} = setup();
  Object.assign(s,{transfertargettype:2,transfertargetid:88,transferduranium:50});
  g.save = () => {g.saveInProgress = 1; throw Error('after dispatch');};
  cancelTransfer(snapshot(context(g)),ok=>assert.equal(ok,false));
  g.saveInProgress = 0;
  assert.throws(()=>apply(order(100)),/Reload the game/);
});

test('missing client methods or malformed reservations fail before mutation', () => {
  const {g,rst,order,apply,p} = setup();
  const d = order(10);
  rst.ships.push({ownerid:1,transfertargettype:2,transfertargetid:88,transferduranium:-1});
  assert.throws(()=>apply(d),/other transfer orders/);
  delete g.getHull;
  assert.throws(()=>apply(d),/Missing getHull/);
  assert.equal(g.calls,0);
  assert.equal(p.duranium,1800);
});

test('native-only orders stay intact and allow adding resources to the same ship', () => {
  const {g,s,p,context,snapshot,cancelTransfer,order,apply} = setup();
  Object.assign(s,{transfermegacredits:300,transferammo:10,transfertargettype:2,transfertargetid:88});
  const a = snapshot(context(g));
  assert.equal(a.pending,true);
  assert.equal(a.hasGoods,false);
  cancelTransfer(a,()=>assert.fail('native-only orders must not save'));
  assert.equal(g.calls,0);
  apply(order(500));
  assert.equal(g.calls,1);
  assert.equal(s.transfermegacredits,300);
  assert.equal(s.transferammo,10);
  assert.equal(s.transfertargetid,88);
  assert.equal(p.duranium,1300);
});

test('a different draft cannot reroute the remaining order, even after cancellation', () => {
  const {g,s,u,rst,context,snapshot,draft,commit,cancelTransfer} = setup();
  rst.ships.push(u);
  Object.assign(s,{transfermegacredits:500,transferduranium:5,transfertargettype:2,transfertargetid:88});
  for (const before of [true,false]) {
    const a = snapshot(context(g));
    const d = draft(a,u);
    d.qty.duranium = 2;
    assert.throws(()=>commit(d,true,true,()=>{}),/standard transfer dialog/);
    if (before) cancelTransfer(a,()=>{});
    assert.equal(s.transfertargetid,88);
    assert.equal(s.transfermegacredits,500);
    assert.equal(g.calls,1);
  }
});

test('preserve the target type of a mixed planet or jettison order', () => {
  for (const [type,id] of [[1,41],[3,0]]) {
    const {g,s,snapshot,context,cancelTransfer} = setup();
    Object.assign(s,{transfertargettype:type,transfertargetid:id,transferduranium:5,
      transfermegacredits:type===1?10:0,transferammo:type===3?1:0});
    cancelTransfer(snapshot(context(g)),()=>{});
    assert.equal(s.transfertargettype,type);
    assert.equal(s.transfertargetid,id);
    assert.equal(s.transferduranium,0);
  }
});

test('a rejected mixed cancellation rolls back the resources without touching native entries', () => {
  const {g,s,p,snapshot,context,cancelTransfer} = setup();
  Object.assign(s,{transfertargettype:2,transfertargetid:88,transferneutronium:20,
    transfermegacredits:300,transferammo:10,changed:0});
  g.save = () => ({wontSave:true});
  const before = JSON.stringify([s,p]);
  assert.throws(()=>cancelTransfer(snapshot(context(g)),()=>{}),/declined/);
  assert.equal(JSON.stringify([s,p]),before);
});

test('a native order changed after opening the dialog cannot be canceled from a stale draft', () => {
  const {g,s,snapshot,context,cancelTransfer} = setup();
  Object.assign(s,{transfertargettype:2,transfertargetid:88,transferneutronium:20});
  const a = snapshot(context(g));
  s.transfermegacredits = 1;
  assert.throws(()=>cancelTransfer(a,()=>{}),/Game data has changed/);
  assert.equal(g.calls,0);
  assert.equal(s.transferneutronium,20);
});

test('pending ammo reserves space but never enables an empty resource order', () => {
  const {s,g,order,inspect,apply} = setup({known:true});
  Object.assign(s,{transfertargettype:2,transfertargetid:88,transferduranium:25,transferammo:10});
  assert.equal(inspect(order(1190)).confirmRisk,false);
  assert.equal(inspect(order(1191)).confirmRisk,true);
  assert.throws(()=>apply(order(0),true),/cancel button/);
  assert.equal(g.calls,0);
});


test('excluded Horwasp hulls remain unavailable as recipients', () => {
  const {t,g,context} = setup();
  for (const id of [115,117,118,119]) {
    t.hullid = id;
    assert.equal(context(g),null);
  }
});

function advanced(kind='fighters',local=false,shared={}) {
  const x = setup({known:true,local,...shared});
  const {s,t,g,rst,options,context,snapshot,draft,commit,cancelTransfer}=x;
  if (kind==='fighters') {
    Object.assign(s,{hullid:5,bays:4,ammo:12});
    Object.assign(t,{hullid:6,bays:4});
  } else if (kind==='torpedoes') {
    Object.assign(s,{hullid:3,torps:2,torpedoid:10,ammo:12});
    Object.assign(t,{hullid:4,torps:3,torpedoid:10});
  }
  options[kind]=true;
  const snap=()=>snapshot(context(g));
  const edit=(values={},target=t)=>{
    const d=draft(snap(),target);
    Object.assign(d.qty,values);
    return d;
  };
  return {...x,sb:rst.starbases[0],stock:rst.stock[0],snap,edit,
    send:(values,target)=>commit(edit(values,target),true,false,()=>{}),
    cancel:()=>cancelTransfer(snap(),()=>{})};
}

for (const local of [false,true]) {
  const mode=local?'local':'live';
  test(mode+' mixed purchase restores minerals, cash, base and ship in one cancellation',()=>{
    const {options,send,cancel,p,s,sb,g,items}=advanced('fighters',local);
    Object.assign(options,{megacredits:true,purchase:true,reserve:'custom',custom:40});
    sb.builtfighters=15;
    send({fighters:100,megacredits:500,tritanium:50,molybdenum:10});
    assert.deepEqual([p.megacredits,p.tritanium,p.molybdenum,p.supplies],[6500,160,500,200]);
    assert.deepEqual([sb.fighters,sb.builtfighters,s.transferammo,s.ammo],[40,95,100,12]);
    assert.equal(items.size,local?0:1);
    assert.equal(sb.changed,local?undefined:1);
    cancel();
    assert.deepEqual([p.megacredits,p.tritanium,p.molybdenum,p.supplies],[15000,450,670,200]);
    assert.deepEqual([sb.fighters,sb.builtfighters,s.transferammo,s.ammo,s.transfertargetid],[60,15,0,12,0]);
    assert.equal(items.size,0);
    assert.equal(g.calls,local?0:2);
  });
  test(mode+' torpedoes only move matching stock, even when it runs out',()=>{
    const {s,sb,p,stock,rst,send,cancel,items,snap}=advanced('torpedoes',local);
    stock.builtamount=3;
    send({torpedoes:150});
    assert.equal(stock.changed,local?undefined:1);
    assert.equal(snap().pool.torpedoes,150);
    assert.deepEqual([stock.amount,s.transferammo,s.ammo],[0,150,12]);
    stock.amount+=100;
    cancel();
    assert.deepEqual([stock.amount,stock.builtamount,s.ammo,s.transferammo,rst.stock[1].amount],[250,3,12,0,90]);
    assert.deepEqual([p.megacredits,p.tritanium,sb.fighters,items.size],[15000,450,60,0]);
  });
}
for (const [type,max] of [[0,60],[1,80],[2,20],[3,120]]) {
  test('reserve follows the starbase limit '+max+' without replenishment',()=>{
    const {options,edit,sb,maxAmount,send,cancel}=advanced();
    Object.assign(sb,{starbasetype:type,fighters:max});
    Object.assign(options,{reserve:'custom',custom:70});
    assert.equal(maxAmount(edit(),'fighters'),Math.max(0,max-70));
    assert.equal(options.custom,70);
    Object.assign(options,{reserve:'maximum',purchase:true});
    sb.fighters=10;
    send({fighters:15});
    assert.deepEqual([sb.fighters,sb.builtfighters],[10,15]);
    cancel();
    assert.deepEqual([sb.fighters,sb.builtfighters],[10,0]);
  });
}
test('increased reserve protects new withdrawals and a reduction refunds purchases first',()=>{
  const {options,sb,p,send,cancel,items}=advanced();
  options.purchase=true;
  send({fighters:100});
  assert.equal(p.megacredits,11000);
  options.reserve='maximum';
  options.purchase=false;
  send({fighters:70});
  assert.deepEqual([sb.fighters,sb.builtfighters,p.megacredits],[0,10,14000]);
  send({fighters:30});
  assert.deepEqual([sb.fighters,sb.builtfighters,p.megacredits,items.size],[30,0,15000,0]);
  assert.throws(()=>send({fighters:31}),/stock/);
  cancel();
  assert.equal(sb.fighters,60);
});
test('empty base, no supply sale, shared minerals and MC, no silent reduction',()=>{
  const {sb,p,edit,options,maxAmount,apply,send}=advanced();
  sb.fighters=0;
  Object.assign(options,{purchase:true,megacredits:true});
  p.megacredits=99;
  assert.ok(edit().cap.blocked.fighters);
  p.megacredits=100;
  assert.equal(maxAmount(edit(),'fighters'),1);
  p.megacredits=10000;
  p.tritanium=300;
  const d=edit({fighters:90,tritanium:150,megacredits:2000});
  assert.equal(maxAmount(d,'fighters'),50);
  assert.equal(maxAmount(d,'megacredits'),1000);
  assert.equal(maxAmount(d,'tritanium'),30);
  assert.throws(()=>apply(d,true),/stock/);
  assert.equal(d.qty.fighters,90);
  send({fighters:50,tritanium:150,megacredits:2000});
  assert.deepEqual([p.supplies,p.megacredits,p.tritanium],[200,3000,0]);
});
test('cancel returns just the cargo if the starbase has been refilled',()=>{
  const {options,sb,send,cancel,p,s,g,items}=advanced();
  options.purchase=true;
  send({fighters:90,duranium:100});
  sb.fighters+=10;
  cancel();
  assert.deepEqual([s.transferduranium,s.transferammo,p.duranium,p.megacredits,sb.builtfighters,g.calls,items.size],
    [0,90,1800,12000,30,2,1]);
  assert.throws(cancel,/Free 10/);
  sb.fighters-=10;
  cancel();
  assert.equal(p.megacredits,15000);
});
test('fighter receipts remain independent across relays and manual purchases',()=>{
  const {options,sb,s,t,u,p,g,rst,send,cancel,items}=advanced();
  const other={...s,id:55};
  const receiver={...t,id:u.id};
  rst.ships.push(other,receiver);
  options.purchase=true;
  send({fighters:70});
  g.shipScreen.ship=other;
  send({fighters:25},receiver);
  sb.builtfighters+=7;
  g.shipScreen.ship=s;
  cancel();
  assert.deepEqual([sb.fighters,sb.builtfighters,p.megacredits,other.transferammo],[60,32,12500,25]);
  g.shipScreen.ship=other;
  cancel();
  assert.deepEqual([sb.fighters,sb.builtfighters,p.megacredits,items.size],[60,7,15000,0]);
});
test('absent receipt restores stock only, never credits a speculative refund',()=>{
  const {options,sb,s,p,send,cancel,items}=advanced();
  options.purchase=true;
  options.reserve='maximum';
  sb.fighters=20;
  send({fighters:30});
  items.clear();
  cancel();
  assert.deepEqual([sb.fighters,sb.builtfighters,s.transferammo,p.megacredits],[50,30,0,12000]);
});
test('missing purchase data and insufficient space block a cancel',()=>{
  const {options,sb,send,cancel,items}=advanced();
  options.purchase=true;
  send({fighters:61});
  items.clear();
  assert.throws(cancel,/Free 1/);
  assert.equal(sb.builtfighters,1);
});
test('failed storage write precedes any changes and never charges the planet',()=>{
  const {storage,sb,p,g,send,options}=advanced();
  options.purchase=true;
  storage.setItem=()=>{throw Error('quota')};
  assert.throws(()=>send({fighters:70}),/browser storage/);
  assert.deepEqual([sb.fighters,p.megacredits,g.calls],[60,15000,0]);
});
test('declined purchase or cancellation restores the exact receipt and inventory',()=>{
  const {options,sb,p,s,g,items,send,cancel}=advanced();
  const ok=g.save;
  options.purchase=true;
  g.save=()=>({wontSave:true});
  assert.throws(()=>send({fighters:100}),/declined/);
  assert.deepEqual([items.size,sb.fighters,p.megacredits],[0,60,15000]);
  g.save=ok;
  send({fighters:100});
  const saved=[...items];
  g.save=()=>({wontSave:true});
  assert.throws(cancel,/declined/);
  assert.deepEqual([...items],saved);
  assert.deepEqual([sb.fighters,p.megacredits,s.transferammo],[0,11000,100]);
});
test('expired records only expire for this player in this game',async()=>{
  const {options,g,send,items,pruneOrders}=advanced();
  options.purchase=true;
  send({fighters:70});
  g.nowTurn=16;
  items.set('other','ok');
  await pruneOrders(g);
  assert.deepEqual([...items],[['other','ok']]);
});

for (const known of [false,true]) test('MC hard ceiling, independent of cargo, full info '+known,()=>{
  const {s,t,p,edit,apply,maxAmount,cancel,inspect}=advanced('megacredits');
  t.fullinfo=known;
  t.megacredits=9000;
  s.megacredits=1234;
  const max=known?1000:10000;
  assert.equal(maxAmount(edit(),'megacredits'),max);
  assert.throws(()=>apply(edit({megacredits:max+1}),true),/exceed/);
  const d=edit({megacredits:max});
  assert.equal(inspect(d).load,0);
  apply(d);
  assert.deepEqual([p.megacredits,s.megacredits,s.transfermegacredits],[15000-max,1234,max]);
  cancel();
  assert.deepEqual([p.megacredits,s.megacredits,s.transfermegacredits],[15000,1234,0]);
});
test('a visible cloaked ship can be the sole target and only hull capability triggers advice',()=>{
  for (const known of [false,true]) {
    for (const iscloaked of [false,true]) {
      const {g,t,s,order,apply,inspect,transferNotices}=setup({known});
      t.iscloaked=iscloaked;
      const getHull=g.getHull;
      g.getHull=id=>id===t.hullid ? {...getHull(id),cancloak:true} : getHull(id);
      const d=order(0);
      const notes=()=>transferNotices(d,inspect(d)).notes;
      assert.deepEqual([...notes()],['⚠ The transfer will fail if the target ship is cloaked at the time of transfer.']);
      d.qty.duranium=1;
      assert.equal(notes().length,1);
      assert.equal(inspect(d).confirmRisk,false);
      apply(d);
      assert.equal(s.transfertargetid,t.id);
      assert.equal(s.transferduranium,1);
    }
  }
});

test('Web Cloak alone does not trigger the regular cloak warning',()=>{
  const {g,t,order,inspect,transferNotices}=setup();
  const getHull=g.getHull;
  t.iscloaked=true;
  g.getHull=id=>id===t.hullid ? {...getHull(id),cancloak:false,special:'Web Cloak'} : getHull(id);
  const d=order(1);
  assert.equal(transferNotices(d,inspect(d)).notes.length,0);
});

test('notices follow the actual order, including edits and clearing all quantities',()=>{
  const {t,s,options,edit,inspect,transferNotices}=advanced('torpedoes');
  t.fullinfo=false;
  options.megacredits=true;
  const d=edit();
  const messages=()=>{
    const {info,notes}=transferNotices(d,inspect(d));
    return [...info,...notes].join(' ');
  };
  assert.equal(messages(),'');
  d.qty.megacredits=25;
  assert.match(messages(),/^Target MC balance unknown/);
  assert.doesNotMatch(messages(),/cargo hold|fuel tank|torpedo/i);
  d.qty.megacredits=0;
  d.qty.neutronium=1;
  assert.match(messages(),/empty fuel tank/);
  assert.doesNotMatch(messages(),/cargo hold|MC|torpedo/i);
  d.qty.duranium=5;
  assert.match(messages(),/cargo hold and fuel tank/);
  d.qty.neutronium=0;
  assert.doesNotMatch(messages(),/fuel tank|torpedo/i);
  d.qty.torpedoes=1;
  assert.match(messages(),/Unknown target torpedo type/);
  assert.doesNotMatch(messages(),/Quantum/);
  d.qty.torpedoes=d.qty.duranium=0;
  assert.equal(messages(),'');
  t.fullinfo=true;
  const visible=edit({megacredits:10,torpedoes:2});
  assert.equal(transferNotices(visible,inspect(visible)).notes.length,0);
});

test('only capacity advice occupies the reserved line when the relay has no fuel',()=>{
  const {s,order,inspect,transferNotices}=setup();
  s.neutronium=0;
  const d=order(0);
  const notices=()=>transferNotices(d,inspect(d));
  assert.equal(notices().info.length+notices().notes.length,0);
  d.qty.duranium=800;
  assert.equal(notices().info.length,1);
  assert.match(notices().info[0],/empty cargo hold/);
  assert.match(notices().notes[0],/relay ship needs fuel/);
  d.qty.neutronium=1;
  assert.equal(notices().info.length,1);
  assert.match(notices().info[0],/cargo hold and fuel tank/);
  assert.equal(notices().notes.length,0);
});

test('Quantum notice requires a positive amount and a non-Federation player',()=>{
  const {s,t,g,edit,inspect,transferNotices}=advanced('torpedoes');
  s.torpedoid=t.torpedoid=11;
  const d=edit();
  const notes=()=>transferNotices(d,inspect(d)).notes.join(' ');
  assert.equal(notes(),'');
  d.qty.torpedoes=5;
  assert.match(notes(),/Quantum/);
  g.player.raceid=1;
  assert.equal(notes(),'');
  g.player.raceid=9;
  d.qty.torpedoes=0;
  assert.equal(notes(),'');
});

test('MC returns use a separate 10,000 MC balance and never add a checkbox',()=>{
  const {s,t,edit,inspect}=advanced('megacredits');
  t.fullinfo=false;
  s.megacredits=9500;
  const d=edit({megacredits:500});
  assert.equal(inspect(d).atRisk,false);
  d.qty.megacredits=600;
  const r=inspect(d);
  assert.deepEqual([r.mcGap,r.cargoGap,r.fuelGap,r.atRisk,r.confirmRisk],[100,0,0,true,false]);
  d.qty.megacredits=0;
  assert.equal(inspect(d).atRisk,false);
  s.megacredits=10000;
  assert.equal(inspect(edit({megacredits:10000})).mcGap,10000);
  assert.match(inspect(edit({megacredits:10001})).error,/exceed/);
  delete s.megacredits;
  assert.equal(inspect(edit({megacredits:5})).mcGap,null);
});

test('protected MC count towards return risk without being added twice',()=>{
  const {s,t,options,edit,inspect}=advanced('megacredits');
  Object.assign(s,{transfertargettype:2,transfertargetid:t.id,transfermegacredits:100,megacredits:9990});
  assert.equal(inspect(edit()).mcGap,90);
  options.megacredits=false;
  assert.equal(inspect(edit({duranium:1})).mcGap,90);
});

test('native read-only validation failure leaves the live turn paused',()=>{
  const {g,context,commit,order,apply}=setup();
  let reject, confirmed;
  g.save=(ok,fail)=>{reject=fail;return {willCallback:'once'};};
  commit(order(1),false,false,ok=>{confirmed=ok;});
  g.readOnly=true;
  reject('Data validation error');
  assert.equal(confirmed,false);
  assert.equal(context(g),null);
  g.readOnly=false;
  assert.throws(()=>apply(order(2)),/Reload the game/);
});

test('unknown torpedo type is advisory, known mismatches and unarmed hulls block',()=>{
  const {s,t,edit,send,inspect}=advanced('torpedoes');
  t.torpedoid=9;
  assert.throws(()=>send({torpedoes:10}),/different torpedo/);
  t.torps=0;
  assert.throws(()=>send({torpedoes:10}),/no torpedo/);
  t.fullinfo=false;
  t.hullid=2;
  assert.throws(()=>send({torpedoes:10}),/no torpedo/);
  t.hullid=4;
  const d=edit({torpedoes:150});
  assert.equal(d.cap.torpKnown,false);
  assert.equal(inspect(d).confirmRisk,false);
  send({torpedoes:150});
  assert.equal(s.transferammo,150);
});
test('non-Federation Quantum Torpedo stock is usable with no purchase ability',()=>{
  const {s,t,send,stock,rst,cancel}=advanced('torpedoes');
  s.torpedoid=t.torpedoid=11;
  send({torpedoes:90});
  assert.deepEqual([s.transferammo,stock.amount,rst.stock[1].amount],[90,150,0]);
  cancel();
  assert.equal(rst.stock[1].amount,90);
});
test('only enabled portions of the same native order are managed',()=>{
  const {s,t,p,stock,options,send,cancel}=advanced('torpedoes');
  Object.assign(s,{transfertargettype:2,transfertargetid:t.id,transfermegacredits:20,transferammo:30});
  send({torpedoes:40});
  assert.equal(stock.amount,140);
  cancel();
  assert.deepEqual([s.transfermegacredits,s.transfertargetid,stock.amount],[20,t.id,180]);
  options.megacredits=true;
  cancel();
  assert.deepEqual([s.transfermegacredits,s.transfertargetid,p.megacredits],[0,0,15020]);
});
test('two active ammunition options use only the correct inventory',()=>{
  const {options,send,s,stock,sb}=advanced();
  options.torpedoes=true;
  assert.throws(()=>send({torpedoes:1}));
  send({fighters:20});
  assert.deepEqual([s.transferammo,stock.amount,sb.fighters],[20,150,40]);
});
test('one MC from another own ship blocks only its target, cancel remains available',()=>{
  const {rst,s,t,u,p,send,cancel,edit,apply}=advanced('megacredits');
  send({megacredits:300});
  const d=edit({megacredits:400});
  rst.ships.push(u,{...s,id:23,transfertargetid:t.id,transfermegacredits:1});
  assert.throws(()=>apply(d),/changed/);
  assert.throws(()=>send({megacredits:400}),/assigned/);
  cancel();
  assert.equal(p.megacredits,15000);
  send({megacredits:20},u);
  assert.equal(s.transfertargetid,u.id);
});
test('foreign orders and empty target pointers do not block a relay',()=>{
  const {rst,s,t,send}=advanced('megacredits');
  rst.ships.push({...s,id:23,transfertargettype:2,transfertargetid:t.id},
    {...s,id:24,ownerid:3,transfertargettype:2,transfertargetid:t.id,transferammo:5});
  send({megacredits:1});
  assert.equal(s.transfermegacredits,1);
});
test('game switches, stock identity and fresh target data are checked before saving',()=>{
  const {options,edit,g,stock,rst,apply,t}=advanced('torpedoes');
  options.megacredits=true;
  const d=edit({torpedoes:20});
  g.gameUsesDirectTransferMc=()=>false;
  g.gameUsesDirectTransferAmmo=()=>false;
  assert.throws(()=>apply(d),/changed/);
  assert.ok(edit().cap.blocked.megacredits);
  assert.ok(edit().cap.blocked.torpedoes);
  g.gameUsesDirectTransferMc=g.gameUsesDirectTransferAmmo=()=>true;
  rst.stock[0]={...stock};
  assert.throws(()=>apply(d),/changed/);
  const next=edit({torpedoes:20});
  t.torpedoid=9;
  assert.throws(()=>apply(next),/changed/);
  assert.equal(g.calls,0);
});
test('fighter bays are checked by hull, including hidden targets',()=>{
  const {edit,t,s,send}=advanced();
  t.fullinfo=false;
  t.hullid=2;
  assert.throws(()=>send({fighters:5}),/target needs/);
  s.hullid=1;
  assert.match(edit().cap.blocked.fighters,/relay needs/);
});
test('target overflow confirmation includes fighter cargo, no checkbox for relay risk',()=>{
  const {edit,inspect,t,apply}=advanced();
  t.duranium=255;
  assert.equal(inspect(edit({fighters:45})).confirmRisk,false);
  const d=edit({fighters:46});
  assert.throws(()=>apply(d),/risk/);
  apply(d,true);
});

for (const saved of [true,false]) test('unconfirmed fighter reduction recovers after reload, server saved='+saved,async()=>{
  const {s,sb,p,g,rst,send,cancel,items,options,timer,recoverOrders,clock}=advanced();
  options.purchase=true;
  send({fighters:100});
  const originals=[s,sb,p].map(o=>({...o}));
  const normalSave=g.save;
  g.save=()=>({willCallback:'once'});
  send({fighters:80});
  timer().fn();
  assert.throws(cancel,/Reload the game/);
  if (!saved) [s,sb,p].forEach((o,i)=>Object.assign(o,originals[i]));
  const fresh={...rst};
  g.currentTurn=()=>({rst:fresh});
  g.save=normalSave;
  if (!saved) clock.now+=300000;
  await recoverOrders(g);
  assert.equal(JSON.parse([...items.values()][0]).pending,undefined);
  cancel();
  assert.deepEqual([p.megacredits,sb.builtfighters,sb.fighters,items.size],[15000,0,60,saved?0:1]);
  if (!saved) assert.ok(JSON.parse([...items.values()][0]).alternatives[0].superseded);
});
test('a later manual ammo edit cannot create a refund',()=>{
  const {s,sb,p,send,cancel,options}=advanced();
  options.purchase=true;
  send({fighters:70});
  s.transferammo=20;
  cancel();
  assert.deepEqual([sb.fighters,sb.builtfighters,p.megacredits],[20,10,14000]);
});
test('cancel after increasing the reserve and adding native fighters returns stock',()=>{
  const {s,sb,t,send,cancel,options,p}=advanced();
  sb.fighters=30;
  Object.assign(s,{transfertargetid:t.id,transfertargettype:2,transferammo:20});
  options.purchase=true;
  send({fighters:70});
  options.reserve='maximum';
  cancel();
  assert.deepEqual([sb.fighters,sb.builtfighters,p.megacredits],[50,0,15000]);
});
test('a fighter purchase still refunds when the reserve or purchase preference changes',()=>{
  const {s,sb,options,send,cancel,p}=advanced();
  options.purchase=true;
  send({fighters:80,duranium:100});
  options.fighters=false;
  cancel();
  assert.deepEqual([s.transferammo,s.transfertargetid,sb.fighters,p.duranium,p.megacredits],[80,88,0,1800,13000]);
  options.fighters=true;
  options.purchase=false;
  cancel();
  assert.deepEqual([s.transferammo,sb.fighters,p.megacredits],[0,60,15000]);
});
test('switching fighter recipients rebinds the receipt and leaves resources unchanged',()=>{
  const {options,send,s,t,u,p,sb,cancel,rst}=advanced();
  const next={...t,id:u.id};
  rst.ships.push(next);
  options.purchase=true;
  send({fighters:110});
  send({fighters:110},next);
  assert.deepEqual([s.transfertargetid,p.megacredits,sb.builtfighters],[u.id,10000,50]);
  cancel();
  assert.equal(p.megacredits,15000);
});
test('cancel returns cargo and protects torpedoes without an owned base',()=>{
  const {s,t,rst,cancel,p}=advanced('torpedoes');
  rst.starbases=[];
  Object.assign(s,{transfertargettype:2,transfertargetid:t.id,transferammo:50,transferduranium:30});
  cancel();
  assert.deepEqual([s.transferammo,s.transferduranium,p.duranium,s.transfertargetid],[50,0,1830,t.id]);
});
test('a local simulation must never mutate starbase or stock shared with Now',()=>{
  const {rst,g,edit}=advanced('torpedoes',true);
  g.currentTurn().rst.stock=rst.stock;
  assert.match(edit().cap.blocked.torpedoes,/shared/);
  g.currentTurn().rst.starbases=rst.starbases;
  assert.match(edit().cap.blocked.torpedoes,/Starbase data/);
});

for (const local of [false,true]) {
  test((local?'local':'live')+' draft survives unavailable data and requires a fresh check',()=>{
    const {g,order,draftStatus,context,rst,t,p,apply,s}=setup({known:true,local});
    const d=order(917);
    const status=()=>draftStatus(d.a,d,g,context(g));
    const planets=rst.planets;
    delete rst.planets;
    assert.throws(()=>context(g),/planet list/);
    assert.match(draftStatus(d.a,d,g,null).pause,/Draft preserved/);
    assert.throws(()=>apply(d),/planet list/);
    rst.planets=planets;
    g.loadingHistory=true;
    assert.match(status().pause,/Draft preserved/);
    g.loadingHistory=false;
    t.duranium++;
    assert.match(status().pause,/changed/);
    t.duranium--;
    p.duranium--;
    assert.match(status().pause,/changed/);
    p.duranium++;
    assert.equal(g.calls,0);
    assert.equal(Object.keys(status()).length,0);
    assert.equal(d.qty.duranium,917);
    apply(d);
    assert.equal(s.transferduranium,917);
    assert.equal(g.calls,local?0:1);
  });
}

test('a missing destination cannot silently redirect a draft to another ship',()=>{
  const {g,order,draftStatus,context,rst,t,u}=setup();
  const d=order(500);
  rst.ships[1]=u;
  assert.match(draftStatus(d.a,d,g,context(g)).pause,/Draft preserved/);
  rst.ships[1]={...t};
  assert.match(draftStatus(d.a,d,g,context(g)).pause,/changed/);
  assert.equal(g.calls,0);
});

for (const [field,change] of [
  ['game',g=>g.gameId++],['turn',g=>g.settings.turn++],
  ['player',g=>g.player.id++],['relay',g=>g.shipScreen.ship.id++]
]) {
  test('discard the draft on an in-place '+field+' switch even during reload',()=>{
    const {g,order,draftStatus}=setup();
    const d=order(1200);
    change(g);
    assert.equal(draftStatus(d.a,d,g,null).discard,true);
    assert.equal(g.calls,0);
  });
}

for (const [name,kind] of [
  ['gameUsesDirectTransferMc','megacredits'],
  ['gameUsesAmmo','fighters'],['gameUsesDirectTransferAmmo','torpedoes'],
  ['getTorpedo','torpedoes'],['getStarbaseDefenseFighters','fighters']
]) {
  test(name+' errors affect only the corresponding optional resource',()=>{
    const {g,s,options,edit,send,t}=advanced(kind==='megacredits'?'fighters':kind);
    options.megacredits=true;
    const other=kind==='megacredits'?'fighters':'megacredits';
    if (name.startsWith('gameUses')) {
      g[name]=()=>false;
      assert.match(edit().cap.blocked[kind],/unavailable in this game/);
    }
    g[name]=()=>{throw Error('client exception');};
    assert.equal(edit().cap.blocked[kind],'Game client error. '+name+'() failed.');
    delete g[name];
    const pending=kind==='megacredits'?'transfermegacredits':'transferammo';
    Object.assign(s,{[pending]:4,transfertargettype:2,transfertargetid:t.id});
    const d=edit();
    assert.equal(d.cap.blocked[kind],'Incompatible game client. Missing '+name+'().');
    assert.ok(!d.a.keys.includes(kind));
    assert.ok(d.a.keys.includes(other));
    send({duranium:10,[other]:1});
    assert.equal(s.transferduranium,10);
    assert.equal(s[pending],4);
    assert.equal(s.transfertargetid,t.id);
    assert.equal(g.calls,1);
  });
}

function newTab(shared,server) {
  const x=advanced('fighters',false,shared);
  x.options.purchase=true;
  if (server) for (const k of ['s','sb','p']) Object.assign(x[k],server[k]);
  return x;
}

for (const saved of [true,false]) test('durable receipt survives stock changes after reload, saved='+saved,async()=>{
  const shared={items:new Map()};
  const x=newTab(shared);
  x.sb.fighters=20;
  x.options.reserve='maximum';
  x.send({fighters:20});
  const previous=newTab({},x);
  x.g.save=()=>({willCallback:'once'});
  x.send({fighters:10});
  const y=newTab(shared,saved?x:previous);
  if (!saved) y.clock.now+=300000;
  await y.recoverOrders(y.g);
  const purchased=saved?10:20;
  assert.equal(y.snap().bought,purchased);
  y.sb.fighters++;
  assert.equal(y.snap().bought,purchased);
  assert.ok(y.snap().canBuy);
  y.cancel();
  assert.deepEqual([y.sb.fighters,y.sb.builtfighters,y.p.megacredits,y.items.size],[21,0,15000,saved?0:1]);
});

test('second tab cannot resolve, overwrite or delete an in-flight receipt',async()=>{
  const shared={items:new Map(),locks:lockManager()};
  const a=newTab(shared),b=newTab(shared);
  const d=a.edit({fighters:70});
  const normalSave=a.g.save;
  let succeed;
  a.g.save=ok=>{succeed=ok;return {willCallback:'once'};};
  const saving=a.lockedSave(d.a.records.key,done=>a.commit(d,false,false,done));
  const pending=[...a.items];
  await b.recoverOrders(b.g);
  assert.equal(b.snap().records.pending,true);
  assert.throws(()=>b.send({fighters:1}),/unresolved/);
  await b.pruneOrders({...b.g,nowTurn:16});
  assert.deepEqual([...a.items],pending);
  const stats=await b.deleteReceipts(b.receiptList());
  assert.equal(stats.skipped,1);
  assert.deepEqual([...a.items],pending);
  await assert.rejects(b.lockedSave(d.a.records.key,()=>assert.fail()),/Another tab/);
  succeed();
  await saving;
  assert.equal(a.snap().bought,10);
  assert.ok(!b.snap().canBuy);
  a.g.save=normalSave;
  a.cancel();
  assert.equal(a.items.size,0);
});

test('a late callback or a stale dialog cannot replace a newer record',()=>{
  const x=newTab({});
  let done;
  x.g.save=ok=>{done=ok;return {willCallback:'once'};};
  x.send({fighters:70});
  const [key]=x.items.keys();
  x.items.set(key,'newer');
  done();
  assert.equal(x.items.get(key),'newer');
});

test('ambiguous and unconfirmed saves remain pending, normal cargo stays available on reload',async()=>{
  const shared={items:new Map()},a=newTab(shared);
  a.g.save=()=>({willCallback:'once'});
  a.send({fighters:70});a.timer().fn();
  const staged=[...a.items];
  await a.recoverOrders(a.g);
  const b=newTab(shared,a);
  b.sb.fighters++;
  await b.recoverOrders(b.g);
  assert.throws(b.cancel,/unresolved/);
  b.send({duranium:1,fighters:70});
  assert.equal(b.s.transferammo,70);
  assert.deepEqual([...b.items],staged);
  b.sb.fighters--;
  await b.recoverOrders(b.g);
  assert.deepEqual([...b.items],staged);
});

test('an early before-state keeps both possibilities during and after autosave',async()=>{
  const shared={items:new Map()},a=newTab(shared);
  a.g.save=()=>({willCallback:'once'});
  a.send({fighters:70});
  const b=newTab(shared);
  b.g.saveInProgress=1;
  await b.recoverOrders(b.g);
  assert.equal(b.items.size,1);
  b.g.saveInProgress=0;
  await b.recoverOrders(b.g);
  assert.ok(b.snap().records.pending);
  assert.equal(b.items.size,1);
});

test('unsupported locking blocks purchases, preserving normal cargo and stock transfers',()=>{
  const x=newTab({locks:null});
  assert.equal(x.snap().canBuy,false);
  assert.throws(()=>x.send({fighters:70}),/stock/);
  x.send({duranium:1,fighters:2});
  assert.equal(x.sb.fighters,58);
  assert.equal(x.items.size,0);
});

for (const local of [false,true]) test('overfull mining station permits cargo and withdrawals only, local='+local,()=>{
  const {sb,send,cancel,p,s}=advanced('fighters',local);
  Object.assign(sb,{starbasetype:2,fighters:22});
  send({duranium:1});
  assert.equal(p.duranium,1799);
  send({fighters:1});
  assert.equal(sb.fighters,21);
  cancel();
  assert.equal(s.transferduranium,0);
  assert.throws(cancel,/Free 2/);
  assert.deepEqual([sb.fighters,s.transferammo],[21,1]);
  send({fighters:2});
  assert.equal(sb.fighters,20);
});

function twoRelays(local=false) {
  const x=advanced('fighters',local);
  const other={...x.s,id:55},receiver={...x.t,id:x.u.id};
  x.rst.ships.push(other,receiver);
  x.options.purchase=true;
  x.send({fighters:70});
  x.g.shipScreen.ship=other;
  return {...x,other,receiver};
}
for (const local of [false,true]) test('temporary mismatch survives another relay purchase and cancellation, local='+local,()=>{
  const x=twoRelays(local);
  x.s.transferammo=69;
  x.send({fighters:25},x.receiver);
  assert.ok(!x.snap().records.entries[x.s.id]);
  assert.equal(x.snap().records.orders[x.s.id].purchased,10);
  x.cancel();
  x.s.transferammo=70;
  x.g.shipScreen.ship=x.s;
  assert.equal(x.snap().bought,10);
  x.cancel();
  assert.deepEqual([x.sb.fighters,x.sb.builtfighters,x.p.megacredits,x.items.size],[60,0,15000,0]);
});

test('delete one selected receipt only and skip changed records',async()=>{
  const x=twoRelays();
  x.send({fighters:25},x.receiver);
  x.items.set('other','keep');
  x.items.set('darian-direct-cargo-relay.transfers','preferences');
  const [group]=x.receiptList();
  assert.equal(group.rows.length,2);
  const old=JSON.stringify(x.rst);
  const stats=await x.deleteReceipts([{...group,rows:group.rows.filter(row=>row.id==='31')}]);
  assert.equal(stats.removed,1);
  assert.equal((await x.deleteReceipts([group])).skipped,2);
  assert.equal(x.receiptList()[0].rows[0].id,'55');
  assert.equal(x.snap().bought,25);
  assert.equal(JSON.stringify(x.rst),old);
  assert.equal(x.items.get('other'),'keep');
  assert.equal(x.items.get('darian-direct-cargo-relay.transfers'),'preferences');
});

test('slow down the startup poll after 30 seconds',()=>{
  const x=setup();
  x.boot();
  for(let i=0;i<60;i++) {
    assert.equal(x.timer().ms,500);
    x.timer().fn();
  }
  assert.equal(x.timer().ms,5000);
  x.timer().fn();
  assert.equal(x.timer().ms,5000);
});

const sharedTabs=()=>({items:new Map(),locks:lockManager(),clock:{now:1000000}});
const delaySave=x=>{x.g.save=()=>({willCallback:'once'});};

test('five minutes AND a fresh load are required, late purchase remains refundable',async()=>{
  const shared=sharedTabs(), a=newTab(shared);
  a.options.reserve='maximum';
  a.sb.fighters=20;
  const before=newTab({},a);
  let late;
  a.g.save=ok=>{late=ok;return {willCallback:'once'};};
  const d=a.edit({fighters:10});
  const saving=a.lockedSave(d.a.records.key,done=>a.commit(d,false,false,done));
  a.timer().fn();
  await saving;
  shared.clock.now+=299999;
  const early=newTab(shared,before);
  await early.recoverOrders(early.g);
  assert.ok(early.snap().records.pending);
  shared.clock.now++;
  await early.recoverOrders(early.g);
  assert.ok(early.snap().records.pending);
  const old=newTab(shared,before);
  await old.recoverOrders(old.g);
  assert.ok(old.snap().canBuy);
  assert.equal(old.snap().bought,0);
  assert.match(old.receiptList()[0].rows[0].label,/Alternative.*10 purchased/);
  old.send({duranium:1});
  assert.equal(old.snap().records.alternatives.length,1);
  late();
  const actual=newTab(shared,a);
  await actual.recoverOrders(actual.g);
  assert.equal(actual.snap().bought,10);
  actual.cancel();
  assert.deepEqual([actual.p.megacredits,actual.p.tritanium,actual.p.molybdenum,actual.sb.fighters,
    actual.sb.builtfighters,actual.items.size],[15000,450,670,20,0,0]);
});

test('a stale prior receipt cannot block provisional recovery or trigger a refund',async()=>{
  const shared=sharedTabs(), a=newTab(shared);
  a.send({fighters:70});
  Object.assign(a.s,{transferammo:0,transfertargetid:0,transfertargettype:0,ammo:82});
  const prior=newTab({},a);
  delaySave(a);
  a.send({fighters:5});
  shared.clock.now+=300000;
  const b=newTab(shared,prior);
  await b.recoverOrders(b.g);
  assert.equal(b.snap().records.pending,false);
  assert.equal(b.snap().bought,0);
  assert.ok(b.snap().canBuy);
  assert.equal(b.snap().records.alternatives[0].order.purchased,5);
  assert.equal(b.p.megacredits,14000);
});

test('a later confirmed order supersedes the older alternative on the same relay',async()=>{
  const shared=sharedTabs(), a=newTab(shared);
  delaySave(a);a.send({fighters:70});
  shared.clock.now+=300000;
  const b=newTab(shared);await b.recoverOrders(b.g);
  b.send({fighters:80});
  assert.equal(b.snap().bought,20);
  assert.equal(b.snap().records.alternatives[0].superseded,true);
  const stale=newTab(shared,a);
  await stale.recoverOrders(stale.g);
  assert.equal(stale.snap().bought,0);
  assert.equal(b.snap().bought,20);
});

test('a legacy pending receipt starts a five-minute wait on first observation',async()=>{
  const shared=sharedTabs(),a=newTab(shared);delaySave(a);a.send({fighters:70});
  const [[key,raw]]=shared.items;
  const legacy=JSON.parse(raw);
  delete legacy.at;delete legacy.afterType;
  shared.items.set(key,JSON.stringify(legacy));
  const b=newTab(shared);await b.recoverOrders(b.g);
  assert.ok(b.snap().records.pending);
  assert.equal(JSON.parse(shared.items.get(key)).at,shared.clock.now);
  shared.clock.now+=300000;
  const c=newTab(shared);await c.recoverOrders(c.g);
  assert.equal(c.snap().records.alternatives.length,1);
});

test('opening a dialog during autosave does not consume recovery',async()=>{
  const shared=sharedTabs(),a=newTab(shared);
  delaySave(a);a.send({fighters:70});
  const b=newTab(shared,a);b.g.saveInProgress=1;
  await b.recoverOrders(b.g);
  assert.ok(b.snap().records.pending);
  b.g.saveInProgress=0;
  await b.recoverOrders(b.g);
  assert.equal(b.snap().bought,10);
  b.cancel();assert.equal(b.p.megacredits,15000);
});

test('unresolved fighter order blocks redirect in preview and allows a partial cancellation',async()=>{
  const shared=sharedTabs(),a=newTab(shared);a.options.megacredits=true;
  delaySave(a);a.send({fighters:70,duranium:100,neutronium:20,megacredits:500});
  const b=newTab(shared,a);b.options.megacredits=true;b.sb.fighters++;
  await b.recoverOrders(b.g);
  const original=[...shared.items];
  const other={...b.t,id:91};b.rst.ships.push(other);
  const d=b.edit({fighters:70},other);
  assert.match(b.inspect(d).error,/unresolved/);
  assert.throws(()=>b.commit(d,true,false,()=>{}),/unresolved/);
  assert.equal(b.cancellation(b.snap()).label,'Cancel other resources');
  b.cancel();
  assert.deepEqual([b.s.transferammo,b.s.transfertargetid,b.s.transfertargettype,b.s.transferduranium,
    b.s.transferneutronium,b.s.transfermegacredits,b.p.megacredits,b.p.neutronium,b.p.duranium],
    [70,88,2,0,0,0,14000,980,1800]);
  assert.deepEqual([...shared.items],original);
  assert.throws(b.cancel,/unresolved/);
});

test('all relays on the affected base keep fighters and appear in the cleanup review',async()=>{
  const x=twoRelays();
  delaySave(x);
  x.send({fighters:25},x.receiver);
  x.timer().fn();
  const shared={items:x.items};
  const y=newTab(shared,x);y.rst.ships.push({...x.other},{...x.receiver});
  y.sb.fighters++;
  await y.recoverOrders(y.g);
  const list=y.receiptList();
  assert.equal(list[0].rows.length,1);
  assert.match(list[0].rows[0].label,/Relay #31 .*10 purchased/);
  assert.match(list[0].rows[0].label,/Relay #55 .*25 purchased/);
  assert.throws(()=>y.send({fighters:69}),/unresolved/);
  assert.throws(y.cancel,/unresolved/);
  y.send({duranium:15});y.cancel();
  assert.deepEqual([y.s.transferammo,y.rst.ships.find(o=>o.id===55).transferammo,y.p.duranium],[70,25,1800]);
  const distinct=newTab(shared);
  distinct.sb.id=10;
  assert.ok(distinct.snap().canBuy);
});

test('no Web Locks preserves purchased fighters while allowing other resources to return',()=>{
  const shared=sharedTabs(), a=newTab(shared);
  a.send({fighters:70,duranium:12});
  const b=newTab({...shared,locks:null},a), receipt=[...b.items];
  assert.match(b.cancellation(b.snap()).reason,/Web Locks/);
  b.cancel();
  assert.deepEqual([b.s.transferammo,b.s.transfertargetid,b.p.duranium,b.p.megacredits],[70,88,1800,14000]);
  assert.deepEqual([...b.items],receipt);
  assert.throws(b.cancel,/Web Locks/);
});

test('partial cancellation of an order with missing torpedo stock preserves its target and rolls back on refusal',()=>{
  const x=advanced('torpedoes');x.options.megacredits=true;
  x.send({torpedoes:35,duranium:100,megacredits:500,neutronium:20});
  x.rst.stock=[];
  const raw=JSON.stringify(x.rst),save=x.g.save;
  x.g.save=()=>({wontSave:'readOnly'});
  assert.throws(x.cancel,/declined/);
  assert.equal(JSON.stringify(x.rst),raw);
  x.g.save=save;x.cancel();
  assert.deepEqual([x.s.transferammo,x.s.transfertargetid,x.p.duranium,x.p.megacredits,x.p.neutronium],[35,88,1800,15000,980]);
});

for(const amount of [80,0]) test('late reduction or cancellation replaces the provisional receipt, quantity '+amount,async()=>{
  const shared=sharedTabs(), a=newTab(shared);
  a.send({fighters:100});
  const prior=newTab({},a);
  delaySave(a);
  if (amount) a.send({fighters:amount});
  else a.cancel();
  shared.clock.now+=300000;
  const old=newTab(shared,prior);
  await old.recoverOrders(old.g);
  assert.equal(old.snap().bought,40);
  assert.equal(old.snap().records.alternatives.length,1);
  const fresh=newTab(shared,a);
  await fresh.recoverOrders(fresh.g);
  assert.equal(fresh.snap().bought,amount?20:0);
  assert.equal(fresh.snap().records.alternatives.length,0);
  if (amount) fresh.cancel();
  assert.deepEqual([fresh.p.megacredits,fresh.sb.fighters,fresh.sb.builtfighters,fresh.items.size],[15000,60,0,0]);
});

test('provisional alternative for one relay survives another relay purchase and selective deletion',async()=>{
  const shared=sharedTabs(),a=newTab(shared);
  delaySave(a);a.send({fighters:70});
  shared.clock.now+=300000;
  const b=newTab(shared);
  await b.recoverOrders(b.g);
  const other={...b.s,id:55},receiver={...b.t,id:91};
  b.rst.ships.push(other,receiver);b.g.shipScreen.ship=other;
  b.send({fighters:80},receiver);
  assert.equal(b.snap().records.alternatives[0].order.purchased,10);
  const [group]=b.receiptList();
  assert.equal(group.rows.length,2);
  assert.match(group.rows.find(r=>r.id==='31').label,/Alternative/);
  await b.deleteReceipts([{...group,rows:group.rows.filter(r=>r.id==='31')}]);
  assert.equal(b.snap().records.alternatives.length,0);
  assert.equal(b.snap().bought,20);
  b.cancel();
  assert.equal(shared.items.size,0);
});

test('manually recreating a purchase during autosave cannot authorize a refund',async()=>{
  const shared=sharedTabs(),a=newTab(shared);
  a.options.reserve='maximum';
  a.sb.fighters=20;
  const b=newTab(shared,a);
  delaySave(a);a.send({fighters:10});
  const pending=[...shared.items];
  b.g.saveInProgress=1;
  await b.recoverOrders(b.g);
  Object.assign(b.s,{transferammo:10,transfertargettype:2,transfertargetid:b.t.id});
  b.sb.builtfighters=10;
  b.p.megacredits-=1000;b.p.tritanium-=30;b.p.molybdenum-=20;
  b.g.saveInProgress=0;
  await b.recoverOrders(b.g);
  assert.ok(b.snap().records.pending);
  assert.throws(b.cancel,/unresolved/);
  assert.deepEqual([...shared.items],pending);
  assert.deepEqual([b.p.megacredits,b.p.tritanium,b.p.molybdenum],[14000,420,650]);
});

for (const [object,key] of [['sb','fighters'],['sb','builtfighters'],['s','transferammo'],
  ['s','transfertargetid'],['s','transfertargettype']]) {
  test('a change to '+key+' during autosave requires a fresh load',async()=>{
    const shared=sharedTabs(),a=newTab(shared);
    delaySave(a);a.send({fighters:70});
    const b=newTab(shared,a);
    b[object][key]++;
    b.g.saveInProgress=1;
    await b.recoverOrders(b.g);
    b[object][key]--;
    b.g.saveInProgress=0;
    await b.recoverOrders(b.g);
    assert.ok(b.snap().records.pending);
    const fresh=newTab(shared,a);
    await fresh.recoverOrders(fresh.g);
    assert.equal(fresh.snap().bought,10);
  });
}

test('recovery checks the original receipt even when the changed receipt also matches',async()=>{
  const shared=sharedTabs(),a=newTab(shared);
  delaySave(a);a.send({fighters:70});
  const b=newTab(shared,a);
  b.g.saveInProgress=1;
  await b.recoverOrders(b.g);
  const [[key,raw]]=[...shared.items];
  const changed=JSON.stringify({...JSON.parse(raw),at:shared.clock.now+1});
  shared.items.set(key,changed);
  b.g.saveInProgress=0;
  await b.recoverOrders(b.g);
  assert.equal(shared.items.get(key),changed);
});

test('the fighter inventory is rechecked inside the receipt lock',async()=>{
  const shared=sharedTabs(),a=newTab(shared);
  delaySave(a);a.send({fighters:70});
  const b=newTab(shared,a);
  shared.locks.request=async(name,options,run)=>{b.sb.fighters++;return run({name});};
  await b.recoverOrders(b.g);
  assert.equal(b.sb.fighters,1);
  assert.ok(b.snap().records.pending);
});

test('unrelated cargo changes do not prevent recovery after autosave',async()=>{
  const shared=sharedTabs(),a=newTab(shared);
  delaySave(a);a.send({fighters:70});
  const b=newTab(shared,a);
  b.g.saveInProgress=1;
  await b.recoverOrders(b.g);
  b.p.duranium-=10;b.s.transferduranium+=10;
  b.g.saveInProgress=0;
  await b.recoverOrders(b.g);
  assert.equal(b.snap().bought,10);
  assert.equal(b.s.transferduranium,10);
});

test('a late alternative cannot be recovered by editing one fighter after load',async()=>{
  const shared=sharedTabs(),a=newTab(shared);
  a.options.reserve='maximum';a.sb.fighters=20;
  const prior=newTab(shared,a);
  delaySave(a);a.send({fighters:10});
  shared.clock.now+=300000;
  await prior.recoverOrders(prior.g);
  const late=newTab(shared,a);
  late.sb.fighters++;
  late.g.saveInProgress=1;
  await late.recoverOrders(late.g);
  late.sb.fighters--;
  late.g.saveInProgress=0;
  await late.recoverOrders(late.g);
  assert.equal(late.snap().records.alternatives.length,1);
  assert.equal(late.snap().bought,0);
  late.cancel();
  assert.equal(late.sb.fighters,30);
  assert.deepEqual([late.p.megacredits,late.p.tritanium,late.p.molybdenum],[14000,420,650]);
});

test('inconsistent purchase counts explain the base-wide pause and preserve cargo cancellation',()=>{
  const x=newTab(sharedTabs());
  x.options.reserve='maximum';x.sb.fighters=20;
  x.send({fighters:10,duranium:100});
  x.sb.fighters--;x.sb.builtfighters--;
  const plan=x.cancellation(x.snap());
  assert.match(plan.reason,/at this starbase/);
  assert.match(plan.reason,/Manage fighter receipts/);
  assert.match(plan.reason,/permanently prevent refunds/);
  x.cancel();
  assert.deepEqual([x.s.transferammo,x.p.duranium,x.p.megacredits],[10,1800,14000]);
});
