# WOW Companion

![WOW Companion — Your roster, your next upgrade](docs/marketing/wow-companion-banner.png)

A Windows desktop companion for Retail World of Warcraft and WoW: Forever, built for the time between runs

Keep your characters in one roster, compare equipped gear with your next upgrade, and save plans for items, enchants, gems, and outfits. WOW Companion stores your plans and imported snapshots locally, so you can review them when you're offline

**[Download for Windows x64](https://github.com/dolimight/wow-companion/releases)** · [First-run setup](#first-run-setup) · [Run from source](#run-from-source)

## Install on Windows

You need a Windows x64 PC; an installed Retail or WoW: Forever client supplies local item data and the companion addon

1. Open [GitHub Releases](https://github.com/dolimight/wow-companion/releases) and choose the newest published release
2. Under **Assets**, download `WOW-Companion-<version>-win-x64.exe`, then run the installer and choose your installation folder
3. Launch **WOW Companion** and follow the setup screen to find your game and add your characters

Published builds currently use the **Nightly** prerelease track. Use the installer `.exe`; `.blockmap`, `.yml`, and checksum files support updates and verification rather than installation
Nightly releases can lag the current source and screenshots shown below

The current Windows packages are unsigned, so Windows may show an unknown-publisher or reputation prompt. Download builds from this repository's releases

Node.js, npm, and a source checkout are only needed if you want to build the app yourself

## First-run setup

### Connect your game and addon

WOW Companion looks for your World of Warcraft installation automatically and finds each edition in it. If it can't find it, use **Choose folder** in setup and select the folder that contains `_retail_` or `_forever_`

Choose **Install addon**, which installs it into every edition's AddOns folder, then log in to each character you want to track. Type `/reload` or log out normally so WoW writes the addon's saved data, then return to the desktop app and use **Sync**

The app reads the last saved export; it can't force WoW to write data while you're still playing. Manual addon installation and slash commands are documented in the [addon guide](addon/README.md)

### Add characters and optional data connections

You can add a character by name or explore with fictional demo characters. Connecting Blizzard data in setup adds official character pictures and item details, and enables the Battle.net character-import flow; the app guides you through creating your own Blizzard application credentials

Optional connections live under **Settings → Connections**. Local plans and addon imports remain usable without a Blizzard connection, while provider refreshes and online comparisons need internet access

After setup, open **Gear → Plan**, choose a slot, and search for an item by name. Add enchants and gems, then choose **Save plan** to keep your changes. A saved plan is separate from what your character currently wears

## What you can do

- **Track your roster** with character switching, favorites, separate activity views, source timestamps, and reversible archiving
- **Plan upgrades** beside equipped gear, search compatible items with scrolling pagination, and inspect available enchant and gem effects before choosing them
- **Plan tonight's session** around saved goals and time estimates, and review weekly progress, inventory, and mutually exclusive Great Vault choices
- **Compare within context** using public Mythic+ leaders, tracked peers, and local history, with separate Mythic+, Raiding, and PvP views
- **Save appearance and simulation work** with wardrobe plans, outfit codes, SimulationCraft profiles, and report bookmarks; a configured local SimulationCraft engine can run supported comparisons

Choose Light, Dark, or System appearance, plus a classic, nightly, or holiday app icon with a matching primary color. The app remembers your window size and maximized or fullscreen mode between launches

## Inside the app

These are unaltered captures of a real Blood Death Knight in the desktop app, in dark mode, with item art and the character model read from the installed game

### Character overview

See the character, saved target, and next steps together, with missing data left visible

![Character overview with the Blizzard character render, gear gap, and next steps](docs/marketing/character-overview-dark.png)

### Gear plan

Plan every slot around your character model, with item icons, levels, upgrades, enchants, gems, and what you wear now. Changes save on their own

![Gear plan paper doll with item icons around the 3D character model and the slot editor](docs/marketing/gear-plan-dark.png)

### Talents

Edit your build on the real talent tree, or start from the builds top players use

![Talent editor with class, hero, and specialization trees and top-player build presets](docs/marketing/talents.png)

### Item search

Browse items for a slot with their sources and the highest level they reach, then inspect stats at any track before adding one to your plan

![Head item search with season filters, item icons, and a stat detail pane](docs/marketing/item-search-dark.png)

### Simulate your plan against top players

SimulationCraft runs your plan beside each top player's own gear and talents, on your character, and ranks you among them

![Simulation ranking your plan among top players by damage](docs/marketing/simulation-roster.png)

Step through each player to see why, slot by slot: which items, enchants, gems, and talents differ, and what each is worth

![Slot-by-slot comparison of your plan against the top player with item, enchant, and gem icons](docs/marketing/simulation-compare.png)

### Top players

See the item level and talent builds of the highest-rated players of your specialization, and copy a build in one click

![Top players page with average item level and talent builds to copy](docs/marketing/top-players.png)

## Updates and saved data

Installed releases check GitHub for desktop updates. Open **Settings → Updates & About** to choose a track, check for updates, and download a release; applying it restarts the app

Stable and Nightly use the same local user-data directory. Stable builds don't automatically consume Nightly releases, and returning to an older Stable can require waiting for a newer Stable version rather than downgrading a database

Your roster, imported snapshots, plans, and preferences live in a local SQLite database under Electron's user-data directory. JSON backup export/import is available in Settings; attached model files need a separate backup. Connection secrets stay outside exported backups

Troubleshooting logs go to a `logs` folder in the same user-data directory, one `companion-YYYY-MM-DD.log` file per day. They record syncs, simulations, AI requests, and errors, leave out keys and passwords, and are deleted after two days. **Settings → Local data → Open logs folder** opens the folder

Settings → Local data → **Copy diagnostics** copies a report for a bug report: versions, settings, connections, the last sync, and the recent log. It hides keys, tokens, and credential-looking values, shows the home folder as `~`, and replaces character names and realms with `[character]`. Log lines also hide Bearer tokens and `access_token=`-style values inside messages and stack traces

Development builds and isolated acceptance profiles don't fetch desktop updates. See [release channels and publishing](docs/releases.md) for the schedule, verification, and release process

## WoW: Forever

The **Retail | Forever** switch at the top of the sidebar picks the edition. Each edition keeps its own roster, game data, addon export, and last selected character, so switching never mixes them

Forever characters come from the addon or from Blizzard's Forever profiles, which are realmless: add one by name, surname, and region. The Overview, Gear (plan, owned, and loot), Wardrobe, and Model viewer read Forever's own game files. Pages built on Retail-only systems stay hidden: Mythic+, the Great Vault, seasons and crests, simulations, Raider.IO, Warcraft Logs, and realm status

Forever's Dungeons and Raids list every instance open in the game, including ones whose map isn't in the game files yet. Forever has no Encounter Journal, so each boss's overview, abilities, and per-role strategy are summarized from Method's and Warcraft Tavern's Forever guides, with a link to the full guide. The game files add the level, encounter order, loading-screen art, and the icon of the spell each ability is named after. Loot comes from AtlasLoot Classic's classic drop tables and Retail's Encounter Journal, kept to items in Forever's files, so a drop Forever changed can differ. Boss portraits come from Retail's journal for the classic bosses it still lists. Role picker, play mode, and the pop-out play window work as they do in Retail

## Scope and current limits

WOW Companion targets **Retail WoW and WoW: Forever on Windows**. Classic clients, macOS, and Linux release packages aren't supported by the current release workflow

Seasonal ceilings require a validated ruleset for the character's game build; unsupported values stay **Unknown**. Personal item-level targets are planning goals, and a popular item or an incomplete simulation isn't a guaranteed performance improvement

Wardrobe starts new outfits on the character's base body with no gear applied and previews planned pieces using local game files. Synced customization appears when available. Use the in-game preview to check weapon illusions or pieces the desktop can only show in part

The Model viewer reads items, mounts, and battle pets from the installed game files and shows them as a grid of 3D tiles that play their animations while on screen, sorted into the game's categories (weapons by type, armor by material and slot, mounts by source, pets by family). Click a tile to open a large viewer. Models draw with the game's multi-layer texture combiners and particle effects, and any wearable item can be shown on a stand-in human with the game's default skin, face, and hair. Side filters narrow by effects, colors, themes, quality, source, expansion, item level, and season; the search box understands look words such as "purple fire effect", typos included, through Fuse.js. The colors and effects come from a looks index built from the game files the first time the page opens

Public profiles can be private or unavailable, and comparison results retain their source and sample scope. Live authenticated provider behavior and the addon still need real-account and in-game verification beyond the deterministic desktop tests

The [implementation status](docs/roadmap-implementation-2026-10-29.md) documents the shipped workflows and remaining release gates

## Run from source

Use **Node.js 24.18 or newer** and **npm 11 or newer**

```powershell
git clone https://github.com/dolimight/wow-companion.git
cd wow-companion
npm ci
npm run dev
```

The app starts with an empty workspace; add your characters or choose demo data in the interface

To build an unpacked Windows app or an installer:

```powershell
npm run package:win
# Open release/win-unpacked/WOW Companion.exe

npm run dist:win
# Installer output is under release/
```

Keep an unpacked executable together with its sibling files. Use the installer when distributing a build

### Verify changes

```powershell
npm run check
npm run test:scripts
npm run build
node --import tsx scripts/integration.ts
npm run test:debug
```

The debugger acceptance command exercises the real Electron main process and sandboxed renderer against a fresh isolated profile. Its printed `.local/debug-acceptance-*` directory contains screenshots, `acceptance/report.json`, and `debugger.json`

For packaged verification, set `WOW_COMPANION_DEBUG_EXECUTABLE` to the absolute path of `release/win-unpacked/WOW Companion.exe` before running `npm run test:debug`. Normal app launches don't enable debugger access

The optional browser development preview uses a separate `.local/browser` database. Run `npm run build`, then `npm run dev:browser`; native dialogs remain desktop-only, and the preview must stay on loopback

## Project notes

Electron hosts a React and TypeScript interface with shadcn Base UI components, TanStack Router/Query/Table, Effect v4, and local SQLite. Worker threads handle the database and game-data index; authenticated tRPC runs on loopback, and the renderer uses context isolation and sandboxing

The project builds and tests with standard npm commands and doesn't require an AI coding assistant, model, or plugin

Changes go through feature branches and pull requests with required GitHub checks. See [repository guidance](docs/repository.md), [product constraints](PRODUCT.md), and [design guidance](DESIGN.md) before contributing

[Marketing images and their sources](docs/marketing/README.md) · [Download the social card](docs/marketing/wow-companion-social.png) · [App asset provenance](public/assets/README.md)

WOW Companion is an independent project and isn't affiliated with or endorsed by Blizzard Entertainment

## Support the project

WOW Companion is free to use. If it saves you time, you can help cover its upkeep

<a href="https://www.buymeacoffee.com/dolimight" target="_blank" rel="noopener noreferrer"><img src="docs/marketing/buymeacoffee-button.png" alt="Buy me a coffee" width="150"></a>

## License

WOW Companion is released under the [MIT License with the Commons Clause](LICENSE): you may use, modify, and share it, but you may not sell it or sell services whose value comes mainly from it
