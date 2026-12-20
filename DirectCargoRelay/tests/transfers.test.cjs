// Run with node --test tests/transfers.test.cjs from DirectCargoRelay.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const script = read('DirectCargoRelay.user.js');
const demo = read('demo.html');
const fixture = demo.slice(demo.indexOf('function example()'), demo.indexOf('const a=example()'));

// Replace only the bootstrap in memory. The production script exposes no test API.
function setup({known = false, local = false} = {}) {
  const box = {};
  const hook = 'globalThis.api = {context, snapshot, draft, inspect, commit, cancelTransfer};';
  const instrumented = script.replace('  boot();\n})();', hook + '\n})();');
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
  return {...box.state, order, apply, ...api};
}

test('release files share a single version, code and public description', () => {
  const version = script.match(/@version\s+([\d.]+)/)[1];
  assert.ok(demo.includes('Offline demo · '+version));
  assert.ok(demo.includes('<script>\n'+script+'</script>'));
  assert.ok(script.includes("installedVersion || '"+version+"'"));
  assert.ok(read('CHANGELOG.md').includes('## '+version+'\n'));
  assert.ok(read('README.md').endsWith(read('greasyfork.md')));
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
    assert.equal(check.confirmRisk,Boolean(cargoGap || fuelGap));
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
  assert.equal(check.confirmRisk,true);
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
    const d = order(300);
    assert.throws(()=>apply(d),/confirm the transfer risk/);
    assert.equal(p.duranium,1800);
    assert.equal(s.transferduranium,0);
    assert.equal(g.calls,0);
    apply(d,true);
    assert.equal(g.calls,local?0:1);
    assert.equal(s.transferduranium,300);
    assert.equal(p.duranium,1500);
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

test('cancel restores the planet pool and sends ammo and credits to the ship', () => {
  const {s,p,g,cancelTransfer,context,snapshot} = setup();
  Object.assign(s,{transferduranium:500,transferneutronium:20,transferammo:1,
    transfermegacredits:10,transfertargettype:2,transfertargetid:88});
  cancelTransfer(snapshot(context(g)),()=>{});
  assert.equal(p.duranium,2300);
  assert.equal(p.neutronium,1000);
  assert.equal(s.neutronium,50);
  assert.equal(s.ammo,1);
  assert.equal(s.megacredits,10);
  assert.equal(s.transfertargetid,0);
  assert.equal(g.calls,1);
});

test('a known target with a full tank still allows cargo but flags any fuel', () => {
  const {t,order,inspect} = setup({known:true});
  t.neutronium = 600;
  assert.equal(inspect(order(1)).confirmRisk,false);
  assert.equal(inspect(order(1,1)).confirmRisk,true);
});

test('missing target data overrides the full information marker', () => {
  const {t,order,inspect} = setup({known:true});
  delete t.clans;
  assert.equal(inspect(order(3)).confirmRisk,true);
});

test('a combined return leaves separate gaps of 99 KT and 95 KT in the demo scenario', () => {
  const {s,order,inspect} = setup();
  Object.assign(s,{clans:1,neutronium:895});
  const result = inspect(order(100,100));
  assert.equal(result.cargoGap,99);
  assert.equal(result.fuelGap,95);
  assert.equal(result.confirmRisk,true);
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
