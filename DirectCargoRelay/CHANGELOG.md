# Darian’s Direct Cargo Relay changelog

## 1.2.1

- Allow visible cloaked ships as transfer targets, including when the only eligible ship is cloaked.
- Show a non-blocking warning below the resource rows when the selected hull can cloak.

## 1.2.0

- Choose **Centered** (default) or **Next to ship panel** under **Transfer dialog position** in DCR Settings. The choice is saved for all games in this browser.
- Align the dialog with the top of the map and the right edge of the scaled ship panel. Temporarily center it if the full dialog does not fit, then restore its position when space permits.
- Update the offline demo, guide and layout tests. Transfer rules, warnings and order handling are unchanged.

## 1.1.0

- Open DCR Settings directly in the Classic or Modern dashboard. Keep automatic saving, the version and fighter receipt management on the page.
- Anchor the transfer dialog 10 pixels from the top of the viewport and leave 10 pixels at the bottom when it reaches its maximum height. Keep the step and Max buttons in place as amounts change. Reserve space for capacity advice and show the relay fuel warning below the rows.
- Give minus and plus buttons equal widths in narrow windows. Scale their labels together and stack the groups when there is too little space for one line.
- Update the offline demo, guide and tests. Transfer rules, confirmations and saving are unchanged.

## 1.0.0

First stable release of Darian’s Direct Cargo Relay. This release combines both release candidates. The transfer and save logic is unchanged from RC2.

- Show cargo, fuel, MegaCredit and torpedo notices only when the corresponding resources are in the order. Lock reasons and save errors remain visible.
- Include the relay’s separate 10,000 MC limit in return estimates. Explain possible losses for all resources. The hard MC limit and risk confirmation rules are unchanged.
- Use **DCR Settings** below **Game Settings**. Classic keeps the text and chevron together. Modern shows the same up arrow and globe as the ship’s transfer button.
- Share Lime and Cyan across both entry points. **Planets.nu gray** follows the native menu colors and the ship’s Unload icon.
- Explain how to edit orders in the standard client and why to open a game in only one session at a time.
- Keep fighter transfers and automatic purchases optional, disabled by default and marked **BETA**. Keep purchase receipts in the browser for refunds.
- Update the offline demo and expand coverage of warnings, capacity limits, dashboard styling and save failures.

## 0.1.20

- Give each relay an exclusive target. An order from any other own ship now blocks that target. Continue editing the same relay’s manual orders for enabled resources.
- Add separate MegaCredit, torpedo and fighter settings, all off by default. Preserve disabled items and their destination.
- Enforce the 10,000 MC limit. Use matching starbase torpedo stock only. Warn about unknown launcher types and non-Federation Quantum Torpedoes.
- Protect an optional fighter reserve. Purchase only the shortfall on request. Share MC and mineral limits with cargo and never sell supplies automatically.
- Store receipts for DCR fighter purchases locally. Return stock and refund verified purchases on cancellation. Use **Cancel other resources** to preserve protected items and their original target.
- Extend the offline examples, automated checks and guide for live orders and simulations.
- Preserve drafts during brief client data outages. Pause Apply and cancellation until the original data is verified. Discard drafts on a change of view.
- Identify missing client functions separately from game restrictions for optional resources.
- Allow 60 seconds for save confirmation before pausing live orders for the turn.
- Explain the small-relay use case and when DCR asks for risk confirmation. Refer to the host transfer phase by name.
- Recover interrupted fighter purchases on a fresh live load. Protect pending saves from other tabs and preserve temporarily unmatched receipts for other relays.
- Allow cargo transfers and withdrawals when a base is already over its fighter limit. Add an overfull mining station to the offline demo.
- Add **Manage fighter receipts** to Settings with individual selection, review and explicit deletion. Skip changed or busy records.
- Reduce startup polling from twice per second to once every five seconds after 30 seconds.
- Mark fighter transfers and automatic purchases as **BETA** in Settings and explain the risks of unconfirmed saves.
- Require a fresh load after five minutes before provisionally accepting an earlier state. Keep alternative purchase details for late responses and retry recovery after autosaves.
- Protect all relay fighter orders at an affected base during unresolved saves. Check target changes before enabling Apply.
- Show affected relays and purchase counts before deleting a pending record. Demonstrate partial cancellation in the offline demo.
- Show the orange **BETA** badge beside Fighters in the transfer dialog and identify both fighter features as beta in the userscript description.
- Check receipts and fighter orders against the values captured at load time before retrying recovery after an autosave. Store this snapshot in memory only.
- Explain exact recovery requirements and how to inspect inconsistent purchase data. Add a partial cancellation example with an inconsistent receipt to the offline demo.
- Distinguish locked transfers with gray controls, a dark background, a side stripe and a padlock beside the reason. Dim the BETA badge for locked fighters and add a two-item transfer legend.

## 0.1.19

- Cancel only Neutronium, Duranium, Tritanium, Molybdenum, Supplies and Clans. Pending MegaCredits, torpedoes and fighters keep their original destination.
- Label mixed orders **Cancel cargo & fuel** and show the positions that will remain scheduled. Add a mixed order to the offline demo and test cancellation in live and simulated turns.
- Ask for risk confirmation only above the displayed target cargo or fuel limit. Keep return shortfalls visible even when the target load is unknown.
- Remind players to check capacity with the recipient, including in a Full Alliance.
- Pause further live DCR changes on the affected turn after an unconfirmed save. Reload the game and verify the order before retrying.
- Check client compatibility and pending transfer data. Expand transfer tests and support LF and CRLF checkouts.

## 0.1.18

- Show free cargo and tank space on the relay and how much would not fit if the entire order came back. A return can also put existing cargo at risk.
- Require confirmation when the target load is unknown and the relay may not have room for a full return. Keep the existing confirmation for orders above the target limits.
- Clarify that canceling sends cargo and fuel to the planet, even for orders created from the ship.
- Add a combined cargo and fuel scenario to the offline demo and automated transfer tests.

## 0.1.17

- Renamed “Light yellow-green” to “Lime” in **Icon color**. The color and saved preferences stay the same.

## 0.1.16

- Added `@homepageURL` for the [project guide](https://github.com/DarianSturmfels/planets.nu-userscripts/tree/main/DirectCargoRelay) and `@supportURL` for [feedback and bug reports](https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay/feedback).
- Updated the version shown in the offline demo and the **Icon color** dialog. Transfer behavior is unchanged.

## 0.1.15

- Added the installed script version at the bottom of the **Icon color** dialog. Include this version when reporting a problem.
- Published the [first Greasy Fork release](https://greasyfork.org/en/scripts/611277-planets-nu-darian-s-direct-cargo-relay).

## Earlier development builds

- Added local transfer simulations for past and predicted turns, including historical turns in finished games.
- Added a way to cancel a pending transfer order. **Reset** restores the starting amounts for the selected target.
- Moved **DirectCargoRelay** below **Game Settings** in the dashboard and shortened the color dialog title to **Icon color**.
