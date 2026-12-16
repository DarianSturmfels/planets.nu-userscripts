# Darian’s Direct Cargo Relay for Planets.nu

[Install on Greasy Fork](https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay) · [Report a problem](https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay/feedback) · [Apache 2.0](LICENSE)

To try a transfer with sample data, download [the offline demo](demo.html) and open it in a browser. You can compare the current turn with a prediction without signing in to a game.

## Send cargo through a small ship in one order

Darian’s Direct Cargo Relay lets you send resources from your planet to another player’s ship at the same location. One of your ships acts as the relay. You can enter the full amount at once, even when it exceeds the relay’s cargo capacity.

For example, to send 1,200 KT of Duranium through a Neutronic Fuel Carrier with a 2 KT hold, click **+1000** once and **+100** twice. The script creates one transfer order. The relay’s own cargo stays on board.

## Getting started

Install the script with a userscript manager such as Tampermonkey and reload [Planets.nu](https://planets.nu/). The script targets the current web interface. It does not run on the legacy play.planets.nu site.

1. Open the current turn, a past turn or a predicted turn. Select one of your ships at your own planet with an eligible foreign ship present.
2. In the ship’s bottom toolbar, click the **globe with the up arrow** next to the standard unload icon. The tooltip reads **DirectCargoRelay**.
3. Choose the target ship. Enter whole numbers, use the 1, 10, 100 and 1,000 step buttons, or click **Max** for a resource.
4. Review the amounts and any warnings. In a live turn, click **Apply** to save the order through the game client. In a simulation, click **Apply locally**.

The dialog supports Neutronium, Duranium, Tritanium, Molybdenum, Supplies and Clans where available.

## Try a transfer in the Time Machine

The dialog shows **Local simulation** and the turn number in past and predicted turns, as well as in finished games. You can create, edit or cancel an order on the displayed turn without sending changes to the server.

- **Future** — Select a predicted turn, enter a transfer and click **Apply locally**. Advance to the next predicted turn to let the Planets.nu simulator process it. Check the recipient and the planet there. Predictions depend on visible data and the simulator’s rules.
- **History** — Experiment with the orders recorded at the end of that turn. Moving to another recorded turn shows its historical results. It does not recompute the past.
- **Finished game** — Try orders locally from a player’s perspective, including the last turn. Active replay playback and the level editor are excluded.

The client may keep local edits in its turn cache. Reload the game to start over. Back in the current editable turn, **Apply** and **Cancel transfer** save real changes again.

## Change the icon color

In both **Modern** and **Classic**, select **DirectCargoRelay** directly below **Game Settings** in the left dashboard menu. If the sidebar is hidden, look for the shortcut at the start of the overview.

In **Icon color**, choose light yellow-green (default), cyan or Planets.nu gray. Your choice applies to all games in this browser. The installed script version appears at the bottom left of the dialog, next to **Done**.

## Capacity and possible losses

**Max** uses the available stock and the estimated free space on the target. Fuel has a separate tank. Other resources share the cargo hold. The calculation accounts for your other pending transfers to that ship at the same location.

**If the target’s load is unknown, the displayed limits are upper bounds.** Check free space with the recipient. Even an order below the displayed limit may exceed the actual space available. The dialog asks for confirmation if you exceed the displayed capacity. Excess cargo or fuel may be lost.

## Changing or canceling an order

Each relay ship can have one destination at a time. Review the existing order and check whether the dialog says **Local simulation** before changing it.

- **Clear draft** sets all unsaved amounts to zero when there is no saved order. It sends nothing to the game.
- **Cancel transfer** immediately cancels this relay’s entire pending order with one click. In a simulation, it only changes the local copy. No second click on **Apply** is needed. The saved destination is shown above the resource list, even if you have selected a different target. Unsaved edits are discarded.
- Cargo and fuel in the canceled order return to your planet. Ammunition and MegaCredits from the standard transfer dialog return to the relay. If they do not fit, the order stays intact.
- **Reset** restores the starting amounts for the selected target. **Close** or **Esc** discards your edits and leaves any saved order intact.
- **Apply** saves the amounts shown. Reducing an amount returns the difference to your planet. Changing targets requires confirmation. Remove ammunition and MegaCredits in the standard transfer dialog before switching targets.

Only pending orders can be canceled. Transfers already processed by the host cannot be reversed.

A successful save confirms that the client saved the order. Delivery depends on host processing. If the save is unconfirmed, reload the turn and check the existing order before trying again.

## Privacy and credits

The script stores only your icon color locally in this browser, across games. It makes no independent network requests, loads no external scripts and includes no tracking.

Developed by Darian_Sturmfels with AI-assisted programming using ChatGPT.

Inspired by [SINGULARITY’S Cross beam](https://greasyfork.org/en/scripts/25463-singularity-s-cross-beam) by Singularity. This implementation adds a transfer preview, capacity estimates and an adjustable ship icon for the current interface.

Released under the [Apache License, Version 2.0](https://www.apache.org/licenses/LICENSE-2.0).
