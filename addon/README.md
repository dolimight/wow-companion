# WOW Companion addon

Copy this folder's `WoWCompanion.toc`, `WoWCompanion.lua`, `MountPreview.lua`, `OutfitPreview.lua`, `AutoPet.lua`, and `Settings.lua` into `_retail_/Interface/AddOns/WoWCompanion`

Enable the addon, log into each character you want to track, and use `/wowcompanion` to copy a JSON export for the desktop app
The popup can be copied without a reload
For file import, use `/reload` or normal logout first, then select `WTF/Account/<account>/SavedVariables/WoWCompanion.lua`
The desktop's file watcher and 60-second check read only the last saved file; neither forces WoW to flush current memory

The account-wide table retains characters by player GUID, including observations from previously visited alts
An installation profile ID identifies this export source without claiming Battle.net ownership or a shared appearance collection
This version reports equipped items, available gems, raw enchant IDs, specialization, level, and observation times
It also saves the in-game Mythic+ score for the current season, so the app updates after `/reload` or logout instead of waiting for Raider.IO to crawl the character
Season bests per dungeon (the best timed and best overtime key, with the dungeon timer) feed the app's Key range view
Appearance collection, exact transmog/customization coverage, raid and PvP ratings, and legal item-level ceilings remain unknown

The interface marker targets Retail 12.1.7 and the implementation uses guarded contemporary equipment APIs
Real client installation and gear-change verification are still required; this repository's automated tests validate desktop import behavior rather than execution inside WoW
If the client reports the addon as out of date, verify its APIs against the current client before updating the interface marker

## Settings

Version 0.5.0 replaces the plain settings list with a designed page in the game's options window: Options, AddOns, WOW Companion, `/wowcompanion settings`, or the addon compartment button by the minimap
- Header: the addon's icon, version, saved character count, and how long ago the last snapshot was taken
- Companion: the favorite pet auto-summon switch, whether any favorites are marked, and a button to the Pet Journal
- 3D previews: a switch for all previews, one tile per kind (mounts, battle pets, appearance sets, gear, housing decor), size (180 to 360, default 260) and turn speed (still to 1.5, default 0.6) sliders, and your character turning at the chosen size and speed
- Desktop app: copy the export, reload so the game writes saved data for the app, and open the outfit preview
- Troubleshooting: what the last snapshot could not read, and a button that prints the details to chat
- The options window's Defaults button restores every setting

The page and the `/wowcompanion` commands read and write the same saved settings, so a change in either shows in both
Plain `/wowcompanion` still opens the export
Clients without canvas settings pages get the plain list, and clients without any settings page keep every command and explain why the page is missing
`addon/tests/settings-canvas.lua` checks the designed page against mocked frames and `addon/tests/settings.lua` checks the plain list; how the page looks still needs an in-game Retail check

## Automatic favorite companion

Version 0.4.3 automatically summons a favorite Pet Journal companion when none is out, enabled by default
Mark your preferred pet as a favorite in the Pet Journal; if several pets are favorites, WoW chooses one at random
An existing companion is left alone, and no pet is summoned if you have no favorites
This does not control hunter or warlock combat pets

Checks run after login, world entry, and relevant game events, with a ten-second fallback check
Summoning waits through combat, death, mounting, flight, taxis, vehicles, stealth, casting, channeling, pet battles, and loading screens
Attempts are rate limited and respect the pet-summoning cooldown
Use `/wowcompanion pet off` to disable it or `/wowcompanion pet on` to enable it again; `/wowcompanion pet` reports the current setting
The setting is saved account-wide with the other addon preferences
After updating the addon from the desktop app, use `/reload` in WoW to load the new module

`lua addon/tests/auto-pet.lua` checks the behavior with mocked game APIs; actual summoning still needs an in-game Retail check
Favorite availability uses Blizzard’s [Pet Journal API](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/PetJournalInfoDocumentation.lua)

## 3D previews

Hovering an item shows a slowly turning 3D model just below it, in vendors, bags, loot, chat links, and anywhere else the game shows an item tooltip
- Mounts: the mount the item teaches, and whether you have collected it
- Battle pets: the pet the item teaches, and how many of it you own
- Ensembles and arsenals: your character wearing the whole set, and how many of its appearances you have collected
- Gear: your character wearing only that piece, and whether you have collected its appearance
- Housing decor: the furnishing model on its own, with the catalog's reported owned count when available

The game draws the models from its own files, so nothing is downloaded and no game files are read
Use `/wowcompanion mount off` or `/wowcompanion mount on` to turn every preview off or on, and `/wowcompanion preview items off` (or mounts, pets, sets, housing) to turn off one kind; choices are saved with your other addon data
Use `/wowcompanion preview housing on` to re-enable housing previews
Housing requires the Retail housing catalog API and a supported model asset; entries without either are skipped rather than displaying another item's model
Housing previews show the catalog's base model, not a placed or dyed house instance, and never place, buy, or consume decor
`/wowcompanion mount debug` prints what the last hover found
The desktop app installs and updates the addon from Settings, Connections
`addon/tests/mount-preview.lua` checks the logic against mocked game calls

Housing API and renderer references: [generated catalog API](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_APIDocumentationGenerated/HousingCatalogUIDocumentation.lua), [Blizzard catalog renderer](https://github.com/Gethe/wow-ui-source/blob/live/Interface/AddOns/Blizzard_HousingTemplates/Blizzard_HousingCatalogEntry.lua)
Version 0.4.1 adds housing previews; actual in-game framing and tooltip integration still require a Retail client check
Version 0.4.2 prevents background tooltip processing from opening previews without a visible tooltip and hover intent, while retaining clicked chat-link previews
Tooltip visibility is checked on the next tick because Blizzard processes item tooltip callbacks before showing the tooltip; stale queued item callbacks are discarded
Version 0.5.1 clears previews during loading screens and closes hover previews when the mouse leaves the item or the tooltip changes. Clicked chat links keep their preview until the tooltip closes
