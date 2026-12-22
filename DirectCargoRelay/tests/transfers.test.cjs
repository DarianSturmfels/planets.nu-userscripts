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

// Replace only the bootstrap in memory. The production script exposes no test API.
function setup({known = false, local = false} = {}) {
  // Drive the timeout deterministically without waiting or making a request.
  let timer;
  const box = {
    setTimeout(fn, ms) { timer = {fn, ms}; return 1; },
    clearTimeout() { timer = null; }
  };
  const hook = 'globalThis.api = {context, snapshot, draft, inspect, commit, cancelTransfer};';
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
  return {...box.state, order, apply, ...api, timer: () => timer};
}

test('release files share a single version, code and public description', () => {
  const version = script.match(/@version\s+([\d.]+)/)[1];
  assert.ok(demo.includes('Offline demo · '+version));
  assert.ok(demo.includes('<script>\n'+script+'</script>'));
  assert.ok(script.includes("installedVersion || '"+version+"'"));
  assert.ok(read('CHANGELOG.md').includes('## '+version+'\n'));
  const shared = read('README.md').match(/<!-- BEGIN GREASY FORK -->([\s\S]*?)<!-- END GREASY FORK -->/);
  assert.ok(shared);
  assert.equal(shared[1].trim(), read('greasyfork.md').trim());
  assert.match(shared[1], /always responsible for confirming/);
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

test('another own order reduces target room even without full information', () => {
  const {rst,order,inspect} = setup();
  rst.ships.push({ownerid:1,transfertargettype:2,transfertargetid:88,transferduranium:1199});
  assert.equal(inspect(order(2)).over,true);
  assert.equal(inspect(order(2)).confirmRisk,true);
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

  test(title+' accounts for other orders at the exact limit', () => {
    const {rst,order,inspect} = setup({known});
    rst.ships.push({ownerid:1,transfertargettype:2,transfertargetid:88,
      transferduranium:100,transferneutronium:20});
    assert.equal(inspect(order(1100,580)).confirmRisk,false);
    assert.equal(inspect(order(1101,580)).confirmRisk,true);
    assert.equal(inspect(order(1100,581)).confirmRisk,true);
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
  assert.equal(timer().ms,30000);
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
