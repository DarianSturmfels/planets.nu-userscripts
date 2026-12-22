# Darian’s Direct Cargo Relay for Planets.nu

[Install on Greasy Fork](https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay) · [Report a problem](https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay/feedback) · [Apache 2.0](LICENSE)

To try a transfer with sample data, download [the offline demo](demo.html) and open it in a browser. You can compare the current turn with a prediction without signing in to a game. Select **Return risk · cargo and fuel** to test a relay with a nearly full tank and a clan on board. Choose **Mixed order · keep MC and torpedoes** to try canceling just cargo and fuel and check the remaining quantities for ship #88.

To run the automated checks, use `node --test tests/transfers.test.cjs` in the DirectCargoRelay directory with Node.js 20 or later. The tests use sample data and never connect to a game.

<!-- BEGIN GREASY FORK -->
## Send cargo through a small ship in one order

Darian’s Direct Cargo Relay lets you send resources from your planet to another player’s ship at the same location. One of your ships acts as the relay. You can enter the full amount at once, even when it exceeds the relay’s cargo capacity.

For example, to send 1,200 KT of Duranium through a Neutronic Fuel Carrier with a 2 KT hold, click **+1000** once and **+100** twice. This creates one transfer order and leaves the relay’s own cargo on board for now. If delivery fails, returned cargo can overload the relay and cause the loss of goods already on board.

**You are always responsible for confirming available cargo and fuel space with the owner of the target ship before transferring, even in a Full Alliance.** Excess cargo that cannot be returned safely will be lost.

## Getting started

Install the script with a userscript manager such as Tampermonkey and reload [Planets.nu](https://planets.nu/). The script targets the current web interface. It does not run on the legacy play.planets.nu site.

1. Open the current turn, a past turn or a predicted turn. Select one of your ships at your own planet with an eligible foreign ship present.
2. In the ship’s bottom toolbar, click the **globe with the up arrow** next to the standard unload icon. The tooltip reads **DirectCargoRelay**.
3. Choose the target ship. Enter whole numbers, use the 1, 10, 100 and 1,000 step buttons, or click **Max** for a resource.
4. Check the target limits and **Free on relay**. If prompted, reduce the amounts or tick **I accept the risk of loss**. In a live turn, click **Apply** to save the order through the game client. In a simulation, click **Apply locally**.

DCR edits six resources where available — Neutronium, Duranium, Tritanium, Molybdenum, Supplies and Clans. Manage MegaCredits, torpedoes and fighters in the standard Planets.nu transfer dialog.

## Try a transfer in the Time Machine

The dialog shows **Local simulation** and the turn number in past and predicted turns, as well as in finished games. You can create, edit or cancel an order on the displayed turn without sending changes to the server.

- **Future** — Select a predicted turn, enter a transfer and click **Apply locally**. Advance to the next predicted turn to let the Planets.nu simulator process it. Check the recipient and the planet there. Predictions depend on visible data and the simulator’s rules.
- **History** — Experiment with the orders recorded at the end of that turn. Moving to another recorded turn shows its historical results. It does not recompute the past.
- **Finished game** — Try orders locally from a player’s perspective, including the last turn. Active replay playback and the level editor are excluded.

The client may keep local edits in its turn cache. Reload the game to start over. Back in the current editable turn, **Apply** and the transfer cancellation button save real changes again.

## Change the icon color

In both **Modern** and **Classic**, select **DirectCargoRelay** directly below **Game Settings** in the left dashboard menu. If the sidebar is hidden, look for the shortcut at the start of the overview.

In **Icon color**, choose Lime (default), cyan or Planets.nu gray. Your choice applies to all games in this browser. The installed script version appears at the bottom left of the dialog, next to **Done**.

## Capacity and possible losses

**Max** uses the available stock and the estimated free space on the target. Fuel has a separate tank. Other resources share the cargo hold. The calculation accounts for your other pending transfers to that ship at the same location.

**Max is an estimate.** When the target’s load is hidden, DCR assumes an empty ship and deducts your other pending transfers. Even when the load is visible, the owner may load more cargo or fuel during the turn. DCR cannot reserve space on another player’s ship.

**Free on relay** shows how much the relay could take back right now. Torpedoes and fighters use cargo space. Scheduled ammunition counts toward the target’s load and the possible return. MegaCredits take no cargo space. Fuel only fits in the tank. If a foreign transfer fails, returned cargo may overload the relay. The host can then reduce both the returned cargo and the cargo already on board. Excess fuel may also be lost.

The warning shows how much would **not fit if the entire order came back**. This is a capacity estimate, not a prediction of how much will be lost. For example, a 1,200 KT order and a relay with 2 KT free leave a shortfall of 1,198 KT on a full return.

- **Within the displayed target limits**, return warnings are advisory. You can apply the order without a risk checkbox even if the target’s load or the relay’s return space is unknown.
- **Above the displayed cargo or fuel limit**, reduce the amount or tick **I accept the risk of loss** to proceed.

Editing amounts, resetting the draft or changing targets clears the risk confirmation. The same checks apply in local simulations.

Planets.nu describes repeated transfers to one foreign ship with reloading from a planet in [Transfer Cargo Pane, note 8](https://help.planets.nu/transfer). See also [Annotated Host Order, step 14](https://help.planets.nu/host-order-commentary). DCR lets you enter the total in one step.

## Changing or canceling an order

Each relay ship can have one destination at a time. Review the existing order and check whether the dialog says **Local simulation** before changing it.

- **Cancel transfer** returns the six resources listed above to the planet in one click. This includes cargo and fuel originally scheduled from the ship in the standard dialog. The relay is not refueled. Unsaved edits are discarded. In a simulation, only the local copy changes.
- **Cancel cargo & fuel** appears for a mixed order. It returns the same resources to the planet and leaves **MegaCredits, torpedoes and fighters scheduled for the original destination**. The saved destination above the resource list still applies if you select another ship in the draft.
- **Clear draft** clears unsaved entries without saving. This is the only clearing action when the saved order contains just MegaCredits or ammunition. To cancel those items, use the standard transfer dialog.
- **Reset** restores the starting amounts for the selected target. **Close** or **Esc** discards your edits and leaves any saved order intact.
- **Apply** saves the amounts shown. Reducing an amount or replacing an order returns unused cargo and fuel to the planet. Changing targets requires confirmation. Remove ammunition and MegaCredits in the standard transfer dialog before switching targets.

For example, an order for ship #88 contains 500 KT of Duranium, 20 KT of fuel, 300 MC and 10 torpedoes. Click **Cancel cargo & fuel** to return the Duranium and fuel to the planet. Ship #88 is still scheduled to receive 300 MC and 10 torpedoes. Confirm compatibility with the recipient before sending ammunition. DCR does not check torpedo types.

Only pending orders can be canceled. Transfers already processed by the host cannot be reversed.

A successful save confirms that the client saved the order. Delivery depends on host processing. If a save fails after dispatch or remains unconfirmed for 30 seconds, DCR pauses live transfers and cancellations for that turn. Reload the game and check the order before trying again. The server may already have received it. Closing the dialog or switching views does not resolve an uncertain save.

## Privacy and credits

The script stores only your icon color locally in this browser, across games. It makes no independent network requests, loads no external scripts and includes no tracking.

Developed by Darian_Sturmfels with AI-assisted programming using ChatGPT.

Inspired by [SINGULARITY’S Cross beam](https://greasyfork.org/en/scripts/25463-singularity-s-cross-beam) by Singularity. This implementation adds a transfer preview, capacity estimates and an adjustable ship icon for the current interface.

Released under the [Apache License, Version 2.0](https://www.apache.org/licenses/LICENSE-2.0).
<!-- END GREASY FORK -->
