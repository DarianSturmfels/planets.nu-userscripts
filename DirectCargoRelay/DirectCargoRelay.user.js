// ==UserScript==
// @name         Planets.nu – Darian's Direct Cargo Relay
// @namespace    darian_sturmfels/planets.nu/direct-cargo-relay
// @version      0.1.19
// @author       Darian_Sturmfels
// @homepageURL  https://github.com/DarianSturmfels/planets.nu-userscripts/tree/main/DirectCargoRelay
// @supportURL   https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay/feedback
// @license      Apache-2.0
// @description  Use one of your ships to send cargo and fuel from your planet to another player’s ship in a single Planets.nu transfer order.
// @match        https://planets.nu/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==

// Developed by Darian_Sturmfels with AI-assisted programming using ChatGPT.
//
// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 Darian_Sturmfels
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
// The full license follows the program. The ZIP package also includes LICENSE.

// Inspired by SINGULARITY'S Cross beam (Singularity, v0.5). New implementation for the current client.
// Original: https://greasyfork.org/en/scripts/25463-singularity-s-cross-beam
// Client reference: app.planets.nu/1.24/nu.js, build 1451.
//
// Usage (current web client at https://planets.nu/)
// Select your ship at your own planet with an eligible foreign ship present.
// Click the globe with the up arrow next to Unload. Choose the target and amounts.
// In either dashboard layout, use DirectCargoRelay below Game Settings.
// Apply saves live orders. Apply locally changes only the displayed historical,
// predicted or finished turn. Advance a prediction to let the client process it.
// Cancel transfer uses the same mode. Close or Esc discards uncommitted edits.
//
// The script stores only the icon color in localStorage. It loads no remote
// code, collects no analytics and makes no network requests of its own.
(() => {
  'use strict';
  const ID = 'darian-direct-cargo-relay';
  // Exclude Horwasp combat and transport hulls as foreign recipients.
  // Hive, Brood, Jacker and Soldier are separate from the pod check below.
  const EXCLUDED_TARGET_HULLS = new Set([115, 117, 118, 119]);
  const STANDARD_MC_LIMIT = 10000; // Trade stations are exempt.
  const REFRESH_INTERVAL_MS = 500;
  const SAVE_TIMEOUT_MS = 30000;
  const SAVE_WARNING = 'Save not confirmed. DCR is paused for this turn. Reload the game and check the order.';
  // A fresh server load replaces the live turn data. Reopening the dialog
  // or visiting the Time Machine must not clear an uncertain save.
  const uncertainTurns = new WeakSet();
  function requireConfirmedTurn(view) {
    if (!view.local && uncertainTurns.has(view.live)) throw Error(SAVE_WARNING);
  }

  const LABEL = {neutronium:'Neutronium', duranium:'Duranium', tritanium:'Tritanium',
    molybdenum:'Molybdenum', supplies:'Supplies', clans:'Clans'};
  const goods = Object.keys(LABEL);
  const fuel = 'neutronium';
  const count = v => Number.isSafeInteger(v) && v >= 0;
  const sum = (o, keys, prefix='') => keys.reduce((n,k) => n + (o[prefix+k] ?? 0), 0);
  const cargo = goods.filter(k => k !== fuel);
  const dict = fn => Object.fromEntries(goods.map(k => [k,fn(k)]));
  const fmt = n => n.toLocaleString('en-US');
  const label = o => '#' + o.id + ' ' + (o.name || '');
  const sameSpot = (a,b) => a.x === b.x && a.y === b.y;
  const client = () => typeof vgap !== 'undefined' ? vgap : window.vgap;
  const viaOK = (g,s) => s && s.id > 0 && s.ownerid === g.player.id && !g.sh.isPod(s);
  // currentTurn() always refers to "Now". A prediction also sets inHistory.
  // After returning to Now, inFuture can remain set, so check the turn itself.
  function requireClientMethods(object, names, prefix = '') {
    for (const name of names) {
      if (typeof object?.[name] !== 'function') {
        throw Error('Incompatible game client. Missing ' + prefix + name + '().');
      }
    }
  }

  function turnView(g) {
    if (g.loadingHistory || g.resettingturn || g.replayUI?.isActive?.()) return null;
    const turn = Number(g.settings?.turn), now = Number(g.nowTurn);
    requireClientMethods(g, ['currentTurn']);
    const live = g.currentTurn()?.rst;
    if (!live || !Number.isInteger(turn)) return null;
    const historical = g.inHistory || (g.inFuture && turn > now);
    let rst = live, mode = 'live';
    if (historical) {
      if (!Number.isInteger(now) || turn === now) return null;
      requireClientMethods(g, ['getCachedRst']);
      rst = g.getCachedRst(turn)?.rst;
      if (!rst || rst === live || rst.ships === live.ships || rst.planets === live.planets) return null;
      mode = turn > now ? 'Future' : 'History';
    } else {
      requireClientMethods(g, ['currentTurnLoaded', 'isGameFinished']);
      if (!g.currentTurnLoaded() || (Number.isFinite(now) && now !== turn) ||
          (g.inFuture && !Number.isFinite(now))) return null;
      if (g.isGameFinished()) mode = 'Finished game';
      else if (g.readOnly || g.isAdminView || g.isMentorView) return null;
      else requireClientMethods(g, ['save']);
    }
    if (!Array.isArray(rst.ships) || !Array.isArray(rst.planets) ||
        !Array.isArray(live.ships) || !Array.isArray(live.planets)) {
      throw Error('Incompatible game client. Missing ship or planet list.');
    }
    if ((rst.settings && Number(rst.settings.turn) !== turn) ||
        (rst.player && rst.player.id !== g.player.id) ||
        (rst.game && g.game && rst.game.id !== g.game.id)) return null;
    return {rst,live,turn,mode,local:mode !== 'live'};
  }
  function context(g) {
    if (!g?.shipScreenOpen || !g.shipScreen || !g.player?.id || g.version < 4 ||
        g.editmode || g.transferScreenOpen || g.moreOpen) return null;
    const view = turnView(g);
    if (!view) return null;
    requireClientMethods(g, ['getShip', 'planetAt', 'shipsAt', 'getHull', 'gameUsesFuel']);
    requireClientMethods(g.sh, ['isPod'], 'sh.');
    if (g.player.raceid !== 12) requireClientMethods(g, ['gameUsesSupplies']);
    const s = g.shipScreen.ship;
    if (!viaOK(g,s) || g.getShip(s.id) !== s) return null;
    const p = g.planetAt(s.x,s.y);
    if (!p || p.ownerid !== s.ownerid || p.id <= 0 || !sameSpot(s,p)) return null;
    const here = g.shipsAt(s.x,s.y);
    if (!Array.isArray(here)) throw Error('Incompatible game client. Expected a list of nearby ships.');
    const targets = here.filter(t => t.id > 0 && t.ownerid > 0 && t.ownerid !== s.ownerid &&
      !t.fakeid && !t.iscloaked && sameSpot(s,t) && !g.sh.isPod(t) &&
      !EXCLUDED_TARGET_HULLS.has(t.hullid) && g.getHull(t.hullid));
    if (!targets.length) return null;
    const keys = goods.filter(k => k === fuel ? g.gameUsesFuel() :
      k === 'clans' || (g.player.raceid !== 12 && (k !== 'supplies' || g.gameUsesSupplies())));
    return {g,s,p,here,targets,keys,...view};
  }

  // Stock excludes resources already in the relay's pending order. Add those
  // amounts back once so editing, replacing or canceling conserves the total.
  // Removing quantities from the order returns them to the planet.
  function snapshot(c) {
    const {g,s,p,keys,rst,live} = c;
    if (!rst.ships.includes(s) || !rst.planets.includes(p) ||
        (rst !== live && (live.ships.includes(s) || live.planets.includes(p))))
      throw Error('The ship or planet does not belong to this turn. Reopen the turn.');
    const before = dict(k => s['transfer'+k] ?? 0);
    const pool = dict(k => (p[k] ?? 0) + before[k]);
    const ammo = s.transferammo ?? 0, money = s.transfermegacredits ?? 0;
    if (![ammo,money].every(count) || goods.some(k => !count(before[k]) || !count(pool[k]) ||
        (keys.includes(k) ? (!count(p[k]) || !count(s['transfer'+k])) : before[k] !== 0)))
      throw Error('Unrecognized transfer data. Use the standard transfer dialog.');
    const type = s.transfertargettype, tid = s.transfertargetid;
    const pending = sum(before,goods) + ammo + money > 0;
    if (pending && ![1,2,3].includes(type)) throw Error('Unknown transfer order. Check it in the standard transfer dialog.');
    const stamp = JSON.stringify([c.mode,g.gameId,g.settings.turn,g.player.id,s.id,s.x,s.y,p.id,keys,
      type,tid,before,pool,ammo,money,s.neutronium,s.hullid,
      ammo ? [...cargo,'ammo'].map(k=>s[k]) : null,money ? s.megacredits : null]);
    return {...c,before,pool,ammo,money,type,tid,pending,stamp};
  }
  // A failed transfer can come back to this ship. Scheduled goods are already
  // off the ship, so count only the cargo and ammunition still on board.
  function relaySpace(g,ship) {
    const hull = g.getHull(ship.hullid);
    const hold = [...cargo,'ammo'];
    const room = count(hull?.cargo) && hold.every(k => count(ship[k]))
      ? Math.max(0,hull.cargo - sum(ship,hold)) : null;
    const fuelRoom = count(hull?.fueltank) && count(ship.neutronium)
      ? Math.max(0,hull.fueltank - ship.neutronium) : null;
    return {room,fuelRoom};
  }

  // Cargo and fuel have separate limits. Only our own orders at this location
  // can be reserved here. Without full target data, Max is an upper bound:
  // even a quantity below the displayed limit may exceed the actual free space.
  function capacity(a,t) {
    const h = a.g.getHull(t.hullid);
    if (!count(h?.cargo) || !count(h?.fueltank)) throw Error('The target ship’s capacity is unknown.');
    const otherOrders = a.here.filter(v => v !== a.s && v.ownerid === a.s.ownerid &&
      v.transfertargettype === 2 && v.transfertargetid === t.id);
    const group = [...cargo,'ammo'];
    for (const ship of otherOrders) {
      if (['ammo', ...goods].some(k => !count(ship['transfer'+k] ?? 0))) {
        throw Error('Check the other transfer orders for this ship in the standard dialog.');
      }
    }
    const reserved = otherOrders.reduce((n,v) => n + sum(v,group,'transfer'),0);
    const reservedFuel = otherOrders.reduce((n,v) => n + (v.transferneutronium || 0),0);
    const known = !!t.fullinfo && [...group,fuel].every(k => count(t[k]));
    const used = known ? sum(t,group) : 0, usedFuel = known ? t.neutronium : 0;
    return {known, reserved,reservedFuel, used,usedFuel, cargo:h.cargo, tank:h.fueltank,
      relay:relaySpace(a.g,a.s),
      room:h.cargo-used-reserved, fuelRoom:h.fueltank-usedFuel-reservedFuel};
  }
  // The shortfall describes a complete return, not a predicted loss. The
  // host may trim existing cargo as well as the returned goods.
  function returnShortfall(amount,free) {
    if (!count(amount) || !amount) return 0;
    return free === null ? null : Math.max(0,amount-free);
  }
  // One relay can have only one destination. Switching targets starts an
  // empty draft and requires confirmation before replacing the previous order.
  function draft(a,t) {
    const replace = a.pending && (a.type !== 2 || a.tid !== t.id);
    return {a,t,recipient:[t.id,t.ownerid,t.hullid].join('/'),replace,cap:capacity(a,t),qty:replace ? dict(()=>0) : {...a.before}};
  }
  function inspect(d) {
    const {a,qty,replace,cap} = d;
    const load = sum(qty,cargo) + a.ammo;
    const total = load + qty[fuel] + a.money;
    const over = (load>0 && load>cap.room) || (qty[fuel]>0 && qty[fuel]>cap.fuelRoom);
    const cargoGap = returnShortfall(load,cap.relay.room);
    const fuelGap = returnShortfall(qty[fuel],cap.relay.fuelRoom);
    const atRisk = cargoGap !== 0 || fuelGap !== 0;
    // A small relay is the normal use case. Return space is advisory,
    // even if the recipient's load is hidden. Only target overflow needs consent.
    const confirmRisk = over;
    let error = '';
    if (replace && (a.ammo || a.money)) error = 'To change the target, first remove ammunition and MegaCredits from the order in the standard transfer dialog.';
    else if (goods.some(k => !count(qty[k]) || qty[k]>a.pool[k] || (!a.keys.includes(k) && qty[k]!==0)))
      error = 'Enter whole numbers up to the available stock.';
    else if (replace && !total) error = 'Enter quantities for the new target ship.';
    else if (!replace && goods.every(k => qty[k] === a.before[k])) error = 'No changes yet.';
    return {load,total,over,cargoGap,fuelGap,atRisk,confirmRisk,error};
  }

  // Cancellation uses the original saved order even after the player changes
  // the selected destination. A draft never supplies the quantities to refund.
  function validate(a) {
    requireConfirmedTurn(a);
    const g = client(), c = context(g);
    if (!c || g !== a.g || c.s !== a.s || c.p !== a.p ||
        c.mode !== a.mode || c.rst !== a.rst || c.live !== a.live || snapshot(c).stamp !== a.stamp)
      throw Error('Game data has changed. Close and reopen this dialog.');
    if (!a.local && (g.saveInProgress > 0 || g.disconnect)) throw Error('The game client is still saving or is offline. Try again.');
    return c;
  }
  function commit(d, allowReplace, acceptRisk, done) {
    const {a,t,qty} = d;
    const c = validate(a);
    if (!c.targets.includes(t) || [t.id,t.ownerid,t.hullid].join('/') !== d.recipient ||
        JSON.stringify(capacity(c,t)) !== JSON.stringify(d.cap))
      throw Error('Game data has changed. Close and reopen this dialog.');
    const check = inspect(d);
    if (check.error) throw Error(check.error);
    if (d.replace && !allowReplace) throw Error('Confirm the change of target ship.');
    if (check.confirmRisk && !acceptRisk)
      throw Error('Reduce the amounts or confirm the transfer risk.');
    if (!check.total) throw Error('Use Cancel transfer to remove this order.');
    saveOrder(a,qty,t.id,done);
  }
  function cancelTransfer(a,done) {
    if (!a.pending) return;
    validate(a);
    // These two fields originate in the standard ship dialog. Return them
    // to the relay only if they fit. Never silently drop an item.
    if (a.ammo) {
      const hold = a.g.getHull(a.s.hullid)?.cargo;
      const used = sum(a.s,[...cargo,'ammo']);
      if (!count(hold) || !count(a.s.ammo) || !count(used) || used + a.ammo > hold)
        throw Error('Free enough cargo space on the relay for the ammunition first.');
    }
    if (a.money && (!count(a.s.megacredits) || !count(a.s.megacredits+a.money) ||
        (a.s.megacredits+a.money > STANDARD_MC_LIMIT && !a.g.isTradeStationHull?.(a.s.hullid))))
      throw Error('Free enough room on the relay for the MegaCredits first.');
    saveOrder(a,dict(()=>0),0,done);
  }
  function saveOrder(a,qty,destination,done) {
    const {s,p,g} = a;
    const old = [s.changed,p.changed,s.transfertargettype,s.transfertargetid];
    const extras = [];
    if (!destination) {
      for (const k of ['ammo','megacredits']) {
        if (!s['transfer'+k]) continue;
        extras.push([k,s[k],s['transfer'+k]]);
        s[k] += s['transfer'+k];
        s['transfer'+k] = 0;
      }
    }
    for (const k of a.keys) {
      p[k] = a.pool[k]-qty[k];
      s['transfer'+k] = qty[k];
    }
    s.transfertargettype = destination ? 2 : 0;
    s.transfertargetid = destination;
    // The local host clones the displayed ships and planets when advancing.
    // Leave their save flags intact and never call the server save path here.
    if (a.local) {
      refreshView(g);
      done(true);
      return;
    }
    s.changed = p.changed = 1;
    const restore = () => {
      for (const k of a.keys) {
        p[k] = a.pool[k]-a.before[k];
        s['transfer'+k] = a.before[k];
      }
      for (const [k,value,pending] of extras) {
        s[k] = value;
        s['transfer'+k] = pending;
      }
      [s.changed,p.changed,s.transfertargettype,s.transfertargetid] = old;
    };
    // Only undo an immediate refusal. After dispatch, a lost response does
    // not tell us whether the host received the order. Leave autosave alone.
    let settled = false;
    let timeout;
    function finish(ok) {
      if (settled) return;
      settled = true;
      if (timeout !== undefined) clearTimeout(timeout);
      if (!ok) uncertainTurns.add(a.live);
      done(ok);
    }

    let result;
    try {
      result = g.save(() => finish(true), () => finish(false));
    } catch (e) {
      if (settled) return;
      if (g.saveInProgress) return finish(false);
      settled = true;
      restore();
      throw Error('Save failed. Local changes have been undone.');
    }
    // The client uses "ok" for "no data to save", not a saved order.
    if (!settled && (result?.wontSave || result?.ok || (!result && !g.saveInProgress))) {
      settled = true;
      restore();
      throw Error('The game client declined the save request. Local changes have been undone.');
    }
    if (!settled) timeout = setTimeout(() => finish(false), SAVE_TIMEOUT_MS);
    refreshView(g);
  }
  function refreshView(g) {
    try {
      g.shipScreen.updateForeignTransfer?.();
      g.shipScreen.refresh();
      g.loadWaypoints();
      g.map.draw();
    } catch (e) { console.warn('DCR: Reopen the ship screen',e); }
  }

  const css = `
    :host{all:initial;color-scheme:dark}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    dialog,#notice{font:14px/1.4 "Segoe UI",sans-serif;color:#e5f1fc;font-variant-numeric:tabular-nums}
    dialog{margin:auto;padding:0;width:min(860px,96vw);max-width:96vw;max-height:94dvh;
      background:#0b1826;border:1px solid #456581;border-radius:13px;box-shadow:0 12px 60px #010811c9;overflow:auto;overscroll-behavior:contain}
    dialog::backdrop{background:#010812ac}
    header,footer,.line{display:flex;align-items:center;justify-content:space-between;gap:12px}
    header,footer{padding:14px 20px;background:#102438}
    header{border-bottom:1px solid #29415b}
    h2{margin:0 0 2px;font-size:21px;color:#fff;letter-spacing:.3px}
    small,#context,#details,#status{color:#afc5d9;font-size:13px}
    #context{overflow-wrap:anywhere}
    main{padding:14px 20px}
    .line{flex-wrap:wrap}
    select,input,button{font:inherit;color:inherit;background:#142b40;border:1px solid #365774;border-radius:5px;padding:7px;min-width:0}
    select{flex:1;max-width:100%}
    button{cursor:pointer;touch-action:manipulation;white-space:nowrap;font-weight:600}
    button:enabled:hover{border-color:#72e8ff;background:#245173;color:white}
    button:disabled{opacity:.42;cursor:default}
    :focus-visible{outline:2px solid #6be4ed;outline-offset:1px}
    #notice{position:fixed;z-index:2147483600;box-shadow:0 2px 14px #000b}
    #notice{top:12%;left:50%;transform:translateX(-50%);background:#12354a;padding:12px 20px;border-radius:6px;border:1px solid #72dfeb;max-width:88vw;white-space:normal}
    #stats{display:flex;flex-wrap:wrap;gap:10px 24px;margin:14px 0 4px;color:#74e4e6;font-weight:600}
    #details{margin:4px 0 10px}
    #relaySpace{color:#c0d8e9;font-size:13px;margin:0 0 10px}
    .row{display:grid;grid-template-columns:104px 74px 1fr 78px 1fr 47px;gap:7px;align-items:center;padding:7px 0;border-top:1px solid #243b50}
    .row > :nth-child(2){text-align:right;padding-right:4px}
    .row .step{display:flex;gap:3px}
    .row button{flex:1;padding:7px 2px;font-size:13px}
    .max-wrap{display:flex;min-width:0}
    .max-wrap.blocked{cursor:not-allowed}
    .max-wrap button:disabled{pointer-events:none;opacity:1;color:#85909b;background:#202b36;border-color:#35414c}
    .row .plus button{color:#8ce4ef;background:#103243}
    .row input{width:100%;text-align:right;font-size:15px;font-weight:650;background:#07101d}
    .row input[aria-invalid=true]{border-color:#ff9968}
    .row.changed input{color:#80f0d7;border-color:#41b6b0}
    .row small{text-align:center}
    .row.head{padding:5px 0;color:#a6bfd6;font-size:12px}
    #prompt,#warn{display:block;color:#ffcb84;background:#31281e;border-radius:5px;padding:9px 10px;margin-top:8px;font-size:13px}
    #warn{border-left:3px solid #ffb765}
    #warn strong,#confirmRisk{display:block}
    #confirmRisk{margin-top:7px;cursor:pointer;font-weight:600}
    #riskText{white-space:pre-line}
    input[type=checkbox]{accent-color:#58d4da;vertical-align:middle}
    footer{border-top:1px solid #29415b;flex-wrap:wrap}
    #status{flex:1;min-width:120px}
    #clear{color:#ffd2bc;border-color:#95604e;background:#372329}
    #clear:enabled:hover{color:white;background:#723a32;border-color:#ffb598}
    #localMode{margin:0 0 12px;padding:9px 12px;border-left:3px solid #6bdded;background:#103143;color:#c0f1f8;font-size:13px;border-radius:4px}
    #localMode strong{display:block;color:#86edf2;margin-bottom:2px}
    #orderNote{margin:10px 0 0;color:#ffcf97;font-size:13px}
    @media(max-width:650px){footer{gap:7px} #status{order:-1;flex-basis:100%}}
    @media(max-width:410px){footer{display:grid;grid-template-columns:1fr 1fr}#status{grid-column:1/-1}}
    #apply{background:#64dce0;color:#062331;border-color:#64dce0;padding:8px 16px}
    #apply:enabled:hover{background:#b4faff}
    #status.error,#notice.error{color:#ffbf87}
    #preferences{width:min(380px,94vw)}
    #preferences header small{color:#7ed9f3;font-weight:600;letter-spacing:.4px}
    #preferences h2{margin:2px 0 0}
    #choices{display:grid;gap:8px}
    #choices label{display:flex;align-items:center;gap:10px;padding:12px;border:1px solid #324a60;border-radius:7px;cursor:pointer;background:#08121c}
    #choices input{margin:0;accent-color:var(--swatch);width:16px;height:16px;flex-shrink:0}
    #choices svg{margin-left:auto;color:var(--swatch);flex-shrink:0}
    #choices label:hover{background:#102438}
    #choices label:has(:checked){border-color:var(--swatch);background:#112537}
    #prefNote{color:#afc5d9;font-size:13px;margin:12px 0 16px}
    #prefBottom{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
    #scriptVersion{color:#a7bfd4;font-size:12px;overflow-wrap:anywhere}
    #done{display:block;margin-left:auto;padding:7px 20px;background:#64dce0;color:#062331;border-color:#64dce0}
    @media(max-width:820px){
      .row{grid-template-columns:1fr 1fr 85px 54px;gap:5px}
      .step{grid-column:span 2;grid-row:2}
      .head small:nth-child(3),.head small:nth-child(5){display:none}
      main,header,footer{padding:10px}
      .row button{padding:7px 1px}
    }
    @media(max-width:440px){
      .row{grid-template-columns:1.15fr .9fr 70px 41px;font-size:12px}
      .row button{font-size:11px}
      .row .step{gap:2px}
      footer{gap:6px} #status{min-width:100%} #apply{flex:1}
    }`;

  function install(g) {
    if (document.getElementById(ID)) return;
    const host = document.createElement('div');
    host.id = ID;
    const root = host.attachShadow({mode:'open'});
    root.innerHTML = `<style>${css}</style>
      <button id="notice" lang="en" role="status" title="Close" hidden></button>
      <dialog aria-labelledby="title" lang="en">
        <header><div><h2 id="title">Darian’s Direct Cargo Relay</h2><div id="context"></div></div>
        <button id="close" aria-label="Close">✕</button></header>
        <main>
          <div id="localMode" hidden><strong id="localTitle"></strong><span id="localHelp"></span></div>
          <div class="line"><label for="target">Target ship</label><select id="target"></select></div>
          <p id="orderNote" hidden></p>
          <section id="editor" hidden>
            <div id="stats"><span id="hold"></span><span id="tank"></span></div>
            <div id="details"></div>
            <div id="relaySpace"></div>
            <div class="row head"><span>Resource</span><span>On planet</span><small>Return to planet</small><small>Amount</small><small>Send to ship</small><small>Fill</small></div>
            <div id="rows"></div>
            <label id="prompt" hidden><input type="checkbox" id="replace"> <span id="replaceText"></span></label>
            <div id="warn" hidden>
              <div aria-live="polite" aria-atomic="true"><strong id="riskTitle"></strong><div id="riskText"></div></div>
              <label id="confirmRisk"><input type="checkbox" id="over" aria-describedby="riskText"> I accept the risk of loss.</label>
            </div>
          </section>
        </main>
        <footer><button type="button" id="clear" disabled>Clear draft</button><span id="status" role="status"></span><button id="reset">Reset</button>
        <button id="cancel">Close</button><button id="apply" disabled>Apply</button></footer>
      </dialog>`;
    document.body.append(host);
    const $ = sel => root.querySelector(sel);
    const dialog = $('dialog'), target = $('#target'), rows = $('#rows');
    const start = document.createElement('button');
    start.type = 'button';
    start.id = 'dcr-directbeam';
    start.lang = 'en';
    start.title = 'DirectCargoRelay';
    start.setAttribute('aria-label',start.title);
    start.setAttribute('aria-haspopup','dialog');
    start.hidden = true;
    // Use the very same Font Awesome glyphs as the client's unload action.
    // Rotate only the arrow so even older icon sets match the native symbol.
    start.innerHTML = '<i aria-hidden="true" class="fas fa-long-arrow-alt-down"></i><i aria-hidden="true" class="fas fa-globe-americas"></i>';
    // One browser-local preference shared by all games. No game orders or account settings.
    const colorKey = ID + '.iconColor';
    const palette = new Map([
      ['lime', ['Lime', '#dbff87']],
      ['cyan', ['Cyan', '#00ffff']],
      ['native', ['Planets.nu gray', '#99cccc']]
    ]);
    const defaultColor = 'lime';
    const validColor = key => palette.has(key) ? key : defaultColor;
    let selected = defaultColor, storageAvailable = true;
    try { selected = validColor(localStorage.getItem(colorKey)); }
    catch { storageAvailable = false; }

    const prefs = document.createElement('dialog');
    prefs.id = 'preferences';
    prefs.lang = 'en';
    prefs.setAttribute('aria-labelledby','prefTitle');
    prefs.innerHTML = `
      <header><div><small>DirectCargoRelay</small><h2 id="prefTitle">Icon color</h2></div>
        <button type="button" aria-label="Close settings">✕</button></header>
      <main>
        <div id="choices" role="radiogroup" aria-labelledby="prefTitle"></div>
        <p id="prefNote" role="status"></p>
        <div id="prefBottom">
          <small id="scriptVersion"></small>
          <button type="button" id="done">Done</button>
        </div>
      </main>`;
    root.append(prefs);
    // Fall back to the packaged @version in the offline demo and managers without GM_info.
    const installedVersion = typeof GM_info !== 'undefined' && GM_info?.script?.version;
    $('#scriptVersion').textContent = 'Version ' + (installedVersion || '0.1.19');
    const choices = $('#choices');
    for (const [key,[name,color]] of palette) {
      const row = document.createElement('label');
      row.style.setProperty('--swatch',color);
      row.innerHTML = `<input type="radio" name="icon-color" value="${key}">
        <span>${name}</span>
        <svg aria-hidden="true" viewBox="0 0 38 22" width="38" height="22" fill="currentColor">
          <path d="M1 10 7 2l6 8H9v10H5V10Z"/>
          <circle cx="26" cy="11" r="9" stroke="currentColor" stroke-width="2" fill="none"/>
          <path d="M18 7l4-4 7-1 1 3-4 1 1 2-3 2 2 2 3-1 4 3-4 4-2 2-2-2v-3l-3-3v-2l-4-1zm14-2 3 3v4l-3-2z"/>
        </svg>`;
      choices.append(row);
    }
    const note = $('#prefNote');
    function nativeColor(unload) {
      if (!unload || unload.matches(':hover')) return;
      const color = getComputedStyle(unload.querySelector('.fa-globe-americas') || unload).color;
      if (color && color !== 'rgba(0, 0, 0, 0)' && color !== palette.get('native')[1]) {
        palette.get('native')[1] = color;
        choices.querySelector('[value=native]').parentElement.style.setProperty('--swatch',color);
      }
    }
    function paintIcon() {
      const color = palette.get(selected)[1];
      if (start.style.getPropertyValue('--dcr-color') !== color)
        start.style.setProperty('--dcr-color',color);
    }
    function reflectPreference() {
      nativeColor(document.getElementById('unallbottom'));
      paintIcon();
      choices.querySelector('[value='+selected+']').checked = true;
      note.textContent = storageAvailable
        ? 'Changes are saved automatically for all games in this browser.'
        : 'Storage unavailable. This choice lasts until you reload the page.';
    }
    choices.onchange = event => {
      selected = validColor(event.target.value);
      try { localStorage.setItem(colorKey,selected); storageAvailable = true; }
      catch { storageAvailable = false; }
      reflectPreference();
    };
    window.addEventListener('storage',event=>{
      if (event.key !== colorKey && event.key !== null) return;
      selected = validColor(event.newValue);
      reflectPreference();
    });
    for (const btn of prefs.querySelectorAll('button')) btn.onclick=()=>prefs.close();
    function openPreferences(e) {
      e.preventDefault();
      e.stopPropagation();
      if (prefs.open || dialog.open) return;
      reflectPreference();
      prefs.showModal();
      choices.querySelector(':checked').focus();
    }
    // The two desktop layouts share one sidebar. Match Game Settings
    // specifically: the separate Settings item uses the sliders icon.
    const entry = document.createElement('button');
    entry.id = 'dcr-settings';
    entry.type = 'button';
    entry.lang = 'en';
    entry.title = 'DirectCargoRelay settings';
    entry.setAttribute('aria-label',entry.title);
    entry.setAttribute('aria-haspopup','dialog');
    entry.innerHTML = '<i aria-hidden="true" class="fas fa-cog"></i>' +
      '<span class="dashboard-link-label">DirectCargoRelay</span>' +
      '<span aria-hidden="true" class="dashboard-link-arrow"> »</span>';
    entry.onclick = openPreferences;
    const menuItem = document.createElement('li');
    function addPreferences() {
      const menu = document.getElementById('DashboardMenu');
      if (menu && getComputedStyle(menu).display !== 'none') {
        const link = menu.querySelector('.dashboard-link[title="Game Settings"],.dashboard-link[aria-label="Game Settings"]') ||
          menu.querySelector('.dashboard-link .fa-gear') ||
          Array.from(menu.querySelectorAll('li')).find(li => /^Game Settings$/i.test(li.textContent.trim()));
        const anchor = link?.closest('li') || menu.querySelector('.dashboard-link .fa-sliders')?.closest('li');
        const list = anchor?.parentElement || menu.querySelector('ul:not(.modern-dash-tools)');
        if (list) {
          if (entry.className !== 'dashboard-link') entry.className = 'dashboard-link';
          if (entry.parentNode !== menuItem) menuItem.append(entry);
          if (anchor) {
            if (anchor.nextElementSibling !== menuItem) anchor.after(menuItem);
          } else if (menuItem.parentNode !== list) list.append(menuItem);
          return;
        }
      }
      // A narrow Classic view may hide the entire sidebar. Keep one
      // accessible shortcut at the left of the overview in that case.
      menuItem.remove();
      const overview = document.querySelector('#TurnSummary, .turn-overview');
      if (!overview) { entry.remove(); return; }
      if (entry.className !== 'dcr-compact') entry.className = 'dcr-compact';
      if (entry.parentNode !== overview) overview.prepend(entry);
    }
    paintIcon();

    const styles = document.createElement('style');
    styles.textContent = `
      #dcr-settings.dcr-compact {
        display:flex;align-items:center;gap:7px;align-self:flex-start;clear:both;
        padding:7px 10px;margin:0 0 10px;background:#18242f;color:white;
        border:1px solid #536a7c;border-radius:4px;cursor:pointer;font:14px "Segoe UI",sans-serif;
      }
      #dcr-settings.dcr-compact .dashboard-link-label {
        display:inline;float:none;width:auto;height:auto;margin:0;text-transform:none;font:inherit;
      }
      #dcr-settings.dcr-compact .dashboard-link-arrow {display:none}
      #dcr-settings:focus-visible {outline:2px solid #83e9ec;outline-offset:-2px}
      #dcr-directbeam {
        appearance:none;box-sizing:border-box;float:right;display:inline-flex;
        align-items:center;justify-content:center;flex:0 1 50px;min-width:28px;
        margin:0;padding:0;width:50px;height:40px;border:0;border-radius:0;
        color:var(--dcr-color,${palette.get(defaultColor)[1]});background:transparent;cursor:pointer;touch-action:manipulation;
        font-size:12px;line-height:1;box-shadow:none;
      }
      #dcr-directbeam[hidden]{display:none!important}
      #dcr-directbeam > *{pointer-events:none;color:inherit;font-size:inherit;line-height:1}
      #dcr-directbeam > :first-child {display:inline-block;transform:rotate(180deg)}
      #dcr-directbeam:is(:hover,:focus-visible){color:color-mix(in srgb,var(--dcr-color,${palette.get(defaultColor)[1]}) 55%,white);background:#12434d}
      #dcr-directbeam:focus-visible{outline:1px solid var(--dcr-color,${palette.get(defaultColor)[1]});outline-offset:-2px}
      /* Preserve native right-to-left order. Only visible items take up room.
         Keep the close chevron at the left, and shrink the gaps before icons. */
      #rNavTop:has(> #dcr-directbeam:not([hidden])) {
        display:flex;flex-flow:row-reverse nowrap;align-items:center;
      }
      #rNavTop:has(> #dcr-directbeam:not([hidden]))::before {
        order:99;margin-right:auto;flex:none;
      }
      #rNavTop:has(> #dcr-directbeam:not([hidden])) > :is(.rNavLeft,.rNavRight,#readyCheckBox) {
        min-width:0;background-position-x:center;flex-shrink:1;
      }
      #rNavTop:has(> #dcr-directbeam:not([hidden])) > :is(.reports,.warnings) {
        margin:0;padding:0;flex:0 1 50px;min-width:0;text-align:center;
      }
      #rNavTop:has(> #dcr-directbeam:not([hidden])) > :is(.reports,.warnings) > span {
        right:max(0px,calc(50% - 19px));
      }
      #rNavTop:has(> #dcr-directbeam:not([hidden])) > :is(#foreigntransfer,#unallbottom,#sendtomultisim) {
        min-width:0;flex-shrink:1;
      }
      body > #dcr-directbeam {
        position:fixed;z-index:2147483600;background:#0b1c22;width:40px;border-radius:50%;
        font-size:15px;
      }`;
    document.head.append(styles);
    let base, current, fields, busy = false, timer, scheduled = false, warned = false;
    function notice(text, error=false) {
      const n = $('#notice');
      n.textContent = text; n.hidden = false; n.classList.toggle('error',error);
      clearTimeout(timer);
      if (!error) timer = setTimeout(()=> n.hidden=true,4500);
    }
    $('#notice').onclick = () => $('#notice').hidden = true;
    function status(text, error=false) {
      $('#status').textContent = text;
      $('#status').classList.toggle('error',error);
    }
    function make(tag, text, parent) {
      const node = document.createElement(tag);
      if (text !== null) node.textContent = text;
      parent.append(node);
      return node;
    }
    // The disabled button cannot reliably receive hover events. Its wrapper owns the tooltip.
    function updateMax(d,k,load) {
      const {cap,qty,a} = d;
      const {max,wrap} = fields[k];
      const isFuel = k === fuel;
      const remaining = isFuel ? cap.fuelRoom - qty[fuel] : cap.room - load;
      let reason = '';
      if (!Number.isSafeInteger(remaining)) reason = 'Check the entered quantities.';
      else if (remaining <= 0) reason = isFuel
        ? 'No remaining fuel tank capacity on target ship.'
        : 'No remaining cargo capacity on target ship.';
      else if (qty[k] >= a.pool[k]) reason = 'No more ' + LABEL[k] + ' available on the planet.';
      max.disabled = !!reason;
      wrap.classList.toggle('blocked',max.disabled);
      wrap.title = max.title = reason || 'Add as much of this resource as the available stock and capacity allow.';
      max.setAttribute('aria-description',wrap.title);
    }
    function showRisk(d,check) {
      const {cap,a} = d;
      const {over,atRisk,confirmRisk,cargoGap,fuelGap} = check;
      const space = n => n === null ? 'unknown' : fmt(n)+' KT';
      $('#relaySpace').textContent = 'Free on relay · Cargo '+space(cap.relay.room) +
        (a.keys.includes(fuel) ? ' · Fuel '+space(cap.relay.fuelRoom) : '');
      $('#warn').hidden = !over && !atRisk;
      $('#confirmRisk').hidden = !confirmRisk;
      if (!confirmRisk) $('#over').checked = false;
      if (!over && !atRisk) return;
      $('#riskTitle').textContent = over ? 'Target capacity exceeded' :
        cap.known ? 'Limited space for returns' : 'Limited space for returns · Target load unknown';
      const lines = [];
      if (over) lines.push('This order exceeds the displayed cargo or fuel limit. Excess cargo or fuel may be lost.');
      if (atRisk) {
        const gaps = [];
        if (cargoGap === null) lines.push('Free cargo space on the relay is unknown.');
        else if (cargoGap) gaps.push(fmt(cargoGap)+' KT of cargo');
        if (fuelGap === null) lines.push('Free tank space on the relay is unknown.');
        else if (fuelGap) gaps.push(fmt(fuelGap)+' KT of fuel');
        if (gaps.length) lines.push('If the entire order comes back, '+gaps.join(' and ')+' will not fit on the relay.');
        if (cargoGap !== 0) lines.push('You may lose cargo already on board as well as returned cargo.');
        if (fuelGap !== 0) lines.push('Excess fuel may be lost.');
      }
      $('#riskText').textContent = lines.join('\n');
    }
    function refresh() {
      const d = current;
      if (!d) return;
      const {a,cap,qty,replace} = d;
      const check = inspect(d);
      const {load,confirmRisk,error,total} = check;
      for (const k of a.keys) {
        const {rest,input,row} = fields[k];
        updateMax(d,k,load);
        const ok = count(qty[k]) && qty[k] <= a.pool[k];
        rest.textContent = ok ? fmt(a.pool[k]-qty[k]) : '—';
        input.setAttribute('aria-invalid',String(!ok));
        row.classList.toggle('changed',ok && qty[k] !== a.before[k]);
      }
      const show = n => count(n) ? fmt(n) : '—';
      $('#hold').textContent = 'Cargo ' + show(load) + ' / ' + fmt(Math.max(0,cap.room)) + ' KT';
      $('#tank').textContent = a.keys.includes(fuel) ? 'Fuel ' + show(qty[fuel]) + ' / ' + fmt(Math.max(0,cap.fuelRoom)) + ' KT' : '';
      const info = [cap.known
        ? 'Space is based on visible cargo and fuel. Other players may change the load this turn.'
        : 'Target load unknown. Limits assume an empty ship.'];
      info.push('Always check available space with the ship’s owner. Excess cargo may be lost.');
      if (cap.reserved || cap.reservedFuel) info.push('Space reserved by your other orders has been deducted ('+fmt(cap.reserved)+' KT cargo, '+fmt(cap.reservedFuel)+' KT fuel).');
      if (a.ammo || a.money) info.push('The order keeps '+fmt(a.ammo)+' ammo and '+fmt(a.money)+' MC in the order.');
      if (a.g.gameUsesFuel() && !a.s.neutronium && !qty[fuel] && total) info.push('Warning! The relay ship needs fuel to transfer cargo.');
      $('#details').textContent = info.join(' ');
      $('#prompt').hidden = !replace || !!(a.ammo || a.money);
      showRisk(d,check);
      const message = error || (replace && !$('#replace').checked ? 'Confirm the change of target ship.' :
        confirmRisk && !$('#over').checked ? 'Review the transfer risk.' : '');
      $('#clear').disabled = busy || (!a.pending && a.keys.every(k=>qty[k]===0));
      $('#apply').disabled = !!message || busy || !total;
      // When all fields are zero the dedicated cancellation control suffices.
      $('#apply').hidden = !error && !total;
      status(message || (!total ? 'All resources will return to the planet.' :
        a.local ? 'Only this local turn will change.' : 'Apply saves the order in the game client.'),
        !!message && message!=='No changes yet.');
    }
    function choose() {
      current = null;
      $('#apply').disabled = true;
      $('#apply').hidden = false;
      $('#clear').disabled = busy || !base.pending;
      $('#editor').hidden = true;
      $('#reset').hidden = !base.pending;
      $('#reset').disabled = !target.value;
      $('#reset').title = 'Restore the starting quantities for the selected target.';
      $('#over').checked = $('#replace').checked = false;
      rows.replaceChildren();
      fields = {};
      if (!target.value) { status('Select another player’s ship.'); return; }
      const t = base.targets.find(o => o.id === Number(target.value));
      try { current = draft(base,t); } catch (e) { status(e.message,true); return; }
      const d = current;
      const old = base.type===2 ? 'ship #'+base.tid : base.type===1 ? 'planet #'+base.tid : 'jettison';
      const previous = goods.filter(k=>base.before[k]).map(k=>fmt(base.before[k])+' '+LABEL[k]).join(', ');
      $('#replaceText').textContent = 'Replace the current order ('+old+' · '+previous+'). Any resources you do not reassign will return to the planet.';
      for (const k of base.keys) {
        const row = make('div',null,rows); row.className='row';
        make('span',LABEL[k],row);
        const rest = make('span','',row);
        const minus = make('div',null,row); minus.className='step';
        const input = make('input',null,row);
        input.inputMode='numeric'; input.value=d.qty[k]; input.maxLength=12;
        input.setAttribute('aria-label',LABEL[k]+' in this order');
        input.dataset.key=k;
        input.onfocus=()=> input.select();
        input.oninput=()=>{
          d.qty[k] = /^\d+$/.test(input.value) ? Number(input.value) : NaN;
          $('#over').checked=false;
          refresh();
        };
        const plus = make('div',null,row); plus.className='step plus';
        const set = n => {
          d.qty[k]=Math.max(0,Math.min(base.pool[k],n));
          input.value=d.qty[k]; $('#over').checked=false;
          refresh();
        };
        for (const step of [-1000,-100,-10,-1,1,10,100,1000]) {
          const btn = make('button',(step<0?'−':'+')+Math.abs(step),step<0?minus:plus);
          btn.dataset.step=step;
          btn.setAttribute('aria-label',LABEL[k]+' '+btn.textContent);
          btn.onclick=()=>set((d.qty[k]||0)+step);
        }
        const wrap = make('span',null,row);
        wrap.className='max-wrap';
        const max = make('button','Max',wrap);
        max.setAttribute('aria-label',LABEL[k]+' – Max');
        fields[k]={rest,input,row,max,wrap};
        max.onclick=()=>set(k===fuel ? d.cap.fuelRoom : d.cap.room-base.ammo-sum(d.qty,cargo.filter(x=>x!==k)));
      }
      $('#editor').hidden=false;
      refresh();
    }
    function open() {
      try {
        const c = context(client());
        if (!c || busy || dialog.open || prefs.open) return;
        requireConfirmedTurn(c);
        base = snapshot(c);
        $('#localMode').hidden = !base.local;
        $('#localTitle').textContent = base.mode+' · Turn '+base.turn+' · Local simulation';
        $('#localHelp').textContent = base.mode === 'Future'
          ? 'Advance to the next predicted turn to process this order. Nothing is sent to the server.'
          : 'Changes affect this view only. Recorded results and server orders stay unchanged.';
        $('#apply').textContent = base.local ? 'Apply locally' : 'Apply';
        const destination = base.type===2 ? 'ship #'+base.tid : base.type===1 ? 'planet #'+base.tid : 'jettison';
        const note = $('#orderNote');
        note.hidden = !base.pending;
        note.textContent = base.pending ? (base.local ? 'Cancel transfer removes the order locally (' :
          'Cancel transfer immediately removes the saved order (')+destination+
        '). Cargo and fuel go to the planet, even if they came from the relay. The relay is not refueled.' +
          (base.ammo || base.money ? ' Ammunition and MegaCredits return to the relay.' : '') : '';
        $('#clear').textContent = base.pending ? 'Cancel transfer' : 'Clear draft';
        $('#clear').title = base.pending ? note.textContent : 'Set all unsaved quantities to zero without saving.';
        $('#context').textContent = label(c.p)+'  via  '+label(c.s);
        target.replaceChildren(new Option('Select a ship…',''));
        for (const t of c.targets.slice().sort((x,y)=>x.id-y.id)) {
          const owner = g.getPlayer?.(t.ownerid)?.username || 'Player '+t.ownerid;
          const hull = g.getHull(t.hullid);
          const suffix = base.pending && base.type === 2 && base.tid===t.id ? ' · current order' : '';
          target.add(new Option(label(t)+' · '+owner+' · '+hull.name+suffix,String(t.id)));
        }
        target.value = c.targets.length===1 ? String(c.targets[0].id) :
          base.pending && base.type===2 && c.targets.some(t=>t.id===base.tid) ? String(base.tid) : '';
        choose();
        dialog.showModal();
        target.focus();
      } catch (e) { notice('DCR · '+e.message,true); }
    }
    function close() {
      if (dialog.open) dialog.close();
      current = base = fields = null;
      schedule();
    }
    function submit(cancel) {
      if (busy || !dialog.open || !base) return;
      if (cancel ? !base.pending : !current || $('#apply').disabled) return;
      const name = cancel ? (base.type===2 ? 'ship #'+base.tid : base.type===1 ? 'planet #'+base.tid : 'jettison') : label(current.t);
      const local = base.local;
      busy = true;
      $('#apply').disabled = $('#clear').disabled = true;
      const done = ok => {
        busy=false;
        notice(ok ? (local ? 'DCR · Local simulation · ' : 'DCR · ')+(cancel?'Canceled the order for ':'Updated the order for ')+name+'.' :
          SAVE_WARNING,!ok);
        schedule();
      };
      try {
        if (cancel) cancelTransfer(base,done);
        else commit(current,$('#replace').checked,$('#over').checked,done);
        close();
        if (busy) notice('DCR · Saving.');
      } catch (e) {
        busy=false;
        $('#clear').disabled = !base.pending;
        refresh();
        status(e.message,true);
      }
    }
    $('#clear').onclick=()=>{
      if (!base || busy || !dialog.open) return;
      if (base.pending) submit(true);
      else choose();
    };
    $('#apply').onclick=()=>submit(false);
    target.onchange=choose;
    $('#reset').onclick=choose;
    $('#replace').onchange=$('#over').onchange=refresh;
    $('#close').onclick=$('#cancel').onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close();};
    for (const type of ['keydown','keyup','keypress','mousedown','mouseup','pointerdown','pointerup','click','touchstart','touchend','wheel'])
      root.addEventListener(type,e=>e.stopPropagation());
    // The entire native footer is also a close button. Don't let it see our click.
    for (const type of ['mousedown','mouseup','pointerdown','pointerup','touchstart','touchend','keydown','keyup','keypress'])
      start.addEventListener(type,e=>e.stopPropagation());
    start.onclick=e=>{e.stopPropagation();e.preventDefault();open();};

    function unmount() {
      start.hidden=true;
      start.remove();
    }
    function placeButton() {
      const panel = document.querySelector('#LeftContent #ShipScreen') || document.getElementById('ShipScreen');
      const bar = panel?.parentElement?.querySelector(':scope > #rNavTop');
      if (bar) {
        // With float:right / row-reverse the NEXT sibling is on the LEFT.
        const unload = bar.querySelector(':scope > #unallbottom');
        if (selected === 'native') { nativeColor(unload); paintIcon(); }
        const anchor = unload || bar.querySelector(':scope > #sendtomultisim');
        if (anchor) {
          if (anchor.nextElementSibling !== start) anchor.after(start);
        } else if (start.parentElement !== bar) bar.append(start);
        start.style.removeProperty('left');
        start.style.removeProperty('top');
        start.hidden=false;
        return;
      }
      // The touch HUD has no #rNavTop. Stay beside the transfer control there.
      const hud = document.getElementById('shipHudTransfer')?.getBoundingClientRect();
      if (!hud?.width || !hud.height || hud.top >= innerHeight || hud.bottom <= 0) {
        unmount();
        return;
      }
      if (start.parentElement !== document.body) document.body.append(start);
      start.hidden=false;
      start.style.left=Math.max(4,Math.min(innerWidth-44,hud.left+hud.width/2-20))+'px';
      start.style.top=Math.max(4,hud.top-52)+'px';
    }
    function sync() {
      scheduled=false;
      try {
        addPreferences();
        const c = context(g);
        if (dialog.open && (!c || c.s!==base.s || c.p!==base.p || c.rst!==base.rst ||
            c.mode!==base.mode || c.turn!==base.turn || c.live!==base.live)) {
          close();
          notice('View changed. Draft discarded.');
        }
        if (!c || busy) { unmount(); return; }
        const title = c.local ? 'DirectCargoRelay · '+c.mode+' · Local simulation' : 'DirectCargoRelay';
        if (start.title !== title) {
          start.title = title;
          start.setAttribute('aria-label',title);
        }
        if (!dialog.open) placeButton();
      } catch(e) {
        if (dialog.open) {
          close();
          notice('DCR · ' + e.message, true);
        }
        unmount();
        if (!warned) { warned=true; console.warn('DCR: Check the game client',e); }
      }
    }
    function schedule() {
      if (!scheduled) { scheduled=true; requestAnimationFrame(sync); }
    }
    g.registerPlugin({loadship:schedule,showmap:schedule,loadmap:schedule,processload:schedule,
      showsummary:schedule,loaddashboard:schedule,showdashboard:schedule,loadplanet:schedule,loadstarbase:schedule},'DarianDirectCargoRelay');
    window.addEventListener('resize',schedule);
    setInterval(()=>{ if (!document.hidden && (g.shipScreenOpen || !start.hidden || dialog.open)) schedule(); },REFRESH_INTERVAL_MS);
    schedule();
  }
  function boot() {
    const g=client();
    if (!document.body || typeof g?.registerPlugin!=='function') { setTimeout(boot,500); return; }
    install(g);
  }
  boot();
})();

/*

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
*/
