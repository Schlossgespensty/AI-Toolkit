# Changelog

## 0.14.9 - 2026-12-19

### Fixed

- Castle editor: saving a new castle built while editing an AI character now
  saves directly into that AI's `aiv` folder, maps it to the first free castle
  slot in `aiv/mapping.json`, and enables `switched.aiv` in `meta.json` when it
  was off.

## 0.14.8 - 2026-12-12

### Fixed

- Character editor: starting troops left at 0 are no longer written to
  character.json; a unit the file leaves out starts with 0 in the game.

## 0.14.7 - 2026-12-12

### Changed

- Character editor: "Minimum group size" for patrols accepts any number from 1
  up instead of stopping at 50 (needs AIC Tactics 1.0.3).

## 0.14.6 - 2026-12-09

### Changed

- The UCP theme is the theme of anyone who hasn't chosen one. The plain
  Default theme stays selectable and is used when a theme can't load.
- The theme menu is under View instead of Edit.
- Character editor: "Building share after breach" sits under "Building share" in
  the siege fields, the share it keeps after a breach.
- Character editor: a One column switch above the fields shows them as one
  list, the way AIC files hold them, at every window width. The editor
  remembers the choice.
- Character editor: when the four Weighted roles shares of a strength don't
  total 100, "Scale to 100" under the warning scales them to 100 in whole
  numbers, keeping their proportions (100/94/0/0 becomes 52/48/0/0).
- Character editor: "Building share" shows below its field what the number
  means, for example "Buildings 25 % · walls 50 % · towers and gatehouses
  25 %" at 2, and its help lists the building share of common values.
- Character editor: AIC Tactics' own storage maximums for hops, iron, pitch
  and each weapon and armour sit under "Max Resource Other" and "Max
  Equipment"; an empty one uses that field. Storage planning follows them.
- Character editor: "Show unavailable fields" beside One column shows the
  fields another setting leaves unused, greyed and locked. Hovering or
  focusing one says which setting uses it, for example "Used when “Raid
  targeting rule” is not Native." The editor remembers the choice.

### Fixed

- UCP theme: the scrollbar's hook reaches the top and the bottom of the bar,
  and the chain runs from the top down to the hook.
- Character editor, UCP theme: the sidebar's scrollbar sits beside the cards
  without a dark strip, and the population steps move under their label
  when both don't fit on one line, so they are never cut off.
- UCP theme: every checkbox's box sits on the middle of its label, as in the
  UCP3 GUI. The Compare view switch loses its extra frame and looks like the
  other checkboxes.

## 0.14.5 - 2026-12-07

### Fixed

- Castle editor, 2.5D view on a game map: at a start place where the game
  turns the castle, the keep's stockpile and campfire yard and the yards of
  barracks, mercenary post, guilds and oil smelter turn with the castle, as
  the game builds it. Before, they kept the unturned layout.

## 0.14.4 - 2026-12-07

### Fixed

- Castle editor: an AI without a castle opens with the keep already placed,
  as New castle does, instead of an empty "Untitled.aiv".
- Castle editor: Add to AI on a new castle saves it straight into the AI's
  `aiv` folder as the first free `castleN.aiv`, without a Save As dialog.

## 0.14.3 - 2026-12-07

### Fixed

- Castle editor: the game map list also shows maps from the game's
  `mapsExtreme` folder and the folders the map editors save to: the game
  data path (`configpath.txt`, a folder such as `_data` set by the UCP
  launcher) and `Documents\Stronghold Crusader`, each with `Maps` and
  `MapsExtreme`. Each map shows the folder it comes from.
- Castle editor: maps saved with a texture pack whose plugin folder has no
  version in its name, such as ConqueringChristmas, show the pack's tiles.
- Castle editor: maps smaller than 400x400 show only their own area,
  without the sand plain around it and the cliff strips on its border.

## 0.14.2 - 2026-12-07

### Changed

- Character editor: the Keep target choice "May switch during the attack" is
  now "As the game". Its help says the game keeps the opponent during the
  siege when UCP2's "No target switching during a siege" is on, and may
  still pick another before the siege.

## 0.14.1 - 2026-12-06

### Added

- Character editor: AIC Tactics Rally across fords and Rally clear of
  defences in the Attacks topic, and Improved Siegeengines' siege logic
  and home engine crews. Files with `AICTactics_CrossFords`,
  `AICTactics_DefenceDistances`, `ImprovedSiegeEngines_AILogic` or
  `ImprovedSiegeEngines_DefensiveCrews` open without the unknown-parameters
  warning.

## 0.14.0 - 2026-12-05

### Changed

- Character editor: the AIC Tactics fields follow AIC Tactics 0.0.33.
  Patrol mode (Vanilla, Spread, Routes) replaces patrol orders, formation
  and spacing; files with the old fields open with the matching mode. The
  patrol group count is written from the patrol troops. Breach buildings
  and Building parts are added. Building parts and Lord hunt share offer
  the launcher setting. Maximum assault siege engines and the lord hunt
  switch percent are retired and dropped when a file opens.
- Character editor: one Target and one Keep target choice replace the
  separate target fields; files save the same values as before. The four
  attack group counts stay within the game's limits.

### Fixed

- After a plugin update the editor reopens the last AI from the plugin's
  new version folder.

## 0.13.3 - 2026-12-02

### Fixed

- Character editor: leaving a number field without changing it no longer
  recalculates population and costs, so the next dropdown opens at once.
  In Compare view, clicking into another column recalculates after the
  click. Castle costs follow character changes when the Castle tab opens.

## 0.13.2 - 2026-11-30

### Fixed

- Character editor, Compare view: Add character and each column's Open
  list the characters of the UCP library (for example `story/Sultan`) with
  a filter. A file open in another column is marked as already open;
  Browse… still opens any file.

## 0.13.1 - 2026-11-30

### Added

- Character editor, AIC Tactics › Ally support: four relief fields for the
  coming AIC Tactics release. Top up the relief as recruits arrive or send one
  group; which events bring it home (own home threatened, own wave ready, ally
  calm again); the most months it stays; the months before it helps again.

## 0.13.0 - 2026-11-30

### Added

- Character editor: Compare view (switch top right) shows up to three
  Character files side by side. Each column names its file by its folders
  (for example `story/Sultan`, `hard/Sultan`), has its own Open, Save and
  Remove, and values that differ from the other columns are marked. The
  active column drives Save, Save as and the side panels.

### Changed

- Character editor: AIC Tactics settings have their own section with
  topics (Recruitment, Raids, Attacks and targets, Sieges, Patrols, Lord
  hunt, Ally support). Settings that change how a vanilla value is read stay
  beside that value.

## 0.12.3 - 2026-11-30

### Fixed

- Character editor: AIC Tactics fields appear only when the lord's choices
  make the module read them, and a choice that turns a field off removes its
  value. The other raid fields show only for a raid targeting rule other than
  Native; raid target priorities only for Opportunistic and Random nearby.
- Character editor: raid target percentages start at 0 for Food, Industry
  and High value, and a Rest line shows the share left to any building as
  you type. A total above 100 is marked and not saved.
## 0.12.2 - 2026-11-30

### Fixed

- Character editor: the Tunneler starting-troops tile shows the game's
  tunneler and 0 when the character has no count, like the other tiles.
  Entering 0 or nothing leaves the count out of the file.
- Character editor: fields with sub-values, such as Conditional recruitment
  weights, sit in the two-column grid like the other fields, with their
  sub-values directly below.

## 0.12.1 - 2026-11-30

### Fixed

- In-app update: the installer waits until the closing editor has exited.
  Before, a slow exit refused the update with "access denied" and restarted
  the old version.
- Character editor: a dropdown without a module setting lists the game's
  value once. Choosing it leaves the field out of the file.

## 0.12.0 - 2026-11-30

### Changed

- Character editor: every AIC Tactics field has a dropdown or a number input
  with its range, its description and the meaning of each choice in all
  interface languages. Dropdowns start with Vanilla or Module setting, which
  leaves the field out of the file, and mark the game's value.
- Object and list values (provocation thresholds, combined targeting rule,
  raid percentages, recruitment rows) are edited as labelled sub-values under
  their field. Rows can be added, removed and reordered; optional keys are
  added from a list. Values the editor cannot show stay editable as JSON and
  are flagged.
- The AIC Tactics switch on the Plugins card follows the file and hides all
  AIC Tactics fields; they leave the file only after a confirmed removal.
- Saving stops with the field names when AIC Tactics would reject the
  combination or an edit is invalid.

## 0.10.0 - 2026-09-08

### Added

- Synchronized 2D and 2.5D native AIV editing.
- Dockable Map and 2.5D panels with persisted layouts.
- Isometric castle sprites, walls, stairs, ground, and selection previews.
- Stronghold map previews, starting-place alignment, rotation, terrain height,
  trees, and cliffs.
- Brush sizing, flood fill, routed lines, multi-selection, replacement, named
  groups, and a cross-castle clipboard.
- Per-build-step resource cost, time, and population information.
- CI, self-contained validation, and renderer security checks.

### Changed

- Updated Electron to 44.3.0.
- Build-step locks are explicitly session-only and never persisted.
- Removed scripts and tests belonging to untracked example collections, UCP
  module packages, converter builds, and web builds.

### Security

- Sandboxed the renderer and restricted navigation and popup creation.
- Added a Content Security Policy.
- Removed HTML injection from Character search highlighting and help text.
