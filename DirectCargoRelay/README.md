# Darian’s Direct Cargo Relay for Planets.nu

[Install on Greasy Fork](https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay) · [Report a problem](https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay/feedback) · [Apache 2.0](LICENSE)

To try a transfer with sample data, download [the offline demo](demo.html) and open it in a browser. You can compare the current turn with a prediction without signing in to a game. Try **Fighters · reserve and purchase**, **Fighters · unresolved purchase**, **Fighters · inconsistent receipt**, **Fighters · overfull mining station**, **Torpedoes · unknown launchers**, **Quantum torpedoes · existing stock**, **MegaCredits · hard limit** and **Exclusive target · another relay**. Open **DCR Settings** in the sample dashboard to try both dialog positions or turn on optional resources. Choose **Next to ship panel**, open the transfer dialog and resize the window to see how it adapts. The demo has its own temporary storage. Reloading clears all sample orders and options.

To run the automated checks, use `node --test tests/transfers.test.cjs` in the DirectCargoRelay directory with Node.js 20 or later. The tests use sample data and never connect to a game.

For optional layout tests, install Playwright and its Chromium browser in a development environment (`npm install --no-save playwright`, then `npx playwright install chromium`). Run `node --test tests/layout.cjs`. Set `DCR_BROWSER=chrome` to use an installed Google Chrome instead of bundled Chromium. These tests run against the offline demo, including simulated dashboard navigation. Check the real Classic and Modern dashboards separately before release.

<!-- BEGIN GREASY FORK -->
## Send cargo through a small ship in one order

Darian’s Direct Cargo Relay lets you send resources from your planet to another player’s ship at the same location. One of your ships acts as the relay. You can enter the full amount at once, even when it exceeds the relay’s cargo capacity.

**Version 1.2.0** lets you open the transfer dialog next to the ship panel or keep it centered. Fighter transfers and automatic fighter purchases remain optional **BETA** features, disabled by default.

## Design philosophy and intended use

DCR is designed for moving large amounts of cargo from a planet through a small relay to another player’s much larger ship. **Exceeding the relay’s cargo capacity is an intended use of DCR.**

Imagine sending 1,200 KT of Duranium through a Neutronic Fuel Carrier with a 2 KT hold to an empty Large Deep Space Freighter. The standard interface would take 600 transfers of 2 KT each. With DCR, click **+1000** once and **+100** twice, then apply one order. The relay keeps its own cargo on board. If delivery fails, returning cargo can overload the relay and put that cargo at risk too.

The receiving ship’s current load is often hidden. To keep this common transfer quick, **DCR deliberately uses an advisory warning without an extra risk checkbox when the order fits within the target’s nominal cargo and fuel limits.** A small relay or a hidden target load alone never triggers that checkbox.

When the load is visible, DCR uses the remaining cargo space and fuel tank space. Only exceeding a displayed target cargo or fuel limit requires explicit acceptance of the risk of loss. The separate 10,000 MC limit cannot be overridden.

**You are always responsible for confirming available space with the owner of the target ship before transferring, even in a Full Alliance.** Check cargo, fuel and MegaCredits separately. For torpedoes, also agree on the type.

## Getting started

Install the script with a userscript manager such as Tampermonkey and reload [Planets.nu](https://planets.nu/). The script targets the current web interface. It does not run on the legacy play.planets.nu site.

1. Open the current turn, a past turn or a predicted turn. Select one of your ships at your own planet with an eligible foreign ship present.
2. In the ship’s bottom toolbar, click the **globe with the up arrow** next to the standard unload icon. The tooltip reads **DirectCargoRelay**.
3. Choose the target ship. Enter whole numbers, use the 1, 10, 100 and 1,000 step buttons, or click **Max** for a resource.
4. Check the target limits and **Free on relay**. If prompted, reduce the amounts or tick **I accept the risk of loss**. In a live turn, click **Apply** to save the order through the game client. In a simulation, click **Apply locally**.

For repeated clicks, keep the pointer on the same step button. In narrow windows the minus and plus buttons share the space equally. If all eight buttons no longer fit on one line, the plus buttons move below the minus buttons. The line above the rows is reserved for capacity advice. As amounts change, warnings and actions below the rows can move down or up. On shorter screens, scroll down to review all warnings before applying the order.

Neutronium, Duranium, Tritanium, Molybdenum, Supplies and Clans are available where the game supports them. Enable the other resources separately in Settings. If your game client lacks a required function for an optional resource, its row names the missing function. Other supported resources remain available.

The legend below the rows shows **Available transfer** in cyan and **Locked transfer** in gray. A locked row has gray controls and a padlock next to the reason. If only **Max** is grayed out, you can still edit the amount.

## Standard orders and multiple sessions

**Open each game in only one tab, in one browser, on one device at a time.** A second session can overwrite orders when you leave the game, even if you only opened the ship there. This can happen in the standard client with all userscripts disabled. If you see a validation error or a read-only indicator, reload the turn and verify the orders and balances before continuing.

DCR creates standard Planets.nu transfer orders in live turns. After loading the latest turn, you can review or edit the order in the regular transfer dialog without DCR. Returning a large order through a small hold may take several trips. The browser that made a fighter purchase holds the receipt for its refund. Manual changes to the fighter quantity or destination can invalidate that receipt.

## One relay per target

Each relay can have only one destination. DCR also requires an exclusive target for each relay. Another ship of yours sending even 1 MC to the same target blocks the target in DCR, whether you used DCR or the regular game dialog. Cancel that other order first or choose another target. Transfers from other players are outside DCR’s control.

You can edit an existing order on the same relay for the same recipient. Enabling a resource lets DCR manage **all** of that resource in the order, including amounts you entered manually. Disabled items keep their destination. If you add a conflicting transfer in the standard client later, DCR blocks further transfers to that target. You can still cancel the original DCR order if it can be safely reversed.

## Try a transfer in the Time Machine

The dialog shows **Local simulation** and the turn number in past and predicted turns, as well as in finished games. You can create, edit or cancel an order on the displayed turn without sending changes to the server.

- **Future** — Select a predicted turn, enter a transfer and click **Apply locally**. Advance to the next predicted turn to let the Planets.nu simulator process it. Check the recipient and the planet there. Predictions depend on visible data and the simulator’s rules.
- **History** — Experiment with the orders recorded at the end of that turn. Moving to another recorded turn shows its historical results. It does not recompute the past.

- **Finished game** — Try orders locally from a player’s perspective, including the last turn. Active replay playback and the level editor are excluded.

The client may keep local edits in its turn cache. Reload the game to start over. Back in the current editable turn, **Apply** and the transfer cancellation button save real changes again.

## Settings

In both **Modern** and **Classic**, select **DCR Settings** directly below **Game Settings** in the left dashboard menu. If the sidebar is hidden, look for the shortcut at the start of the overview.

The Modern dashboard shows the transfer button’s up arrow and globe beside **DCR Settings**. Classic shows only **DCR Settings »**. Under **Icon color**, Lime (default) and Cyan update the transfer button and dashboard entry together. **Planets.nu gray** uses the dashboard’s own text and icon colors in the menu and the Unload button’s color on the ship. Your choice applies to all games in this browser. The settings open directly in the dashboard and save automatically. The installed version appears at the bottom of the page. Select another dashboard item to leave. If the sidebar is hidden, select the overview shortcut again to collapse the settings.

**Transfer dialog position** appears directly below **Icon color**. Choose where the dialog opens:

- **Centered** (default) centers the dialog horizontally, 10 pixels below the top of the browser’s content area.
- **Next to ship panel** places the dialog flush against the right edge of the ship panel and the top of the map in the desktop landscape view. DCR accounts for the game’s interface scale. If the panel is unavailable or less than 860 pixels remain to its right, the dialog temporarily returns to the centered position. It moves back automatically when there is enough room.

Both positions leave at least 10 pixels at the bottom. Resizing the window keeps the current draft and your saved preference.

**Additional transfer options** are off by default. Unavailable rows show the reason. Disabled options hide the corresponding rows. Enabling these options increases the complexity of orders and cancellations. Always check free cargo and fuel space, the available MegaCredit balance, matching torpedo types and other planned transfers with the recipient.

### Enable MegaCredits transfers

Only existing planetary MegaCredits (MC) are available. DCR never sells supplies. MC take no cargo space. The maximum is 10,000 MC minus the visible balance on the target. For a hidden balance, DCR allows up to 10,000 MC and shows a notice when the order includes MC. You cannot override this limit. Other transfers and purchases by the recipient may affect the actual space.

### Enable torpedo transfers

Use the normal starbase interface to stock the required torpedoes first. DCR never builds torpedoes or upgrades technology. The relay’s installed launchers determine the type. DCR uses only matching stock and leaves torpedoes on board the relay untouched. The game must allow direct ammunition transfers.

A target without launcher capacity, a known unarmed target or a known type mismatch blocks the torpedo row. When you enter a torpedo quantity and the target type is unknown, DCR reminds you to verify it with the recipient. The warning requires no extra confirmation. Incompatible ammunition may return and overload the relay. The prediction simulator may handle failures differently from the host.

**Quantum Torpedoes** already stored at the base can be transferred by any race with a matching relay. Only the Federation can manufacture them at a suitably equipped starbase with the required advantage. Other races can use the MKT friendly code aboard a ship with Quantum Torpedo launchers and unload the torpedoes at a starbase. DCR warns non-Federation players when they schedule Quantum Torpedoes and cannot verify the origin of the stock.

### Enable fighter transfers · BETA

**Fighter transfers and automatic purchases are beta features. Use them at your own risk.** Both are off by default. The orange **BETA** badge appears in Settings and beside **Fighters** in the transfer dialog. Live-game testing has been limited, especially for interrupted saves, delayed responses, manual edits and concurrent tabs. An unconfirmed purchase may prevent DCR from refunding the construction costs. After editing or canceling an order, verify the relay’s order, the planet’s resources and the base’s fighter inventory.

The planet needs an owned starbase. Both ships need fighter bays and the game must allow direct ammunition transfers. Fighters already on the relay stay there.

- **Automatically purchase missing fighters** is off by default. DCR uses unprotected stock first. If enabled, it buys only the shortfall for this order, even from an empty base if the planet can afford at least one fighter. Each costs 100 MC, 3 KT Tritanium and 2 KT Molybdenum. DCR never automatically sells supplies to fund purchases. Sell them yourself first if necessary.
- **Minimum fighters to retain on starbase** protects existing stock. **None (0)** is the default. **Maximum** protects the full capacity for this base type. **Custom amount** is capped at this base’s capacity without changing the saved preference. Neither option builds up the reserve. Changes apply only to new withdrawals. Saved orders and their cancellation are unaffected.
- Both controls remain visible but inactive when fighter transfers are off. Their values are retained.

Review the purchase cost before applying. MC, Tritanium and Molybdenum are shared with cargo transfers. Changing one amount updates the other limits. For example, with 60 fighters on the base and 40 protected, an order for 100 withdraws 20 and buys 80 for 8,000 MC, 240 KT Tritanium and 160 KT Molybdenum.

## Capacity and possible losses

**Max** uses available stock and estimated free space. Fuel has a separate tank. Fighters and torpedoes share the cargo hold with normal cargo.

**Max is an estimate.** When the target’s load is hidden, DCR assumes an empty ship. Even when the load is visible, the owner may load more cargo or fuel during the turn. DCR cannot reserve space on another player’s ship.

The same return rules apply to standard and DCR orders. Anything the target cannot accept returns to the sending ship. **Any excess that does not fit on the relay is lost.** Cargo already aboard can also be at risk. Do not rely on a particular order of priority.

**Free on relay** shows how much the ship can currently take back. Minerals, supplies, clans, fighters and torpedoes share the hold. Fuel uses the tank. MegaCredits have their own 10,000 MC limit per ship. For example, if both ships already carry 10,000 MC, neither can hold any additional MC from the order.

Capacity and compatibility notices follow the quantities in the order. Set the corresponding amount back to zero to clear its notice. Reasons for locked rows, purchase receipt problems and save errors stay visible while they apply.

The return warning shows how much would **not fit if the entire order came back**. This is a capacity estimate, not a prediction of how much will be lost. For example, a 1,200 KT order and a relay with 2 KT free leave a shortfall of 1,198 KT on a full return.

- **Within the displayed target limits**, return warnings are advisory. You can apply the order without a risk checkbox even if the target’s load or the relay’s return space is unknown.
- **Above the displayed cargo or fuel limit**, reduce the amount or tick **I accept the risk of loss** to proceed.

Editing amounts, resetting the draft or changing targets clears the risk confirmation. The same checks apply in local simulations.

Planets.nu describes repeated transfers to one foreign ship with reloading from a planet in [Transfer Cargo Pane, note 8](https://help.planets.nu/transfer). See also [Annotated Host Order – Transfers (ship to foreign ship)](https://help.planets.nu/host-order-commentary). DCR lets you enter the total in one step.

## Changing or canceling an order

Each relay ship can have one destination at a time. Review the existing order and check whether the dialog says **Local simulation** before changing it.

- **Cancel transfer** returns enabled cargo, fuel and MC to the planet, and ammunition to the starbase. This includes items originally loaded from the relay in the regular dialog. The relay is not refueled. Only the displayed copy changes in a simulation.
- **Cancel other resources** returns only the items that can safely be reversed. The summary shows which items stay scheduled for the original destination. This includes disabled resources, ammunition without a usable stock record and fighters that cannot safely be returned or refunded. If nothing can be returned, cancellation is unavailable. The saved order determines the quantities and destination even if you selected another target in the draft.
- **Clear draft** clears unsaved entries. Use the regular transfer dialog to cancel items DCR cannot manage.
- **Reset** restores the starting amounts for the selected target. **Close** or **Esc** discards your edits and leaves any saved order intact.

- **Apply** saves the amounts shown. Changing targets requires confirmation. You cannot redirect an order with protected items. Decreasing a fighter order refunds DCR purchases first, then returns stock.

**Canceling fighters** returns stock and manually scheduled fighters to the base and refunds only verified DCR purchases to the planet. If the returned stock does not fit, all fighters stay in the order. You can still cancel the other resources. Free the required space in the regular client and retry. If a base is already above its fighter limit, DCR still allows unrelated cargo transfers and withdrawals that reduce the excess. It blocks any increase above the limit. DCR will never dismantle unrelated purchases to make room.

**No purchase data available?** Without a matching receipt, all scheduled fighters must fit on the base and no purchase costs are refunded. This can happen on a different device, after clearing browser storage or after manually changing the order. Always review the cancellation summary first.

If you temporarily change an order in the standard dialog, DCR keeps its receipt when you use a different relay at the same base. Restoring the original target and fighter quantity lets DCR verify the receipt again if the base construction count still supports it. Check the refund shown before editing or canceling the altered order itself.

For example, if a purchase is unresolved, **Cancel other resources** can return 100 KT of Duranium and 20 KT of fuel while leaving all 70 fighters scheduled for the same ship. No fighters are dismantled and no purchase costs are refunded by that partial cancellation.

Only pending orders can be canceled. Transfers already processed by the host cannot be reversed.

If game data briefly disappears while the dialog is open, DCR keeps the draft in memory and pauses editing, applying and canceling. Close and Esc remain available. DCR resumes only after checking the original view, order, stock and selected target. If the underlying data has changed, close and reopen the dialog to review it. Switching games, players, turns or relay ships discards the draft.

A successful save confirms that the client saved the order. Delivery depends on host processing. If a save fails after dispatch or remains unconfirmed for 60 seconds, DCR pauses live transfers and cancellations for that turn. Reload the game and check the order before trying again. The server may already have received it. Closing the dialog or switching views does not resolve an uncertain save.

## Fighter receipts and multiple tabs

After an interrupted or unconfirmed save, reload the live turn. **Avoid changing fighter inventories or fighter orders until recovery is complete.** If the client is still saving, DCR keeps a temporary copy of the relevant values in memory and retries after the save. DCR skips recovery if the receipt or those values differ from what it saw at load time. Reload the live turn again to retry.

- **New state verified.** DCR restores the corresponding purchase information on a fresh load.
- **Earlier state still visible.** A delayed save may still arrive. Wait at least five minutes from the attempted save and reload the live turn again. Leaving the dialog open does not start a new check. For older receipts without a timestamp, the wait starts when DCR first sees the earlier state.
- **Earlier state verified after the wait.** DCR provisionally restores the previous receipts and retains the alternative purchase details. Five minutes is a precaution. Server processing may take longer. A later fresh load can recover a uniquely matching delayed purchase. A newer confirmed fighter change on the same relay takes precedence over the archived alternative.
- **Still unresolved.** While a purchase remains unresolved, DCR protects fighter orders on **every relay at that base**. Other bases remain independent. Check the original order in the standard transfer dialog. Use **Cancel other resources** if needed. Avoid deleting the pending record while a refund may still be due.

**Limits of automatic recovery.** For a delayed purchase to match an alternative receipt, the destination type and ID, scheduled fighter quantity, starbase fighter inventory and number of fighters built this turn must match exactly. Loading, unloading, building or dismantling even one fighter before recovery can prevent a match. Without a verified receipt, DCR cannot refund the original MegaCredits, Tritanium and Molybdenum. Fighters can only be returned as stock if the base has room and the order is editable.

**Inconsistent purchase data.** DCR disables fighter transfers for all relays at the affected base to prevent incorrect refunds. Restore the original order and base state if possible, or inspect **Manage fighter receipts** in DCR Settings. Deleting receipts may permanently prevent refunds.

If another tab is saving, wait for it to finish and reload the turn. Use a single tab for editing whenever possible.

DCR uses the browser’s Web Locks API to coordinate live fighter purchases, refunds, recovery and receipt deletion for the same game, player, turn and base. These locks cover DCR tabs in the same browser profile on the same site. Other devices, browser profiles and manual edits in the game client remain independent. Without Web Locks, live purchases, receipt changes and manual cleanup are unavailable. Use **Cancel other resources** to leave fighters with a purchase receipt in place and return the other eligible items. Ordinary cargo transfers and local simulations remain available.

### Remove old receipts

DCR automatically removes earlier turns’ receipts when you load a later live turn for the same game and player. Records from games you never reopen can remain in this browser.

1. Open **DCR Settings → Manage fighter receipts** in the dashboard settings.
2. Check the game, player, turn, planet and base. Select the relay receipts you want to remove. A pending save shows the affected relays and purchase counts before and after the attempted change. A pending or unreadable record is one item covering the entire base in that turn. Removing it also removes the other relays’ receipts at that base. A relay’s alternative and archived purchase details are included with its receipt.
3. Click **Review selection**. Check the list again, then choose **Go back** or **Delete permanently**. DCR skips busy or changed records.

**Deletion is permanent.** It leaves game orders, resources and settings unchanged. Deleting a receipt can prevent a refund. Keep any records you may still need for cancellation.

## Privacy and credits

DCR stores your icon color and transfer preferences in this browser across games. Enabling automatic fighter purchases requires local storage to reverse live purchases. Records identify the game, player, turn, planet, base, relay and target and track the order quantity, DCR purchase count and base construction count. Interrupted saves may also store a timestamp, the two possible states and alternative or archived purchase details until cleanup. Simulated purchases stay in memory. DCR makes no independent network requests, loads no external scripts and includes no tracking.

Developed by Darian_Sturmfels with AI-assisted programming using ChatGPT.

Inspired by [SINGULARITY’S Cross beam](https://greasyfork.org/en/scripts/25463-singularity-s-cross-beam) by Singularity. This implementation adds a transfer preview, capacity estimates and an adjustable ship icon for the current interface.

Released under the [Apache License, Version 2.0](https://www.apache.org/licenses/LICENSE-2.0).
<!-- END GREASY FORK -->
