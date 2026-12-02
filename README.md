# Bad Ice Cream — PS2 / AthenaENV

A PlayStation 2 port of Nitrome's Bad Ice Cream 1, rebuilt from the original SWF (which is not part of this repository). It includes the 40 original levels, three flavours, one or two local players, fruit waves, ice, enemies, the original music and sound effects, the original interface (Nitrome intro, title, menus, flavour and level selection, instructions, credits, HUD, popups, chocolate transition and ending screen) and memory card progress.

## Running

Run `athena.elf` with `main.js`, `athena.ini`, `game/` and `assets/` kept in the same folder. On PCSX2, enable HostFS to run the folder directly. On a PS2, copy the whole folder to USB and run the ELF, or load the ISO from `dist/` through OPL. The ISO can also be opened directly in PCSX2.

The loading screen (`assets/loading.json`, `loading_bg.png` and `loading_cone.png`) appears as soon as AthenaENV runs `main.js`, while the game prepares the intro in the background. Each level's graphics are read during the chocolate transition.

- `dist/BREW_000.03.Bad Ice Cream.iso`: bootable PS2 disc image (ID `BREW_000.03`).
- `dist/ART/`: cover, spine, icon, logo, background and screenshots for OPL.

For OPL, copy the ISO to `DVD/` and the contents of `dist/ART/` to `ART/` on the same drive.

## Controls

| Action | DualShock 2 |
|---|---|
| Move / navigate | D-pad or left stick |
| Create or break ice | X, Square or R1 |
| Confirm | X or START |
| Back in menus | Circle |
| Pause / resume | START |
| Restart level | SELECT |
| Music on/off | L1 (♫ icon in the top right corner) |
| Sound effects on/off | L2 (✕ icon in the top right corner) |
| Choose flavour | Left / right; X confirms, Circle undoes |
| Instruction and hint pages | Left / right; X advances |

The second player uses the pad in port 2 and picks a flavour on their own pad. A player who is knocked out waits for their partner to finish or lose the level. The match pauses if a required pad is disconnected.

## Gameplay

The flow follows the SWF: Nitrome intro (START skips) → title → menu (play, how to play, credits) → “how many scoops?” → “choose your flavour!” → level selection → game → result popup → next level or the “congratulations!” screen. The hints of levels 1, 8, 13, 15 and 17 and the results for one player, a player 1/2 win and a draw use the original popups. Every screen change uses the original chocolate transition (48 frames, switching on frame 26) and the `transition` sound.

## Saving

Unlocked levels and best scores are saved to `mc0:/BADICECREAM`, with a PS2 icon. The game works without a memory card. Completing a level unlocks the next one. There is no time limit: the clock shows the original 2:01 countdown and the time left sets the final bonus, as in the SWF.

## Implementation

The port is hybrid: the game logic runs in JavaScript on QuickJS at 30 updates per second, and the runtime's `BadIcePath` C module computes the enemies' navigation fields (an equivalent JavaScript version lives in `game/rules.js`). AthenaENV handles drawing, audio, pads and device access in native code.

| Path | Contents |
|---|---|
| `main.js` | Loading screen and game start |
| `game/runtime.js` | Screens, flow, HUD, popups, audio and level drawing |
| `game/rules.js` | Game rules: players, enemies, fruit, ice and scoring |
| `game/ui.js` | Interface on the original 550 × 550 stage (scaled 448/550), bitmap fonts and transition |
| `game/save.js` | Memory card progress and icon |
| `game/display.js` | Video mode and colours |
| `game/levels.js` | The 40 original levels (13,346 tiles and 4,122 items) |
| `game/pack.js` | Reads the per-page `.gz` files of the level and interface atlases |
| `game/*_art.js`, `game/transition.js` | Positions and frames extracted from the SWF |
| `assets/levels/`, `assets/ui/` | Indexed atlases for the levels and the interface (one `.gz` file per page) |
| `assets/audio/` | Original music and sound effects |
| `dist/` | Disc image and OPL art |

Console adaptations: there is no mouse, so cursor focus uses the buttons' “over” state; the instruction texts name the pad buttons (the keyboard keys became arrows and X/R1), and the “press space to continue” captions became “PRESS X TO CONTINUE” / “PRESS START”. Ads, external links, online leaderboards and the mouse button tooltips are not reproduced.

## Credits and license

Original game, art and audio: Nitrome. This is a non-profit fan port. Runtime: AthenaENV, by Daniel Santos and contributors. See [NOTICE](NOTICE) and [LICENSE.Athena.txt](LICENSE.Athena.txt). The interface uses the game's own bitmap fonts and graphics; the port no longer ships a TrueType font.
