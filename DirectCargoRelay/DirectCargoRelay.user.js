// ==UserScript==
// @name         Planets.nu – Darian's Direct Cargo Relay
// @namespace    darian_sturmfels/planets.nu/direct-cargo-relay
// @version      1.2.1
// @author       Darian_Sturmfels
// @homepageURL  https://github.com/DarianSturmfels/planets.nu-userscripts/tree/main/DirectCargoRelay
// @supportURL   https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay/feedback
// @license      Apache-2.0
// @description  Send cargo, fuel, MegaCredits and torpedoes through a relay ship in a single Planets.nu order. Includes optional fighter transfers and automatic fighter purchases (BETA).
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
// In either dashboard layout, use DCR Settings below Game Settings.
// Apply saves live orders. Apply locally changes only the displayed historical,
// predicted or finished turn. Advance a prediction to let the client process it.
// Cancel returns enabled resources to the planet or starbase, refunding
// traceable fighter purchases. Disabled positions keep their destination.
// Browser storage holds preferences and pending DCR fighter purchases.
// No remote code, analytics or independent network requests.
(() => {
  'use strict';
  const ID = 'darian-direct-cargo-relay';
  // Exclude Horwasp combat and transport hulls as foreign recipients.
  // Hive, Brood, Jacker and Soldier are separate from the pod check below.
  const EXCLUDED_TARGET_HULLS = new Set([115, 117, 118, 119]);
  const REFRESH_INTERVAL_MS = 500;
  const SAVE_TIMEOUT_MS = 60000;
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
      !t.fakeid && sameSpot(s,t) && !g.sh.isPod(t) &&
      !EXCLUDED_TARGET_HULLS.has(t.hullid) && g.getHull(t.hullid));
    if (!targets.length) return null;
    const keys = goods.filter(k => k === fuel ? g.gameUsesFuel() :
      k === 'clans' || (g.player.raceid !== 12 && (k !== 'supplies' || g.gameUsesSupplies())));
    return {g,s,p,here,targets,keys,...view};
  }
  const settingsKey = ID + '.transfers';
  const recordPrefix = ID + '.fighterOrders.';
  const localRecords = new WeakMap();
  const switches = ['megacredits','torpedoes','fighters','purchase'];
  const costs = {megacredits:100,tritanium:3,molybdenum:2};
  const titles = {...LABEL, megacredits:'MegaCredits', fighters:'Fighters', torpedoes:'Torpedoes'};
  const extras = ['megacredits','torpedoes','fighters'];
  function preferences(raw) {
    let v;
    try { v = JSON.parse(raw); } catch { /* Use defaults for invalid preferences. */ }
    const flags = Object.fromEntries(switches.map(k=>[k,v?.[k]===true]));
    return {...flags, reserve:['maximum','custom'].includes(v?.reserve) ? v.reserve : 'none',
      custom:count(v?.custom) ? v.custom : 0};
  }
  function loadOptions() {
    try { return preferences(localStorage.getItem(settingsKey)); }
    catch { return preferences(); }
  }
  let options = loadOptions();

  // One ledger per game, player, live turn and base. Each relay has one order.
  // Local predictions have separate RST objects and never write live receipts.
  const checkedTurns = new WeakSet();
  const invalidReceiptWarning = 'Fighter purchase data is inconsistent. Fighter transfers at this starbase are disabled to prevent incorrect refunds. '+
    'Restore the original order or check “Manage fighter receipts” in DCR Settings. Deleting receipts may permanently prevent refunds.';
  const receiptWarning = 'Fighter save unresolved. Fighter changes are paused for all relays at this base.';
  const receiptHelp = 'Reload after five minutes. If still unresolved, check the standard transfer dialog. Deleting the base record in Manage fighter receipts can prevent refunds.';
  const lockWarning = 'Fighter purchases and refunds require browser support for Web Locks.';
  function supportsLocks() {
    return typeof navigator!=='undefined' && typeof navigator.locks?.request==='function';
  }
  function withReceiptLock(key,run) {
    if (!supportsLocks()) throw Error(lockWarning);
    return navigator.locks.request(key,{ifAvailable:true},lock=>{
      if (!lock) throw Error('Another tab is saving fighters at this base. Reload the turn after it finishes.');
      return run();
    });
  }
  // Hold the lock through the client callback, immediate refusal or timeout.
  function lockedSave(key,start) {
    return withReceiptLock(key,()=>new Promise((resolve,reject)=>{
      try { start(resolve); } catch (e) { reject(e); }
    }));
  }
  function receiptKey(g,turn,planet,base) {
    return recordPrefix + [g.gameId,g.player.id,turn,planet,base].join('.');
  }
  function parseReceipts(raw,sb) {
    if (raw===null) return {};
    if (typeof raw!=='string') throw Error();
    const data = JSON.parse(raw);
    if (!data || !count(data.built) || data.built>sb.builtfighters ||
        !data.orders || typeof data.orders!=='object' || Array.isArray(data.orders)) throw Error();
    let total = 0;
    for (const [id,r] of Object.entries(data.orders)) {
      if (!/^[1-9]\d*$/.test(id) || !count(r.target) || !r.target ||
          !count(r.purchased) || !r.purchased || !count(r.quantity) || r.purchased>r.quantity) throw Error();
      total += r.purchased;
    }
    if (total>data.built) throw Error();
    return data.orders;
  }

  const receiptWait = 5 * 60_000;
  const recoveryLoads = new WeakMap();
  const recovering = new WeakSet();
  const receiptData = raw => raw===null ? {built:0,orders:{}} : JSON.parse(raw);
  function packReceipts(built,orders,alternatives=[]) {
    if (!Object.keys(orders).length && !alternatives.length) return null;
    return JSON.stringify(alternatives.length ? {built,orders,alternatives} : {built,orders});
  }
  function relayState(relay,sb) {
    return [relay.transfertargetid,relay.transferammo,sb.builtfighters,sb.fighters];
  }
  const matches = (x,y) => JSON.stringify(x)===JSON.stringify(y);
  function agrees(relay,order) {
    return !order || (relay.transfertargettype===2 && relay.transfertargetid===order.target &&
      relay.transferammo===order.quantity);
  }

  // A fresh earlier state can precede a late server response. Keep the
  // alternative per relay, without nesting whole copies of the ledger.
  function reconcile(raw,sb,findRelay,loadedAt) {
    const data=receiptData(raw);
    if (data.pending===true) {
      const relay=findRelay(data.relay);
      if (!relay) return raw;
      const state=relayState(relay,sb);
      const after=matches(state,data.after), before=matches(state,data.before);
      if (before===after || (before && data.beforeType!=null && data.beforeType!==relay.transfertargettype)) return raw;
      if (after) {
        const order=parseReceipts(data.next,sb)[relay.id];
        if (!agrees(relay,order) || (data.afterType!=null && data.afterType!==relay.transfertargettype)) return raw;
        return data.next;
      }
      // Older versions had no timestamp. Start their wait on first observation.
      if (!count(data.at)) return JSON.stringify({...data,at:loadedAt});
      if (loadedAt-data.at<receiptWait) return raw;
      const orders=parseReceipts(data.previous,sb);
      const previous=receiptData(data.previous);
      const next=parseReceipts(data.next,{builtfighters:data.after[2]});
      const alternatives=[...(previous.alternatives || []),{
        relay:relay.id, at:data.at, after:data.after, afterType:data.afterType,
        order:next[relay.id] || null, prior:orders[relay.id] || null
      }];
      return packReceipts(previous.built,orders,alternatives);
    }
    if (!data.alternatives?.length) return raw;
    const candidates=data.alternatives.filter(item=>{
      if (item.superseded || !matches(data.orders[item.relay] || null,item.prior)) return false;
      const relay=findRelay(item.relay);
      return relay && matches(relayState(relay,sb),item.after) && agrees(relay,item.order) &&
        (item.afterType==null || relay.transfertargettype===item.afterType);
    });
    if (candidates.length!==1) return raw;
    const match=candidates[0], orders={...data.orders};
    if (match.order) orders[match.relay]=match.order;
    else delete orders[match.relay];
    const remaining=data.alternatives.filter(o=>o!==match).map(o=>
      o.relay===match.relay ? {...o,superseded:true} : o);
    const resolved=packReceipts(sb.builtfighters,orders,remaining);
    parseReceipts(resolved,sb);
    return resolved;
  }

  // Keep only receipt-related values, never references to mutable client objects.
  // A retry must use the first load of this turn, including its original time.
  function recoveryState(live,sb,player,ids) {
    const planet=live.planets.find(p=>p.id===sb.planetid && p.ownerid===player);
    if (!planet || sb.ownerid!==player || !count(sb.fighters) || !count(sb.builtfighters)) return null;
    const relays=ids.map(id=>{
      const ship=live.ships.find(s=>s.id===id && s.ownerid===player && sameSpot(s,planet));
      return ship ? [id,ship.transfertargettype,ship.transfertargetid,ship.transferammo] : null;
    });
    return JSON.stringify([sb.fighters,sb.builtfighters,relays]);
  }
  function captureRecovery(g,live,turn) {
    if (recoveryLoads.has(live) || checkedTurns.has(live) || uncertainTurns.has(live) ||
        !Array.isArray(live.starbases) || !Array.isArray(live.ships) || !Array.isArray(live.planets)) return;
    const loadedAt=Date.now(), player=g.player.id, bases=[];
    for (const sb of live.starbases) {
      if (sb?.ownerid!==player) continue;
      const key=receiptKey(g,turn,sb.planetid,sb.id);
      try {
        const raw=localStorage.getItem(key);
        if (!raw) continue;
        const data=receiptData(raw);
        const ids=data.pending===true ? [data.relay] :
          [...new Set((data.alternatives || []).filter(o=>!o.superseded).map(o=>o.relay))];
        if (!ids.length) continue;
        const state=recoveryState(live,sb,player,ids);
        if (state) bases.push(Object.freeze({id:sb.id,key,raw,state,ids:Object.freeze(ids)}));
      } catch { /* Missing evidence cannot authorize a recovery. */ }
    }
    recoveryLoads.set(live,Object.freeze({loadedAt,player,turn,bases:Object.freeze(bases)}));
  }

  async function recoverOrders(g) {
    if (!supportsLocks() || !g?.player?.id || !g.gameId) return;
    let view;
    try {
      // processload can precede the end of a client reset or a return to Now.
      const current=g.currentTurn()?.rst, number=Number(g.settings?.turn);
      if (current && !g.inHistory && Number.isInteger(number) &&
          (!Number.isFinite(Number(g.nowTurn)) || Number(g.nowTurn)===number) &&
          (!current.settings || Number(current.settings.turn)===number) &&
          (!current.player || current.player.id===g.player.id)) captureRecovery(g,current,number);
      view=turnView(g);
    } catch { return; }
    if (!view || view.local) return;
    const {live,turn}=view;
    if (checkedTurns.has(live) || recovering.has(live) || uncertainTurns.has(live)) return;
    const load=recoveryLoads.get(live);
    if (!load || load.player!==g.player.id || load.turn!==turn || !Array.isArray(live.starbases) ||
        g.disconnect || g.saveInProgress>0) return;
    recovering.add(live);
    let retry=false;
    try {
      await Promise.all(load.bases.map(async ({id,key,raw,state,ids})=>{
        try {
          const sb=live.starbases.find(o=>o?.id===id && o.ownerid===load.player);
          const unchanged=()=>sb && live.starbases.includes(sb) && key===receiptKey(g,turn,sb.planetid,id) &&
            localStorage.getItem(key)===raw && recoveryState(live,sb,load.player,ids)===state;
          if (!unchanged()) return;
          const planet=live.planets.find(o=>o.id===sb.planetid && o.ownerid===load.player);
          const findRelay=shipId=>live.ships.find(o=>o.id===shipId && o.ownerid===load.player && sameSpot(o,planet));
          const resolved=reconcile(raw,sb,findRelay,load.loadedAt);
          if (resolved===raw) return;
          await withReceiptLock(key,()=>{
            if (g.disconnect || g.saveInProgress>0) { retry=true; return; }
            const now=turnView(g);
            if (!now || now.local || now.live!==live || now.turn!==turn ||
                uncertainTurns.has(live) || !unchanged()) return;
            if (resolved===null) localStorage.removeItem(key);
            else localStorage.setItem(key,resolved);
          });
        } catch { /* Leave busy, inaccessible or inconsistent records untouched. */ }
      }));
      if (!retry) {
        checkedTurns.add(live);
        recoveryLoads.delete(live);
      }
    } finally { recovering.delete(live); }
  }
  // Keep the entire ledger when updating one relay. Only verified entries
  // can fund refunds. A manual change to another relay can be temporary.
  function ledger(c,sb) {
    const {g,s,p,rst,local,turn} = c;
    const key=receiptKey(g,turn,p.id,sb.id);
    const read=()=>local ? localRecords.get(rst)?.get(key) ?? null : localStorage.getItem(key);
    let raw = null, available = true;
    try {
      if (!local && (!Number.isSafeInteger(+g.gameId) || +g.gameId<=0)) throw Error();
      raw=read();
    } catch { available=false; }
    let orders={}, alternatives=[], invalid=false, pending=false;
    const entries={};
    try {
      const data=receiptData(raw);
      pending=data.pending===true;
      if (!pending) {
        orders=parseReceipts(raw,sb);
        alternatives=data.alternatives || [];
        if (!Array.isArray(alternatives)) throw Error();
      }
      for (const [id,r] of Object.entries(orders)) {
        const relay=rst.ships.find(o=>String(o.id)===id && o.ownerid===s.ownerid);
        if (relay && sameSpot(relay,p) && relay.transfertargettype===2 &&
            relay.transfertargetid===r.target && relay.transferammo===r.quantity) entries[id]=r;
      }
    } catch { invalid=true; }
    function write(value,expected=raw) {
      if (read()!==expected) throw Error('Fighter receipts changed. Reload the game.');
      if (local) {
        if (!localRecords.has(rst)) localRecords.set(rst,new Map());
        const map = localRecords.get(rst);
        if (value===null) map.delete(key); else map.set(key,value);
      } else if (value===null) localStorage.removeItem(key);
      else localStorage.setItem(key,value);
    }
    return {key,raw,available,invalid,pending,orders,alternatives,entries,write};
  }
  function receiptRows(raw) {
    const data=receiptData(raw);
    const orders=parseReceipts(raw,{builtfighters:Number.MAX_SAFE_INTEGER});
    const alternatives=data.alternatives || [];
    const ids=new Set([...Object.keys(orders),...alternatives.map(o=>String(o.relay))]);
    const describe=r=>r ? 'target #'+r.target+' · '+r.purchased+' purchased' : '0 purchased';
    return [...ids].map(id=>{
      const labels=['Relay #'+id+' · '+describe(orders[id])];
      for (const alt of alternatives.filter(o=>String(o.relay)===id)) {
        labels.push((alt.superseded?'Archived':'Alternative')+' · '+describe(alt.order));
      }
      return {id,label:labels.join(' / ')};
    });
  }
  function pendingSummary(data) {
    const list=raw=>receiptRows(raw).map(row=>row.label).join('\n') || 'No purchases';
    return ['Pending save · entire base record · Relay #'+data.relay,
      'Before',list(data.previous),'After',list(data.next)].join('\n');
  }
  // One storage key covers a base. Offer individual receipts for settled
  // orders, but keep both sides of an unresolved save together.
  function receiptList() {
    const groups=[];
    for (let i=0;i<localStorage.length;i++) {
      const key=localStorage.key(i);
      if (!key?.startsWith(recordPrefix)) continue;
      const suffix=key.slice(recordPrefix.length);
      if (!/^\d+\.\d+\.\d+\.\d+\.\d+$/.test(suffix)) continue;
      const [game,player,turn,planet,base]=suffix.split('.');
      const raw=localStorage.getItem(key);
      if (raw===null) continue;
      const name='Game '+game+' · Player '+player+' · Turn '+turn+' · Planet '+planet+' · Base '+base;
      let rows;
      try {
        const data=JSON.parse(raw);
        rows=data?.pending===true ? [{id:null,label:pendingSummary(data)}] : receiptRows(raw);
      } catch { /* Offer malformed records as a single unit. */ }
      if (!rows?.length) rows=[{id:null,label:'Unreadable or empty · entire base record'}];
      groups.push({key,name,raw,rows});
    }
    return groups.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  }
  async function deleteReceipts(groups) {
    let removed=0, skipped=0;
    for (const {key,raw,rows} of groups) {
      try {
        await withReceiptLock(key,()=>{
          if (localStorage.getItem(key)!==raw) throw Error();
          if (rows[0].id===null) localStorage.removeItem(key);
          else {
            const data=JSON.parse(raw);
            for (const {id} of rows) delete data.orders[id];
            const alternatives=data.alternatives?.filter(o=>!rows.some(r=>r.id===String(o.relay)));
            const remaining=packReceipts(data.built,data.orders,alternatives);
            if (remaining) localStorage.setItem(key,remaining);
            else localStorage.removeItem(key);
          }
          removed+=rows.length;
        });
      } catch { skipped+=rows.length; }
    }
    return {removed,skipped};
  }

  async function pruneOrders(g) {
    try {
      const now = Number(g.nowTurn);
      if (!g.player || !g.gameId || !count(now) || !now || g.inHistory || g.inFuture ||
          g.loadingHistory || !supportsLocks()) return;
      const jobs=[];
      const prefix = recordPrefix + g.gameId + '.' + g.player.id + '.';
      for (let i=localStorage.length-1;i>=0;i--) {
        const k = localStorage.key(i);
        if (!k?.startsWith(prefix)) continue;
        const suffix=k.slice(prefix.length);
        if (!/^\d+\.\d+\.\d+$/.test(suffix) || Number(suffix.split('.')[0])>=now) continue;
        const raw=localStorage.getItem(k);
        jobs.push(withReceiptLock(k,()=>{
          if (localStorage.getItem(k)===raw) localStorage.removeItem(k);
        }));
      }
      await Promise.allSettled(jobs);
    } catch { /* Other features still work without persistent storage. */ }
  }

  // A missing optional API must only disable the resource that needs it.
  function optionalMethod(g,name,...args) {
    try {
      if (typeof g[name]!=='function') return {issue:'Incompatible game client. Missing '+name+'().'};
      return {value:g[name](...args)};
    } catch {
      return {issue:'Game client error. '+name+'() failed.'};
    }
  }

  // Capture the active turn's own objects. getStock can create records during
  // history playback, so never use it just to check availability.
  function sources(c,ammo,money) {
    const {g,s,p,rst,live,local} = c;
    const rows = [...c.keys,...extras.filter(k=>options[k])];
    const blocked = {}, names = {...titles};
    const h = g.getHull(s.hullid);
    const sb = rst.starbases?.find(b=>b.planetid===p.id && b.ownerid===s.ownerid && b.id>0);
    const mc = options.megacredits ? optionalMethod(g,'gameUsesDirectTransferMc') : {};
    const ammoRule = options.fighters || options.torpedoes ? optionalMethod(g,'gameUsesAmmo') : {};
    const direct = ammoRule.value ? optionalMethod(g,'gameUsesDirectTransferAmmo') : {};
    const torpedo = options.torpedoes && s.torps>0 && s.torpedoid>0
      ? optionalMethod(g,'getTorpedo',s.torpedoid) : {};
    const torp = torpedo.value;
    const item = sb && torp && rst.stock?.find(o=>o.starbaseid===sb.id && o.stocktype===5 && o.stockid===s.torpedoid);
    if (torp?.name) names.torpedoes = torp.name + (/torpedo/i.test(torp.name) ? '' : ' torpedoes');
    const mixedHull = s.torps>0 && h?.fighterbays>0;
    const kind = mixedHull ? null : s.torps>0 ? 'torpedoes' : h?.fighterbays>0 ? 'fighters' : null;
    const ammoIssue = ammoRule.issue || direct.issue || (!ammoRule.value || !direct.value
      ? 'Direct ammunition transfers are unavailable in this game.'
      : !sb ? 'An owned starbase is required.'
      : local && rst!==live && live.starbases?.includes(sb) ? 'Starbase data is shared with the live turn.'
      : mixedHull ? 'Ambiguous ammunition type. Use the standard transfer dialog.' : '');
    blocked.megacredits = mc.issue || (!mc.value ? 'Direct MegaCredit transfers are unavailable in this game.'
      : !count(p.megacredits) || !count(s.transfermegacredits) ? 'Planet or transfer balance unavailable.' : '');
    blocked.torpedoes = ammoIssue || torpedo.issue || (!torp ? 'The relay needs torpedo launchers of a known type.'
      : !item || !count(item.amount) || (!local && item.inserted) || !count(s.transferammo)
        ? 'No matching starbase stock record.'
      : rst!==live && live.stock?.includes(item) ? 'Stock is shared with the live turn.' : '');
    const defense = options.fighters && sb && h?.fighterbays>0
      ? optionalMethod(g,'getStarbaseDefenseFighters',sb.starbasetype) : {};
    const limit = defense.value?.fighters;
    blocked.fighters = ammoIssue || defense.issue || (!(h?.fighterbays>0) ? 'The relay needs a fighter bay.'
      : !count(limit) || !count(sb.fighters) || !count(sb.builtfighters) || !count(s.transferammo)
        ? 'Starbase fighter data unavailable.' : '');
    const keys = rows.filter(k=>!blocked[k]);
    const fighters = keys.includes('fighters');
    const records = fighters ? ledger(c,sb) : null;
    const bought = records?.entries[s.id]?.purchased ?? 0;
    const reserve = !fighters ? 0 : options.reserve==='maximum' ? limit :
      options.reserve==='custom' ? Math.min(options.custom,limit) : 0;
    const canBuy = fighters && options.purchase && records.available && !records.invalid &&
      !records.pending && (local || supportsLocks()) &&
      !g.settings.isacademy && Object.keys(costs).every(k=>count(p[k]));
    const editableAmmo = keys.includes(kind);
    return {rows,keys,blocked,names,sb,item,limit,kind,records,bought,reserve,canBuy,
      ammo:editableAmmo ? 0 : ammo, money:keys.includes('megacredits') ? 0 : money};
  }
  function snapshot(c) {
    const {g,s,p,rst,live} = c;
    if (!rst.ships.includes(s) || !rst.planets.includes(p) ||
        (rst !== live && (live.ships.includes(s) || live.planets.includes(p))))
      throw Error('The ship or planet does not belong to this turn. Reopen the turn.');
    const ammo = s.transferammo ?? 0, money = s.transfermegacredits ?? 0;
    const x = sources(c,ammo,money);
    const before = dict(k=>s['transfer'+k] ?? 0);
    const pool = dict(k=>(p[k] ?? 0)+before[k]);
    if (![ammo,money].every(count) || goods.some(k=>!count(before[k]) || !count(pool[k]) ||
        (c.keys.includes(k) ? (!count(p[k]) || !count(s['transfer'+k])) : before[k]!==0)))
      throw Error('Unrecognized transfer data. Use the standard transfer dialog.');
    for (const k of extras) {
      before[k] = x.keys.includes(k) ? (k==='megacredits' ? money : ammo) : 0;
      pool[k] = 0;
    }
    pool.megacredits = (p.megacredits ?? 0) + before.megacredits;
    pool.torpedoes = (x.item?.amount ?? 0) + before.torpedoes;
    // The reserve protects new withdrawals only. Keep the saved allocation
    // intact across changes of settings and reduce purchases first.
    pool.fighters = before.fighters + (x.records ? Math.max(0,x.sb.fighters-x.reserve) : 0);
    const type = s.transfertargettype, tid = s.transfertargetid;
    const hasGoods = sum(before,x.keys)>0;
    const hasExtras = x.ammo>0 || x.money>0;
    const pending = hasGoods || hasExtras;
    if (pending && ![1,2,3].includes(type)) throw Error('Unknown transfer order. Check it in the standard dialog.');
    const stamp = JSON.stringify([c.mode,g.gameId,g.settings.turn,g.player.id,s.id,s.x,s.y,p.id,options,
      type,tid,before,pool,ammo,money,s.neutronium,s.hullid,s.torps,s.torpedoid,
      s.ammo,s.megacredits,x.blocked,x.limit,x.canBuy,x.sb?.id,x.sb?.fighters,x.sb?.builtfighters,
      x.item?.id,x.item?.amount,x.records?.raw,x.records?.available]);
    // The client can mutate objects in place while changing views.
    const view = {game:g.gameId,player:g.player.id,relay:s.id,planet:p.id};
    return {...c,...x,before,pool,type,tid,pending,hasGoods,hasExtras,stamp,view};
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
    const mcRoom = count(ship.megacredits) ? Math.max(0,10000-ship.megacredits) : null;
    return {room,fuelRoom,mcRoom};
  }

  function conflicts(a,t) {
    const others = a.rst.ships.filter(v=>v!==a.s && v.ownerid===a.s.ownerid &&
      v.transfertargettype===2 && v.transfertargetid===t.id);
    for (const ship of others) {
      if (['ammo','megacredits',...goods].some(k=>!count(ship['transfer'+k] ?? 0)))
        throw Error('Check the other transfer orders for this ship in the standard dialog.');
    }
    return others.filter(v=>sum(v,[...goods,'ammo','megacredits'],'transfer')>0)
      .map(v=>label(v).trim()).join(', ');
  }
  function capacity(a,t) {
    const h = a.g.getHull(t.hullid);
    if (!count(h?.cargo) || !count(h?.fueltank)) throw Error('The target ship’s capacity is unknown.');
    const group = [...cargo,'ammo'];
    const known = !!t.fullinfo && [...group,fuel].every(k=>count(t[k]));
    const used = known ? sum(t,group) : 0, usedFuel = known ? t.neutronium : 0;
    const mcKnown = !!t.fullinfo && count(t.megacredits);
    const torpKnown = !!t.fullinfo && t.torps>0 && t.torpedoid>0;
    const blocked = {...a.blocked};
    if (!(h.fighterbays>0)) blocked.fighters ||= 'The target needs a fighter bay.';
    if (!(h.launchers>0) || (t.fullinfo && t.torps===0))
      blocked.torpedoes ||= 'The target has no torpedo launchers.';
    else if (torpKnown && a.s.torpedoid!==t.torpedoid)
      blocked.torpedoes ||= 'The target uses a different torpedo type.';
    if (!a.pool.torpedoes) blocked.torpedoes ||= 'No matching torpedoes in stock.';
    if (!a.pool.fighters && (!a.canBuy || Object.keys(costs).some(k=>a.pool[k]<costs[k])))
      blocked.fighters ||= a.records && !a.records.available && options.purchase
        ? 'Browser storage is required for fighter purchases.' : 'No unprotected fighters or affordable purchases available.';
    const conflict = conflicts(a,t);
    return {known,used,usedFuel,cargo:h.cargo,tank:h.fueltank,relay:relaySpace(a.g,a.s),
      room:h.cargo-used, fuelRoom:h.fueltank-usedFuel, blocked, conflict, torpKnown,
      canCloak:h.cancloak===true,
      mcKnown, mcRoom:Math.max(0,10000-(mcKnown ? t.megacredits : 0))};
  }
  // The shortfall describes a complete return, not a predicted loss. The
  // host may trim existing cargo as well as the returned goods.
  function returnShortfall(amount,free) {
    if (!count(amount) || !amount) return 0;
    return free === null ? null : Math.max(0,amount-free);
  }
  // One relay can have only one destination. Switching targets starts an
  // empty draft and requires confirmation before replacing the previous order.
  const zeroOrder = () => Object.fromEntries(Object.keys(titles).map(k=>[k,0]));
  function draft(a,t) {
    const replace = a.pending && (a.type !== 2 || a.tid !== t.id);
    return {a,t,recipient:[t.id,t.ownerid,t.hullid].join('/'),replace,cap:capacity(a,t),qty:replace ? zeroOrder() : {...a.before}};
  }
  // Amounts in the draft are totals. Only the difference from the saved
  // order is charged, including the difference in purchased fighters.
  function allocation(a,qty) {
    const n = count(qty.fighters) ? qty.fighters : 0;
    const purchased = Math.max(0, a.bought - Math.max(0,a.before.fighters-n)) +
      Math.max(0,n-a.pool.fighters);
    const delta = purchased-a.bought;
    const stock = a.records ? a.sb.fighters + a.before.fighters - n + delta : 0;
    return {purchased,delta,stock};
  }
  function available(a,qty,k) {
    if (k==='fighters') {
      if (!a.canBuy) return a.pool.fighters;
      const more = Math.min(...Object.keys(costs).map(r=>Math.floor((a.pool[r]-qty[r])/costs[r])));
      return a.pool.fighters + Math.max(0,more);
    }
    return a.pool[k] - (costs[k] || 0)*allocation(a,qty).delta;
  }
  function maxAmount(d,k) {
    const {a,qty,cap} = d;
    const room = k===fuel ? cap.fuelRoom : k==='megacredits' ? cap.mcRoom :
      cap.room-a.ammo-sum(qty,[...cargo,'fighters','torpedoes'].filter(x=>x!==k));
    return Math.max(0,Math.min(available(a,qty,k),room));
  }
  function fighterProtection(a) {
    if (!a.records) return '';
    if (a.records.pending) return receiptWarning;
    if (a.records.invalid) return invalidReceiptWarning;
    if (!a.records.available && a.before.fighters)
      return 'Fighter purchase data cannot be verified. Check the original order in the game client.';
    if (!a.local && !supportsLocks() && (a.records.orders[a.s.id] ||
        a.records.alternatives.some(o=>o.relay===a.s.id))) return lockWarning;
    return '';
  }
  function changesFighters(a,qty,redirect) {
    return qty.fighters!==a.before.fighters || (qty.fighters>0 && redirect);
  }
  function withdrawalError(a,qty,redirect=false) {
    if (!a.records) return '';
    const {stock,delta} = allocation(a,qty);
    const protection=fighterProtection(a);
    if (protection && changesFighters(a,qty,redirect)) return protection;
    if (stock>a.limit && stock>a.sb.fighters) return 'Cannot return fighters. Free '+fmt(stock-a.limit)+' more fighter slots on the starbase.';
    if (stock<0 || (delta>0 && !a.canBuy)) return 'Fighter purchases are unavailable. Check settings, resources and browser storage.';
    if (delta<0 && (a.records.invalid || -delta>a.sb.builtfighters))
      return 'Fighter purchase data has changed. Check the order in the game client.';
    return '';
  }
  function inspect(d) {
    const {a,qty,replace,cap} = d;
    const load = sum(qty,cargo) + a.ammo + qty.fighters + qty.torpedoes;
    const total = sum(qty,a.keys);
    const over = (load>0 && load>cap.room) || (qty[fuel]>0 && qty[fuel]>cap.fuelRoom);
    const cargoGap = returnShortfall(load,cap.relay.room);
    const fuelGap = returnShortfall(qty[fuel],cap.relay.fuelRoom);
    // Include protected MC already scheduled on this relay, even if the row is hidden.
    const mcGap = returnShortfall(qty.megacredits + a.money,cap.relay.mcRoom);
    const atRisk = cargoGap!==0 || fuelGap!==0 || mcGap!==0;
    let error = '';
    const protection=fighterProtection(a);
    if (protection && changesFighters(a,qty,replace)) error=protection;
    else if (cap.conflict) error = 'Target already assigned to '+cap.conflict+'. Cancel the other order first.';
    else if (replace && a.hasExtras) error = 'Change the pending MegaCredits or ammunition in the standard transfer dialog before switching targets.';
    else if (Object.keys(titles).some(k=>!count(qty[k]) || (!a.keys.includes(k) && qty[k]!==0)))
      error = 'Enter whole numbers up to the available stock.';
    else if (qty.megacredits>cap.mcRoom) error = 'MegaCredits exceed the target limit of '+fmt(cap.mcRoom)+' MC available.';
    else if (a.keys.some(k=>qty[k]>0 && cap.blocked[k]))
      error = cap.blocked[a.keys.find(k=>qty[k]>0 && cap.blocked[k])];
    else if (a.keys.some(k=>qty[k]>available(a,qty,k))) error = 'Insufficient stock. Include the cost of fighter purchases.';
    else if (replace && !total) error = 'Enter quantities for the new target ship.';
    else if (!replace && a.keys.every(k=>qty[k]===a.before[k])) error = 'No changes yet.';
    return {load,total,over,cargoGap,fuelGap,mcGap,atRisk,confirmRisk:over,error:error || withdrawalError(a,qty,replace)};
  }

  function capacityNotice(known,where) {
    return known ? 'Check free space in the '+where+' with the recipient. The load may change.'
      : 'Limits assume an empty '+where+'. Check free space with the recipient.';
  }

  // Target advice applies as soon as a ship is selected. Resource notices
  // depend on the amounts in the current order.
  function transferNotices(d,check) {
    const {a,qty,cap}=d;
    const info=[], notes=[], spaces=[];
    if (cap.canCloak) notes.push('⚠ The transfer will fail if the target ship is cloaked at the time of transfer.');
    if (check.load>0) spaces.push('cargo hold');
    if (qty[fuel]>0) spaces.push('fuel tank');
    if (spaces.length) info.push(capacityNotice(cap.known,spaces.join(' and ')));
    if (qty.megacredits+a.money>0 && !cap.mcKnown)
      notes.push('Target MC balance unknown. Check the available balance with the recipient.');
    if (qty.torpedoes>0 && !cap.blocked.torpedoes) {
      if (!cap.torpKnown) notes.push('Unknown target torpedo type. Verify '+a.names.torpedoes+
        ' with the recipient. Incompatible ammunition may return and overload the relay.');
      if (a.s.torpedoid===11 && a.g.player.raceid!==1)
        notes.push('Quantum Torpedoes: only the Federation can build them at a starbase. Use existing stock. The host may reject unauthorized purchases.');
    }
    if (a.keys.includes(fuel) && !a.s.neutronium && !qty[fuel] && check.total)
      notes.unshift('Warning! The relay ship needs fuel to transfer cargo.');
    return {info,notes};
  }

  // Cancellation uses the original saved order even after the player changes
  // the selected destination. A draft never supplies the quantities to refund.
  function validate(a,c = context(client())) {
    requireConfirmedTurn(a);
    const g = client();
    if (!c || g !== a.g || c.g !== g || c.s !== a.s || c.p !== a.p ||
        c.mode !== a.mode || c.rst !== a.rst || c.live !== a.live)
      throw Error('Game data has changed. Close and reopen this dialog.');
    if (!a.local && (g.saveInProgress > 0 || g.disconnect)) throw Error('The game client is still saving or is offline. Try again.');
    const fresh = snapshot(c);
    if (fresh.stamp!==a.stamp || fresh.sb!==a.sb || fresh.item!==a.item)
      throw Error('Game data has changed. Close and reopen this dialog.');
    return fresh;
  }
  function validateRecipient(c,d) {
    const {t} = d;
    if (!c.targets.includes(t) || [t.id,t.ownerid,t.hullid].join('/') !== d.recipient ||
        JSON.stringify(capacity(c,t)) !== JSON.stringify(d.cap))
      throw Error('Game data has changed. Close and reopen this dialog.');
  }
  function commit(d, allowReplace, acceptRisk, done) {
    const {a,t,qty} = d;
    validateRecipient(validate(a),d);
    const check = inspect(d);
    if (check.error) throw Error(check.error);
    if (d.replace && !allowReplace) throw Error('Confirm the change of target ship.');
    if (check.confirmRisk && !acceptRisk)
      throw Error('Reduce the amounts or confirm the transfer risk.');
    if (!check.total) throw Error('Use the cancel button to return enabled items.');
    saveOrder(a,qty,t.id,done);
  }
  // Missing data during a reload is not proof of a different view.
  function draftStatus(a,d,g,c) {
    const different = (id,original) => id>0 && original>0 && Number(id)!==Number(original);
    if (g && (g!==a.g || different(g.gameId,a.view.game) ||
      different(g.player?.id,a.view.player) || different(g.settings?.turn,a.turn) ||
      different(g.shipScreen?.ship?.id,a.view.relay) ||
      (c && (c.mode!==a.mode || different(c.p.id,a.view.planet))))) return {discard:true};
    if (!g || !c || (d && !c.targets.some(t=>t.id===d.t.id)))
      return {pause:'Game data temporarily unavailable. Draft preserved. Waiting for the game client.'};
    try {
      const fresh = validate(a,c);
      if (d) validateRecipient(fresh,d);
      return {};
    } catch (e) {
      return {pause:e.message || 'Check the game data. Close and reopen this dialog.'};
    }
  }
  // Cancellation is based on the saved order, including its original target
  // type. A protected position must remain untouched, even after a target switch.
  function cancellation(a) {
    const qty=zeroOrder(), kept=[];
    const reason=a.before.fighters ? withdrawalError(a,qty) : '';
    if (reason) qty.fighters=a.before.fighters;
    if (a.money) kept.push(fmt(a.money)+' MC');
    if (a.ammo) kept.push(fmt(a.ammo)+' '+(a.kind || 'units of ammunition'));
    if (qty.fighters) kept.push(fmt(qty.fighters)+' fighters');
    const partial=kept.length>0;
    const possible=a.keys.some(k=>a.before[k]!==qty[k]);
    const label=partial ? 'Cancel other resources' : 'Cancel transfer';
    return {qty,kept,reason,partial,possible,label};
  }
  function cancelTransfer(a,done) {
    if (!a.hasGoods) return;
    validate(a);
    const plan=cancellation(a);
    if (!plan.possible) throw Error(plan.reason || 'All scheduled resources are protected.');
    saveOrder(a,plan.qty,0,done,plan.partial);
  }
  function saveOrder(a,qty,destination,done,keepTarget=a.hasExtras) {
    const {s,p,g,sb,item,records} = a;
    const targetId = keepTarget ? s.transfertargetid : destination;
    const redirect=!keepTarget && (targetId!==a.tid || (targetId ? 2 : 0)!==a.type);
    const failure = withdrawalError(a,qty,redirect);
    if (failure) throw Error(failure);
    const {purchased,stock,delta} = allocation(a,qty);
    // Stage all mutations before touching the client's objects.
    const writes = [];
    function change(o,k,value) {
      if (!count(value)) throw Error('Invalid transfer balance. Check the game data.');
      if (value!==o[k]) writes.push([o,k,value,o[k],Object.hasOwn(o,k)]);
    }
    const touched = new Set([s,p]);
    for (const k of goods.concat('megacredits')) {
      if (a.keys.includes(k)) change(s,'transfer'+k,qty[k]);
      if (a.keys.includes(k) || (costs[k] && delta))
        change(p,k,a.pool[k]-qty[k]-(costs[k] || 0)*delta);
    }
    if (a.keys.includes('torpedoes') && qty.torpedoes!==a.before.torpedoes) {
      change(item,'amount',a.pool.torpedoes-qty.torpedoes);
      change(s,'transferammo',qty.torpedoes);
      touched.add(item);
    }
    if (records && qty.fighters!==a.before.fighters) {
      change(s,'transferammo',qty.fighters);
      change(sb,'fighters',stock);
      change(sb,'builtfighters',sb.builtfighters+delta);
      touched.add(sb);
    }
    if (!keepTarget) {
      change(s,'transfertargettype',destination ? 2 : 0);
      change(s,'transfertargetid',destination);
    }
    if (!a.local) for (const obj of touched) change(obj,'changed',1);
    // Persist only DCR purchases. A failed storage write must not create
    // fighters that cannot subsequently be traced. Restore on refusal.
    let receipt, pendingReceipt;
    const fighterChange=changesFighters(a,qty,redirect);
    if (records && fighterChange && (purchased || records.orders[s.id] || records.alternatives.some(o=>o.relay===s.id))) {
      if (!a.local && !supportsLocks()) throw Error(lockWarning);
      const orders = {...records.orders};
      if (purchased) orders[s.id] = {target:targetId,quantity:qty.fighters,purchased};
      else delete orders[s.id];
      const alternatives=records.alternatives.map(o=>o.relay===s.id ? {...o,superseded:true} : o);
      receipt=packReceipts(sb.builtfighters+delta,orders,alternatives);
      if (receipt!==records.raw) {
        pendingReceipt = a.local ? receipt : JSON.stringify({
          pending:true,at:Date.now(),relay:s.id,previous:records.raw,next:receipt,
          before:relayState(s,sb),beforeType:s.transfertargettype,afterType:keepTarget ? s.transfertargettype : destination ? 2 : 0,
          after:[targetId,qty.fighters,sb.builtfighters+delta,stock]
        });
        try { records.write(pendingReceipt); }
        catch { throw Error('Cannot save fighter purchase data. Check browser storage.'); }
      }
    }
    const restore = () => {
      for (const [obj,k,,old,had] of writes) {
        if (had) obj[k]=old; else delete obj[k];
      }
      if (receipt!==undefined && receipt!==records.raw) records.write(records.raw,pendingReceipt);
    };
    try { for (const [obj,k,value] of writes) obj[k]=value; }
    catch (e) { restore(); throw e; }
    if (a.local) {
      refreshView(g);
      done(true);
      return;
    }
    // Only undo an immediate refusal. After dispatch, a lost response does
    // not tell us whether the host received the order. Leave autosave alone.
    let settled = false;
    let timeout;
    function finish(ok) {
      if (settled) return;
      settled = true;
      if (timeout !== undefined) clearTimeout(timeout);
      if (ok && pendingReceipt!==undefined) {
        try {
          records.write(receipt,pendingReceipt);
        } catch { /* The staged record remains recoverable on the next load. */ }
      }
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

  const dialogWidth = 860;
  const css = `
    :host{all:initial;color-scheme:dark}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    dialog,#notice{font:14px/1.4 "Segoe UI",sans-serif;color:#e5f1fc;font-variant-numeric:tabular-nums}
    /* Anchor the top independently of the order, including before a target is selected. */
    dialog{position:fixed;inset:10px 0 auto;margin:0 auto;
      padding:0;width:min(${dialogWidth}px,96vw);max-width:96vw;max-height:calc(100dvh - 20px);
      scrollbar-gutter:stable;overflow-anchor:none;
      background:#0b1826;border:1px solid #456581;border-radius:13px;box-shadow:0 12px 60px #010811c9;overflow:auto;overscroll-behavior:contain}
    dialog.beside-ship{inset:0 auto auto var(--ship-edge);margin:0;max-height:calc(100dvh - 10px);
      border-radius:0 0 13px 0}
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
    #stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));
      gap:6px 12px;margin:14px 0 4px;color:#74e4e6;font-weight:600}
    #stats span:empty{display:none}
    #stats span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    /* One line on desktop. Reserve the wrapped height of the longest notice on narrow screens. */
    #details{display:grid;margin:4px 0 10px}
    #details span{grid-area:1/1}
    #details .reserve{visibility:hidden}
    #relaySpace{color:#c0d8e9;font-size:13px;margin:0 0 10px}
    .row{display:grid;grid-template-columns:112px 74px 1fr 78px 1fr 47px;gap:7px;align-items:center;padding:7px 0;border-top:1px solid #243b50}
    .row > :nth-child(2){text-align:right;padding-right:4px}
    .row .step{display:flex;gap:3px}
    .row button{flex:1;padding:7px 2px;font-size:13px}
    .max-wrap{display:flex;min-width:0}
    .max-wrap.blocked{cursor:not-allowed}
    .max-wrap button:disabled{pointer-events:none;opacity:1;color:#85909b;background:#202b36;border-color:#35414c}
    #editor{--available:#8ce4ef;--locked:#969a9e}
    .row .plus button{color:var(--available);background:#103243}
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
    .fighterName{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
    .fighterBadge{display:inline-block;white-space:nowrap;background:#ffb75f;color:#3b2106;font-size:11px;letter-spacing:.7px;font-weight:700;border-radius:4px;padding:2px 6px}
    #plan{font-size:13px;background:#102e3e;color:#a6f1ef;padding:8px 10px;border-radius:6px;white-space:pre-line;margin-top:8px}
    #advice{color:#ffcb84;font-size:13px;white-space:pre-line;margin-top:8px}
    .row.locked{cursor:help;margin:0 -10px;padding:10px;background:#101820;border-color:#303943;
      box-shadow:inset 3px 0 #53606d;color:var(--locked)}
    .row.locked button:disabled,.row.locked input:disabled{pointer-events:none;opacity:1;
      color:var(--locked);-webkit-text-fill-color:currentColor;background:#242628;border-color:#404244}
    .row.locked input:disabled{background:#16181a}
    .row.locked .fighterBadge{background:#ad6a2b;color:#170e04}
    .row .reason{grid-column:1/-1;display:flex;align-items:flex-start;gap:7px;
      color:#c0c8d1;font-size:12px;line-height:1.4;overflow-wrap:anywhere}
    .reason svg{flex:none;color:#aab3be;margin-top:1px}
    #transferLegend{display:flex;flex-wrap:wrap;gap:6px 20px;margin-top:10px;font-size:12px;color:#afc5d9}
    #transferLegend span{display:flex;align-items:center;gap:7px}
    #transferLegend span::before{content:"";width:10px;height:10px;border-radius:3px;background:var(--available)}
    #transferLegend span:last-child::before{background:var(--locked)}
    .row > span:first-child{overflow-wrap:anywhere}
    #target option:disabled{color:#b4bdc4}
    @media(max-width:820px){
      .row{grid-template-columns:1fr 1fr 85px 54px;gap:5px}
      /* Share the whole row equally, independent of the Amount and Fill columns. */
      #rows{container-type:inline-size}
      .step{grid-column:1/-1;grid-row:2;justify-self:start;width:calc(50% - 3px);container-type:inline-size}
      .step.plus{justify-self:end}
      .step button{font-size:clamp(11px,6.5cqi,13px);line-height:18px}
      /* Allow 40 px per button plus gaps before splitting the two groups. */
      @container (width < 344px){
        .step{width:100%}
        .step.plus{grid-row:3}
      }
      .head small:nth-child(3),.head small:nth-child(5){display:none}
      main,header,footer{padding:10px}
      .row button{padding:7px 1px}
    }
    @media(max-width:440px){
      .row{grid-template-columns:1.15fr .9fr 70px 41px;font-size:12px}
      .max-wrap button{font-size:11px}
      .row .step{gap:2px}
      footer{gap:6px} #status{min-width:100%} #apply{flex:1}
    }`;

  // Let the dashboard style the pane and heading. Keep form controls and IDs
  // isolated from the client's settings page and other add-ons.
  const settingsCss = `
    :host{display:block;color-scheme:dark;line-height:1.45}
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    h3,summary{font-size:1em;font-weight:600;margin:0 0 8px}
    #choices,#positions{display:flex;flex-wrap:wrap;gap:8px 26px}
    #positionTitle{margin-top:16px}
    label,.custom{display:flex;align-items:center;gap:8px;min-height:30px}
    label,summary,button:enabled{cursor:pointer}
    input,button{font:inherit}
    input:not([type=number]){margin:0;width:16px;height:16px;flex-shrink:0}
    #choices input{accent-color:var(--swatch)}
    #choices svg{color:var(--swatch);flex-shrink:0}
    #options,#receiptManager{margin-top:16px;padding-top:12px;border-top:1px solid #8099aa66}
    small,#prefNote,#receiptManager p{display:block;font-size:.92em;margin:10px 0;opacity:.9}
    .fighterBadge{background:#ffb75f;color:#3b2106;font-size:11px;font-weight:700;border-radius:4px;padding:2px 6px}
    #fighterBeta{color:#ffce90;border-left:3px solid #ffb75f;padding:6px 10px;margin:6px 0}
    #fighterOptions{min-width:0;margin:5px 0 0 7px;border:none;border-left:2px solid #8099aa66;padding:2px 0 2px 14px}
    #fighterOptions:disabled,#custom:disabled{opacity:.55}
    #fighterOptions:disabled label{cursor:default}
    #reserveLabel{font-weight:600;margin:7px 0 3px}
    #custom{width:74px;padding:4px 6px}
    #receiptList,#deleteSummary{max-height:190px;overflow:auto;margin:9px 0}
    #receiptManager strong{display:block;margin:10px 0 4px;overflow-wrap:anywhere}
    #receiptList span,#deleteSummary div{white-space:pre-line;overflow-wrap:anywhere}
    #deleteSummary div{margin-bottom:6px}
    #deleteReview p,#receiptStatus{color:#ffcb84}
    #confirmDelete{color:#ffe8de;border-color:#c56856;background:#732d28}
    #scriptVersion{font-size:.85em;opacity:.75;overflow-wrap:anywhere}`;

  function install(g) {
    if (document.getElementById(ID)) return;
    const host = document.createElement('div');
    host.id = ID;
    const root = host.attachShadow({mode:'open'});
    root.innerHTML = `<style>${css}</style>
      <button id="notice" lang="en" role="status" title="Close" hidden></button>
      <template id="lockIcon">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>
        </svg>
      </template>
      <dialog aria-labelledby="title" lang="en">
      <div id="sheet">
        <header><div><h2 id="title">Darian’s Direct Cargo Relay</h2><div id="context"></div></div>
        <button id="close" aria-label="Close">✕</button></header>
        <main>
          <div id="localMode" hidden><strong id="localTitle"></strong><span id="localHelp"></span></div>
          <div class="line"><label for="target">Target ship</label><select id="target"></select></div>
          <p id="orderNote" hidden></p>
          <section id="editor" hidden>
            <div id="stats"><span id="hold"></span><span id="tank"></span><span id="mc"></span></div>
            <div id="details">
              <span class="reserve" aria-hidden="true">${capacityNotice(true,'cargo hold and fuel tank')}</span>
              <span class="reserve" aria-hidden="true">${capacityNotice(false,'cargo hold and fuel tank')}</span>
              <span id="capacityNote"></span>
            </div>
            <div id="relaySpace"></div>
            <div class="row head"><span>Resource</span><span>Available</span><small>Reduce</small><small>Amount</small><small>Send to ship</small><small>Fill</small></div>
            <div id="rows"></div>
            <div id="transferLegend"><span>Available transfer</span><span>Locked transfer</span></div>
            <div id="plan" aria-live="polite" hidden></div>
            <div id="advice" hidden></div>
            <label id="prompt" hidden><input type="checkbox" id="replace"> <span id="replaceText"></span></label>
            <div id="warn" hidden>
              <div aria-live="polite" aria-atomic="true"><strong id="riskTitle"></strong><div id="riskText"></div></div>
              <label id="confirmRisk"><input type="checkbox" id="over" aria-describedby="riskText"> I accept the risk of loss.</label>
            </div>
          </section>
        </main>
        <footer><button type="button" id="clear" disabled>Clear draft</button><span id="status" role="status"></span><button id="reset">Reset</button>
        <button id="cancel">Close</button><button id="apply" disabled>Apply</button></footer>
      </div>
      </dialog>`;
    document.body.append(host);
    const $ = sel => root.querySelector(sel);
    const dialog = $('dialog'), target = $('#target'), rows = $('#rows');
    // When the user has scrolled down, removing a warning must not clamp
    // scrollTop. Release the extra space as the user scrolls back up.
    const sheet = $('#sheet');
    function preserveScroll() {
      sheet.style.minHeight = dialog.scrollTop>0 ? Math.ceil(dialog.scrollTop+dialog.clientHeight)+'px' : '';
    }
    dialog.onscroll=preserveScroll;
    const start = document.createElement('button');
    start.type = 'button';
    start.id = 'dcr-transfer-button';
    start.lang = 'en';
    start.title = 'DirectCargoRelay';
    start.setAttribute('aria-label',start.title);
    start.setAttribute('aria-haspopup','dialog');
    start.hidden = true;
    // Both entry points use the same pair of native Font Awesome glyphs.
    const relayIcon = '<i aria-hidden="true" class="fas fa-long-arrow-alt-up"></i>' +
      '<i aria-hidden="true" class="fas fa-globe-americas"></i>';
    start.innerHTML = relayIcon;
    // Layout preferences are independent of the order snapshot and transfer options.
    const colorKey = ID + '.iconColor';
    const positionKey = ID + '.dialogPosition';
    const validPosition = value => value==='ship' ? 'ship' : 'centered';
    const palette = new Map([
      ['lime', ['Lime', '#dbff87']],
      ['cyan', ['Cyan', '#00ffff']],
      ['native', ['Planets.nu gray', '#99cccc']]
    ]);
    const defaultColor = 'lime';
    const validColor = key => palette.has(key) ? key : defaultColor;
    let selected = defaultColor, position = 'centered', storageAvailable = true;
    try {
      selected = validColor(localStorage.getItem(colorKey));
      position = validPosition(localStorage.getItem(positionKey));
    }
    catch { storageAvailable = false; }

    const pane = document.createElement('div');
    pane.id = 'dcr-settings-pane';
    pane.className = 'DashPane';
    pane.lang = 'en';
    const heading = document.createElement('h2');
    heading.textContent = 'Darian’s Direct Cargo Relay';
    heading.tabIndex = -1;
    const formHost = document.createElement('div');
    pane.append(heading,formHost);
    const prefs = formHost.attachShadow({mode:'open'});
    const pref = sel => prefs.querySelector(sel);
    prefs.innerHTML = `<style>${settingsCss}</style>
        <h3 id="colorTitle">Icon color</h3>
        <div id="choices" role="radiogroup" aria-labelledby="colorTitle"></div>
        <h3 id="positionTitle">Transfer dialog position</h3>
        <div id="positions" role="radiogroup" aria-labelledby="positionTitle">
          <label><input type="radio" name="dialog-position" value="centered"> Centered</label>
          <label><input type="radio" name="dialog-position" value="ship"> Next to ship panel</label>
        </div>
        <section id="options">
          <h3>Additional transfer options</h3>
          <label><input type="checkbox" id="megacredits"> Enable MegaCredits transfers</label>
          <label><input type="checkbox" id="torpedoes"> Enable torpedo transfers</label>
          <label><input type="checkbox" id="fighters" aria-controls="fighterOptions fighterBeta"> Enable fighter transfers <span id="fighterBadge" class="fighterBadge">BETA</span></label>
          <div id="fighterBeta" hidden><strong>Beta feature · Use at your own risk.</strong><br>
            Fighter transfers and automatic purchases have had limited live-game testing. Interrupted or unconfirmed saves can prevent refunds. Check your orders and balances after changes.</div>
          <fieldset id="fighterOptions" disabled>
            <label><input type="checkbox" id="purchase"> Automatically purchase missing fighters</label>
            <div id="reserveLabel">Minimum fighters to retain on starbase</div>
            <div role="radiogroup" aria-labelledby="reserveLabel">
              <label><input type="radio" name="reserve" value="none"> None (0)</label>
              <label><input type="radio" name="reserve" value="maximum"> Maximum (based on starbase type)</label>
              <div class="custom">
                <label><input type="radio" name="reserve" value="custom"> Custom amount</label>
                <input id="custom" aria-label="Custom fighter reserve" type="number" min="0" step="1" inputmode="numeric">
              </div>
            </div>
          </fieldset>
          <small>Check capacity and matching torpedo types with the recipient. DCR also manages existing orders for enabled resources.</small>
          <small id="privacy" hidden>Fighter purchases store order details in this browser so DCR can refund them.</small>
        </section>
        <details id="receiptManager">
          <summary>Manage fighter receipts</summary>
          <p>Select receipts to remove from this browser. Check the game and turn before deleting.</p>
          <div id="receiptList"></div>
          <button type="button" id="reviewDelete" disabled>Review selection</button>
          <div id="deleteReview" hidden>
            <div id="deleteSummary"></div>
            <p>Permanently delete these receipts? This cannot be undone. Game orders stay in place. DCR will lose the purchase information it needs for refunds.</p>
            <button type="button" id="keepReceipts">Go back</button>
            <button type="button" id="confirmDelete">Delete permanently</button>
          </div>
          <p id="receiptStatus" role="status"></p>
        </details>
        <p id="prefNote" role="status"></p>
        <small id="scriptVersion"></small>`;
    // Fall back to the packaged @version in the offline demo and managers without GM_info.
    const installedVersion = typeof GM_info !== 'undefined' && GM_info?.script?.version;
    pref('#scriptVersion').textContent = 'Version ' + (installedVersion || '1.2.1');
    const choices = pref('#choices');
    const positions = pref('#positions');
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
    const note = pref('#prefNote');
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
      // The dashboard has separate native text and icon colors, unlike Unload.
      entry.toggleAttribute('data-dcr-native',selected==='native');
      for (const button of [start,entry]) {
        if (button.style.getPropertyValue('--dcr-color') !== color)
          button.style.setProperty('--dcr-color',color);
      }
    }
    function reflectPreference() {
      nativeColor(document.getElementById('unallbottom'));
      paintIcon();
      choices.querySelector('[value='+selected+']').checked = true;
      positions.querySelector('[value='+position+']').checked = true;
      note.textContent = storageAvailable
        ? 'Changes are saved automatically for all games in this browser.'
        : 'Storage unavailable. This choice lasts until you reload the page.';
    }
    function savePreference(key,value) {
      try { localStorage.setItem(key,value); storageAvailable = true; }
      catch { storageAvailable = false; }
      reflectPreference();
    }
    choices.onchange = event => {
      selected = validColor(event.target.value);
      savePreference(colorKey,selected);
    };
    positions.onchange = event => {
      position = validPosition(event.target.value);
      savePreference(positionKey,position);
    };
    const renderOptions = () => {
      for (const k of switches) pref('#'+k).checked = options[k];
      pref('#fighterOptions').disabled = !options.fighters;
      pref('#fighterBeta').hidden = !options.fighters;
      pref('#options [value='+options.reserve+']').checked = true;
      pref('#custom').disabled = !options.fighters || options.reserve!=='custom';
      pref('#custom').value = options.custom;
      pref('#privacy').hidden = !(options.fighters && options.purchase);
    };
    renderOptions();
    pref('#options').onchange = e => {
      const field = e.target;
      if (field.name==='reserve') options.reserve=field.value;
      else if (field.id==='custom') {
        if (count(field.valueAsNumber)) options.custom=field.valueAsNumber;
      } else if (switches.includes(field.id)) options[field.id]=field.checked;
      try { localStorage.setItem(settingsKey,JSON.stringify(options)); storageAvailable=true; }
      catch { storageAvailable=false; }
      renderOptions();
      reflectPreference();
    };
    window.addEventListener('storage',event=>{
      if (event.key===settingsKey || event.key===null) {
        options=loadOptions();
        renderOptions();
      }
      if (event.key===colorKey || event.key===null) selected=validColor(event.newValue);
      if (event.key===positionKey || event.key===null) {
        position=validPosition(event.newValue);
        if (dialog.open) placeDialog();
      }
      if (event.key===colorKey || event.key===positionKey || event.key===null) reflectPreference();
    });
    const cleanup=pref('#receiptManager'), list=pref('#receiptList'), review=pref('#reviewDelete');
    const deletion=pref('#deleteReview'), result=pref('#receiptStatus');
    let groups=[], selection=[], deleting=false;
    function showReceipts(message='') {
      if (deleting) return;
      selection=[];
      deletion.hidden=true;
      list.hidden=review.hidden=false;
      review.disabled=true;
      list.replaceChildren();
      try {
        groups=receiptList();
        for (const group of groups) {
          make('strong',group.name,list);
          for (const row of group.rows) {
            const label=make('label',null,list);
            row.check=make('input',null,label);
            row.check.type='checkbox';
            row.check.disabled=!supportsLocks();
            make('span',row.label,label);
          }
        }
        if (!groups.length) make('p','No saved fighter receipts in this browser.',list);
        review.hidden=!groups.length || !supportsLocks();
        result.textContent=groups.length && !supportsLocks() ? 'Safe deletion requires Web Locks.' : message;
      } catch { result.textContent='Cannot read browser storage.'; }
    }
    cleanup.ontoggle=()=>{ if (cleanup.open) showReceipts(); };
    list.onchange=()=>{review.disabled=!list.querySelector('input:checked');};
    review.onclick=()=>{
      selection=groups.map(group=>({...group,rows:group.rows.filter(row=>row.check.checked)}))
        .filter(group=>group.rows.length);
      if (!selection.length) return;
      const summary=pref('#deleteSummary');
      summary.replaceChildren();
      for (const group of selection) {
        make('strong',group.name,summary);
        for (const row of group.rows) make('div',row.label,summary);
      }
      result.textContent='';
      list.hidden=review.hidden=true;
      deletion.hidden=false;
      pref('#keepReceipts').focus();
    };
    pref('#keepReceipts').onclick=()=>{
      selection=[];
      deletion.hidden=true;
      list.hidden=review.hidden=false;
      review.focus();
    };
    pref('#confirmDelete').onclick=async()=>{
      if (deleting || !selection.length) return;
      deleting=true;
      pref('#confirmDelete').disabled=pref('#keepReceipts').disabled=true;
      const {removed,skipped}=await deleteReceipts(selection);
      deleting=false;
      pref('#confirmDelete').disabled=pref('#keepReceipts').disabled=false;
      showReceipts('Deleted '+removed+(removed===1 ? ' record.' : ' records.')+(skipped ?
        ' Kept '+skipped+' because the data changed, was busy or could not be accessed.' : ''));
    };

    function openPreferences(e) {
      e.preventDefault();
      e.stopPropagation();
      if (dialog.open) return;
      const compact = entry.classList.contains('dcr-compact');
      const content = document.getElementById('DashboardContent');
      if (compact && pane.isConnected) { pane.remove(); return; }
      if (!compact && !content) {
        notice('DCR · Dashboard unavailable. Reopen the dashboard and try again.',true);
        return;
      }
      cleanup.open=false;
      selection=[];
      deletion.hidden=true;
      list.replaceChildren();
      reflectPreference();
      if (compact) {
        // Keep the overview shortcut available when the sidebar is hidden.
        entry.after(pane);
      } else {
        const container = g.dash?.content;
        if (container?.[0]===content && typeof container.empty==='function' && typeof container.children==='function') {
          // Follow the client's normal pane replacement and jQuery cleanup.
          container.empty();
          content.append(pane);
          g.dash.pane = container.children('#dcr-settings-pane');
        } else {
          content.replaceChildren(pane);
        }
        content.scrollTop=0;
      }
      pane.scrollTop=0;
      heading.focus({preventScroll:true});
    }
    // The two desktop layouts share one sidebar. Match Game Settings
    // specifically: the separate Settings item uses the sliders icon.
    const entry = document.createElement('button');
    entry.id = 'dcr-settings';
    entry.type = 'button';
    entry.lang = 'en';
    entry.title = 'DCR Settings';
    entry.setAttribute('aria-label',entry.title);
    entry.innerHTML = '<span class="dcr-mark" aria-hidden="true">'+relayIcon+'</span>' +
      '<span class="dashboard-link-label">DCR Settings</span>' +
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
      #dcr-settings-pane.DashPane {
        box-sizing:border-box;width:100%;height:100%;overflow:auto;min-width:0;
        padding:12px 20px 24px;text-align:left;white-space:normal;
      }
      #dcr-settings-pane > h2 {margin:0 0 16px}
      .dcr-compact + #dcr-settings-pane.DashPane {height:auto;flex-basis:100%}
      #DashboardMenu:has(+ #DashboardContent #dcr-settings-pane) #dcr-settings {font-weight:bold}
      #dcr-settings.dashboard-link {white-space:nowrap}
      #dcr-settings.dcr-compact {
        display:flex;align-items:center;gap:7px;align-self:flex-start;clear:both;
        padding:7px 10px;margin:0 0 10px;background:#18242f;
        border:1px solid #536a7c;border-radius:4px;cursor:pointer;font:14px "Segoe UI",sans-serif;
      }
      #dcr-settings.dcr-compact .dashboard-link-label {
        display:inline;float:none;width:auto;height:auto;margin:0;text-transform:none;font:inherit;
      }
      #dcr-settings.dcr-compact .dashboard-link-arrow {display:none}
      #DashboardMenu #dcr-settings.dashboard-link:not([data-dcr-native]),
      #dcr-settings.dcr-compact:not([data-dcr-native]) {
        color:var(--dcr-color);
      }
      #dcr-settings.dcr-compact[data-dcr-native] {color:inherit}
      #dcr-settings .dcr-mark {display:none}
      /* Keep the native 20px icon column in Modern, including its icon-only layout. */
      .dashboard-modern #dcr-settings .dcr-mark {
        display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;
        width:20px;flex:0 0 20px;font-size:12px;line-height:1;pointer-events:none;
      }
      #DashboardMenu #dcr-settings .dcr-mark > i {
        display:inline-block;flex:none;font-size:inherit;line-height:1;
      }
      #DashboardMenu #dcr-settings:not([data-dcr-native]) .dcr-mark > i {color:inherit}
      #dcr-settings:focus-visible {outline:2px solid #83e9ec;outline-offset:-2px}
      #dcr-transfer-button {
        appearance:none;box-sizing:border-box;float:right;display:inline-flex;
        align-items:center;justify-content:center;flex:0 1 50px;min-width:28px;
        margin:0;padding:0;width:50px;height:40px;border:0;border-radius:0;
        color:var(--dcr-color,${palette.get(defaultColor)[1]});background:transparent;cursor:pointer;touch-action:manipulation;
        font-size:12px;line-height:1;box-shadow:none;
      }
      #dcr-transfer-button[hidden]{display:none!important}
      #dcr-transfer-button > *{pointer-events:none;color:inherit;font-size:inherit;line-height:1}
      #dcr-transfer-button:is(:hover,:focus-visible){color:color-mix(in srgb,var(--dcr-color,${palette.get(defaultColor)[1]}) 55%,white);background:#12434d}
      #dcr-transfer-button:focus-visible{outline:1px solid var(--dcr-color,${palette.get(defaultColor)[1]});outline-offset:-2px}
      /* Preserve native right-to-left order. Only visible items take up room.
         Keep the close chevron at the left, and shrink the gaps before icons. */
      #rNavTop:has(> #dcr-transfer-button:not([hidden])) {
        display:flex;flex-flow:row-reverse nowrap;align-items:center;
      }
      #rNavTop:has(> #dcr-transfer-button:not([hidden]))::before {
        order:99;margin-right:auto;flex:none;
      }
      #rNavTop:has(> #dcr-transfer-button:not([hidden])) > :is(.rNavLeft,.rNavRight,#readyCheckBox) {
        min-width:0;background-position-x:center;flex-shrink:1;
      }
      #rNavTop:has(> #dcr-transfer-button:not([hidden])) > :is(.reports,.warnings) {
        margin:0;padding:0;flex:0 1 50px;min-width:0;text-align:center;
      }
      #rNavTop:has(> #dcr-transfer-button:not([hidden])) > :is(.reports,.warnings) > span {
        right:max(0px,calc(50% - 19px));
      }
      #rNavTop:has(> #dcr-transfer-button:not([hidden])) > :is(#foreigntransfer,#unallbottom,#sendtomultisim) {
        min-width:0;flex-shrink:1;
      }
      body > #dcr-transfer-button {
        position:fixed;z-index:2147483600;background:#0b1c22;width:40px;border-radius:50%;
        font-size:15px;
      }`;
    document.head.append(styles);
    let base, current, fields, paused = false, busy = false, timer, scheduled = false, warned = false;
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
      const remaining = k===fuel ? cap.fuelRoom-qty[k] : k==='megacredits' ? cap.mcRoom-qty[k] : cap.room-load;
      let reason = (k==='fighters' && fighterProtection(a)) || cap.blocked[k];
      if (!reason) {
        if (!Number.isSafeInteger(remaining) || !count(maxAmount(d,k))) reason='Check the entered quantities.';
        else if (remaining<=0) reason=k===fuel ? 'No remaining fuel tank capacity on target ship.'
          : k==='megacredits' ? 'No remaining MegaCredit capacity.' : 'No remaining cargo capacity on target ship.';
        else if (qty[k]>=available(a,qty,k)) reason='No more '+a.names[k]+' available.';
      }
      max.disabled=!!reason;
      wrap.classList.toggle('blocked',max.disabled);
      wrap.title=max.title=reason || 'Fill up to the available stock and target capacity.';
      max.setAttribute('aria-description',wrap.title);
    }
    function showPlan(d,check) {
      const {a,qty}=d;
      const lines=[];
      const {info,notes}=transferNotices(d,check);
      $('#capacityNote').textContent=info.join(' ');
      if (a.records) {
        const {purchased,delta,stock}=allocation(a,qty);
        const receipts=a.records;
        lines.push('Starbase · '+fmt(a.sb.fighters)+' fighters · Reserve '+fmt(a.reserve)+
          ' · After order '+fmt(stock));
        if (count(qty.fighters)) lines.push('From stock '+fmt(qty.fighters-purchased)+
          ' · Purchased '+fmt(purchased)+' · Available to order '+fmt(available(a,qty,'fighters')));
        if (delta) lines.push((delta>0 ? 'Purchase cost' : 'Refund')+' · '+fmt(Math.abs(delta)*100)+
          ' MC · '+fmt(Math.abs(delta)*3)+' KT Tritanium · '+fmt(Math.abs(delta)*2)+' KT Molybdenum');
        if (receipts.alternatives.some(o=>!o.superseded))
          notes.push('Earlier fighter orders provisionally restored. Alternative purchase data is retained. Verify orders before editing.');
        if (receipts.pending) notes.push(receiptHelp);
        else if (!a.local && !supportsLocks()) notes.push(lockWarning);
        else if (!receipts.invalid && options.purchase && !a.canBuy)
          notes.push('Fighter purchases unavailable. Check storage and the game mode.');
        if (!fighterProtection(a) && a.before.fighters && !receipts.entries[a.s.id] && a.sb.builtfighters)
          notes.push('No verified purchase receipt for this order. Unverified fighters return to the base without a refund.');
      }
      $('#plan').hidden=!lines.length;
      $('#plan').textContent=lines.join('\n');
      $('#advice').hidden=!notes.length;
      $('#advice').textContent=notes.join('\n');
    }
    function showRisk(d,check) {
      const {cap,a} = d;
      const {over,atRisk,confirmRisk,cargoGap,fuelGap,mcGap} = check;
      const space = n => n === null ? 'unknown' : fmt(n)+' KT';
      $('#relaySpace').textContent = 'Free on relay · Cargo '+space(cap.relay.room) +
        (a.keys.includes(fuel) ? ' · Fuel '+space(cap.relay.fuelRoom) : '') +
        (a.keys.includes('megacredits') || a.money ? ' · MC '+(cap.relay.mcRoom===null ? 'unknown' : fmt(cap.relay.mcRoom)) : '');
      $('#warn').hidden = !over && !atRisk;
      $('#confirmRisk').hidden = !confirmRisk;
      if (!confirmRisk) $('#over').checked = false;
      if (!over && !atRisk) {
        $('#riskTitle').textContent=$('#riskText').textContent='';
        return;
      }
      $('#riskTitle').textContent = over ? 'Target capacity exceeded' : 'Limited space for returns';
      const lines = [];
      if (over) lines.push('This order exceeds the displayed cargo or fuel limit.');
      lines.push('Anything the target cannot accept returns to the relay. Any excess that does not fit is lost.');
      if (atRisk) {
        const gaps = [];
        if (cargoGap === null) lines.push('Free cargo space on the relay is unknown.');
        else if (cargoGap) gaps.push(fmt(cargoGap)+' KT of cargo');
        if (fuelGap === null) lines.push('Free tank space on the relay is unknown.');
        else if (fuelGap) gaps.push(fmt(fuelGap)+' KT of fuel');
        if (mcGap === null) lines.push('The relay’s available MC balance is unknown.');
        else if (mcGap) gaps.push(fmt(mcGap)+' MC');
        if (gaps.length) lines.push('If the entire order comes back, '+gaps.join(' and ')+' will not fit on the relay.');
        if (cargoGap !== 0) lines.push('Cargo already on board may also be lost.');
      }
      $('#riskText').textContent = lines.join('\n');
    }
    function refresh() {
      const d = current;
      if (paused || !d) return;
      preserveScroll();
      const {a,cap,qty,replace} = d;
      const check = inspect(d);
      const {load,confirmRisk,error,total} = check;
      for (const k of a.rows) {
        const {rest,input,row} = fields[k];
        updateMax(d,k,load);
        const free=available(a,qty,k);
        const ok=count(qty[k]) && qty[k]<=free && !(k==='megacredits' && qty[k]>cap.mcRoom);
        rest.textContent=ok && !cap.blocked[k] ? fmt(free-qty[k]) : '—';
        input.setAttribute('aria-invalid',String(!ok));
        row.classList.toggle('changed',ok && qty[k] !== a.before[k]);
      }
      const show = n => count(n) ? fmt(n) : '—';
      $('#hold').textContent = 'Cargo ' + show(load) + ' / ' + fmt(Math.max(0,cap.room)) + ' KT';
      $('#tank').textContent = a.keys.includes(fuel) ? 'Fuel ' + show(qty[fuel]) + ' / ' + fmt(Math.max(0,cap.fuelRoom)) + ' KT' : '';
      $('#mc').textContent = a.keys.includes('megacredits') ? 'MC '+show(qty.megacredits)+' / '+fmt(cap.mcRoom) : '';
      for (const stat of $('#stats').children) stat.title=stat.textContent;
      showPlan(d,check);
      $('#prompt').hidden = !replace || a.hasExtras || !!(a.before.fighters && fighterProtection(a));
      showRisk(d,check);
      const message = error || (replace && !$('#replace').checked ? 'Confirm the change of target ship.' :
        confirmRisk && !$('#over').checked ? 'Review the transfer risk.' : '');
      $('#clear').disabled = busy || (a.hasGoods ? !cancellation(a).possible : a.keys.every(k=>qty[k]===0));
      $('#apply').disabled = !!message || busy || !total;
      // When all fields are zero the dedicated cancellation control suffices.
      $('#apply').hidden = !error && !total;
      status(message || (!total ? 'Use the cancel button to return enabled items.' :
        a.local ? 'Only this local turn will change.' : 'Apply saves the order in the game client.'),
        !!message && message!=='No changes yet.');
    }
    function choose() {
      if (paused) return;
      current = null;
      $('#apply').disabled = true;
      $('#apply').hidden = false;
      $('#clear').disabled = busy || !cancellation(base).possible;
      $('#editor').hidden = true;
      $('#reset').hidden = !base.hasGoods;
      $('#reset').disabled = !target.value;
      $('#reset').title = 'Restore the starting quantities for the selected target.';
      $('#over').checked = $('#replace').checked = false;
      rows.replaceChildren();
      fields = {};
      if (!target.value) { status('Select another player’s ship.'); return; }
      const t = base.targets.find(o => o.id === Number(target.value));
      try {
        const assigned = conflicts(base,t);
        if (assigned) { status('Target already assigned to '+assigned+'. Cancel the other order first.',true); return; }
        current = draft(base,t);
      } catch (e) { status(e.message,true); return; }
      const d = current;
      const old = base.type===2 ? 'ship #'+base.tid : base.type===1 ? 'planet #'+base.tid : 'jettison';
      const previous = base.keys.filter(k=>base.before[k]).map(k=>fmt(base.before[k])+' '+base.names[k]).join(', ');
      $('#replaceText').textContent = 'Replace the current order ('+old+' · '+previous+'). Unused items will be returned to their source or refunded.';
      for (const k of base.rows) {
        const row = make('div',null,rows); row.className='row';
        const name=make('span',base.names[k],row);
        const label=base.names[k]+(k==='fighters' ? ' (BETA)' : '');
        if (k==='fighters') {
          name.className='fighterName';
          make('span','BETA',name).className='fighterBadge';
        }
        const rest = make('span','',row);
        const minus = make('div',null,row); minus.className='step';
        const input = make('input',null,row);
        input.inputMode='numeric'; input.value=d.qty[k]; input.maxLength=12;
        input.setAttribute('aria-label',label+' in this order');
        input.dataset.key=k;
        input.onfocus=()=> input.select();
        input.oninput=()=>{
          d.qty[k] = /^\d+$/.test(input.value) ? Number(input.value) : NaN;
          $('#over').checked=false;
          refresh();
        };
        const plus = make('div',null,row); plus.className='step plus';
        const set = n => {
          const limit=available(base,d.qty,k);
          if (!Number.isFinite(limit)) return;
          const ceiling=Math.min(k==='megacredits' ? d.cap.mcRoom : Infinity,limit);
          if (n>d.qty[k] && d.qty[k]>=ceiling) return;
          d.qty[k]=Math.max(0,n>d.qty[k] || !count(d.qty[k]) ? Math.min(ceiling,n) : n);
          input.value=d.qty[k]; $('#over').checked=false;
          refresh();
        };
        for (const step of [-1000,-100,-10,-1,1,10,100,1000]) {
          const btn = make('button',(step<0?'−':'+')+Math.abs(step),step<0?minus:plus);
          btn.dataset.step=step;
          btn.setAttribute('aria-label',label+' '+btn.textContent);
          btn.onclick=()=>set((d.qty[k]||0)+step);
        }
        const wrap = make('span',null,row);
        wrap.className='max-wrap';
        const max = make('button','Max',wrap);
        max.setAttribute('aria-label',label+' – Max');
        fields[k]={rest,input,row,max,wrap};
        max.onclick=()=>set(maxAmount(d,k));
        const reason=(k==='fighters' && fighterProtection(base)) || d.cap.blocked[k];
        if (reason) {
          row.classList.add('locked');
          row.title=reason;
          for (const control of row.querySelectorAll('input,button')) control.disabled=true;
          const explanation=make('span',reason,row);
          explanation.className='reason';
          explanation.prepend($('#lockIcon').content.cloneNode(true));
        }
      }
      $('#editor').hidden=false;
      refresh();
    }
    function placeDialog() {
      // The rendered edge already includes the client's UI scale. Never squeeze
      // the dialog to fit or change the saved preference during a fallback.
      const panel = position==='ship' && g.lcOpen!==false && innerWidth>innerHeight
        ? start.closest('#LeftContent') : null;
      const rect = panel?.getBoundingClientRect();
      const fits = rect && rect.width>0 && rect.height>0 && rect.right>0 &&
        rect.bottom>0 && rect.top<innerHeight && getComputedStyle(panel).visibility==='visible' &&
        rect.right+dialogWidth<=document.documentElement.clientWidth;
      dialog.classList.toggle('beside-ship',Boolean(fits));
      if (fits) {
        const edge = rect.right+'px';
        if (dialog.style.getPropertyValue('--ship-edge')!==edge) dialog.style.setProperty('--ship-edge',edge);
      } else dialog.style.removeProperty('--ship-edge');
    }
    function open() {
      try {
        const c = context(client());
        if (!c || busy || dialog.open) return;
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
        const plan=cancellation(base);
        const help=[];
        if (plan.possible) {
          const returns=base.keys.filter(k=>base.before[k]!==plan.qty[k])
            .map(k=>fmt(base.before[k])+' '+base.names[k]).join(', ');
          help.push('Items to return from the saved order for '+destination+' — '+returns+'.');
          if (base.bought && !plan.qty.fighters) help.push('Refund for '+fmt(base.bought)+' DCR fighters · '+
            fmt(base.bought*100)+' MC, '+fmt(base.bought*3)+' KT Tritanium, '+fmt(base.bought*2)+' KT Molybdenum.');
          else if (base.before.fighters && !plan.qty.fighters) help.push('No verified fighter purchase for this order. No refund.');
        }
        if (plan.reason===invalidReceiptWarning) help.push('Fighter changes paused. Check “Manage fighter receipts” in DCR Settings.');
        else if (plan.reason && plan.reason!==receiptWarning) help.push(plan.reason);
        if (plan.partial) help.push('Still scheduled for '+destination+' — '+plan.kept.join(' and ')+'.');
        note.textContent = help.join(' ');
        $('#clear').textContent = base.hasGoods ? plan.label : 'Clear draft';
        $('#clear').title = base.hasGoods ? note.textContent : 'Clear unsaved resource amounts only.';
        $('#context').textContent = label(c.p)+'  via  '+label(c.s);
        target.replaceChildren(new Option('Select a ship…',''));
        for (const t of c.targets.slice().sort((x,y)=>x.id-y.id)) {
          const owner = g.getPlayer?.(t.ownerid)?.username || 'Player '+t.ownerid;
          const hull = g.getHull(t.hullid);
          const suffix = base.pending && base.type === 2 && base.tid===t.id ? ' · current order' : '';
          const assigned=conflicts(base,t);
          const option=new Option(label(t)+' · '+owner+' · '+hull.name+suffix+
            (assigned ? ' · Assigned to '+assigned : ''),String(t.id));
          option.disabled=!!assigned;
          target.add(option);
        }
        target.value = c.targets.length===1 ? String(c.targets[0].id) :
          base.pending && base.type===2 && c.targets.some(t=>t.id===base.tid) ? String(base.tid) : '';
        choose();
        dialog.showModal();
        placeDialog();
        dialog.scrollTop=0;
        target.focus({preventScroll:true});
      } catch (e) { notice('DCR · '+e.message,true); }
    }
    function lockDraft(lock) {
      paused = target.disabled = $('#editor').inert = lock;
      $('#reset').disabled = lock || !target.value;
      if (lock) $('#apply').disabled = $('#clear').disabled = true;
    }
    function checkDraft(g,c) {
      if (busy) return;
      const {discard,pause} = draftStatus(base,current,g,c);
      if (discard) {
        close();
        notice('View changed. Draft discarded.');
      } else if (pause) {
        if (!paused) lockDraft(true);
        if ($('#status').textContent!==pause) status(pause,true);
      } else if (paused) {
        lockDraft(false);
        if (current) refresh();
        else choose();
      }
    }
    function close() {
      if (dialog.open) dialog.close();
      sheet.style.minHeight='';
      lockDraft(false);
      current = base = fields = null;
      schedule();
    }
    async function submit(cancel) {
      if (paused || busy || !dialog.open || !base) return;
      if (cancel ? !cancellation(base).possible : !current || $('#apply').disabled) return;
      const name = cancel ? (base.type===2 ? 'ship #'+base.tid : base.type===1 ? 'planet #'+base.tid : 'jettison') : label(current.t);
      const local = base.local;
      const action = cancel ? (cancellation(base).partial ? 'Canceled other resources for ' : 'Canceled the order for ') :
        'Updated the order for ';
      busy = true;
      $('#apply').disabled = $('#clear').disabled = true;
      const done = ok => {
        busy=false;
        notice(ok ? (local ? 'DCR · Local simulation · ' : 'DCR · ')+action+name+'.' :
          SAVE_WARNING,!ok);
        schedule();
      };
      const original=base;
      const send=finish=>{
        if (!dialog.open || original!==base) { busy=false; finish?.(); return; }
        const complete=ok=>{ finish?.(); done(ok); };
        if (cancel) cancelTransfer(base,complete);
        else commit(current,$('#replace').checked,$('#over').checked,complete);
        close();
        if (busy) notice('DCR · Saving.');
      };
      try {
        const touchesFighters=base.records && (cancel
          ? cancellation(base).qty.fighters!==base.before.fighters
          : changesFighters(base,current.qty,current.replace));
        if (!local && touchesFighters && supportsLocks()) {
          lockDraft(true);
          await lockedSave(base.records.key,send);
        } else send();
      } catch (e) {
        busy=false;
        if (!dialog.open || original!==base) return;
        lockDraft(false);
        $('#clear').disabled = !cancellation(base).possible;
        refresh();
        status(e.message,true);
      }
    }
    $('#clear').onclick=()=>{
      if (paused || !base || busy || !dialog.open) return;
      if (base.hasGoods) submit(true);
      else choose();
    };
    $('#apply').onclick=()=>submit(false);
    target.onchange=choose;
    $('#reset').onclick=choose;
    $('#replace').onchange=$('#over').onchange=refresh;
    $('#close').onclick=$('#cancel').onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close();};
    for (const type of ['keydown','keyup','keypress','mousedown','mouseup','pointerdown','pointerup','click','touchstart','touchend','wheel'])
      for (const scope of [root,prefs]) scope.addEventListener(type,e=>e.stopPropagation());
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
        const active = client();
        const c = active===g ? context(g) : null;
        if (active===g && !busy && (!c || !checkedTurns.has(c.live))) recoverOrders(g);
        if (dialog.open) checkDraft(active,c);
        if (!c || busy) { unmount(); return; }
        const title = c.local ? 'DirectCargoRelay · '+c.mode+' · Local simulation' : 'DirectCargoRelay';
        if (start.title !== title) {
          start.title = title;
          start.setAttribute('aria-label',title);
        }
        if (dialog.open) placeDialog();
        else placeButton();
      } catch(e) {
        if (dialog.open) checkDraft(client(),null);
        unmount();
        if (!warned) { warned=true; console.warn('DCR: Check the game client',e); }
      }
    }
    function schedule() {
      if (!scheduled) { scheduled=true; requestAnimationFrame(sync); }
    }
    const onTurnLoad=()=>{ pruneOrders(g); recoverOrders(g); schedule(); };
    onTurnLoad();
    g.registerPlugin({loadship:schedule,showmap:schedule,loadmap:schedule,processload:onTurnLoad,
      showsummary:schedule,loaddashboard:schedule,showdashboard:schedule,loadplanet:schedule,loadstarbase:schedule},'DarianDirectCargoRelay');
    window.addEventListener('resize',schedule);
    window.addEventListener('vgap:scalechange',schedule);
    setInterval(()=>{ if (!document.hidden && (g.shipScreenOpen || !start.hidden || dialog.open)) schedule(); },REFRESH_INTERVAL_MS);
    schedule();
  }
  let bootAttempts=0;
  function boot() {
    const g=client();
    if (!document.body || typeof g?.registerPlugin!=='function') {
      setTimeout(boot,bootAttempts++<60 ? 500 : 5000);
      return;
    }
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
