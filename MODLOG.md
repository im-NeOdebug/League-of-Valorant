# MODLOG — LEAGUE OF VALORANT (RIFT: FIRST STRIKE)

Journal maintained under the `universal-modder` workflow (`mod-any-game` / `asset-pipeline` / `game-automation` / `publish-mod`).

## Phase 31 — Killjoy Turret Destructible Entity & GLB Model Upgrade (2026-12-06)
- **Killjoy Turret GLB Asset (`public/assets/models/killjoy/turret.glb`, `public/js/engine/models.js`)**:
  - Integrated uploaded `killjoy_turret__valorant.glb` (`1,977,968` bytes) at `public/assets/models/killjoy/turret.glb`, preloaded via `loadKilljoyTurretGLB()` in `preloadCommonModels()` and `preloadAgentGLB('killjoy')`.
  - Updated `createKilljoyTurretMesh(isPreview)` to synchronously clone/attach the normalized `killjoy/turret.glb` prototype (`rotation.y = -Math.PI / 2` aligning barrel to local `+Z`, scaled cleanly to `1.30m` height grounded at `y = 0`, `preserveSharedAssets = true`, semi-transparent material clones for placement preview, with seamless fallback swap if still loading).
- **Destructible Turret Entity (`public/js/engine/abilities.js`, `public/js/engine/game.js`, `public/js/config/agents_marksman_mage_support.js`)**:
  - Updated `case 'kj_turret'` in `abilities.js` to spawn turrets as targetable entities (`isDeployable: true`, `isKilljoyTurret: true`, `alive: true`, `radius: 0.72`) with `maxHp = Math.round(100 + 20 * effRank + 0.10 * (unit.stats?.ap || 0))`, invalidating `_enemyTargetCacheFrame`.
  - Included alive enemy `kj_turret` deployables in `GameEngine.getEnemyTargets(team)` so enemy basic attacks, weapon raycasts (`raycastTargets`), and abilities can damage them.
  - Updated the `deployables` tick in `abilities.js` to destroy turrets cleanly at `hp <= 0` (`!dep.alive`) with a yellow electric burst, remove the mesh without disposing shared GLB buffers, and clear active ability duration.
  - Updated Killjoy `E` description in `agents_marksman_mage_support.js` to document the turret HP scaling.
- **Verification**: Verified via headless Microsoft Edge CDP on `http://127.0.0.1:8080/` (`verify_phase31.py` + close-up screenshot `verify_kj_turret_glb.png`): Rank 1 / AP `100` -> `hp: 130, maxHp: 130`; `inEnemyTargets: true`; `raycastHitTurret: true`; destroyed at `hp = 0` (`remainingAfterDestroy: 0, inTargetsAfterDestroy: false`); 2nd turret at Rank 5 / AP `200` -> `maxHp: 220`, `hasTurretGLB: true`; `CONSOLE_ERRORS: 0`.

## Phase 30 — Practice Dummy Champion Treatment, Trap Triggering & Detailed Killjoy Lockdown Model (2026-12-06)
- **Practice Dummy as Champion & Trap Trigger Radius (`public/js/engine/abilities.js`)**:
  - Updated `this.traps` trigger radius from fixed `2.4` to `const trigRad = Math.max(2.4, tr.radius || 5.5) + (e.radius || 0.7)` so deployed champion traps (Chamber C, Deadlock Q, Veto Q, etc.) detonate properly when Practice Dummies (`isDummy`) or enemy champions are within detection range.
  - Extended remaining champion-only checks (`isChampion || isDummy`) for AoE/beam/directional knockback and pull (`pullCenter`), Fade E `fadeSpotted` counter, Recon/KAY-O suppression/reveal counters, `ignite` targeting (and excluded `isDummy` from `smite`), `detonateOnHit` projectiles, Deadlock X hook pull (`isHook`), Yoru C clone blind, KAY/O X pulse suppress, and Killjoy E turret spotted voice (while keeping `recalcStats` strictly `isChampion`).
- **Detailed Placed Killjoy X (Lockdown) 3D Model (`public/js/engine/vfx.js`)**:
  - Upgraded `pStyle === 'kj_lockdown'` inside `createElementalZone()` into a multi-part procedural Lockdown device (`42` child nodes): hexagonal dark gunmetal base hub + yellow trim collar, 3 splayed hydraulic tripod legs (`120°` spacing) with upper struts, yellow knee joints, angled lower legs, and flat footpads, a glowing violet plasma energy core cylinder framed by 3 yellow-armored structural fins/ribs and 2 dark containment bands, a stepped metallic emitter crown with 3 conductor prongs and glowing apex orb, and a 2-ring spinning energy assembly (`spinGroup` on `grp.userData.spinMesh` rotating smoothly on tick) enclosed in the yellow wireframe/shell dome.
- **Verification**: Verified via headless Microsoft Edge CDP on `http://127.0.0.1:8080/` (`castOk: true`, `trapTriggered: true`, `dmgDealt: 69`, `concussed: true`, `igniteOk: true`, `burned: true`, `kjCastOk: true`, `kjZoneFromCast: true`, `meshChildren: 42`, `hasSpinGroup: true`, `spinChildren: 2`, `spinRotated: true`, `CONSOLE_ERRORS: 0`).

## Phase 29 — White Shield Bar, Item Cooldown Borders, Refillable Charges, Global X Banner & Drake Visuals (2026-12-06)
- **White Shield Bar (`public/js/ui/hud_ui.js`, `public/css/styles.css`)**: Updated HP/shield scaling (`denom = max(maxHp, hp + shield)`) and bright white `.shield-fill` (`rgba(255,255,255,.94)`) so the white shield bar always appears immediately to the right of the green HP bar, including at 100% HP.
- **Item Cooldowns, Reverse Gold Ring & Refillable Charges (`public/js/config/items.js`, `public/js/engine/stats.js`, `public/js/engine/game.js`, `public/js/ui/hud_ui.js`, `public/css/styles.css`)**:
  - Configured Solari (`60s`), Sterak Lifeline (`90s`, shield holds full for `5.0s` then decays smoothly), and Zhonya (`150s`), displaying a clockwise/reverse-winding gold `conic-gradient` border (`.item-cd-ring`) and remaining seconds (`.item-cd-txt`) on HUD item slots.
  - Updated `refillable_pot` to `2` charges with `0s` cooldown (`refillableCharges`), dimming via `.item-depleted` at `0` charges and refilling to `2` when returning to fountain or respawning.
- **Global X Ultimate Announcement (`public/js/engine/abilities.js`)**: Triggered `showAnnouncement(ab.name, '', unit.agent, null)` whenever any champion executes their X ultimate (synced across players via `ability_event`), displaying only the caster avatar and ability name with no description.
- **Elemental Drake (`public/js/engine/entities.js`)**: Removed the yellow/orange molten ember chest/maw/wingtip meshes from `_enhanceBossVisuals()` and scaled the Elemental Drake model up by `+10%` (`1.10x`).
- **Verification**: Verified via headless Edge CDP on `http://127.0.0.1:8080/` (`shieldBar.aligned: true`, `locketCd: 60`, `zhonyaCd: 150`, `sterakCd: 90`, `sterakDecayDelay: 5`, `sterakAt3s: 296 -> sterakAt6s: 268`, Refillable `2->1->0->depleted->fountain 2`, `xAnn.annSub: ""` + `annImgVisible: true`, `drakeScale: 1.1`, `CONSOLE_ERRORS: 0`).

## Phase 28 — Maximum-Detail Visuals, Jungle Camp Alcove Positioning & Voice Pacing (2026-12-06)
- **R1 — Visual Graphics Upgrades (`public/js/engine/entities.js`, `public/js/engine/map.js`, `public/js/engine/vfx.js`, `public/js/engine/game.js`)**:
  - **Mineral Stone & Metal Turrets (`entities.js`)**: Added shared cached `512x512` procedural PBR texture sets (`map`, `normalMap`/`bumpMap`, `roughnessMap`, `metalnessMap`) for carved ashlar mineral stone, hammered/brushed iron & patinated bronze, and woven/draped team banner cloth (`_buildClothMaps`), calibrated to GLB UV scales and `roughness=1.0`/`metalness=1.0` PBR multiplication; hid boxy `Plane.004/005/006` (`Lamp`) alpha quads; enriched `darkTrimGrp` stepped stone plinths, iron buttress ribs/bolts, and flanged waist collars.
  - **Seamless Riverbanks & Ground Surface Realism (`map.js`)**: Lowered river water ribbon to `WATER_Y = -0.14` (`PlaneGeometry(310, 38, 124, 16)`) with `rift-river-v2` organic multi-directional water shader + asymmetric Mid-Lane dry bridge cut (`s in [-11.8, +14.3]`) and matched `riverMistMat` (`rift-river-mist-v1`, `y = -0.115`) so water seats naturally into the 3D riverbed without floating seams or Mid-Lane flooding. Applied Three.js r170-safe `onBeforeCompile` (`vWorldPos` inside `#include <project_vertex>`) world-space multi-scale cobblestone/soil/rock micro-detail and wet-shore roughness/albedo transitions across `splitfilewip_*`, `Merged_materials`, `chunk_jungle_*` (`alphaTest = 0.5`), and `Merged_cliff_rock`.
  - **Subtle River Walk Water Movement (`map.js`, `vfx.js`, `game.js`)**: Exported `WATER_Y` and `isPointInRiver(x, z)`; added `uWakePoints` (`Vector4[12]`) shader wake ring buffer in `updateMapVisuals(mapRefs, time, localPlayer, champions)` with an elevation/Iso guard (`pos.y > -2.0 && pos.y < 0.45`, `!abilities.isUnitInIsoDuel(c)`) so underground Iso 1v1 duels (`Y = -60`) never trigger surface wakes; added `minY` particle floor option and `ElementalVFX.spawnRiverStep()` subtle surface ripples/micro-droplets in `vfx.js`, plus `this.audio = soundEngine` on `GameEngine`.
- **R2 — Jungle Camp Alcove Positioning (`public/js/engine/map.js`)**:
  - Repositioned only the 6 target camps in `JUNGLE_CAMP_DEFS` to center cleanly inside their alcoves (`!isWorldPointSolid` and `>= 1.4m` nav clearance for alpha + all `packOffsets` units in `map_nav.js`): `blue_gromp` `(-88.5, -22.5, 0.87)`, `blue_wolves` `(-64.5, 15.0, -1.57)`, `blue_krugs` `(22.0, 80.5, 0.25)`, `red_gromp` `(88.5, 22.5, -2.27)`, `red_wolves` `(64.5, -15.0, 1.57)`, `red_krugs` `(-22.5, -84.2, -2.95)`. Left all 8 remaining camps (`blue_blue`, `red_blue`, `blue_raptors`, `red_raptors`, `blue_red`, `red_red`, `drake`, `baron`) unchanged.
- **R3 — GitHub Playwright Plugin, Wiki Quotes Reference & Voice Pacing (`public/assets/audio/`, `public/js/engine/audio.js`)**:
  - Installed `microsoft/playwright-cli` (`@playwright/cli@0.1.25` via portable Node.js `v26.14.0`, `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`) in scratch and browsed Valorant Wiki (`https://valorant.fandom.com/wiki/Phoenix/Quotes`, `.../Jett/Quotes`, `.../Omen/Quotes`) and LoL Wiki (`https://wiki.leagueoflegends.com/en-us/Announcer`, `.../Ahri/Audio`, `.../Jhin/Audio`) in Edge as pacing/emphasis reference (keeping the game's own generated TTS voices with zero downloaded wiki audio).
  - Trimmed leading/trailing silence (`lead <= 0.045s`, `trail <= 0.075s`), compressed internal pauses (`~45–65ms` cross-faded splices), and applied pitch-preserving WSOLA `atempo` (`1.22` announcer; `1.00–1.04` fast Phase 18/22 agents; `1.04–1.13` measured/standard agents) while preserving Phase 18 loudness tiers (`-15.33` Ults / `-16.09` standard / `-16.65` select dBFS). Decoded means dropped from `2.505s -> 1.325s` (`-47.1%`, 22 announcer MP3s) and `1.416s -> 0.901s` (`-36.4%`, 404 champion MP3s across 31 champions).
  - Updated `audio.js`: `_playAnnouncerNow()` uses `rate = 1.03` with `buf.duration / rate` queue timing (`durMs + 35/+45`), `AGENT_VOICE_FX` keeps fast agents at `rate: 1.0` (`1.01` max on measured/deep agents), and `playChampionVoice()` tracks `_champEndAt` with tightened `1250ms` / `850ms` gaps.
- **Verification (`tests/test_phase28_updates.py` + `tests/`)**:
  - Restarted `server.py` persistently on `http://127.0.0.1:8080/` (`GET /healthz` -> `200 ok`), ran full canonical `python -m unittest discover -s tests -v` (`25/25 OK` in `273.64s`, zero console/page/HTTP errors), verified all 426 audio files via `imageio-ffmpeg` + `numpy`, verified nav clearance & `isPointInRiver` + Iso `Y = -60` guard, and inspected 14 headless Edge CDP `1280x720` screenshots covering turrets, riverbanks, Mid-Lane bridge, lanes/jungle ground, river walk before/during A/B wakes, and all 6 R2 camps.

## Phase 27 — Full-Color Split Home Screen Background & Compact Title (2026-12-06)
- **Home Background & Title (`public/assets/home_bg.jpg`, `public/css/styles.css`)**: Added clean 16:9 full-color split key-art (`home_bg.jpg`, Jett/Phoenix/Gekko on left vs Katarina + purple chains on right) applied full-bleed on `#screen-home` with a subtle center scrim in `.home-bg-fx`, and adjusted `.brand-title` from `46px` to `32px` (`letter-spacing: 3.5px`) while keeping all existing home buttons and controls intact. Verified live in browser (`0` console errors, `0` HTTP `>=400`, all 9 home controls visible).

## Phase 26 — Global Kill/Turret Announcements & 10s Non-Champion Kill-Credit Rule (2026-12-05)
- **Global Turret & Champion Kill Announcements (`public/js/engine/game.js`, `public/js/engine/entities.js`)**:
  - Added `_announceTurretDestroyed()` showing `"Trụ địch bị đồng minh phá huỷ"` when an enemy turret falls and `"Trụ đồng minh đã bị phá huỷ"` when an allied turret falls (relative to each player's team), plus kill-feed entries and `kill_event` relay so all connected players in the match receive champion kill and turret destruction announcements (`_destroyedAnnounced` / `_lastKillAnnouncedAt` deduplication).
- **10s Last-Damager Kill Credit (`public/js/engine/stats.js`, `public/js/engine/game.js`)**:
  - Fixed `applyDamage()` in `stats.js` so `damageLog`, `lastAttacker`, and `lastAttackerAt` are only recorded for enemy champions (preventing turrets/minions/monsters from overwriting `lastAttacker`).
  - Added `_resolveRecentChampionKiller(victim)` in `game.js` (`handleChampionDeath`) to credit the most recent enemy champion in `damageLog` within `10.0s` whenever a champion is killed by a turret, minion, or jungle monster (awarding assists to prior damagers within `10s`, or falling back to execution if `>10s`).
- **Verification**: Verified via headless Edge CDP on `http://127.0.0.1:8080/` (`caseA`: last damager within 10s gets kill + earlier gets assist; `caseB`: monster kill within 10s credits last damager; `caseC`: `>10s` yields no kill credit; turret announcements match `"Trụ địch bị đồng minh phá huỷ"` / `"Trụ đồng minh đã bị phá huỷ"`; `CONSOLE_ERRORS: 0`).

## Phase 25 — Minion Aggro Priority, Turret +1000 HP & Under-Map 50m Iso X Arena (2026-12-05)
- **Turret Max HP +1000 (`public/js/engine/map.js`, `public/js/engine/entities.js`)**: Increased `TURRET_DEFS` base HP across all 22 turrets from `2500` to `3500` (`4200` on Tier 1 during pre-5:00 buff), and updated fallback constants in `entities.js`.
- **Minion Targeting & Champion Aggro (`public/js/engine/entities.js`, `public/js/engine/game.js`)**:
  - Updated `EntityManager` minion target acquisition within `11.5m` sight range to prioritize `aggroChamp` (only set by `onUnitDamaged` when an enemy champion inside `11.5m` damages an allied champion) -> enemy minions -> vulnerable structures/deployables -> passive enemy champions only when no minions/structures are present.
  - Cleared `m.aggroChamp` immediately whenever the enemy champion exits `11.5m` sight range or loses visibility (brush/stealth/LOS), snapping minions back to enemy minions. Also invalidated `_enemyTargetCacheFrame` at the end of `spawnWave()`.
- **Iso Ultimate X — Under-Map 35m Purple Dome, Valorant 3-Wall Kill Contract & Practice Dummies (`public/js/engine/map.js`, `public/js/engine/map_nav.js`, `public/js/engine/abilities.js`, `public/js/engine/entities.js`, `public/js/engine/game.js`, `public/js/engine/bot_ai.js`, `public/js/ui/hud_ui.js`, `public/js/config/agents_marksman_mage_support.js`)**:
  - Restored Iso's X description in `agents_marksman_mage_support.js` to the concise legacy stat/effect format (`Kéo 1 tướng địch vào đấu trường 1v1 tối đa 60s (khóa mọi chiêu), nhận 150 Lá chắn, +20% AD và hồi đầy đạn; hết giờ cả hai cùng chết.`).
  - Relocated `isoArena` underneath the main map (`ISO_ARENA_Y = -60`, `ISO_ARENA_RADIUS = 35`) with a translucent purple dome + wireframe + glowing purple floor rings, and guarded surface collision/raycasting (`resolveCircleCollisions`, `raycastNavWalls`, `isUnitVisibleToTeam`) for underground duels.
  - Rebuilt Valorant Kill Contract's exact **3 temporary Contingency energy walls** (`(-6.8, -8)` & `(6.8, -8)` width `10.5m` on Iso's side, `(0, 8)` width `13m` on target's side; rising on entry and sinking/dissolving after `5.0s` into open 1v1 combat), locked all abilities (`C/Q/E/X`) and summoner spells (`F/G`) for both duelists with `'KHÓA'` HUD indicators, isolated the underground Iso X domain (`isUnitInIsoDuel` / `y < -5.0`) so main-map turrets (targeting, warning rings, in-flight fireballs), surface AOE skills (`_hitEnemyUnitsInRadius`), and bullet raycasts (`raycastWeapon`) cannot affect or target duelists inside Iso X, returned surviving winners to original main-map `(x, z)` via `endIsoDuel('kill')`, and implemented `60s` mutual-death timeout (`endIsoDuel('timeout')`) killing both duelists if neither dies.
  - Added Practice Mode dummy targeting for `iso_duel` (`abilities.js`, `entities.js`, `hud_ui.js`), grounding dummies at `ISO_ARENA_Y` while in duel, suppressing 4s idle regen during duels, and cleanly ending/resetting the duel + returning both Iso and the dummy when killed or on 60s timeout.
  - Fixed jump-spam escape (jump grounding now uses `GameEngine._getUnitFloorY()` = `ISO_ARENA_Y` for duelists instead of surface height `0`, plus a hard `ISO_ARENA_Y + 2.2` ceiling in the duel tick); suppressed slots now render greyed out via `.skill-locked` (C/Q/E/X + F/G, no yellow/cyan glow); Kill Contract walls are fully opaque and block sight (`isUnitVisibleToTeam` checks `isIsoArenaWall` segments; bots hold fire) until they drop at `5s`.
- **Verification**: Verified live via headless Microsoft Edge CDP on `http://127.0.0.1:8080/` (`CONSOLE_ERRORS: 0`; turrets `3500`/`4200`; all minion priority/aggro/drop checks `true`; Iso `35m` dome `arenaRadius: 35`, `3` walls dissolving after `5s` (`wallCountAfter5s: 0`), `33.5m` boundary clamp, full ability/spell locks, survivor return, `60s` mutual death, and Practice Mode dummy duel `dmYInDuel: -60` / `duelEndedOnDummyKill: true` / `dmRespawnedAtOrig: true`).

## Phase 24 — Room Isolation, Host-Only Source Protection, IP-Bound Temporary Accounts & Match Auto-Rejoin (2026-12-05)
- **R1 — Independent Room Isolation & Shared Map Contract (`server.py`, `public/js/engine/network.js`, `public/js/engine/game.js`, `public/js/ui/lobby_ui.js`, `public/js/ui/hud_ui.js`)**:
  - Added explicit `mapId` (`"summoners_rift"` via `normalize_map_id`), `matchId`, and `seed` to `Room`, `Room.to_state()` (stripping player `"ip"` before broadcast), and `match_started`; enforced clean prior-room departure on `create_room`/`join_room`, stamped `senderId` + `roomId` on all relayed match events (`RELAY_MESSAGE_TYPES`), and added connected-player host promotion on mid-match host disconnect.
  - Added `NetworkClient.off(type, fn)` + disposer tracking in `GameEngine._bindNetworkEvents()` / `GameEngine.destroy()`, `roomId` filtering across all incoming match-event handlers, `mapId`/`matchSeed` tracking, and live `isOnlineHost` updates on `room_state` host migration.
- **R2 — Host-Only Web Source & Game Command Protection (`server.py`, `public/js/ui/fullscreen_lock.js`, `public/js/main.js`)**:
  - Added `extract_client_info` (IPv6 `%zone` stripping, `::ffff:` mapping, `::1` -> `127.0.0.1` canonicalization, `RENDER` + CIDR trusted proxy boundary excluding `192.168.0.0/16`, right-to-left untrusted hop selection, bracket-aware `Host` parsing via `urlsplit`, and strict `is_host` checks) plus dual-stack IPv4 `0.0.0.0` + IPv6 `::` (`IPV6_V6ONLY=1`) server binding in `start_dual_stack_servers`.
  - Restricted HTTP methods to `GET`/`HEAD` (`405` otherwise); blocked non-host `403` on repo/command/config extensions (`.py`, `.pyc`, `.ps1`, `.bat`, `.cmd`, `.sh`, `.yaml`, `.yml`, `.md`, `.toml`, `.json`, `.html`, `.htm`), `Dockerfile`, dotfiles (`.git*`, `.env*`), `/index.html`, `/preview_jett.html`, `/public/*`, and Windows path-bypass tricks (`::$DATA`, `~` 8.3 aliases, trailing `.`/spaces, control chars) via canonical `realpath` checks.
  - Served non-host `/` with an IP-bound HMAC-SHA256 `lov_play_token` cookie (`HttpOnly; SameSite=Strict`) and a synchronous XOR-masked UTF-8 + base64 bootstrap HTML shell (`Cache-Control: no-store`, no `ETag`/`304`); gated `/js/**`, `/css/**`, `/vendor/**` identically on `GET`/`HEAD` behind `lov_play_token` + `Sec-Fetch-Dest in ("script", "style")` + `Sec-Fetch-Mode != "navigate"`, transforming `/js/**` and `/css/**` via token-aware comment/whitespace strippers (`strip_js_comments_and_compact`, `strip_css_comments_and_compact`) with `is_host` in `GZIP_CACHE` keys; restricted `/api/info` `lanIps` for non-host clients and gated `Ctrl+U`/`Ctrl+S`/`F12`/`Ctrl+Shift+I/J`/non-input `contextmenu` via `setHostClient(isHost)` in `fullscreen_lock.js`.
- **R3 — Temporary IP-Bound Accounts & Single Active WebSocket per IP (`server.py`, `public/js/engine/network.js`, `public/js/main.js`, `public/js/ui/lobby_ui.js`)**:
  - Added `TempAccount` (`ACCOUNT_BY_KEY`, `ACCOUNT_KEY_BY_IP`) and `ACTIVE_CONN_BY_IP`: `claim_account_name` enforces 1:1 case-folded IP ownership across `claim_name`, `set_name`, `create_room`, `join_room`, `select_agent`, `start_match`, and `start_solo_match` (emitting `name_rejected` + `error` with `NAME_IN_USE`), while new WS connections from the same IP atomically supersede the previous connection (`session_replaced` + WS Close `4001`) with identity-guarded `finally:` cleanup.
  - Updated `main.js`, `lobby_ui.js`, and `network.js` to wait for server acceptance before entering `#screen-lobby` or launching solo/rematch sessions, and to cleanly stop superseded games (`_superseded`) without tearing down the newer tab's active match.
- **R4 — Per-IP Match Progress Tracking & Auto-Rejoin on Reload (`server.py`, `public/js/main.js`, `public/js/engine/game.js`, `public/js/engine/entities.js`)**:
  - Added `IP_PROGRESS` across `online`, `bot`, and `practice` modes (`start_match`, `start_solo_match`, `match_progress`, `end_match_session`, `leave_room`, `return_lobby`, plus `ABANDONED_MATCH_TTL = 1800`s cleanup); mid-match disconnects preserve room/player/account state and reconnects emit `resume_match` (reusing `localPlayerId` for online rooms).
  - Wired periodic/event `match_progress` reporting, ordered `resume_match` state restoration (world/dragons/baron/entities -> champion stats/items/skills/guns -> `recalcStats` -> clamped HP/MP/shield), and `waveCount`/`nextWaveTime` + turret/nexus mesh visibility sync in `entities.js`.
- **Automated Test Suite (`tests/test_server_requirements.py`, `tests/test_browser_e2e.py`)**:
  - Added stdlib HTTP/WS protocol tests (`test_server_requirements.py`) and live headless Microsoft Edge CDP E2E tests (`test_browser_e2e.py`) covering R1–R4 (`19/19` passing via `python -m unittest discover -s tests -v`).

## Phase 23 — Always Block Ctrl+R / F5 Page Reload (2026-12-05)
- **Reload Guard (`public/js/ui/fullscreen_lock.js`)**: Updated `onKeyDownCapture` (`isReloadKey`) to call `e.preventDefault()` on `Ctrl/Meta+R`, `Ctrl+Shift+R`, `F5`, `Ctrl+F5`, and `BrowserRefresh` regardless of fullscreen or active-match state (still preserving event propagation), and made `onBeforeUnload` always prompt confirmation for toolbar/menu reloads. Verified via headless Edge CDP (`rPreventedNoFs: true`, `f5PreventedNoFs: true`, `CONSOLE_ERRORS: 0`).

## Phase 22 — Phoenix Energetic Young US Voice Re-Dub (2026-12-05)
- **Voice Selection (`edge-tts`)**: Tested candidate `en-US` male Neural voices on a sample line (`en-US-AndrewMultilingualNeural`: `15,264` bytes, `en-US-BrianNeural`: `16,848` bytes, `en-US-RogerNeural`: `22,896` bytes) and selected `en-US-AndrewMultilingualNeural` with `rate='+22%'`, `pitch='+3Hz'`, `volume='+10%'` for an energetic, fast-paced, punchy young American delivery.
- **Re-voiced 14 Phoenix MP3s (`public/assets/audio/champions/phoenix/*.mp3`, `public/js/engine/audio.js`)**:
  - Regenerated all 14 manifest clips (`select`, `C_1..3`, `Q_1..3`, `E_1..3`, `X_ally_1`, `X_enemy_1`, `X_return_1..2`; sizes `9,792`–`13,536` bytes) with short, punchy original fire-themed lines (`<= 8` words).
  - Updated Phoenix's audio mix profile in `public/js/engine/audio.js` to `{ style: 'clean', rate: 1.0, gain: 1.18, reverb: 0.12, mastered: true }` for punchier dry delivery, and verified `http://127.0.0.1:8080/assets/audio/champions/phoenix/select.mp3` returns `200` (`12,240` bytes).

## Phase 21 — Fullscreen Keyboard Lock & Ctrl+Q/W Browser Shortcut Guard (2026-12-05)
- **Fullscreen Interaction & Keyboard Lock (`public/js/ui/fullscreen_lock.js`, `public/css/styles.css`, `public/index.html`, `public/js/main.js`)**:
  - Added `initFullscreenLock()` and `setGameActive(bool)` using the Fullscreen API (`requestFullscreen({ navigationUI: 'hide' })`) paired with the W3C Keyboard Lock API (`navigator.keyboard.lock()` on fullscreen entry, `unlock()` on exit) and `html.fs-locked` CSS rules (`user-select: none`, `overscroll-behavior: none`, preserving selection inside `<input>`/`<textarea>`).
  - Intercepted `F11` in capture phase to toggle API fullscreen (enabling Keyboard Lock), blocked browser shortcuts (`Ctrl/Meta` + `Q/W/R/T/N/S/P/F/U/H/J/D/O/L/G/E/K/Tab/1-9/=/−`, `Ctrl+Shift+Q/W/I/J`, `Alt+ArrowLeft/Right`, `BrowserBack`, `F5`) via `e.preventDefault()` **without** `stopPropagation()` so in-game `Ctrl+Q/E/C/X` ability level-ups still fire, added `beforeunload` leave-page confirmation guard while fullscreen or in-match, blocked fullscreen `contextmenu`/`dragstart`/`selectstart`/`Ctrl+wheel` zoom outside inputs, and wired `1.5s` Escape-hold fullscreen exit alongside `#btn-fullscreen` (Settings) and `#btn-fullscreen-home` (Home).
- **Verification**:
  - Live `browser` subagent verified Practice Mode load with `0` console errors / `0` HTTP errors and confirmed in-game `Ctrl+Q` still levels up Q (`#ab-pips-Q` filled). Headless Microsoft Edge CDP verified `btn-fullscreen-home` sets `document.fullscreenElement === HTML`, adds `fs-locked`, sets `defaultPrevented === true` for `Ctrl+Q`, `Ctrl+W`, and `F11`, toggles fullscreen off on `F11`, and logged `0` console errors.

## Phase 20 — Valorant Top Bar, Kill Skull Banner, LoL Bottom HUD & Control Ward 3D GLB (2026-12-05)
- **R1 — Valorant-Style Top Ally/Enemy Bar (`public/index.html`, `public/css/styles.css`, `public/js/ui/hud_ui.js`)**:
  - Replaced `.match-score-pill` with `#val-topbar` inside `.hud-top-center`: left translucent teal ally wing (`.val-wing-ally`, tactical reticle emblem, `#hud-ally-portraits`) and right translucent red enemy wing (`.val-wing-enemy`, `#hud-enemy-portraits`, `min-width: 240px` per wing for symmetric 0-enemy Practice Mode layout), displaying champion portraits, capsule HP bars, and `.val-dead` respawn countdowns.
  - Removed the central Spike emblem and replaced it with `#val-score-frame` flanked by `.val-accent-left`/`.val-accent-right` white geometric lines showing **only** the two teams' total kill counts (`#hud-blue-kills` / `#hud-red-kills`, flipping flex `order` via `.is-red-team` when `p.team === 'red'` so left is always ally/teal and right is always enemy/red), with `.val-timer-badge` (`#hud-match-time`, `MM:SS`) directly beneath.
  - Kept `#hud-team-bars` as a hidden compatibility anchor above `#minimap-canvas` so team portraits render solely in the top bar; reset `_lastAllySig`/`_lastEnemySig` to `null` and cleared `#hud-ally-portraits`/`#hud-enemy-portraits` in `HudUI.init()` to prevent stale 5v5 portraits when switching to Practice Mode; stacked `#pointer-lock-banner`, `#map-loading-pill`, `#hud-announcement`, `#hud-iso-duel`, and `#turret-aggro-warn` inside `.hud-top-center` with zero overlap.
- **R2 — Valorant Kill Skull Popup (`public/index.html`, `public/css/styles.css`, `public/js/ui/hud_ui.js`, `public/js/engine/game.js`)**:
  - Added `#hud-kill-skull` anchored directly above `#hud-abilities-container` inside `.center-controls-stack` (`bottom: calc(100% + 42px)`, clearing `#skill-points-banner` and `.ab-lvl-btn` `+` buttons without colliding with `#recall-bar-wrap`) featuring an inline SVG matching the Valorant kill icon (double circular reticle, 4 diagonal rays + corner dots, left/right chevron feather ticks, top crosshair cap + glowing cyan pill arc, bottom crossed prongs, angular skull with cyan eyes & red forehead X-lattice) and a `2.4s` `valKillSkullPop` animation.
  - Defined `NON_VALORANT_AGENTS = new Set(['kirby', 'steve', 'mario', 'freddy'])` and `isValorantAgent()` in `public/js/ui/hud_ui.js`, added `HudUI.showKillSkullBanner()` / `hideKillSkullBanner()` skipping crossover champions (`isCrossover` / `NON_VALORANT_AGENTS`), hooked `showKillSkullBanner` in `GameEngine.handleChampionDeath()` for local champion kills, and cleared it in `HudUI.init()`, `GameEngine.resetPracticeMap()`, and `GameEngine.destroy()`.
- **R3 — League of Legends-Style Bottom Champion & Ability HUD (`public/index.html`, `public/css/styles.css`, `public/js/ui/hud_ui.js`)**:
  - Rebuilt `.hud-bottom-center` with LoL Hextech dark teal-slate (`#0b1b24`/`#050e14`) and brushed bronze/gold (`#785a28`/`#c8aa6e`) double-beveled framing:
    - Left 2×4 combat stats grid with stat icons (`#st-ad`, `#st-ap`, `#st-arm`, `#st-mr`, `#st-as`, `#st-ah`, `#st-crit`, `#st-ms`).
    - Circular `#hud-portrait` with metallic gold bezel, curved SVG XP arc (`#hud-xp-arc` synced with hidden `#hud-xp-fill`), bottom-right `#hud-level` badge, and `#hud-champ-name`.
    - `#hud-passive` + `C/Q/E/X` active ability slots (preserving `.ab-lvl-btn` `+` buttons, `.ab-duration-ring` clockwise gold rings, `#ab-mana-*` `KHÓA`/`ĐANG`/`CHUỘT`/`THẢ`/ammo/knives/secs labels, `#ab-charges-*` badges, bottom-left `.ab-key`, circular gold `#ab-pips-*` rank pips, `#ab-cd-*` radial/mask cooldowns) + side-by-side `F`/`G` summoner spells (`.summoners-col`), plus green HP & blue/energy MP bars with centered `cur / max` and right-aligned `#hud-hp-regen` / `#hud-mp-regen`.
    - Right 3×2 item grid (`#hud-items-grid`, `_lastItemsSig = null` sentinel so empty 6 slots render on frame 1 with drag-and-drop & click intact) + vertical Ward (`#hud-ward-slot`, `T`) & Recall (`#hud-recall-slot`, `B`) utility stack + `#hud-gold` & `#btn-hud-shop` (`P`), docked LoL-framed `.hud-weapon-panel`, non-overlapping `#recall-bar-wrap` / `#skye-channel-bar-wrap` / `.hud-buffs-bar`, and responsive `@media (max-width: 1440px)` sizing (`<= 790px` × `<= 116px`) clearing `#minimap-canvas` and `#hud-chat-box` at both `1280x720` and `1920x1080`.
- **R4 — Control Ward 3D Model (`public/assets/models/vision_ward.glb`, `public/js/engine/models.js`, `public/js/engine/entities.js`)**:
  - Copied `vision_ward.glb` (`88,412` bytes, `SkinnedMesh` + `Idle1` animation) to `public/assets/models/vision_ward.glb`.
  - Added `loadControlWardMesh()`, `getCachedControlWardGLTF()`, and `buildControlWardInstance()` in `public/js/engine/models.js` (preloaded in `preloadCommonModels()`, cloned via `SkeletonUtils.clone()`, normalized via skeleton-updated vertex `Box3` scaling to `~1.35m` height grounded at `y = 0`, per-instance material cloning with subtle team tinting, `Idle1` `AnimationMixer`, and `preserveSharedAssets = true`).
  - Updated `EntityManager.placeWard()` (`public/js/engine/entities.js`) to ground wards via `getGroundHeight(x, z)` with team-colored ground glow ring (`#0ac8b9` / `#e84057`), tip gem, `AnimationMixer` update/cleanup in `EntityManager.update()` / `resetToInitial()`, and intact procedural cylinder fallback if the GLB fails to load.
- **Verification**:
  - Verified live via headless Microsoft Edge CDP against `http://127.0.0.1:8080/` (`0` console/page errors, `0` HTTP `>=400` responses, visual inspection at `1280x720` & `1920x1080`, 5v5→Practice mode switch portrait reset, banner stack non-overlap, Valorant vs crossover kill skull gating, and Blue/Red `vision_ward.glb` + forced-404 fallback).

## Phase 19 — Ground Hunter Pets Rework, Skye X Map Dots, Minimap Fog of War, Reveal Glow Shader, Knock-up Physics & Phoenix X Rebirth (2026-12-05)
- **Hunter Pets Rework (`public/js/config/agents_marksman_mage_support.js`, `public/js/engine/abilities.js`, `public/js/engine/vfx.js`)**:
  - Updated **Gekko Q (`gekko_wingman`)**, **Fade C (`fade_prowler`)**, and **Skye Q (`skye_wolf`)** (Fade's only pet; Fade Q is Seize) to share Raze's Boom Bot (`this.boomBots`) ground-hunter pipeline: forward detection cone (`searchCone` visible for local caster, turns red on lock), `+15%` chase speed boost (`chaseSpeedMult: 1.15`), `1.0m` vertical hop (`jumpHeight: 1.0`) over a `0.45s` wind-up delay (`explodeDelay: 0.45`), and each pet's own AoE damage/CC payoff (Wingman concuss `2.0s`, Prowler nearsight `2.4s`, Trailblazer concuss `1.8s`).
  - Kept each pet's distinct GLB/procedural model, per-pet animations, voice/SFX hooks, duration ring clearing, wall-bounce support (`bounceWalls: true` on Wingman), and enemy gunfire destructibility via `getEnemyTargets`.
- **Skye X Seekers on Minimap & Expanded Map (`public/js/ui/hud_ui.js`, `public/js/config/agents_marksman_mage_support.js`)**:
  - Rendered alive allied `skye_seeker` entities (`pr.petType === 'skye_seeker' && pr.team === p.team`) as glowing green dots (`#22c55e`) on both `#minimap-canvas` and `#expanded-minimap-canvas` after champion icons so they remain clearly visible until each seeker terminates.
- **Minimap & Team Fog of War (`public/js/engine/game.js`, `public/js/engine/entities.js`, `public/js/engine/abilities.js`, `public/js/ui/hud_ui.js`)**:
  - Reworked `GameEngine.isUnitVisibleToTeam` + `_isVisionLineBlocked` so enemy champions never appear on the minimap/expanded map unless seen by an allied champion (`CHAMP_VISION_RANGE = 38m` with unobstructed `raycastMapWalls`, smokes, ability walls, brush, and stealth), an allied Stealth Ward (`14m` with LOS), an allied turret (`TURRET_RANGE` with LOS), or an active reveal effect (`revealedUntil`, `glowingUntil`, `sovaGlowUntil`, Fade E/X, Sova C/E/X, Skye E/X, Killjoy E turret lock-on).
  - Separated 3s brush-attack reveal (`brushRevealedUntil`, triggered only when attacking from brush/stealth) from `revealedUntil` True Sight so open-lane gunfights no longer trigger false global reveals or through-wall glow outlines; hid hit-target HP HUD (`_updateHitTargetHp`) when an enemy enters Fog of War; fixed `player_state` sync and preserved 11.5m minion lane aggro (`entities.js`).
- **Reveal Glow Visual Redesign (`public/js/engine/vfx.js`, `public/js/engine/game.js`, `public/js/engine/entities.js`, `public/js/engine/abilities.js`)**:
  - Redesigned `createTargetGlowOutline(2.05, 0.65, 0xff4655)` + added `updateTargetGlowOutline` with a sculpted humanoid silhouette, custom GLSL Fresnel Rim + unified world-Y scrolling scanline pulse `ShaderMaterial` (`depthTest: false`, `AdditiveBlending`, `renderOrder: 998`), and animated ground sonar ring (`renderOrder: 997`) visible through walls while revealed on enemy champions (excluding allies) and practice dummies across all reveal abilities.
- **Knock-up Rework (`public/js/engine/abilities.js`, `public/js/engine/game.js`, `public/js/engine/entities.js`, `public/js/engine/bot_ai.js`, `public/js/ui/hud_ui.js`, `public/js/config/agents_tank_assassin.js`)**:
  - Added unified `applyKnockup` & `_onKnockupLanded` used by Breach X (`knockup: true`) and all `cc === 'knockup'` paths: launches targets `6.0m` high (`velY ≈ 16.02`) and pushes them `8.0m` horizontally away from the impact origin using ground-level `resolveSweptWallCollisions(..., { y: 0 })` to prevent wall tunnelling at high altitude.
  - Locked movement, jumping, weapon firing, reloading, ability casting, Sova/Jett ult shots, Skye channel, Steve rod, summoner spells, active items, dashing, recalling, bot AI, and expanded-map targeting while `knockup` is active, and applies a `2.0s` Stun + `2.0s` Slow (`48%`) upon landing.
- **Phoenix X — Run It Back (`public/js/config/agents_tank_assassin.js`, `public/js/engine/abilities.js`, `public/js/engine/vfx.js`, `public/js/engine/game.js`, `public/index.html`, `public/css/styles.css`)**:
  - Increased Run It Back (`phoenix.abilities.X`) duration to `12.0s`, returning Phoenix to the X anchor at **100% full HP** (`healOnReturn: 1.0`) both when killed (`tryInterceptDeath`, covering both active anchor and 0.5s expiry return channel) and when the `12s` duration expires (`pendingTeleports` marked `isPhoenixReturn: true` so rebirth cannot be cancelled).
  - Added `spawnPhoenixRebirthTeleport` VFX (departure burst, flame travel beam + trail, twin rebirth pillars, spreading fire wings, ground rings, rising embers) and `#fx-phoenix-tp` fiery screen flash while preserving `#fx-ult-border.ult-phoenix` and `X_return` voice/announcements.
- **Verification**:
  - Verified all 21 JS ES modules parse/import cleanly and tested every feature live in headless Microsoft Edge CDP against `http://127.0.0.1:8080/` (Practice Mode + 5v5 Bot Mode), including re-verified regression fixes (`brushRevealedUntil` open-lane/ally non-glow, Phoenix death-during-expiry-channel interception, Sova E dummy reveal, knockup summoner/ult/item locks, pet wall-adjacent spawn, unified scanline shader); `0` console errors, `0` page errors, `0` HTTP >=400 errors.

## Phase 18 — Per-Agent Neural Voice Casting, Expressive Prosody & Anti-Mud Studio DSP (2026-12-05)
- **Voiceover Overhaul (`public/assets/audio/champions/<id>/*.mp3`, `public/js/engine/audio.js`)**:
  - Regenerated all **404** champion voiceline MP3s across all **31** champions (`27` Valorant agents + `4` crossovers) using **31 distinct, English-intelligible `edge-tts` neural voices** matched to each agent's Valorant Wiki text description (nationality/accent, gender, age, and vocal personality — zero voice-actor cloning, zero Riot audio reference).
  - Preserved all exact filenames, manifest counts (`CHAMPION_VOICE_MANIFEST`), and docx/crossover line texts verbatim.
  - Replaced mispronouncing non-multilingual voices (`es-US-PalomaNeural` -> `en-US-AvaMultilingualNeural` for Reyna, `uk-UA-OstapNeural` -> `en-CA-LiamNeural` for Sova, `zh-CN-XiaoxiaoNeural` -> `zh-CN-XiaoyiNeural` for Sage, `en-NG-AbeoNeural` -> `en-KE-ChilembaNeural` for Veto) so every agent delivers crisp English diction alongside character-matched timbre.
  - Added per-line expressive prosody (`rate`, `pitch`, `volume` differentials plus target loudness tiers: `-15.0 dB` `X_ally`/`X_enemy` Ultimates, `-15.6 dB` `X_kill`/`X_hit`/`X_caught` payoffs, `-17.0 dB` standard `select`/`C`/`Q`/`E`, `-18.0 dB` calm utility/heal/recon lines).
  - Fixed offline `ffmpeg` studio mastering (`48 kHz`, `160 kbps` mono): peak-detected silence trimming (`-60 dB`, `45ms`/`65ms` breath margins + `12ms` smooth fade-in so initial consonants are never chopped and sample-0 never clicks), pre-saturation gain staging, gentle dynamic compression (`makeup=1.15–1.20` preserving `8.5–17 dB` vocal crest factor), dual-layer `-8%`/`-21%` shadow echo for Omen, metallic comb + `58 Hz` tremolo vocoder for KAY/O, hollow speaker + `-24%` sub-layer for Freddy, `-14%` mutated sub-layer for Veto, `8ms` canister resonance mask filter for Viper, separate `grit_commander` / `seismic_brawler` chains for Brimstone / Breach, cosmic shimmer for Astra/Waylay/Iso, and two-pass target loudness normalization with `alimiter` (`limit=0.84`, `level=disabled`) to prevent clipping.
  - Refactored `AGENT_VOICE_FX` and `SoundEngine._playVoiceBuffer()` (`public/js/engine/audio.js`) with `mastered: true`, `rate: 1.0` (avoiding redundant runtime resampling), and per-agent `reverb` weights so runtime WebAudio routes mastered champion MP3s straight through safety compression and clean spatial `_chamberIR` / `_arenaIR` acoustics without extra highpass/lowpass/waveshaping double-filtering (while preserving the full mastering chain for unmastered Announcer & Ping assets).

### Phase 18 Per-Agent Voice Spec Table (All 31 Champions)

| Agent | Wiki / Character Description Source | Chosen `edge-tts` Voice | Base Prosody (`rate` / `pitch` / `vol`, Ult delta) | Offline `ffmpeg` DSP & Runtime `AGENT_VOICE_FX` |
|---|---|---|---|---|
| **Phoenix** | Valorant Wiki: UK (Peckham, London), male, ~20s, brash, cocky, fiery charisma | `en-GB-RyanNeural` | `+6%` / `+2Hz` / `+6%` (Ult: `+8%/+5Hz/+14%`) | `bright_punch`: 100Hz HP, 180Hz +2.4dB, 3kHz +3.4dB, warm grit (`tanh 0.84`) \| Runtime: `clean`, `reverb: 0.18`, `gain: 1.14` |
| **Jett** | Valorant Wiki: South Korea, female, early 20s, fast, sarcastic, hyperactive | `en-HK-YanNeural` | `+9%` / `+5Hz` / `+6%` (Dash `+13%`, Ult `+11%/+8Hz/+14%`) | `bright_airy`: 115Hz HP, 3.1kHz +3.2dB, 6.5kHz +2.2dB, crisp (`tanh 0.88`) \| Runtime: `clean`, `reverb: 0.16`, `gain: 1.12` |
| **Reyna** | Valorant Wiki: Mexico, female, ~30s, ruthless, proud, sassy empress | `en-US-AvaMultilingualNeural` | `-5%` / `-5Hz` / `+6%` (Ult: `-3%/-2Hz/+14%`) | `reyna_empress`: 95Hz HP, 185Hz +3.4dB, 2.65kHz +3dB, smoky rasp (`tanh 0.80`), 32ms slap \| Runtime: `shadow`, `reverb: 0.24`, `gain: 1.14` |
| **Raze** | Valorant Wiki: Brazil (Bahia), female, ~20s, loud, vibrant, explosive | `pt-BR-ThalitaMultilingualNeural` | `+7%` / `+4Hz` / `+8%` (Ult: `+9%/+7Hz/+16%`) | `bright_punch`: 100Hz HP, 180Hz +2.4dB, 3kHz +3.4dB, punch grit (`tanh 0.84`) \| Runtime: `clean`, `reverb: 0.18`, `gain: 1.14` |
| **Yoru** | Valorant Wiki: Japan (Tokyo), male, ~20s, moody, arrogant, rebellious | `ko-KR-HyunsuMultilingualNeural` | `+1%` / `-4Hz` / `+6%` (Ult: `-2%/-6Hz/+14%`) | `yoru_rift`: 95Hz HP, 160Hz +3dB, 2.8kHz +3.4dB, grit (`tanh 0.80`), 26/52ms rift tail \| Runtime: `shadow`, `reverb: 0.24`, `gain: 1.14` |
| **Neon** | Valorant Wiki: Philippines (Manila), female, ~19–20s, sharp-tongued, hyper-fast | `en-PH-RosaNeural` | `+9%` / `+4Hz` / `+6%` (Sprint `+13%`, Ult `+11%/+7Hz/+14%`) | `electric_crisp`: 120Hz HP, 3.2kHz +3.4dB, 6kHz +2.2dB, snap (`tanh 0.84`) \| Runtime: `clean`, `reverb: 0.16`, `gain: 1.12` |
| **Iso** | Valorant Wiki: China, male, ~20s–30s, calm, methodical, quiet analytical fixer | `zh-CN-YunyangNeural` | `-4%` / `-4Hz` / `+6%` (Ult: `-2%/-1Hz/+14%`) | `prism_clean`: 95Hz HP, 175Hz +2.6dB, 2.7kHz +2.8dB, 24ms prism shimmer \| Runtime: `cosmic`, `reverb: 0.20`, `gain: 1.12` |
| **Waylay** | Valorant Wiki: Thailand, female, ~20s–30s, focused, strict, radiant speedster | `en-SG-LunaNeural` | `+6%` / `+2Hz` / `+6%` (`X_enemy`: `-2%/+3Hz/+14%` deliberate beat) | `prism_bright`: 110Hz HP, 200Hz +2dB, 3.1kHz +3.2dB, 22ms prism tail \| Runtime: `cosmic`, `reverb: 0.19`, `gain: 1.12` |
| **Sova** | Valorant Wiki: Russia, male, ~30s–40s, stoic, honorable, calm archer | `en-CA-LiamNeural` | `-5%` / `-6Hz` / `+6%` (Ult: `-3%/-3Hz/+14%`) | `warm_baritone`: 90Hz HP, 155Hz +3.2dB, 2.65kHz +2.8dB, warm (`tanh 0.84`) \| Runtime: `clean`, `reverb: 0.20`, `gain: 1.14` |
| **Breach** | Valorant Wiki: Sweden, male, ~35s–45s, loud, brash, booming heavy-metal brawler | `en-IE-ConnorNeural` | `+2%` / `-9Hz` / `+8%` (Ult: `+4%/-6Hz/+16%`) | `seismic_brawler`: 85Hz HP, 155Hz +4dB, 2.3kHz +3.6dB, punchy grit (`tanh 0.72`) \| Runtime: `radio`, `reverb: 0.18`, `gain: 1.16` |
| **Skye** | Valorant Wiki: Australia, female, ~30s, rugged, protective pack leader | `en-AU-NatashaNeural` | `+2%` / `-3Hz` / `+6%` (Ult: `+4%/+0Hz/+14%`) | `earthy_warm`: 95Hz HP, 190Hz +2.8dB, 2.7kHz +3dB, light grit (`tanh 0.84`) \| Runtime: `clean`, `reverb: 0.18`, `gain: 1.14` |
| **KAY/O** | Valorant Wiki: Future Combat Robot, male-coded, utilitarian, automated, grim | `en-US-SteffanNeural` | `-2%` / `-7Hz` / `+6%` (Ult: `-5%/-9Hz/+14%`) | `kayo_robot`: 110Hz HP, 160Hz +2dB, 460Hz -3dB, 1.55kHz +4dB, 5/9/15ms comb + 58Hz tremolo vocoder \| Runtime: `robot`, `reverb: 0.16`, `gain: 1.16` |
| **Fade** | Valorant Wiki: Turkey, female, ~30s, dark, gothic, brooding, sharp nightmare-weaver | `en-ZA-LeahNeural` | `-6%` / `-7Hz` / `+6%` (Ult: `-9%/-9Hz/+14%`) | `fade_shadow`: 90Hz HP, 180Hz +3.4dB, 4.5kHz -1.8dB, 44ms shadow tail, rasp (`tanh 0.78`) \| Runtime: `shadow`, `reverb: 0.28`, `gain: 1.16` |
| **Gekko** | Valorant Wiki: USA (Los Angeles), male, ~20s, laid-back, warm indie-crew vibe | `en-US-BrianMultilingualNeural` | `+4%` / `-1Hz` / `+6%` (Ult: `+6%/+2Hz/+14%`) | `warm_clean`: 95Hz HP, 175Hz +2.2dB, 2.8kHz +2.8dB, warm (`tanh 0.88`) \| Runtime: `clean`, `reverb: 0.16`, `gain: 1.12` |
| **Tejo** | Valorant Wiki: Colombia, male, ~40s–50s, veteran tactical operator, calm authority | `en-US-AndrewMultilingualNeural` | `-5%` / `-7Hz` / `+6%` (Ult: `-3%/-4Hz/+14%`) | `tactical_comms`: 105Hz HP, 175Hz +2.4dB, 2.75kHz +3dB, grit (`tanh 0.82`) \| Runtime: `radio`, `reverb: 0.16`, `gain: 1.14` |
| **Brimstone** | Valorant Wiki: USA (Baltimore), male, ~50s, gruff, gravelly veteran commander | `en-US-ChristopherNeural` | `-5%` / `-11Hz` / `+8%` (Ult: `-3%/-8Hz/+16%`) | `grit_commander`: 80Hz HP, 135Hz +4.2dB, 2.25kHz +3.2dB, gravelly drive (`tanh 0.70`) \| Runtime: `radio`, `reverb: 0.17`, `gain: 1.18` |
| **Viper** | Valorant Wiki: USA, female, ~30s–40s, cold, ruthless, calculating, masked chemist | `en-US-AriaNeural` | `-7%` / `-6Hz` / `+6%` (Ult: `-10%/-8Hz/+14%`) | `mask_viper`: 165Hz HP, 3.9kHz LP, 1.22kHz +4.5dB, 8ms canister resonance, grit (`tanh 0.78`) \| Runtime: `mask`, `reverb: 0.20`, `gain: 1.16` |
| **Omen** | Valorant Wiki: Unknown phantom entity, male-coded, deep, haunted, distorted echo | `en-US-EricNeural` | `-12%` / `-15Hz` / `+6%` (Ult: `-15%/-17Hz/+14%`) | `omen_shadow`: dual-layer `-8%` main + `-21%` time-aligned shadow sub-layer, 58/125ms echo, `tanh 0.78` \| Runtime: `shadow`, `reverb: 0.34`, `gain: 1.18` |
| **Astra** | Valorant Wiki: Ghana (Accra), female, ~20s–30s, bright, expressive astral guardian | `en-NG-EzinneNeural` | `+2%` / `+2Hz` / `+6%` (Ult: `+4%/+5Hz/+14%`) | `astra_cosmic`: 95Hz HP, 210Hz +2.4dB, 5.4kHz +2.6dB shimmer, 34/68ms cosmic echo \| Runtime: `cosmic`, `reverb: 0.30`, `gain: 1.14` |
| **Harbor** | Valorant Wiki: India, male, ~30s, warm-hearted, adventurous, heroic | `en-IN-PrabhatNeural` | `0%` / `-4Hz` / `+6%` (Ult: `+2%/-1Hz/+14%`) | `warm_baritone`: 90Hz HP, 155Hz +3.2dB, 2.65kHz +2.8dB, warm (`tanh 0.84`) \| Runtime: `clean`, `reverb: 0.22`, `gain: 1.14` |
| **Clove** | Valorant Wiki: Scotland, youthful non-binary, mischievous, bubbly, casual | `en-GB-LibbyNeural` | `+5%` / `+3Hz` / `+6%` (Ult: `+7%/+6Hz/+14%`) | `bright_clean`: 105Hz HP, 210Hz +1.8dB, 3.2kHz +3dB airy sparkle \| Runtime: `cosmic`, `reverb: 0.20`, `gain: 1.12` |
| **Miks** | Valorant Wiki: Croatia, male, ~25s–30s, acoustic/bass-frequency maestro | `en-US-RogerNeural` | `+3%` / `-2Hz` / `+6%` (Ult: `+5%/+1Hz/+14%`) | `bass_groove`: 80Hz HP, 135Hz +3.8dB sub-bass, 2.9kHz +3.2dB, warm (`tanh 0.84`) \| Runtime: `clean`, `reverb: 0.20`, `gain: 1.14` |
| **Sage** | Valorant Wiki: China, female, ~30s, calm, wise, compassionate, serene healer | `zh-CN-XiaoyiNeural` | `-6%` / `-4Hz` / `+6%` (Heal `-9%`, Ult `-4%/-1Hz/+14%`) | `serene_warm`: 95Hz HP, 220Hz +2.2dB, 2.6kHz +2.2dB, 5.5kHz +1.6dB clean \| Runtime: `clean`, `reverb: 0.22`, `gain: 1.12` |
| **Killjoy** | Valorant Wiki: Germany, female, ~20s, exuberant, nerdy, quick-witted engineer | `en-US-EmmaMultilingualNeural` | `+7%` / `+5Hz` / `+6%` (`X_enemy`: `-1%/+4Hz/+14%`) | `bright_clean`: 105Hz HP, 210Hz +1.8dB, 3.2kHz +3dB crisp \| Runtime: `radio`, `reverb: 0.15`, `gain: 1.12` |
| **Chamber** | Valorant Wiki: France, male, ~35s, suave, dapper, smug perfectionist | `en-GB-ThomasNeural` | `-5%` / `-4Hz` / `+6%` (Ult: `-3%/-1Hz/+14%`) | `velvet_baritone`: 90Hz HP, 165Hz +3dB, 2.6kHz +2.8dB velvet clarity \| Runtime: `clean`, `reverb: 0.20`, `gain: 1.14` |
| **Deadlock** | Valorant Wiki: Norway, female, ~30s, stoic, pragmatic, fiercely disciplined | `en-GB-SoniaNeural` | `-4%` / `-5Hz` / `+6%` (Ult: `-7%/-7Hz/+14%`) | `tactical_comms`: 105Hz HP, 175Hz +2.4dB, 2.75kHz +3dB, cold grit (`tanh 0.82`) \| Runtime: `radio`, `reverb: 0.16`, `gain: 1.14` |
| **Veto** | Valorant Wiki: Senegal, male, ~35s, composed, intimidating radivore mutant | `en-KE-ChilembaNeural` | `-5%` / `-8Hz` / `+6%` (Ult: `-8%/-10Hz/+14%`) | `veto_mutant`: main + `-14%` mutated sub-harmonic layer, 145Hz +3.6dB, `tanh 0.80` \| Runtime: `cosmic`, `reverb: 0.24`, `gain: 1.18` |
| **Steve** | Crossover (Minecraft): sturdy blocky melee warrior | `en-AU-WilliamMultilingualNeural` | `-3%` / `-5Hz` / `+6%` (Ult: `-1%/-2Hz/+14%`) | `warm_baritone`: 90Hz HP, 155Hz +3.2dB, 2.65kHz +2.8dB, `tanh 0.84` \| Runtime: `clean`, `reverb: 0.18`, `gain: 1.14` |
| **Mario** | Crossover (Super Mario): Italian-accented energetic hero | `it-IT-GiuseppeMultilingualNeural` | `+6%` / `+7Hz` / `+8%` (Ult: `+8%/+10Hz/+16%`) | `bright_punch`: 100Hz HP, 180Hz +2.4dB, 3kHz +3.4dB \| Runtime: `cute`, `reverb: 0.14`, `gain: 1.12` |
| **Freddy** | Crossover (FNAF): eerie deep hollow animatronic bear | `en-US-GuyNeural` | `-14%` / `-17Hz` / `+6%` (Ult: `-17%/-19Hz/+14%`) | `freddy_animatronic`: `-10%` formant + `-24%` sub-layer, 860Hz +4.2dB speaker box, 8/22ms comb, `tanh 0.72` \| Runtime: `animatronic`, `reverb: 0.22`, `gain: 1.18` |
| **Kirby** | Crossover (Kirby): cute high-pitched cheerful pink puffball | `en-US-AnaNeural` | `+6%` / `+12Hz` / `+6%` (Ult: `+8%/+15Hz/+14%`) | `kirby_cute`: `+7%` bright formant lift, 140Hz HP, 3.6kHz +3.2dB sparkle \| Runtime: `cute`, `reverb: 0.14`, `gain: 1.10` |

## Phase 17 — Chamber X (Tour De Force) 3D GLB Viewmodel & Third-Person Weapon (2026-12-05)
- **Tour De Force GLB Asset (`public/assets/models/chamber/tour_de_force.glb`)**:
  - Added the uploaded Tour De Force 3D sniper model (`9.45 MB`, `27` meshes / `282,374` triangles, `4` PBR materials `Black` / `LightYellow` / `Gold` / `White`, `0` embedded textures).
- **First-Person & Third-Person Integration (`public/js/engine/models.js`, `public/js/engine/game.js`)**:
  - Added `loadTourDeForceMesh()` using `getCachedSpecialProp('chamber_tour_de_force', 'chamber/tour_de_force.glb', ...)` with `rotation.y = -Math.PI / 2` (pointing `-X` barrel forward down `-Z`), `Box3`-based `1.24m` length normalization (`maxZ = 0.25`), `preserveSharedAssets = true`, PBR `envMapIntensity`/`roughness` tuning, and `FP_WEAPON_PROFILES.tour_de_force` framing (`basePos: [0.215, -0.180, -0.42]`, `rGrip: [-0.010, -0.060, -0.055]`, `lHand: [-0.004, -0.056, -0.34]`) so both Chamber's right trigger hand (suit cuff, gold cufflink, fingers on pistol grip) and left forend hand (gold watch, fingers under forend) grip the GLB cleanly.
  - Preloaded and cached the GLB in both `preloadCommonModels()` and `preloadAgentGLB('chamber')`; extracted `buildProceduralTourDeForceBody()` as an immediate/404-safe procedural fallback in `attachTourDeForceBody()` (with `gunBody.parent` detach guard) and aligned `flash.position` (`(0, 0.020, -0.995)` from normalized `Box3` barrel tip) and `muzzleOrigin` in `tryFireWeapon()` directly to the FP `flash` transform so muzzle flash and golden tracer beam originate at the barrel bore.
  - Blocked stowed base-gun reload input/animation (`reloadWeapon()`, `equipChamberTourDeForce()`, and `_updateCameraAndHUD()`) while `chamberUlt` is active, and wired `'tour_de_force'` into `createFirstPersonWeapon(..., false)` and `setRigWeapon(..., gunId)` (`gunWorldScale = 0.96`, `position.z = 0.10`) plus `_updateChampions()` (`c.chamberUlt?.active ? 'tour_de_force' : c.gunId`) and `player_state` sync (`chamberUltActive`), so other players see Chamber holding the Tour De Force GLB in third person during X and cleanly revert on X end, Q Headhunter swap, death/respawn, and champion swap.
- **Verification (Edge CDP against `http://127.0.0.1:8080/`)**:
  - `tour_de_force.glb` and all modified JS modules returned HTTP `200` and loaded with `0` console errors, `0` page errors, and `0` HTTP `>=400` responses.
  - Verified live in Practice Mode as Chamber (level 6): casting X equips the 27-mesh GLB in Chamber's visible suit hands, firing decrements 5->0 ammo with muzzle flash/tracer centered at the barrel tip and recoil (`reloadWhileUlt: false`), scoping in/out toggles `fov` (`30.1` <-> `84.9`) and `#fx-chamber-scope`, firing the 5th shot/casting Q/dying & respawning/swapping champions cleanly restores the normal gun, forced-404 GLB interception preserves the 27-mesh procedural fallback with `0` JS errors, and a live 2-tab online WebSocket room verified remote `chamberUltActive` third-person weapon sync (`tour_de_force` <-> `spectre`).

## Phase 16 — Gekko Q/E/X 3D Creature GLBs, 40m Radius (Reyna C / Gekko E / Fade E) & Valorant Ability Icons (2026-12-05)
- **Gekko Creature GLB Models (`public/assets/models/gekko/`, `public/js/engine/models.js`, `public/js/engine/vfx.js`, `public/js/engine/abilities.js`, `public/js/engine/game.js`)**:
  - Copied and integrated the 3 uploaded creature GLBs: `thrash.glb` (`391.5 KB`, animated shark baby with `'Walk Forward In Place'` mixer clip) for **Gekko X** (`gekko_thrash`), `wingman.glb` (`1.76 MB`) for **Gekko Q** (`gekko_wingman`), and `dizzy.glb` (optimized from `8.58 MB` to `1.55 MB` by resizing oversized `2048x2048` PNG textures to `512x512`) for **Gekko E** (`gekko_dizzy`).
  - Wired all 3 GLBs into both world pets/projectiles (`createPetMesh` + `gekko_dizzy` cast orb in `abilities.js`) and first-person held ability props (`createFirstPersonAbilityProp` in `models.js`), with `Box3` scaling/grounding/centering, forward-facing world orientations (`rotY: 0` for world Thrash which natively faces `+Z`; `rotY: -Math.PI / 2` for world Wingman and Dizzy which natively face `+X`), `THREE.AnimationMixer` updates for Thrash, procedural mesh fallbacks if GLB loading fails, `preloadCommonModels()` + `preloadAgentGLB('gekko')` warm caching, `onCancel` disposal for cancelled `delayedCasts` in `clearAll()`, and shared-asset disposal protection in `_disposeObject()`.
- **40m Effect Radius (`public/js/config/agents_marksman_mage_support.js`, `public/js/engine/abilities.js`)**:
  - Increased effect radius to **40m** for **Reyna C (`Ánh Nhìn Hư Vô / Leer`)** (`blindRadius: 40.0`, `width: 40.0`), **Gekko E (`Dizzy`)** (`radius: 40.0`, `detectRange: 40`), and **Fade E (`Ám Ảnh / Haunt`)** (`revealRadius: 40.0`, `radius: 40.0`), updated their Vietnamese descriptions, added 40m ground telegraph reticles, scaled ring VFX to 40m, and fixed `fade_haunt` so its configured damage applies alongside its 40m reveal.
- **Valorant Ability & Passive PNG Icons (`public/assets/icons/abilities/`, `public/js/config/agents.js`, `public/js/config/agents_tank_assassin.js`, `public/js/config/agents_marksman_mage_support.js`, `public/js/ui/hud_ui.js`, `public/js/ui/lobby_ui.js`, `public/js/main.js`, `public/css/styles.css`)**:
  - Extracted 109 matched PNG icons (107 active abilities + 2 passives: Astra `Passive_Astral Form` and Jett `Passive_Drift`) from `valorant_all_ability_icons.zip` into `public/assets/icons/abilities/<agent>/<slug>.png`, matching by ability name (handling swapped slot keys such as Deadlock C/E and Harbor Q/E).
  - Kept emoji icons for crossover champions (`steve`, `mario`, `kirby`, `freddy`), Harbor C (`Thác Đổ / Cascade`, no matching PNG in zip; zip contains `Storm Surge` instead), and the 25 Valorant passives without `Passive_*` PNGs.
  - Added `isAbilityIconImage()`, `renderAbilityIconHTML()`, and `preloadAbilityIcons()` in `agents.js` and rendered image icons across HUD passive/ability slots, ability hover tooltips, and lobby skill cards.
- **Verification (`verify_phase16.py` via Edge CDP)**:
  - All 11 ES modules imported cleanly with `0` console/JS exceptions and `0` HTTP `>=400` responses; all `112` new assets (`3` GLBs + `109` PNGs) returned HTTP `200`.
  - Verified Lobby & HUD icons + tooltips (Gekko, Jett, Harbor, Steve), Gekko Q/E/X first-person and in-world GLB rendering + forced-404 runtime fallback integrity, `delayedCasts` `clearAll()` cleanup, and exact `40m` radius hit/miss boundaries (`39.5m` hit vs `40.5m` miss) + `80x80` ground reticles for Reyna C, Gekko E, and Fade E.

## Phase 15 — Structure Socket Centering (Turrets/Inhibitors/Nexuses) & Breach/Fade X 24m Rolling Wave Rework (2026-12-05)
- **Structure socket centering (`public/js/engine/map.js`, `public/js/engine/entities.js`)**:
  - Measured all 30 GLB ground sockets via unlit orthographic renders and re-centered all 22 `TURRET_DEFS`, all 6 `INHIB_DEFS`, and both `NEXUS_DEFS` (`blue_nexus`, `red_nexus`), using symmetric red-side mirrors on the 4 flat `Merged_materials_filled_ground` blue spots (`b_top_2`, `b_bot_1`, `b_nex_1`, `b_nex_2`).
  - Added dark-stone `socketSeal` discs on inhibitors (`radius 3.45–3.95`) and `nexusSeal` (`radius 4.95–5.45`) on Nexuses to seal irregular octagonal GLB cut-out sockets; updated `LANE_WAYPOINTS` (ending at `(-93.5, 92.5)` / `(93.5, -93.5)` within `8.5m` of each Nexus so lane waves always enter `11.5m` minion aggro range) to align wave spawns/paths and Nexus aggro endpoints with the centered structures.
  - Because `setSolidStructures`, `createClippedTurretRangeGeo`, `isInTurretRange`, and minimap rendering read from `entities.turrets`/`inhibs`/`nexuses` `.pos`, structure collision, turret attack range rings, bot/minion routing, and minimap icons remain synced.
- **Breach `[X]` & Fade `[X]` 24m rolling wave (`public/js/config/agents_tank_assassin.js`, `public/js/config/agents_marksman_mage_support.js`, `public/js/engine/vfx.js`, `public/js/engine/abilities.js`)**:
  - Increased Breach `[X]` (`Rolling Thunder`) and Fade `[X]` (`Nightfall`) effect width, VFX width, and Vietnamese skill descriptions to **24m**.
  - Reworked Fade `[X]` (`Nightfall`) to share Breach `[X]`'s `slam_ground` cast animation, `0.45s` ground warning telegraph, and 5-crest `spawnBreachRollingThunder` rolling ground wave (`speed: 26`, `castDelay: 0.45`), using translucent `NormalBlending` purple (`#7e22ce` / `#a855f7`) waves, crimson-red (`#ef4444`) inner cores/border, and a `24m`-wide `nightmarePool` radial decal (preventing additive white-out saturation) while preserving Fade's Reveal (`6s`), Fragile, and Nearsight (`6s`) effects and Breach's Knockup (`velY = 8.0`) and Stun (`2.5s`).
- **Verification (`verify_phase15.py` & `reverify_phase15.py` via Edge CDP)**:
  - All 6 modified ES modules imported cleanly with `0` console/JS exceptions and `0` HTTP >=400 responses.
  - Verified structure collision push-out, turret range checks, before/after 3D socket screenshots, Practice Mode live ult casts (straight & diagonal casts across `24m`: `-11.2m/0m/+11.2m` hit, `+13.5m`/`+15.5m` outside `24m` missed), 5v5 Bot Mode wave/turret combat, all 6 lane-team end-of-lane minion Nexus aggro/damage, and Breach knockup/stun + Fade reveal/fragile/nearsight.

## Phase 14 — Tank/Crossover Stat Boosts, Tactical Minimap Smoke & Omen X Targeting, Teleport Dots, Practice Reset & Shop Prewarm (2026-12-04)

- **Stat boosts & Freddy rebalance (`public/js/config/agents_tank_assassin.js`, `public/js/config/agents_crossover.js`):**
  - Boosted `hp`, `hpLvl`, `armor`, `armorLvl`, `mr`, `mrLvl` by `+20%` (`×1.2`) across all `role: 'tank'` champions (`breach`, `clove`, `phoenix`, `veto`, `kayo`, `harbor`).
  - Boosted `steve` (`role: 'tank'`) by `+60%` (`×1.6`) across `hp`, `hpLvl`, `armor`, `armorLvl`, `mr`, `mrLvl` (`1136` HP, `188.8` hpLvl, `68.8` armor, `7.52` armorLvl, `57.6` MR, `3.28` mrLvl).
  - Boosted `mario` (`role: 'mage'`) by `+30%` HP/hpLvl (`871` HP, `145.6` hpLvl) and `+20%` Armor/MR base & per-level (`45.6` armor, `4.8` armorLvl, `42` MR, `2.22` mrLvl).
  - Rebalanced `freddy`: base HP `×1.3` (`890.5`), `hpLvl +140` (`254`), base armor & MR `×1.3` (`49.4` / `44.2`), base AD `+20` (`90`), and reduced `X` (`Đêm Kinh Hoàng`) `adRatio` by 10 percentage points (`1.4 -> 1.3`, description updated to `+130% AD`).
- **Single-smoke & Minimap Targeting (`public/js/config/agents_marksman_mage_support.js`, `public/js/engine/abilities.js`, `public/js/ui/hud_ui.js`, `public/js/engine/game.js`):**
  - Converted `brimstone.abilities.E` and `miks.abilities.E` from `multi_smoke` (`count: 2`) to single-charge `smoke` (`1` smoke per cast/charge) and enforced `count = 1` in `AbilitySystem`.
  - Updated `omen.abilities.X` (`Từ Cõi Bóng Tối`) range & tooltip from `55m` to `80m`.
  - Casting any smoke ability (`brimstone E`, `miks E`, `omen E`, `viper Q`, `clove E`, `harbor Q`, `jett C`, `astra E`) or `omen X` for the local human player opens `#expanded-map-overlay` in minimap targeting mode with a `#ffffff` range circle (`60m` for smokes, `80m` for Omen X), desaturated/greyed exterior outside the range ring, hover preview, click-outside rejection, and charge-free cancel via `Esc`, right-click, or re-pressing the ability key. Bots retain automatic targeting.
- **Teleport Destination Dots (`public/js/ui/hud_ui.js`):**
  - Added `_collectLocalTeleportDots()` and champion-colored dot rendering on both `#minimap-canvas` and `#expanded-minimap-canvas` for the local player's own teleport anchors/channels/aims (`yoru E`, `chamber E`, `phoenix X`, `waylay E`, `veto C`, `omen C`, `omen X`), excluding enemy teleport anchors.
- **Practice Mode Reset & Map Caching (`public/js/engine/game.js`, `public/js/engine/entities.js`, `public/js/engine/map.js`):**
  - Started Practice Mode with `0` pre-spawned dummies (`Triệu hồi Bù nhìn` spawns dummies on demand).
  - Cached parsed Summoner's Rift GLB (`riftResolvedCache`), ground textures (`_cachedGroundAndMini`), and minimap image (`_cachedMinimapImg`) for fast re-entry without re-downloading.
  - Reset all Practice entities (`clearDummies()`, `resetToInitial()`, `abilities.clearAll()`) when exiting Practice Mode so subsequent sessions start clean.
- **Shop UI & Image Prewarm (`public/js/ui/shop_ui.js`, `public/js/main.js`):**
  - Preloaded shop item/gun icons at startup (`preloadShopImages()`) and prewarmed/reused cached item tiles, class-set tiles, recommended cards, and weapon cards (`shopUI.prewarm()`), eliminating image load delay when opening the shop in-game.
- **Hardening & edge-case fixes (`abilities.js`, `game.js`, `hud_ui.js`, `shop_ui.js`):**
  - Grounded destination collision resolution (`y = 0`) in `_computeSafeTargetPos` and snapped `unit.pos.y` on 0-delay `blink`; cleaned up `pendingTeleports`, `thrownProjectiles`, and `activeDashes` in `_clearUnitUltStates(c, true)` on champion swap; guarded `_onKeyDown` during minimap targeting so non-minimap abilities cannot fire behind the expanded map modal; kept the minimap targeting range ring strictly `#ffffff` during out-of-range warnings; closed Shop/Scoreboard/HUD overlays cleanly on `destroy()` / `resetPracticeMap()`; and reset `#shop-class-bar` / `#shop-stat-filters` `.active` states on `ShopUI.init()`.
- **Verified (Edge CDP E2E):** Startup shop prewarm (`116/116` images), config/in-game Lv1/Lv5 stats, Practice `0`-dummy init & exit reset + cached re-entry, reused Shop DOM (`128/128` images) + filter reset across matches, all 8 smoke abilities (`60m` white border & greyed exterior pixel check, outside-click reject, non-map key guard, key/RMB cancel, single-smoke landing), Omen `X` (`80m` hover/airborne-safe landing/champion-swap cancel), local teleport dots (`yoru E` moving orb tracking, `chamber E`, `phoenix X`, `waylay E`, `veto C`, `omen C`, enemy exclusion), 5v5 Bot Mode auto-cast smoke bypass, 2-client online WebSocket sync (`brimstone E` smoke & `omen X` teleport `targetPos`), and `0` console/page/HTTP errors.

## Phase 13 — Original GLB Fountain Spawn/Respawn, Blue Fountain Completion & Detailed Rear Sanctuary Statues/Arches (2026-12-04)
1. **Removed Procedural 3D Fountain & Unblocked Original GLB Fountain Alcoves (`map.js`):**
   - Removed the procedural `fGrp` 3D fountain platform, 5-step staircase, obelisk, 6 rune columns, and glowing pool overlay on both Blue and Red sides so champions spawn and stand directly on the original `summoners_rift.glb` carved stone fountain dais.
   - Carved both fountain corners (`x < -103, z > 103` and `x > 103, z < -103`) out of `borderCliffMesh`, `cragInst`, boundary stone pillars, and invisible perimeter walls so border geometry no longer slices across the fountain steps or dais.
2. **Exact GLB Fountain Spawn/Respawn Heightmap & Sanctuary Alcove Collision (`map.js`, `game.js`, `abilities.js`):**
   - Updated `FOUNTAIN_POS` to `blue: (-116.2, 116.2)` and `red: (116.2, -116.2)` and updated `blueOffsets` / `redOffsets` in `game.js` so all 5 team spawn slots sit squarely on the flat upper GLB dais (`y = 2.25m` Blue, `y = 1.80m` Red).
   - Replaced the linear fountain ramp approximation in `getGroundHeight()` with pre-sampled `0.5m` (`37×37`) bilinear height grids (`BLUE_H_B64`, `RED_H_B64`) baked directly from `summoners_rift.glb` (`1.03m` / `0.84m` mid-stair, `2.25m` / `1.80m` flat deck), and updated `abilities.js` teleports (`blink`, `teleport`, `pendingTeleports`) to ground cleanly to `getGroundHeight`.
   - Added seam-free `getFountainAlcoveTeam` / `resolveFountainAlcoveCollision` inside `resolveCircleCollisions` and `isPointInsideWall` (`map.js`) with an open stair corridor (`113.5 <= d <= 116.2, |p| <= 2.60`) transitioning smoothly into a `4.15m` circular dais boundary centered at `(±116.8, ∓116.8)` (eliminating the `d = 112.5` stair-edge snap while keeping champions cleanly on the GLB dais).
3. **Completed Blue Fountain Base/Arches & Upgraded Both Rear Guardian Statues (`map.js`):**
   - Upgraded `fTex.masonry` to a 512×512 weathered mossy ashlar stone texture harmonized to `summoners_rift.glb` stone/moss tones, sealed Blue fountain's missing rear/side void gaps with solid stone terraces, coping curbs, and a stepped apron under the Blue Shopkeeper barrels.
   - Aligned Blue's 3 pointed Gothic arches (`addGothicArch`), outer pinnacle buttress towers, and deep curved rear stone apse wall (`lz = -21.8`) to fully enclose the broken/hollow GLB arch piers and rear shards; built a full-scale 360° sculpted Dark-Fantasy Guardian Statue (`10.4m` tall, `6.4m` wide) with multi-tiered rune pedestal, pleated 3D rear cloak, dorsal spine armor, 3-tier Gothic pauldrons (front & back), articulated arms with beveled elbow couters, and hovering cyan palm orbs.
   - Upgraded Red's Guardian Statue & arches with a fitted octagonal pedestal plinth (`lx = -1.3`), multi-fold 360° sculpted rear cloak, dorsal spine armor, rear hood/cowl, rear pauldron/under-shoulder seals, warm palm embers above the statue's actual hands (`(-4.95, -10.15)` and `(2.35, -10.15)`), solid rear apse backing, and shared stepped stone parapet, mossy cliff outcrops, pine silhouettes, flanking sanctuary braziers, and front/rear `PointLight` illumination on both sides.
4. **Verification:**
   - Verified live in headless Microsoft Edge via CDP against `http://127.0.0.1:8080/` in both Practice Mode and 5v5 Bot Mode: all JS modules parsed and loaded with `0` console/page/HTTP errors; all 5 Blue & Red spawn slots landed flush on the GLB dais (`2.25m` / `1.80m`, `pushed: false`); walking across the stair-side seam had zero snap (`maxSeamJump = 0.354m` = input step) and climbing the stairs tracked `0.01 -> 0.09 -> 0.68 -> 1.50 -> 2.23 -> 2.25m` up to `(-119.2, 2.25, 119.2)`; die & respawn (`applyDamage` -> `handleChampionDeath` -> `_updateChampions`), Recall `[B]`, and Summoner `teleport` all landed at `(-116.2, 2.25, 116.2)` with full HP/MP; fountain heal (`100 -> 141.3 HP`, `50 -> 74.3 MP`), Shop buy (`doran_blade`), and `canShop` range checks passed; 5v5 bots descended both fountains cleanly and retreated back up the stairs to `(-115.93, 2.25, 115.93)` to heal; and before/after visual screenshots across front, top, 3/4, close-up, and rear angles confirmed visual completeness.

---

## Phase 12 — Yoru E Teleport Rift VFX/Flash/SFX, Yoru C Dormant Place & Release, and Skye C Equip-to-Hold-Channel Heal (2026-12-04)
1. **Yoru `[E]` Gatecrash Teleport Visuals, Screen Distortion & Spatial SFX (`agents_tank_assassin.js`, `vfx.js`, `abilities.js`, `audio.js`, `game.js`, `index.html`, `styles.css`):**
   - Enabled `tpDarkness: true` (`tp-blue` inward-closing rift vignette) on Yoru `E` and added `#fx-yoru-tp` arrival flash/distortion overlay + brief FOV pulse (`yoruTpFlashUntil`) for the local player.
   - Added `ElementalVFX.spawnYoruTeleportRift()` spawning angle-oriented, crossed vertical dimensional rift portals & bursts at both departure and arrival positions plus a dual-layer cyan/cobalt tether beam and particle streak between them.
   - Upgraded `SoundEngine._playChampionAbilitySfx()` (`yoru` + `kind === 'blink'`) with spatial dimensional rift snap SFX (computed via minimum distance from old/new positions) alongside the existing `E_tp` voiceline, and updated Yoru `E`'s concise ability description.
2. **Yoru `[C]` Fakeout Dormant Placement (Right-Click) & Re-Press `[C]` Release (`agents_tank_assassin.js`, `abilities.js`, `game.js`, `hud_ui.js`, `audio.js`):**
   - Preserved Left-Click immediate clone run; added Right-Click while `[C]` is equipped (`placeDormant`) with a ground placement reticle preview (`_yoruClonePreviewMesh`) to place a stationary dormant clone (`20s` expiry, anchor ring underfoot) facing the aimed direction.
   - Re-pressing `[C]` releases the dormant clone forward without double-charging mana or resetting cooldown, transitions the clockwise gold duration ring (`setAbilityActiveDuration`) from the dormant window to the `3.0s` run duration (and clears cleanly on expiry/detonation/champion swap via `activeAbilityEffects` reset), displays `THẢ` in the HUD slot, and syncs `placeDormant` / `releaseDormant` over `ability_event` (with a guard preventing phantom clone spawns if `releaseDormant` arrives with no active dormant clone); bots retain immediate launch behavior.
3. **Skye `[C]` Regrowth Equip-to-Hold-Channel (`agents_marksman_mage_support.js`, `abilities.js`, `vfx.js`, `game.js`, `hud_ui.js`, `index.html`, `styles.css`):**
   - Removed `'skye_heal'` from `isInstantCastAbility` so pressing `[C]` equips the `skye_totem` FP prop without casting, spending mana, or starting cooldown; re-pressing `[C]`, recalling (`startRecall`), or switching weapons (`buyWeapon`) cancels the equip cleanly.
   - Holding Left Mouse runs `startSkyeHealChannel()` -> heals nearby injured allied champions (`0.25s` ticks splitting pool only among injured allies with accurate pool drain) with 3D `createSkyeChannelAura` + `spawnSkyeHealTether` VFX, FP totem channeling animation, clockwise gold slot border, and `#skye-channel-bar-wrap` duration/pool HUD bar; releasing Left Mouse, casting another ability (`Q`/`E`/`X`), recalling, CC, death, or exhausting the `5s` duration/pool runs `stopSkyeHealChannel()`, deducting mana and starting cooldown on end and relaying `skyeHealStop` over `ability_event`. Bots keep auto-cast (`isAutoChannel: true`).
4. **Verification:**
   - Verified live in headless Microsoft Edge via CDP against `http://127.0.0.1:8080/` in Practice Mode across Yoru `E` (orb, `tp-blue` channel, `E_tp` voice + spatial `blink` SFX call, arrival rift/tether/flash/FOV pulse/lethality buff), Yoru `C` (LMB immediate run, RMB dormant placement, `[C]` release with no double mana/CD, dormant shot detonation, remote `releaseDormant` guard, champion-swap ring clear), and Skye `C` (equip-only, re-press `[C]` cancel, weapon-switch cancel, LMB hold channel + injured-only heal split with full-HP ally nearby + aura/HUD/gold ring, LMB release stop + delayed mana/CD, `Q` interrupt stop, 5s full-duration auto-stop, bot auto-cast & remote `skyeHealStop` handling) with `0` console errors, `0` JS exceptions, and `0` HTTP `>=400` responses.

---

## Phase 11 — Docx-Accurate Agent Voicelines, Randomized C/Q/E & Ally/Enemy X, Punch/Reverb Voice Mastering, Coin-Spend Shop SFX & 5s Single-Use Shop Undo (2026-12-04)
1. **Docx-Accurate Champion Voicelines & Randomized C/Q/E + Ally/Enemy X (`public/assets/audio/{champions/*,announcer,ping}/*.mp3`, `audio.js`, `abilities.js`, `game.js`):**
   - Regenerated all 431 original English TTS voiceover MP3s (22 Announcer lines, 5 Tactical Ping lines, and 404 champion lines across all 31 champions): all 27 Valorant agents strictly match the user's `VALORANT COMPLETE VOICE LINE DATABASE` docx (including swapping Phoenix's `Q` Hot Hands / `E` Curveball lines to match League of Valorant's bindings and Yoru's post-ult `X_kill` lines), and the 4 crossovers (`steve`, `mario`, `freddy`, `kirby`) now have 3 varied C/Q/E cast lines each plus Ally/Enemy `X` lines.
   - Added `CHAMPION_VOICE_MANIFEST` and non-repeating random selection in `SoundEngine.playChampionVoice()` so C/Q/E abilities with multiple voicelines pick randomly on cast.
   - Wired Ally vs Enemy `X` Ultimate split (`X_ally` vs `X_enemy`) and `SFX only` enforcement for enemy C/Q/E skills via `_isEnemyUnit()` / `isEnemy` in `abilities.js`, gated ally-only post-ult lines (`X_return`, `X_exit`, `X_survived`) so enemies don't hear them, and wired contextual event hooks (`E_tp`/`C_tp`, `X_return`, `X_exit`, `X_kill` for `jett`/`chamber`/`neon`/`reyna`/`raze`/`brimstone`/`omen`/`yoru`/`iso`, `X_cancel`, `E_spotted`, `E_hit`, `X_hit`, `C_trigger`/`Q_trigger`, `X_caught`/`X_miss`/`X_enemy_caught`, `X_survived`).
2. **Stronger, Punchier, Rhythmic & Reverberant Voice Mastering (`audio.js` + TTS Prosody):**
   - Retuned TTS synthesis cadence (`-10%` to `+6%` rate, `+25%–32%` volume, beat-separated punctuation for word-by-word emphasis) across all champions, announcer, and pings.
   - Upgraded `SoundEngine._playVoiceBuffer()` with synthesized stereo chamber & arena `ConvolverNode` impulse responses (`_chamberIR`, `_arenaIR`), chest punch (`lowshelf @ 165Hz`), syllable emphasis (`peaking @ 2850Hz`), warm tube saturation (`_voiceDriveCurve`), dedicated vocal `DynamicsCompressorNode` with clean non-clipping headroom, and fuller `'radio'` / `'mask'` / `'shadow'` / `'cosmic'` / `'arena'` chains.
3. **Money-Spending Shop SFX (No Spoken Shopkeeper Voice) (`audio.js`):**
   - Removed `_playShopVoice()` and shop voice MP3 preloading; replaced `playShopOpen`, `playShopBuy`, `playShopSell`, `playShopUndo`, and `playShopError` with synthesized metallic coin-clink, pouch-drop, and transaction SFX (`_coinClink`).
4. **5-Second Single-Use Shop Undo (`game.js`, `shop_ui.js`):**
   - Replaced unlimited `shopUndoStack` with single-transaction `lastShopUndo` (`expiresAt: performance.now() + 5000`) covering item buys (including recipe component restoration to exact slots), gun purchases, elixirs, trinkets (no-op if already equipped), and `sellItem()` refunds; clears immediately after one undo, after 5s expiry, or on leaving Fountain outside Practice Mode, with a live `HOÀN TÁC (5.0s)` countdown in `ShopUI` and active-slot count check (`filter(Boolean)`) so null slots after sell/swap don't falsely disable `#btn-shop-buy`.
5. **Verification:**
   - Verified in headless Microsoft Edge via CDP against `http://127.0.0.1:8080/`: all `458` audio assets (`431` voice MP3s, `26` weapon/reload WAVs, `monster_attack.mp3`) returned HTTP 200 and decoded cleanly with non-silent PCM; all changed JS modules parsed cleanly with 0 console/page/HTTP errors; live Shop E2E passed (buy, multi-buy single undo, slot-swap `btn-shop-buy` active-slot fix, duplicate-trinket no-op, recipe upgrade restore, sell+undo, gun+undo, 5.0s countdown/expiry, non-practice leave-fountain undo clear); and voice DSP + contextual hooks (`raze`/`brimstone`/`omen`/`yoru` `X_kill`, `skye`/`gekko`/`killjoy`/`omen` hooks, enemy SFX-only & ally-only post-ult gating) passed.

---

## Phase 10 — Standing-Only Agent Preview, Tactical Combat UI Overhaul & Mandatory Player Name Gate (2026-12-04)
1. **Removed Agent Pose Selection (`index.html`, `lobby_ui.js`, `styles.css`):**
   - Removed `#preview-anim-bar` (`Đứng`, `Chạy`, `Nhảy`, `Hạ gục`) and `previewAnimMode` state/listeners; the Lobby 3D preview now always renders the champion in the standing (`idle`) pose (`alive: true, moving: false, inAir: false, velY: 0, position.y = 0`).
2. **Removed Default Name `Duong404` & Enforced Mandatory Player Name Gate (`index.html`, `main.js`, `lobby_ui.js`, `network.js`):**
   - Removed all `Duong404` pre-filled values and fallbacks across `#home-player-name`, `#lobby-name-input`, `main.js`, and `lobby_ui.js`.
   - Added `clearStaleDefaultNames()` on startup (`main.js`) to purge any stale saved `Duong404` / `Dương404` (raw or JSON-nested) and legacy player-name entries in `localStorage` so the name field always starts empty (`""`), updated `?room=` invite prompt text when locked, and handled `pageshow` bfcache restoration.
   - Locked and guarded all home menus and game modes (`#btn-mode-bot`, `#btn-mode-practice`, `#btn-mode-online`, `#home-room-code`, `#btn-home-join`, `#btn-open-howto`, `#btn-open-settings`) plus all lobby controls (`#btn-start-match`, room create/join/copy/switch/ready/leave, `#lobby-room-input`, `#roster-search`, `#roster-class-filter`, agent tiles, summoner spells, `#btn-lobby-howto`, `#btn-lobby-settings`) with `.name-locked` click-to-prompt + input shake until a non-empty player name is entered.
   - Added a pending-send queue in `NetworkClient.send()` (`network.js`) for messages dispatched while WebSocket is still connecting, and synced `set_name` / `select_agent` before online `start_match`.
3. **Tactical Combat UI Overhaul & Layout/Zero-Error Polish (`index.html`, `styles.css`):**
   - Upgraded Home, Lobby, Loading cards, In-Game HUD (`match-score-pill`, `net-pill`, `practice-toolbar`, `hud-chat-box`, `hud-stats-panel`, `hud-center-core`, `hud-items-panel`, `hud-weapon-panel`, `minimap-frame`), and Modals to a sharper Valorant × Hextech tactical aesthetic (obsidian/crimson/gold/cyan palette, chamfered bevelled buttons & panels, `.stage-ring` + corner reticles on the 3D preview stage, readable armored disabled buttons, single-line team slots, scrollbar-free 5-class roster grid, and fixed HUD stats/shop/gold wrapping).
   - Added an inline SVG `<link rel="icon">` in `index.html` to eliminate `/favicon.ico` 404 console errors.
4. **Verification:**
   - Verified in headless Microsoft Edge via CDP against `http://127.0.0.1:8080/` (with stale `localStorage` seeded to `Duong404`/`Dương404`, empty/whitespace & `Enter` blocking, 2-tab online room creation/join via `?room=` + `Enter` + real-time roster sync, lobby name-clear full gate, standing-only Jett & Steve previews, scrollbar-free roster/detail layout, and Practice Mode HUD launch): `0` console errors, `0` page errors, and `0` HTTP >=400 network failures.

---

## Phase 9 — English Valorant-Styled Voiceovers, Center Expanded Map Ping [M], Freddy Q/X Lock & Single-Hit Consumption, Clockwise Active-Duration Gold Borders & Fixed Held Ability Props (2026-12-04)
1. **All-English Voiceovers Styled After Valorant Agents (`public/assets/audio/{announcer,shop,ping,champions/*}/*.mp3`):**
   - Regenerated all 192 original MP3 voiceover files in English: 22 LoL-style Arena Announcer lines (`en-GB-SoniaNeural`), 10 Shopkeeper lines (`en-GB-RyanNeural`), 5 Tactical Ping lines (`en-US-AndrewNeural`), and 155 champion voicelines (`select`, `C`, `Q`, `E`, `X` across all 31 champions) cast with per-agent accents, pitches, pacing, and personalities matching each Valorant agent & crossover character (keeping all dialogue original).
2. **Center Expanded Map Overlay for Pinging (`keybinds.js`, `index.html`, `styles.css`, `hud_ui.js`, `game.js`):**
   - Added `expandMap: 'KeyM'` keybind (`[M]`) toggling `#expanded-map-overlay` (`#expanded-minimap-canvas`, `560×560`) in the center of the screen, automatically releasing pointer lock and clearing held movement/fire inputs (`keysDown`, `mouseDownLeft`, `mouseDownRight`) so the player can click anywhere on the Rift to ping (`default`, `danger`, `missing`, `omw`, `assist` quick-select bar + `Right-Click` danger + modifier keys), blocking `[M]` while Settings modal is open, and closing cleanly on `[M]` (restoring pointer lock), `[Esc]`, backdrop click, or opening Shop/Chat/Scoreboard.
3. **Freddy Q & X Empowerment Locking + Single-Hit Consumption (`abilities.js`, `game.js`, `hud_ui.js`):**
   - Locked Freddy's `[Q]` (`freddy_q_buff`) and `[X]` (`freddy_ult`) while their empowerment is active (`KHÓA`) so they cannot be double-cast and do not start cooldown prematurely.
   - Added `consumeFreddyQ` so `[Q]` empowers strictly **1** landed melee strike (or unlocks and starts cooldown on 5s expiry/death), matching `[X]` (`consumeFreddyX`) on both claw hits and `[E]` Jumpscare dashes.
4. **Clockwise Yellow Active-Duration HUD Borders (`abilities.js`, `hud_ui.js`, `styles.css`, `game.js`):**
   - Added `setAbilityActiveDuration` / `clearAbilityActiveDuration` across all timed abilities (including Fade `E`/`X`, Waylay `X`, Omen `C`/`X`, Iso `X` miss shield, buffs, smokes, walls, zones, traps, turrets, seekers, anchors, ults, Freddy `Q`/`X`, Steve shield/apple/ult, etc.) and rendered `.ab-duration-ring` (`conic-gradient` outer gold border sweeping clockwise from 12 o'clock), keeping the outer gold border un-dimmed even when `.no-mana` or `.no-charges` is active and clearing it immediately on early destruction, trap trigger, pet detonation, teleport cancel, or Phoenix `X` death-intercept.
5. **Fixed Held Ability Props (`models.js`, `game.js`):**
   - Set `noSpin: true` by default in `createFirstPersonAbilityProp` and removed continuous Y-axis `pivot.rotation.y` spinning on `fpEquippedAbilityRig` and `fpAbilityRig` so equipped abilities remain fixed on the holding hand without rotating.
6. **Verification:**
   - Verified all 192/192 regenerated English MP3 voice files decode cleanly in Edge `OfflineAudioContext` (`0` errors, `0` silent tracks) and passed live headless Edge CDP E2E tests + visual screenshot inspection on `http://127.0.0.1:8080/` covering `[M]` map open/input-clear/ping/close (`KeyM` & `Esc` & Settings guard), fixed non-spinning equipped ability props, clockwise yellow active-duration borders (including Fade `E`/`X`, Waylay `X`, Omen `X`, `no-charges` Brimstone `E`, and early clear on Phoenix `X` intercept / Reyna `C` / Raze `C` / Harbor `Q` / Chamber `C` / Skye `X`), Freddy `Q` & `X` lock/1-hit/dash/cooldown/timeout behavior, `0` console errors, and `0` page errors.

---

## Phase 8 — Full Game Voiceover (LoL Announcer, Shopkeeper, Ping Wheel), Realistic Weapon Acoustics & 31-Champion Voiceline-Synced Ability SFX (2026-12-04)
1. **LoL Announcer, Shopkeeper & Ping Voicelines (`public/assets/audio/{announcer,shop,ping}/*.mp3`, `audio.js`, `entities.js`, `game.js`, `shop_ui.js`, `hud_ui.js`, `index.html`, `styles.css`):**
   - Generated 22 original Vietnamese LoL-style announcer voicelines (`match_start`, `minions_spawn`, `first_blood`, `kill_enemy`, `ally_slain`, `you_slain`, `double_kill`, `triple_kill`, `quadra_kill`, `pentakill`, `shutdown`, `assist`, `turret_destroyed`, `inhib_destroyed`, `drake_spawn`, `drake_slain`, `drake_soul`, `baron_spawn`, `baron_slain`, `turret_warn`, `victory`, `defeat`) with arena reverb, priority interruption, and non-overlapping queue.
   - Added 10 Vietnamese Shopkeeper voicelines + anvil/coin/cocking SFX in `shop_ui.js` & `game.js` (`shop_open`, `buy_item_1..3`, `buy_legendary`, `buy_gun`, `sell_item`, `undo_purchase`, `no_gold`, `out_of_fountain`).
   - Added 5 LoL Ping voicelines + chimes (`default`, `danger`, `missing`, `omw`, `assist`) plus a hold-`[Z]` LoL Radial Ping Wheel (`#ping-wheel`), color-coded 3D ping beacons & minimap ripples, and minimap `Right-Click` (`danger`) / `Alt+Click` (`missing`) / `Ctrl+Click` (`omw`) / `Shift+Click` (`assist`).
2. **Realistic Weapon & Reload Acoustics (`public/assets/audio/weapons/*.wav`, `audio.js`, `game.js`):**
   - Synthesized 26 physical-acoustic 24kHz WAV assets (Friedlander blast wave, suppressed baffle dispersion, metallic bolt/pump foley, and Summoner's Rift canyon early reflections) with 2–3 randomized variants per gun (`spectre`, `phantom`, `chamber_q`, `chamber_ult`, `bucky`, `judge`, `ares`, `odin`, `neon_ult`) and 4 mechanical reload tracks (`reload_smg`, `reload_rifle`, `reload_lmg`, `reload_bucky`), routed through a WebAudio `DynamicsCompressorNode` master bus with playbackRate micro-variation, low-ammo click cue, and spatial distant gunfire (`<= 22m`).
3. **31-Champion Voicelines & Skill-Synced Ability SFX (`public/assets/audio/champions/<id>/*.mp3`, `audio.js`, `abilities.js`, `lobby_ui.js`, `game.js`):**
   - Generated 155 original character voicelines (5 per champion: `select`, `C`, `Q`, `E`, `X`) across all 31 champions with per-agent WebAudio voice DSP (`robot`, `animatronic`, `shadow`, `cosmic`, `radio`, `mask`, `cute`, `clean`), Lobby selection voice preview, and Practice Mode swap voice.
   - Upgraded `SoundEngine.playAbility` & `playAbilityEquip` with champion-tailored layered SFX synced to every skill & voiceline (`abilities.js` passing full `{ agentId, slotKey, abKind, isLocal, dist }` context without repeating voicelines on DoT ticks).
4. **Phase 8 Audit & Refinement Fixes (`audio.js`, `abilities.js`, `game.js`, `entities.js`, `shop_ui.js`):**
   - Fixed remote ability SFX & `playMonsterRoar` spatial distance culling/attenuation (`<= 48m` skills, `<= 65m` ultimates, `<= 30m` monster roars) so distant bots/camps never play at full local volume.
   - Preloaded all 22 weapon WAV variants cleanly (removing stale alias keys from `WEAPON_VARIANTS` to eliminate 6× 404 preload misses), added tactile shell/bolt foley, `playWeaponEquip` when swapping owned guns, reload playback-rate/lock sync to weapon reload duration, and spatial remote gunfire on `shoot_event` & special weapons.
   - Expanded `_playChampionAbilitySfx`, `playAbilityEquip`, and `AGENT_VOICE_FX` to cover all 31 champions × `C/Q/E/X` individually (including `kayo`, `clove`, `skye`, `breach`, `brimstone`, `viper`, `harbor`, `phoenix`, `deadlock`, `tejo`, `killjoy`, `veto`, `omen`, `fade`, `reyna`, `yoru`, `waylay`, `astra`, `iso`, `freddy`, `kirby`, `steve`, `mario`), boosted voiceline clarity & combo cadence (`1050ms` cross-slot), fixed missing `_audioCtx` / `dist` sites in `abilities.js`, cancelled `#ping-wheel` cleanly on `Esc`/`Shop`/`Chat`, and added Shopkeeper error voice on right-click sell outside Fountain.
5. **Verification:**
   - Verified 219/219 audio files decode cleanly in Edge `AudioContext` (`0` errors, `0` silent tracks) and live Practice Mode Edge CDP E2E across all 31 champions + 6 guns + shop + ping wheel + dummy spawn (`191/191` audio HTTP requests `200`, `0` console errors, `0` page errors, `0` HTTP >=400 errors).

---

## Phase 7 — Valorant Ability Fidelity, 1st/3rd-Person Props & Animations, Wall/Projectile Physics, Ult Borders, Boss VFX, 31-Avatar Dark-Fantasy Map & 5v5 Scaling (2026-12-04)
1. **R1 Valorant-Accurate Abilities, VFX, Timings, 3rd-Person `castAnim` & Concise Descriptions (`agents_*.js`, `abilities.js`, `vfx.js`, `models.js`, `game.js`):**
   - Fixed Killjoy E (`kj_turret`) 150° cone firing, Phoenix X timeout return, Steve X `hpFlat`, Miks C `healApRatio`, Sova C `sova_drone`, Chamber X `calcCooldown`, KAY/O E `dmgType`, Reyna C burst, Harbor Q Cove `hp`, Mario Q `koopa_shell`, targeted/sky-drop smokes & Astra Q, `veto.C` / `waylay.Q` / `tejo.X` alignment, and Freddy instant-cast Q/X.
   - Added bespoke ability VFX, `castAnim` 3rd-person animations with UE elbow twist-bone safety, transparent `_calcSkillDmg`, and concise lore-free descriptions across all 31 champions.
2. **R2 First-Person Ability Props, Exclusive Ult Viewmodels & Agent-Matched FP Hands (`models.js`, `agents_crossover.js`, `game.js`):**
   - Added `AGENT_FP_HAND_STYLES` for all 31 champions and bespoke `createFirstPersonAbilityProp` models across all 62 `fpProp` references (`0` generic sphere fallbacks, including `mario_fire`, `mario_shell`, `kirby_star`, `kirby_tomato`, `freddy_claw`).
   - Built Valorant-accurate `Showstopper` (Raze X), `Tour De Force` (Chamber X), `Headhunter` (Chamber Q), `Sova Bow`, `Neon Overdrive` hands, `Jett Blade Storm` knives, and Steve Rod/Apple/Shield, plus full `agent` wiring & clean base-gun restore on death/respawn.
3. **R3 Wall Alignment, Bullet/Projectile Blocking & No Pass-Through (`map.js`, `abilities.js`, `game.js`, `bot_ai.js`):**
   - Fixed Three.js `+Y` rotation inverse (`worldToWallLocal` / `wallLocalToWorld`), `isPointInsideWall`, `(pos.y || 0) < 3.2` static gating vs dynamic wall `height`, min-penetration & `prevPos` anti-tunneling in `resolveCircleCollisions`, and `resolveSweptWallCollisions` with plain-object stepping (eliminating Edge 158 V8 JIT `Vector3` aliasing) across dashes, knocks, pulls, bots, and player movement.
   - Updated Neon C (`yawSnap + Math.PI/2`, `blockBullets: false`), Iso C horizontal dir, solid wall spawn pushout, and 3D OBB / Harbor Q Cove blocking for hitscan bullets, non-piercing ability projectiles (`Deadlock X`, `Raze X`, `Neon Q`), and `kirbyOrbs`.
4. **R4 Ultimate Duration Screen Borders (`index.html`, `styles.css`, `game.js`, `abilities.js`):**
   - Added `#fx-ult-border` + 16 `.ult-*` CSS borders + `.ult-expire-red`, explicit `marioUltUntil`, and `_clearUnitUltStates` cleanup on death, respawn, and champion swap.
5. **R5 Baron, Dragon & Baron Minion Buff (`entities.js`, `vfx.js`):**
   - Enhanced Baron & Drake visuals, added Baron purple lightning orb (`createBaronLightningOrb`) and Dragon fireball (`createDragonFireball`), and scaled Baron-empowered minions to `1.3×` with a grounded purple ring underfoot.
6. **R6 Lobby Icons & Dark Fantasy Map Upgrade (`public/assets/avatars/{veto,clove,miks,tejo,waylay}.png`, `agents.js`, `index.html`, `lobby_ui.js`, `map.js`, `entities.js`):**
   - Added 5 locally rendered `192×192` GLB portraits to `OFFICIAL_AVATAR_IDS` and updated roster labels to `31` / `Xạ thủ (6)`.
   - Applied hollow-wall cliff patching (`buildHollowWallPatches` instanced/merged rock cores & tapered cliff-skirt buttresses, tucked perimeter crags), dark-fantasy lighting/river/brushes/cliff props, and 22 gothic turret plinths while preserving `map_nav.js` layout byte-for-byte.
7. **R7 5v5 Stats & Progressive Scaling (`agents_*.js`, `stats.js`, `entities.js`, `game.js`):**
   - Added `asLvl` across all 31 champions, normalized crossover LoL 5v5 tiers, fixed Lich Bane `baseStats.ad`, and implemented progressive wave scaling for minions plus match-time scaling (`base*` preserved across respawns + `maxHp` network sync) for jungle camps, Drake, and Baron.
8. **Verification (R8 Compliant):**
   - Gate 1 & Gate 2 passed (`0` failures, `0` console errors, `0` page errors across Practice Mode and 5v5 Bot Match; no `git push`, no packages installed into repo, no Riot copyrighted assets).

---

## Phase 6 — 25-Point Map, Loading Screen, Mechanics, Combat Scaling, HUD & LoL Item Passive Overhaul (2026-11-27)
1. **Map Collision Seal, Boundary Walls, 2026 LoL Brushes & Outward Jungle Facing (`map_nav.js`, `map.js`, `entities.js`):**
   - Flood-filled 651 enclosed Rift terrain cliff pockets, added 2m outer map seal (`|x|>=118 || |z|>=118`), raised raycast ceiling to `10m`, and set `FrontSide` on solid cliff meshes to eliminate see-through underside clipping.
   - Added 10m invisible map perimeter walls + stone pillars (`bBound = 118.2`), clamped `resolveCircleCollisions`, updated `BRUSH_ZONES` to the 2026 LoL layout (`24` zones), centered Krugs (`±21, ±86`) & Wolves (`∓61, ±25`), and applied outward `homeYaw` across all 14 `JUNGLE_CAMP_DEFS`.
   - Toned down Drake emissive glow (`envMapIntensity: 0.62`, `emissiveIntensity: 0.14`, `bossAura` opacity `0.10`).
2. **LoL-Style Pre-Match 5v5 Loading Screen & FPS/Range Optimization (`index.html`, `styles.css`, `main.js`, `keybinds.js`, `game.js`, `entities.js`):**
   - Added `#screen-loading` displaying both 5v5 rosters & live `0% -> 100%` load bar until Rift GLB + all match champion GLBs + shader compile complete.
   - Added configurable `#set-fps` (`60 / 120 / 144 / 165 / 240 / 0`, defaulting to `240` FPS in `DEFAULT_SETTINGS`).
   - Limited hero vision/render range to `80m` (`camera.far = 115`, `isUnitVisibleToTeam`, minion/camp/champion distance culling).
3. **Adaptive/Dual Gun Scaling, Typed Damage Popups & LoL Items (`stats.js`, `items.js`, `game.js`, `abilities.js`, `hud_ui.js`, `shop_ui.js`):**
   - Unified `stats.js` timestamps onto `_matchTime`, added Adaptive + dual AD/AP gun scaling, Blue Buff `+20%` CDR (`calcCooldown`), Red Buff single-instance `3s` `1% MaxHP/s` True Damage + `15%` Slow, and implemented passives for `randuin`, `frozen_heart`, `thornmail`, `spirit_visage`, `guardian_angel`, `rylai`, `liandry`, `lich_bane`, `deadmans`, `force_of_nature`, `jaksho`, and `shadowflame`.
   - Upgraded `spawnDamagePopup` for typed colors (`#ef4444` Physical, `#a855f7` Magic, `#ffffff` True), smaller left-aligned `.dmg-popup-onhit` procs (`+34`, `+89`), and `20%` larger adaptive `Chí mạng!`.
   - Added HTML5 Drag-and-Drop 6-slot item reordering (`swapItemSlots`) across `#shop-owned-slots` and `#hud-items-grid`.
4. **Ability Equip-to-Cast, 2-Charge Radial Cooldowns & Two-Way Vision Isolation (`abilities.js`, `vfx.js`, `game.js`, `hud_ui.js`):**
   - Non-teleport/non-speed/non-buff abilities equip onto the first-person rig (`equipped`, hiding gun) and cast on Left-Click (`Sova` Bow charges on Right-Click hold & releases from crosshair).
   - Added 2-charge pools (`ensureCharges`) with top-right `#ab-charges-*` badge, clockwise `conic-gradient` radial cooldown (`.cd-mask.radial`), and `.no-charges` dimming across all Smokes, `Raze Q`, and `Omen C`.
   - Enforced two-way sight isolation across opaque Smokes (`depthWrite: true`, `opacity: 0.97`, interior fog `0.38`) and Ability Walls (`_segIntersectsCircleXZ` / `_segIntersectsWallXZ`).
5. **Agent Reworks, Minion/Turret Stats & Viewmodels (`agents_*.js`, `models.js`, `abilities.js`, `entities.js`, `game.js`):**
   - Reduced teleport channel delays to `0.5s`; `Chamber E` set to `0.3s` with `#fx-chamber-tp` golden vignette & particle dissolve.
   - `Raze`: `Q` 2 charges (`verticalLift: 8.45`, `+30%` height); `C` Boom Bot as shootable `250 HP` entity with `4m` `120°` floor cone visible only to Raze, `+15%` chase speed, `0.5s` / `1m` jump detonation (`1m` radius).
   - `Sova`: `Owl Drone` damages each target once & applies `3s` see-through Minecraft-style Glowing outline (`createTargetGlowOutline`).
   - `Neon`: `100` Energy (`Nội năng`), `0`-cost `C` twin `12m` parallel walls forward (`6s`), `E` sprint (`+40%` MS, `5/s` drain, gun hidden, Right-Click `13m` WASD-direction dash & pulls gun immediately), `X` Overdrive (refills Energy, activates `E`, swaps gun for lightning hands shooting continuous on-hit lasers).
   - `Kirby`: basic attack nerfed to `15 + 2/lvl`, `-20%` orb speed (`35.2`) & AS (`2.08`), immune to non-Valorant ally buffs.
   - `Steve` & `Freddy`: upright angled Diamond Sword pose + classic Minecraft chop swing; Freddy right-hand claw framed cleanly above minimap.
   - Minions & Turrets: Melee `180+10/w` HP & `10+2/w` AD; Caster `120+7/w` & `15+2/w`; Cannon `300+30/w` & `30+3/w`; Super `4000+30/w` & `150+15/w`. Turrets `2500` base HP with pre-5:00 Tier-1 `+20%` HP (`3000`) / `+20%` DMG / `-15%` damage taken.
6. **Follow-Up Fixes — Neon `20m` Twin Walls, Pit-Tucked Outward Jungle Camps & Sova Right-Side Bow / Left-Click / `Q` 2-Charge / `X` 3-Shot (`2026-11-27`):**
   - Extended Neon `C` (`Fast Lane`) twin walls from `12m` to `20m` (`wallLen: 20, width: 20` in `agents_tank_assassin.js`).
   - Recalibrated all 14 `JUNGLE_CAMP_DEFS` (`map.js`) + `drakeRune`/`baronRune` + `packOffsets` (`entities.js`) against `NAV_MASK_B64` (`clear2=True` on all 14 camps, Wolves centered at `(-63, 24)` / `(63, -24)` facing outward `homeYaw: 2.35 / -0.78`, Buffs/Raptors/Krugs/Gromp/Drake/Baron all facing cleanly out of pit openings).
   - Updated Sova (`models.js`, `agents_marksman_mage_support.js`, `abilities.js`, `game.js`, `hud_ui.js`): moved Compound Bow to the right side (`0.22, -0.06, -0.38`), switched bow charge/release & shot controls to Left-Click, added `maxCharges: 2` on `Q` (`Shock Bolt`), and converted `X` (`Hunter's Fury`, `sova_ult`) to a 3-shot piercing 70m bow barrage (`3v -> 2v -> 1v -> CD`).
   - Live verified (`http://127.0.0.1:8080/`, `0` console errors): Neon 20m walls (`step_12_shot_1.png`), Sova right-side bow + `Q` 2->1 charges (`step_16_shot_1.png`), and `X` 3-shot countdown returning cleanly to Spectre.
7. **Sky, Jett 30m Q / Glide / 18m Over-Terrain E, Neon Energy Regen & Crit Starburst Icon (`2026-11-27`):**
   - Removed all sky clouds (`cloudsGroup = null`) and replaced the sky dome with a `102m` player-following white (`0xf8fcff`) to light sky-blue (`0x87cefa`) gradient inside `camera.far = 115` (`map.js`).
   - Updated Neon passive energy regeneration to `+2` every `3` seconds (`_neonRegenAcc`, `game.js`, `agents_tank_assassin.js`), retaining `20m` `C` twin walls and `5/s` `E` drain.
   - Updated Jett (`agents_tank_assassin.js`, `abilities.js`, `game.js`): `Q` Updraft height `30m` (`height: 35.5` under `g=21`), Drift passive slows fall (`velY >= -2.2`) when holding `Space` mid-air, `E` Tailwind dashes `18m`, and airborne movement/dashing above `3.2m` flies cleanly over terrain cliffs.
   - Replaced `" Chí mạng!"` text on crit popups with an inline SVG LoL-style orange-red-yellow crit starburst icon (`.crit-burst-icon`) immediately after the crit number (`hud_ui.js`, `styles.css`).
   - Live verified (`http://127.0.0.1:8080/`, `0` console errors): cloudless white-to-sky-blue sky (`step_16_shot_1.png`), Jett 30m Updraft aerial view (`step_16_shot_3.png`), crit popup `"70"` + `.crit-burst-icon` SVG (`step_33_shot_1.png`), and Neon energy drain + `+2` every `3s` (`85 -> 87 / 100`, `final_step_50.png`).
8. **Dark-Fantasy Map/Grass/River, New Sculpted Outer Turrets, Spiked Sharp-Crystal Nexus & Leading Crit Icon (`2026-11-27`):**
   - Converted `C:\Users\Phu Le\Downloads\league_of_legends_red_towerturret.glb` (stripped studio lamp planes, rotated Z-up -> Y-up, scaled to `10.8m` grounded at `y = 0`, authored dark-fantasy Red & Blue PBR/emissive palettes) into `public/assets/models/turret_red.glb` and `public/assets/models/turret_blue.glb` (`ENT_ASSET_VER = 'v=7'`).
   - Enhanced both Nexuses (`entities.js`) with 12 gothic dark-stone & bronze base spikes and a razor-sharp faceted inner core crystal with glowing facet edges (`EdgesGeometry` + `flatShading`).
   - Re-styled stealth brush grass (`getFoliageTextures`, dark shadowed olive-sage reed blades) and river water (deep dark teal-emerald `MeshStandardMaterial` with overcast reflections) and lowered overall map tone/exposure (`0.90`, Rift albedo `0.72, 0.76, 0.73`, overcast slate-blue sky/mist) for a Dark-Fantasy atmosphere (`map.js`, `game.js`).
   - Moved `.crit-burst-icon` SVG **before** the crit damage number (`[icon]69`, `hud_ui.js`, `styles.css`).
   - Live verified (`http://127.0.0.1:8080/`, `0` console errors): HTTP 200 on `turret_blue.glb?v=7` / `turret_red.glb?v=7`, new turrets & spiked sharp-crystal Nexus (`step_14_shot_1.png`), and `<svg class="crit-burst-icon">...</svg>69` crit popup (`step_41_shot_1.png`, `final_step_45.png`).
9. **Live Browser Re-Verification (`http://127.0.0.1:8080/`, 0 console/page errors):**
   - Verified canvas click activation + `#set-fps` (`240`), Neon `C` twin 12m walls (`step_10_shot_1.png`), Neon `E` energy drain (`100 -> 85`) & WASD Right-Click dash restoring Spectre, Neon `X` Overdrive hands (`step_20_shot_1.png`), Raze `Q` `2->1->0` charges + radial CD (`step_24_shot_1.png`), Raze `C` Boom Bot deploy, Sova `E` Right-Click bow charge & fire, Steve upright Diamond Sword (`step_39_shot_1.png`), Freddy raised claw (`step_39_shot_2.png`), Shop Drag-and-Drop (`[0] <-> [1]`), and Dummy on-hit damage popups (`Nashor +34`, `Lich Bane +89`, Dummy HP `100% -> 96.16%`, `final_step_53.png`).

---

## Phase 5 — Full 27-Agent VALORANT Overhaul, Bespoke Bow & Tour De Force, Articulated 3D Pets, Delayed Teleports & Gliding Dashes, PBR FP Hands & Boss Glare Rebalance (2026-11-27)
1. **Roster Update (Removed `cypher` & `vyse` -> 32 Champions):**
   - Removed `cypher` and `vyse` from `agents.js`, `agents_marksman_mage_support.js`, `models.js` (`GLB_AVAILABLE_AGENTS`), `abilities.js`, `vfx.js`, and `index.html` (`32` champions: Chống chịu 7, Xạ thủ 7, Hỗ trợ 6, Pháp sư 6, Sát thủ 6).
2. **MOBA-Balanced 27 Valorant Kits + Bespoke 1st-Person Ability Props (`agents_tank_assassin.js`, `agents_marksman_mage_support.js`, `models.js`, `game.js`):**
   - Rebalanced all 27 Valorant agents for 5v5 MOBA combat based on the 30-Agent PDF & `@VALORANTvn` playlist notes so no kit lacks combat impact.
   - Added bespoke first-person casting props & animations (`createFirstPersonAbilityProp`, `triggerFirstPersonAbilityAnim`).
3. **Sova Compound Tech Bow (`models.js`, `game.js`):**
   - Built `createSovaBowViewmodel()` & `setSovaBowDraw()` matching Sova's metallic silver/navy bow with glowing blue inner bevels, dual sight prongs, circular end-cams, bowstring draw/release animation, and gloved hands across `Q` (Shock Bolt), `E` (Recon Bolt), and `X` (Hunter's Fury).
4. **Chamber Ultimate `[X]` — `Tour De Force` (`models.js`, `abilities.js`, `game.js`, `hud_ui.js`, `index.html`, `styles.css`):**
   - Built `createTourDeForceViewmodel()` (gold/black/white sniper rifle) with **5 bullets**, Right-Click **Golden 3× Sniper Scope** (`#fx-chamber-scope` + `30°` zoom FOV + `0.42×` scoped sensitivity), slow field on champion hit (`spawnChamberSlowField`), and automatic return to primary gun + Ultimate cooldown after shot 5.
5. **Articulated 3D Pets & Crosshair-First Pathing (`vfx.js`, `abilities.js`):**
   - Added `createPetMesh()` for 12 distinct 3D pets (`boombot`, `skye_wolf`, `skye_hawk`, `skye_seeker`, `fade_prowler`, `gekko_wingman`, `gekko_dizzy`, `gekko_thrash`, `yoru_clone`, `sova_drone`, `tejo_drone`, `kj_alarmbot`) with animated wheels/legs/wings/rotors/tails.
   - Fixed pet trajectory so all pets travel straight along player crosshair (`-sin(yaw), -cos(yaw)`), bounce/slide off map walls, and only lock onto enemies entering forward detection cone (`dot >= 0.45`, except Skye `X` global seek).
6. **Multi-Pulse Ground Explosions & Detailed AoE Zones (`vfx.js`, `abilities.js`):**
   - Upgraded `createElementalZone()` with crisp outer boundaries, pulsing danger rings, bubbling acid/lava/devices, and `spawnPulseDetonation()` per-tick shockwaves + Gekko `C` escalating finale blast.
7. **Position-Changing Abilities, Fog Blind & Yoru `X` Proximity (`abilities.js`, `game.js`, `index.html`, `styles.css`):**
   - Added **1.5s channel delay** on teleport/relocation skills (`Omen C/X`, `Veto C`, `Yoru E`, `Chamber E`, `Waylay E`, `Phoenix X` return) plus inward-closing radial darkness -> brightness unlock (`#fx-tp-darkness`, `--tp-open`) for Omen & Veto.
   - Converted mobility dashes (`Jett E`, `Freddy E`, `Waylay Q`, `Raze Q`, `Neon E`, `Mario E`, `Doom Q`, `Kirby X`) into smooth multi-frame gliding physics (`activeDashes`) with 3D wind trails (`spawnDashWindTrail`) and `#fx-dash-wind`.
   - Reworked Blind (`Mù`) & Nearsight (`Thu hẹp tầm nhìn`) to increase atmospheric `scene.fog.density` (`0.17`–`0.21`) + translucent peripheral haze instead of solid screen blackout.
   - Added `#fx-yoru-near` pulsing blue screen-border warning when an enemy Yoru in `[X]` (`yoruUltUntil`) is within `3m`.
   - Guarded `target.buffs` inside `_applyCC` (`abilities.js`) so slow/hinder/concuss hitting non-champion targets never throws `TypeError`.
8. **Upgraded First-Person Gun-Holding Hands & Lobby GLB Caching (`models.js`, `main.js`, `lobby_ui.js`):**
   - Replaced `buildTacticalFPHands()` with `createDetailedFPHands()` + `getTacticalHandPBRTextures()` (512×512 Canvas PBR leather/carbon-weave glove maps, ripstop sleeve textures tinted per agent, articulated fingerless/tucked thumb + fingers wrapped cleanly around every weapon grip with zero receiver clipping).
   - Added Browser `Cache API` (`lov-models-cache-v1`, `v=7`) + startup `preloadCommonModels()`, and removed procedural dummy swap in Lobby (`noFallback: true`).
9. **Toned Down Baron & Blue/Red Buffs (`entities.js`, `map.js`):**
   - Reduced Baron neon purple glow (`0x281136`, `emissiveIntensity: 0.14`, albedo `×0.84`, `bossAura` opacity `0.12`) and softened Blue/Red Buffs (`emissiveIntensity: 0.16`, dimmed pit runes).
10. **Verification Oracle (`http://127.0.0.1:8080/` live browser + visual inspection):**
   - **Verified PASS (0 console/page errors):** Lobby `32` champions (no Cypher/Vyse, direct GLB preview), tucked PBR FP hands holding Spectre (`step_4_shot_1_fp_hands_v2.png`), Sova Compound Tech Bow (`step_6_shot_1_sova_bow_v2.png`), Sova Owl Drone straight down crosshair (`step_6_shot_2_sova_drone_v2.png`), Chamber Tour De Force + Golden 3× Scope (`step_17_shot_1_chamber_ult.png`, `step_17_shot_2_chamber_scope.png`), Gekko Wingman + Mosh Pit AoE, Raze Boom Bot, Omen 1.5s delayed TP + inward-closing darkness (`--tp-open: 17.7% -> 0`), and Jett `#fx-dash-wind` (`opacity: "1"`). Note: automated 5-shot mouse-click depletion on Tour De Force remained untested in the headless webview due to sandbox pointer-lock restrictions (`WrongDocumentError` guard caught safely).

---

## Phase 4 — WebGL Focus: Restored Ancient Fountain, 1.5× Brush Grass, DOOM Scale & Guns, Clearer Bullet Tracers, Always-On Crosshair, Persistent Map Cache, PvP Respawn Fix, Zero-Loss FPS Optimization & 23 HD Valorant Avatars (2026-11-26)
1. **Restored Ancient Fountain ("Bệ Đá Cổ") & Map Polish (`public/js/engine/map.js`, `public/js/engine/abilities.js`):**
   - Built complete sculpted Blue `(-112, +112)` & Red `(+112, -112)` Ancient Fountain sanctuaries facing each Nexus: deep octagonal stone foundation sealing base corners, raised stone deck with golden rim, 5-step grand staircase, animated healing pool & rune ring, 6 fluted rune-brazier sanctuary columns, and 11.5m Fountain Obelisk with spinning crystal & halo.
   - Fixed `teleport` spell destination (`FOUNTAIN_POS[unit.team]`) and hid the floating Iso 1v1 Arena cylinder (`isoArena.visible = false`) unless Iso's Ultimate duel is active.
2. **Brush Grass Height `1.5×` (`public/js/engine/map.js`):**
   - Increased stealth brush grass geometry from `1.24m` to `1.86m` (`createCrossedBillboardGeo(2.55, 1.86, 3)`).
3. **DOOM SLAYER Standardized Height & Full Valorant Gun Access (`public/js/engine/models.js`, `game.js`, `shop_ui.js`, `bot_ai.js`, `lobby_ui.js`):**
   - Normalized `TARGET_HEIGHT_BY_AGENT.doomslayer` from `2.15` to `2.03` (matching standard `2.05` Valorant agents) and unlocked all 6 Valorant Agent guns for Doom Slayer.
4. **Clearer Bullet Tracers & Always-On Crosshair (`public/js/engine/vfx.js`, `public/js/config/weapons.js`, `public/js/ui/hud_ui.js`):**
   - Upgraded ballistic tracers to crisp dual-layer white-gold core + amber sheath (`segLen = 3.8m`) using shared pooled GPU geometries/materials.
   - Removed `noCrosshair: true` on `spectre` and enforced `#crosshair-wrap` visibility across all guns.
5. **Persistent Browser Map Cache & Background Preload (`public/js/engine/map.js`, `public/js/main.js`, `server.py`):**
   - Added Browser `Cache API` (`lov-map-cache-v3`) caching + `preloadRiftGLB()` invoked immediately at page load so `summoners_rift.glb` downloads/caches while in Lobby.
   - Updated `server.py` with `Cache-Control: public, max-age=604800` for `assets/` & `vendor/` and bypassed slow on-the-fly Python `gzip.compress` for binary `.glb` files `> 2 MB`.
6. **Fixed PvP Multiplayer 1-Second Respawn Freeze (`public/js/engine/game.js`, `public/js/ui/hud_ui.js`):**
   - Fixed `_updateChampions` blocking guest clients (`isClientFollower === true`) from triggering local `respawnChampion(c)`, added immediate `player_state` sync on respawn, guarded duplicate death damage events, and changed `#death-secs` clamp from `Math.max(1, ...)` to `Math.max(0, ...)`.
7. **Zero-Visual-Loss FPS Optimizations (`map.js`, `vfx.js`, `game.js`, `hud_ui.js`):**
   - Replaced ~830 individual brush tuft meshes with 22 `THREE.InstancedMesh` batches, froze `matrixAutoUpdate = false` on all 118 static Rift meshes & static Fountain parts, pooled tracer geometries/materials, enabled `powerPreference: 'high-performance'` + smart DPR cap (`1.5`/`1.15`), cached per-frame `getEnemyTargets(team)`, added 20Hz distant bone animation LOD (`≥ 52m`), and throttled 2D minimap redraws to 20Hz.
8. **23 Official Valorant HD Avatars Integrated (`public/assets/avatars/*.png`, `agents.js`, `index.html`, `lobby_ui.js`, `hud_ui.js`, `styles.css`):**
   - Cropped all 23 HD color portraits cleanly with dark esports radial backdrop and white-hair preservation (`verify_avatars_sheet_clean.png`) and integrated them across Champion Select, Lobby Detail Header, Offline/Online Team Roster Slots, In-Match HUD Portrait, Team Bar, Tab Scoreboard, Kill Announcements, and Circular Minimap Portraits.
   - Fixed `gun_spectre.glb` browser stale-cache issue by appending `?v6` cache-busters across all weapon/champion/entity GLB fetches (`models.js`, `entities.js`) and restricting `immutable` cache headers in `server.py` strictly to `?v=` versioned URLs.
   - Eliminated first-shot & mid-match WebGL shader compilation hitches (`freeze frame`): reduced active scene `PointLight` count from 26–32 down to a constant `6` (replaced 22 turret + 6 jungle PointLights with zero-cost additive aura sprites, moved muzzle flash `PointLight` onto `camera` & turret fireball `PointLight` into a persistent `intensity`-modulated light), pooled bullet tracers & impact sprites in `vfx.js`, pre-generated WebAudio noise buffer in `audio.js`, and added pre-match shader/texture GPU warmup (`_warmupMatchShaders` + `vfx.warmup`) plus post-GLTF `renderer.compile` (`lov-asset-attached`).
   - **Map & Collision Calibration (`map_nav.js`, `map.js`, `entities.js`):**
     - Replaced the coarse `120×120` (`2m/cell`) wall mask with an exact **`240×240` (`1m/cell`)** body-height (`0.55m–2.8m`) cliff collision mask extracted directly from `summoners_rift.glb`, eliminating `3,786` 1m cells of overhanging-canopy/dilated phantom invisible walls.
     - Centered all 14 `JUNGLE_CAMP_DEFS` (plus `drakeRune`/`baronRune` & compact pack offsets) squarely inside their real Rift pits — notably moving Blue/Red Raptors to `(-7, 34)` / `(6, -35)` behind their pit cliffs so they never spill into Mid lane, Red Buffs to `(6, 56)` / `(-7, -56)`, Wolves to `(-60, 24)` / `(60, -24)`, and Drake/Baron to `(41, 51)` / `(-41, -51)`.
     - Removed the misplaced brushes between Tier 1 and Tier 2 on both Top (`top_1..3`) and Bot (`bot_1..3`), keeping lane brushes strictly at the Top-Left and Bot-Right outer corners between the two Tier 1 towers and nudging jungle brushes clear of rock walls.
   - Live verified on `http://127.0.0.1:8080/` via browser automation with **0 console errors** (`step_4.png` Lobby & `step_10.png` In-Match on Blue Ancient Fountain).

---

## Phase 3 — Map Un-Mirroring, Exact 22 LoL Turrets + Solid Wall Physics, Realistic Gun VFX, Match Spawn Rules, Combat Balance & UE 5.8 Native C++ Project (2026-11-26)
1. **Removed Minecraft Block Building/TNT/Creeper System (Kept Steve as Champion):**
   - Removed `minecraft_system.js`, `KeyV/N/M`, `#hud-mc-bar`, `mc_block_*.glb`, `mc_creeper.glb`, and `mc_place` server relay while keeping `steve.glb` + Diamond Sword intact.
2. **Fixed Inverted Minimap & Mirrored 3D Rift Coordinates (`summoners_rift.glb`, `map_nav.js`, `map.js`, `hud_ui.js`, `game.js`):**
   - Un-mirrored `summoners_rift.glb` along Z (`z → -z`, reversed triangle winding), flipped `NAV_MASK_B64` rows, aligned all waypoints/brushes/camps/fountains/spawns to true North-up Three.js coordinates (`-Z = Top/Baron`, `+Z = Bot/Dragon`, Blue Bottom-Left `(-112, +112)`, Red Top-Right `(+112, -112)`), and switched minimap & vision cone to true North-up (`y = (wz + 120) / 240`, `atan2(lookZ, lookX)`).
3. **Upgraded All 22 LoL Turrets (Visuals + Exact LoL Pedestals + Solid Wall + Strict Damage Rules):**
   - Sculpted multi-tier carved stone + gold-trimmed sentinel turrets (`turret_blue.glb`, `turret_red.glb`) with winged pauldrons, 4 curved crown prongs, spinning faceted Crystal & HaloRing, and imported all 22 into UE 5.8 (`/Game/LOV/Maps/LOV_Rift_ExactLoL.umap`).
   - Repositioned all 22 turrets + 6 inhibitors + 2 nexuses pixel-accurately onto the real Summoner's Rift pedestals (visually verified via `diag_turrets_verified.png` and `verify_rift_loaded.png`).
   - Added solid cylindrical wall collision (`setSolidStructures`, `raycastSolidStructures`) so units cannot walk through or shoot past allied turrets.
   - Enforced strict turret damage rules in `stats.js`: Turrets ONLY take damage from basic attacks (including gun bullets, melee strikes, minion autos) AND champions MUST stand inside turret attack range (`12.8m`).
4. **Fixed Gun VFX & Animations (`models.js`, `vfx.js`, `abilities.js`, `game.js`):**
   - Replaced the cartoon yellow "sun" muzzle flash with a compact tactical spark texture (ultra-subtle on silenced Spectre/Phantom).
   - Replaced glowing neon laser gun beams with fast-flying thin brass ballistic bullet tracers (`spawnBulletTracer`).
   - Replaced fire-on-hit explosions with realistic stone dust & tiny metallic sparks on walls/turrets and subtle kinetic hit sparks on units (`spawnBulletImpact`).
   - Upgraded first-person 3-stage reload animation (rifle tilt + left hand mag drop/insert + bolt jolt) and spring-damped recoil/jitter.
5. **Exact Match Spawn Rules & Combat Balance (`weapons.js`, `agents_crossover.js`, `stats.js`, `entities.js`, `abilities.js`):**
   - Minions & normal Jungle camps spawn at `00:15` (`15s`).
   - Elemental Drake spawns at `03:00` (`180s`), respawns `03:00` (`180s`), grants `+2%` ALL stats per stack (max 3 = `+6%`), and permanently retires once any team reaches 3 Drakes.
   - Baron Nashor spawns at `15:00` (`900s`), empowers team minions for `02:00` (`120s`) with `+20%` base stats, `1.22×` speed, `1.28×` scale, and purple Baron aura.
   - Assault rifle max damage range clamped to `1.3 × TURRET_RANGE` (`16.64m`); gun fire rates & AD ratios nerfed; melee champions (`Steve`, `Mario`, `Freddy`) receive `+100%` base HP + stronger melee strikes; AP-scaling abilities buffed (`+45%` AP ratio, `+28%` base, natural AP/lvl for Mages/Supports).
6. **Cleaned HUD & Redesigned Minimalist Home Screen (`index.html`, `styles.css`, `hud_ui.js`):**
   - Removed jungle monster names & turret names from in-match world health bars, removed top-left text clutter & system chat spam, and replaced the old home page (including the subtitle banner) with a clean minimalist launcher.
7. **Bootstrapped Native Unreal Engine 5.8 C++ Project (`../LOV_Unreal5/`):**
   - Created `LOVUnreal5.uproject` + C++ module (`LOVGameMode`, `LOVTurretActor`, `LOVCharacter`) mirroring all exact rules, one-click `Install_VS2022_BuildTools_UE5.bat`, and built `/Game/LOV/Maps/LOV_Rift_ExactLoL.umap` in UE 5.8.

---

## Project Overview
- **Project root:** `./` (workspace `league-of-valorant`)
- **UE 5.8 Reconstruction Project:** `../ue5_builder/LOVBuilder.uproject` (Unreal Engine `5.8.4-58902052+++UE5+Release-5.8`, Python + PBR Material Graph + GLTFExporter + `/Game/LOV/Maps/LOV_Rift_Showcase.umap`)
- **Runtime Architecture:** Browser 3D FPS-MOBA built on Three.js ES Modules (`public/js/*`, `public/assets/models/*.glb`) + Python asyncio HTTP/WebSocket multiplayer server (`server.py`, Gzip + ETag 304 + `turret_fireball`/`mc_place` relay) + Cloudflare HTTPS/WSS tunnel (`bin/cloudflared.exe`).
- **Roster:** 34 champions (29 Valorant Agents + 5 Crossovers: Doom Slayer, Steve, Mario, Freddy Fazbear, Kirby; Hush removed).
- **Mashup Scope (LoL × Valorant × Minecraft — Dương404 clip):** Summoner's Rift 3D + 29 Valorant agents & 6 guns + placeable/breakable Minecraft voxel blocks (`Dirt`, `Cobblestone`, `Oak Planks`, `TNT` with fuse & chain explosions) + roaming articulated River Minecraft Creepers + glowing 3D Turret Fireballs.

## Backups (`um backup`)
- **Pre-optimization 3D GLB snapshot:** `~/.universal-modder/backups/lov-models-pre-opt/20261126-180032.zip` (65 files, 306.0 MB).
- **Pre-UE5-rebuild JS snapshot:** `~/.universal-modder/backups/lov-js-pre-ue5-rebuild/20261126-183651.zip` (22 JS files, 0.6 MB).
- **Pre-UE5-rebuild 3D GLB snapshot:** `~/.universal-modder/backups/lov-models-pre-ue5-rebuild/20261126-183652.zip` (65 GLB files, 125.1 MB).
- Restore command if ever needed: `um backup restore <name>`

---

## Phase 2 — Unreal Engine 5.8 Asset Pipeline, Rig & Gun Fixes, Turret Fireballs & Full Minecraft Mashup (2026-11-26)

### 1. Unreal Engine 5.8 Native Pipeline (`ue5_builder/ue5_reconstruct_all.py`)
- Executed headless via `UnrealEditor-Cmd.exe` (`UE 5.8.4`) with `GLTFExporter` enabled (exit code 0, 0 errors).
- Imported 6 crisp procedural PBR textures (`256×256` Minecraft Dirt/Cobblestone/Oak/TNT/Creeper & molten Fireball plasma) into `/Game/LOV/Textures/`, compiled 6 native UE5 PBR Material graphs (`/Game/LOV/Materials/M_*`), imported & assigned them to 6 StaticMeshes (`/Game/LOV/Meshes/SM_*`), exported GLBs via `unreal.GLTFExporter.export_to_gltf`, imported reconstructed Rift structures/bosses into `/Game/LOV/RiftAssets/`, and saved the lit showcase map `/Game/LOV/Maps/LOV_Rift_Showcase.umap`.
- Runtime GLBs deployed to `public/assets/models/`: `mc_block_dirt.glb`, `mc_block_cobble.glb`, `mc_block_oak.glb`, `mc_block_tnt.glb`, `mc_creeper.glb` (6-part articulated), `vfx_turret_fireball.glb` (2-part molten core + swept flame corona).

### 2. Root-Cause Fix #1 — Eliminated ALL In-Match Character Stretching (34/34 Champions)
- **Corrupted skinning & finger-to-cloth seams (`jett.glb`, `neon.glb`, `reyna.glb`):** Discovered original Sketchfab exports bound `L_BeltCloth_03`/`R_Belt_02` (Jett), `L_Strap_262`/`R_Strap_265` (Neon), and `Skirt1_264` (Reyna) onto finger bones (`L_Pinky3`, `L_Index1`, `R_Thumb3`/`Middle3`). Fixed via below-armpit connected-component topological rebinding (`0` ARM↔LEG cross-bound triangles, visually verified clean across all 34 champions).
- **UE Valorant forearm twist bones (`models.js`):** Kept `L_Elbow`/`R_Elbow` at bind crease (`resetCharPose`) while posing clavicles + shoulders so `Elbow_Twst1..3` never stretch forearms.
- **Broken matrix/scale/orientation models:** Rebuilt `chamber.glb` (removed duplicate unskinned mesh & 156× IBM error), `doomslayer.glb` (fixed 10,000× `Armature` scale explosion & Z-up), `veto.glb`/`veto_ult.glb` (fixed 96 shrunk 0.01 IBMs, Z-up & wide A-pose), and `mario.glb` (lowered T-pose arms cleanly with zero shoulder artifacts) into upright, meter-scale, 6-part articulated rigs (`Body`, `Head`, `ArmL`, `ArmR`, `LegL`, `LegR`).
- **Orientation alignment:** Added `astra`, `clove`, `brimstone`, `tejo`, `waylay` to `FLIP_Y_AGENTS` so all 34 champions face forward (`+Z`).

### 3. Root-Cause Fix #2 — First-Person & Third-Person Weapon Holding (`models.js`, `gun_spectre.glb`, `game.js`)
- **Fixed backwards Spectre (`gun_spectre.glb`):** Rotated 180° around Y so its suppressor muzzle faces cleanly forward (`-Z`), matching `phantom`, `bucky`, `judge`, `ares`, `odin`; upgraded PBR metallic/roughness values across all 6 gun GLBs.
- **Sleek First-Person Tactical Hands (`buildTacticalFPHands`):** Replaced old floating hands/cuffs with contoured capsule-segmented per-champion tactical gloves, knuckles, accent cuffs, and forearms anchored to exact per-weapon `rGrip`/`lHand` coordinates (`FP_WEAPON_PROFILES`) + dynamic orange muzzle `PointLight`, recoil kick, reload dip, strafe tilt, and Bucky left-hand pump animation. Non-gun crossovers keep right-hand-only viewmodels (Steve's sparkling Diamond Sword properly framed, Freddy claw, Mario fist, Kirby pink orb).
- **Third-Person Horizontal Hold:** Body-space chest `weaponAnchor` synced with true `getWorldScale()` eliminates 100× oversized guns on `kayo`/`tejo`/`waylay` and ensures every gunner holds weapons horizontally forward at chest height; Steve carries a real 3D Diamond Sword in his right arm.

### 4. Turret 3D Fireballs (Replaced Laser Beams) (`entities.js`, `vfx.js`, `audio.js`, `server.py`)
- Replaced legacy turret laser beams completely with homing, spinning 3D **Fireball projectiles** (`vfx_turret_fireball.glb` + fiery orange-red additive corona sprites + live `PointLight` + fire/smoke particle trail).
- Turret damage now triggers **on fireball impact** with a fiery shockwave explosion (`spawnTurretFireballExplosion`) and bespoke WebAudio launch whoosh + impact boom (`playTurretShot`, `playFireballImpact`), relayed over WebSocket (`turret_fireball`).

### 5. Bespoke Interactive Animations for Champions, 8 Jungle Monsters & 8 Minions (`entities.js`, `models.js`)
- Geometrically articulated all 8 jungle monsters (`blue`, `red`, `baron`, `drake`, `gromp`, `wolf`, `raptor`, `krug`) and all 8 minions (`melee`, `caster`, `cannon`, `super`) into 4–8 named anatomical child nodes with true joint pivots + emissive PBR glow on Buffs/Baron/Drake.
- **Per-species interactive animations:** Aggro roar, hit flash/flinch, Baron serpentine coil & snapping jaws, Drake rhythmic wingbeats & tail whip, Wolf 4-leg gallop & lunge bite, Raptor sprint & wing flare, Gromp frog hop & throat puff, Blue/Red/Krug titan stride & double-arm ground slam; Cannon minion rolling wheels + barrel recoil + cannonballs, Caster hover + arcane orb projectiles, Melee/Super slash & cleave; Champion recall levitation aura, reload, cast, melee cleave, jump/land squash, hit flash/flinch, death collapse.

### 6. UE5-Inspired Graphics Upgrade (`map.js`, `models.js`, `lobby_ui.js`)
- Added sunlit procedural HDRI PMREM environment map (`createRiftEnvironmentMap`) attached to both in-match `scene.environment` and Lobby `previewScene.environment` for rich metallic PBR reflections.
- Upgraded to 3-point lighting with 2048px soft PCF shadows + cool sky rim fill, glowing sun disc, 18 drifting volumetric cloud clusters, 160 floating jungle magic spores/fireflies, and soft contact shadow discs under every champion, monster, minion, and Creeper.

### 7. Complete LoL × Valorant × Minecraft Mashup (`minecraft_system.js`, `game.js`, `hud_ui.js`, `vfx.js`, `audio.js`, `server.py`)
- **Voxel Block Building & Destruction:** Press `[V]` to place `Dirt`, `Cobblestone`, `Oak Planks`, or `TNT` (`[N]` to cycle, `[M]` to ignite nearest TNT) snapped to a 1.5m grid on Summoner's Rift; supports stacking, parkour/jumping on top (`_getSurfaceHeight`), bullet-blocking & voxel shattering into tumbling 3D debris, and shootable TNT with flashing fuse & chain AoE explosions!
- **Roaming Minecraft Creepers:** Articulated 6-part `mc_creeper.glb` mobs prowl Top & Bot River (plus Practice Tool spawn button), chase nearby champions, swell/flash/hiss, and detonate in a blocky blast that awards gold/XP on kill.

---

## Phase 1 — Initial Asset Optimization, Smart Bots & HUD Polish (2026-11-26)
- Compressed oversized embedded 2K/4K PNG textures inside 24 champion GLBs (`305.9 MB → 125.0 MB`, `-59.1%`).
- Fixed melee/Kirby bot combat distances, anti-suicide turret safety retreat, wall-unstuck steering, live Buffs bar, Dragon/Baron respawn timers, Turret Lock-On banner, Minimap Click-to-Ping, Tab Scoreboard MVP/DMG, and server ETag/Gzip hot cache.

## Verification Oracle
- **Visual Oracle (Headless Microsoft Edge GPU WebGL + `read_file` screenshot inspection):**
  - Audited ALL 34 champions running + shooting across 4 lineup renders (`verify_v6a`, `verify_v6b`, `verify_v7_mario_reyna`, `verify_v7_rest1`, `verify_v7_rest2`): **34/34 clean, 0 stretching, 0 T-pose, 0 upside-down/backwards rigs.**
  - Audited First-Person weapon holds (`verify_fp_spectre2`, `verify_fp_bucky2`, `verify_fp_odin2`, `verify_fp_steve3`): **Forward-facing guns, sleek gloved hands, metallic PMREM reflections, crisp Steve Diamond Sword.**
  - Audited Summoner's Rift mashup showcase (`verify_rift_showcase`): **Sunlit Rift + Blue Turret + blazing 3D Fireball + articulated Blue/Red/Drake/Baron + crisp Minecraft Dirt/Cobble/Oak/TNT blocks + articulated Creeper.**
- **Automated Checks:** All 70 `.glb` files pass glTF 2.0 binary & bufferView integrity checks; zero JS syntax errors and zero headless browser console errors on live `http://127.0.0.1:8080/`; HTTP 200 Gzip, ETag 304, and WebSocket `create_room` verified live.


## 2026-11-26 — Unreal Engine 5.8 Native C++ Build (`LOV_Unreal5`)
- **Toolchain:** Visual Studio Build Tools 2026 (`MSVC 14.52.37029`) + Windows 11 SDK (`10.0.22621.0`) + Unreal Engine `5.8.4`.
- **Native C++ Architecture (`LOV_Unreal5/Source/LOVUnreal5/`):**
  - `LOVTypes.h`, `LOVAssetCatalog`, `LOVGameMode`, `LOVCharacter`, `LOVTurretActor`, `LOVTurretFireball`, `LOVBulletVFX`, `LOVStructureActor`, `LOVMinionActor`, `LOVJungleMonsterActor`, `LOVHUD`.
  - Imported all 37 verified GLB asset packs (118-mesh un-mirrored Summoner's Rift, upgraded Blue/Red Turrets, Nexus, Turret Fireball, multi-part Minions, multi-part Jungle Monsters including Drake & Baron, Steve + Valorant roster, 6 guns + 14-part Diamond Sword, True North-up minimap texture) into `/Game/LOVNative/`.
  - Fixed UE Python `unreal.Rotator(roll, pitch, yaw)` sun orientation (`pitch=-48, yaw=38`) for bright daytime UE 5.8 Lumen GI, SkyAtmosphere, and VolumetricClouds.
  - Packaged self-contained Oodle-compressed Win64 IoStore `.pak`/`.ucas`/`.utoc` + statically linked native `LOVUnreal5.exe` (`Packaged/Windows/LOVUnreal5/Binaries/Win64/LOVUnreal5.exe`) with 1-click launcher `Play_LOV_Unreal5.bat`.

## 2026-11-27 — Krugs & DoubleSide Cave Fix, Jett Q 20m, Neon E/X, Chamber Q Headhunter, Freddy GLB Hands + Q 3-Slash, Yoru Clone Ally/Enemy Vision
- **Krugs & Cave Shells (`map.js`)**: Centered `blue_krugs` (`21, 83`) and `red_krugs` (`-21, -85`) inside their pit pockets; set `THREE.DoubleSide` on all `summoners_rift.glb` materials to eliminate see-through cliff/cave shells from aerial angles.
- **Jett Q (`agents_tank_assassin.js`)**: Updated `Updraft` launch velocity to `29.0` (`20m` peak height).
- **Neon E & X (`agents_tank_assassin.js`, `models.js`, `game.js`, `hud_ui.js`)**:
  - `E` dash (`Right-Click`) deducts `5` Energy (`100 -> 95`) and puts `E` on a `3s` cooldown.
  - `X` (`Overdrive`) renders **right hand ONLY** and projects a **single continuous straight laser beam** from her right hand directly to the crosshair target point (`_updateNeonContinuousLaser`); HUD weapon card displays `TIA SÉT OVERDRIVE`.
- **Chamber Q (`agents_marksman_mage_support.js`, `models.js`, `abilities.js`, `game.js`, `hud_ui.js`)**:
  - Upgraded to `8` charges (`maxCharges: 8`) as an exclusive right-handed weapon (`createChamberHeadhunterViewmodel`: held one-handed in right hand ONLY, no left hand, no spin), firing with clockwise radial charge recovery (`8 -> 7`, `cd-mask active radial`).
- **Freddy (`fp_freddy_claw.glb`, `models.js`, `vfx.js`, `abilities.js`, `hud_ui.js`, `agents_crossover.js`)**:
  - Optimized `fnaf_movie_freddy_hands.glb` (`25.5 MB -> 2.16 MB`) into `public/assets/models/fp_freddy_claw.glb`, rendered via `SkeletonUtils.clone` with accurate vertex bounds.
  - Redesigned Freddy's weapon UI card (`ANIMATRONIC · CẬN CHIẾN / MÓNG VUỐT FREDDY` + custom inline claw SVG icon).
  - Updated Freddy `Q` VFX to a **3-slash pure-white claw scratch** (`spawnWhiteTripleClawSlash`).
- **Yoru Clone (`abilities.js`, `models.js`, `game.js`, `agents_tank_assassin.js`)**:
  - Allies see a translucent glowing blue hologram (`hologramColor: 0x38bdf8`), while enemies see an authentic Yoru champion model.
  - Detonates **only when shot by an enemy**, dealing AoE damage + **2.0s Stun + 2.0s Flash/Blind** before vanishing (disappears silently on timeout if unshot).
- **Verification**: Live Playwright browser check on `http://127.0.0.1:8080/` passed with `0` console errors and `0` page/network errors; all screenshots visually verified.

## 2026-11-27 — Audio Engine Overhaul (Valorant Guns/Reload, LoL Pings & Takedowns, Jungle "Bạch Bạch") & Yoru Border Fix
- **Screen Border (`styles.css`, `game.js`)**: Fixed `#fx-yoru-near` CSS animation override so the blue border is hidden (`display: none`) by default and ONLY appears when an enemy Yoru is using `X` (`yoruUltUntil > now`) within `3m`.
- **Audio Overhaul (`audio.js`, `game.js`, `entities.js`)**:
  - Replaced old gun shots and square-wave reload beeps with **Valorant-style** multi-layered Web Audio synthesis (`playShot` tailored for `spectre`, `phantom`, `vandal`/`chamber_q`, `operator`/`chamber_ult`, `bucky` with pump *chk-chk*, `judge`, `ares`, `odin`, `neon_ult`; `playReload` with mag latch release, mag-out, solid mag-in thud, and metallic bolt/slide rack).
  - Added **LoL Ping** chimes (`playPing`: `default`, `danger`, `missing`, `omw`, `assist`) wired to `[Z]`, minimap click, and networked `ping_event`.
  - Added **LoL Takedown** announcements (`playTakedown`) covering Kills, Assists (Hạ phụ), Double/Triple/Quadra/Pentakill, First Blood, Shutdown, and Ally/Self Slain.
  - Added organic heavy **"bạch bạch"** melee impact (`playJungleAttack`) for all jungle monsters, replacing the retro blip (`playHit(false)`) in `entities.js`.

## 2026-11-27 — Mega-Update: Audio ("Grarr" + Metallic Clash), New Models (Freddy/KJ/Chamber/KAYO/Steve), Valorant Ability Overhaul, Steve Full Kit & Remove Doomslayer
- **Audio (`audio.js`)**: Layered feral `"grarr grarr"` growl onto `playJungleAttack`, and upgraded melee swings (`playMelee`) to metallic `"choeng choeng"` steel clash.
- **Roster (`agents_crossover.js`, `models.js`)**: Removed `doomslayer`.
- **3D Models (`models.js`, `public/assets/models/`)**:
  - Deployed `swindles_claw.glb` -> `fp_freddy_claw.glb` (upright right-hand 3-blade gauntlet), `steve_from_minecraft.glb` -> `steve.glb`, `golden_apple.glb` -> `fp_golden_apple.glb`.
  - Built `createKilljoyTurretMesh` (Hình 2), upgraded `createChamberHeadhunterViewmodel` (Hình 3: mint-jade grip, gold filigree, dual V-horn rear sights), upgraded `kayo_knife` (Hình 4: cyan-to-magenta gradient energy blade), non-spinning orange smartphone for Tejo, `createRazeShowstopperViewmodel` (1-ammo non-spinning bazooka), `createSteveFishingRodViewmodel` (Hình 5), `createSteveShieldMesh` (Hình 6 & 7), and `createSteveGoldenAppleViewmodel`.
- **Valorant Mechanics (`agents_tank_assassin.js`, `agents_marksman_mage_support.js`, `abilities.js`, `game.js`, `styles.css`)**:
  - Ground rectangular wall preview in agent color for all wall abilities + direct placement; Sage/Deadlock/Astra walls block enemies & bullets (`800 + 400/500 per rank`).
  - All flash abilities have 2 max charges (`getMaxCharges`).
  - Updated Jett Q (`17.5m`), Omen Q (`2.5m` radius, `10m` blind smoke wave), Neon E (`15s` dash lockout while sprint stays usable) & X (`40` ammo, `4 / 0.6s`, `1.2s` reload, `12s`, 0.5x dmg, 70% on-hit), Yoru E (`30s`, dark-blue TP) & X (`1.5s` mask, `20s` stealth+invuln, dark-blue border / 4s red flash), Waylay Q (Left 12m / Right 2×10m 3D vector dash with 0.7s redirect), E (yellow-lime TP), X (`1.5s` delay, `20m × 32m`), KAY/O X (`2s` 15m suppress pulse), Brimstone X (`15m`, `1.5s` delay, `-8%` per `3m`), Chamber E (equip-to-place) & Q/X (100% ADS accuracy), Iso X (`20m × 32m`), Raze E (4 sub-grenades after 0.7s, 1/8 dmg) & X (1-ammo Showstopper), Reyna C (`4m` shootable purple eye) & X (purple border + 4s red flash), Sage C (`2` charges) & E (Left ally / Right self), Skye C (`5s` 4m split heal), Gekko Q/E/X, Fade C/E/X, Viper X (`viperPit`), Killjoy Q/E (3D preview + Right-Click flip, 14m 150° cone)/X (`30m`), Tejo X (equip-to-cast).
- **Steve Full Kit (`agents_crossover.js`, `abilities.js`, `game.js`, `models.js`)**:
  - Sword framed from blade upward slicing toward center; C exclusive Fishing Rod (Right-Click throw & 2nd Right-Click pull, Left-Click cancel); Q left-hand Shield 10s (hold Right-Click `-30%` dmg, end heals `10%` maxHp); E right-hand Golden Apple (hold Right-Click 1s -> `12%` shield + `2%/s` regen 5s); X Netherite Mode 20s (`+30%` maxHp, regen, AD, MS, Armor/MR).

## 2026-11-27 — Fade X 12m Radius & Jett X 5-Knife Clock-Face Arc (`fp_jett_knife.glb`)
- **Fade X (`agents_marksman_mage_support.js`)**: Expanded `fade_nightfall` radius from `4.0m` (`width: 8.0`) to `12.0m` (`width: 24.0`).
- **Jett X (`fp_jett_knife.glb`, `models.js`, `abilities.js`, `game.js`, `hud_ui.js`, `agents_tank_assassin.js`)**:
  - Optimized `valorant_jetts_knife.glb` (`8725 KB -> 252 KB`) into `public/assets/models/fp_jett_knife.glb`.
  - Built `createJettKnivesViewmodel(5)` placing 5 knives in a clock-face arc at **4h, 5h, 6h, 7h, 8h** across the bottom of the screen.
  - Left-Click fires 1 knife (`5 -> 4`); Right-Click fires all remaining knives in a burst (`fireJettKnives(unit, true)`), then unequips and starts cooldown.

## 2026-11-27 — Yoru E Equip-to-Cast & Left/Right Orb Placement
- **Yoru E (`abilities.js`, `game.js`)**:
  - Pressing `E` now equips Gatecrash (`yoru` + `E` in `isInstantCastAbility`).
  - **Right-Click** places a static Gatecrash anchor at the aimed point within `4m` (`placeStatic: true`, `moving: false`).
  - **Left-Click** sends the Gatecrash orb moving forward (`moving: true`).
  - Pressing `E` again while the anchor is active teleports Yoru to it.

## 2026-11-27 — Waylay E Anchor at Current Position
- **Waylay E (`abilities.js`)**: Placed `anchor_tp` directly at Waylay's current `(unit.pos.x, unit.pos.z)` (`moving: false`).

## 2026-11-27 — KAY/O X Sweeping Shockwave Pulse VFX
- **KAY/O X (`vfx.js`, `abilities.js`)**: Wired `kayoUltUntil` & `kayoNextPulse` in `case 'buff':` and added `spawnKayoShockwavePulse(x, z, 15.0)` (expanding cyan-violet shockwave ring + vertical pulse wall sweeping outward every `2s` while `X` is active).

## 2026-11-27 — Iso X 1s Purple Ground-Spreading Sweep VFX
- **Iso X (`vfx.js`, `abilities.js`)**: Added `spawnIsoUltSweep(pos, yaw, 20, 32)` sweeping a purple ground energy wave across the entire `20m × 32m` forward area over `1.0s`, then pulling the nearest enemy champion hit inside that zone into the 1v1 arena.

## 2026-11-27 — Raze X 8.5m Rocket Projectile & Explosion Dome VFX
- **Raze X (`vfx.js`, `abilities.js`, `game.js`)**: Showstopper now fires a flying rocket projectile that detonates on ground, wall, or enemy impact in an `8.5m` radius with `spawnRazeUltExplosion(x, z, 8.5)` (fiery dome + 8.5m shockwave ring + burst particles).

## 2026-11-27 — Gekko E (10m), Reyna C Eye (8m), Fade E (16m) Radius Expansion
- **Radii (`agents_marksman_mage_support.js`, `abilities.js`)**:
  - `gekko.E` (`gekko_dizzy`): expanded `radius` to `10.0m`.
  - `reyna.C` (`reyna_leer`): expanded `range` to `8.0m`.
  - `fade.E` (`fade_haunt`): expanded `revealRadius` / `radius` to `16.0m`.

## 2026-11-27 — Fade X 14m Radius
- **Fade X (`agents_marksman_mage_support.js`)**: Expanded `fade_nightfall` radius to `14.0m` (`width: 28.0`).

## 2026-11-27 — Tejo X Equip-Only -> 2 Left-Clicks to Detonate -> X Again to Cancel
- **Tejo X (`abilities.js`)**: Pressing `X` only equips Armageddon; 1st Left-Click locks origin reticle (`tejoStrikes`), 2nd Left-Click detonates the blast waves, and pressing `X` again at any point cancels & disposes the reticle without spending mana or cooldown.

## 2026-11-27 — Iso X Equip, Freddy Claw Flip, Steve Sword Fix, KAY/O 24m, Solid Walls, Yoru Mask X & 3D CC Status Visuals
- **Iso X (`abilities.js`)**: Removed `iso_duel` from `instantKinds` so `X` equips/cancels and Left-Click activates.
- **Freddy Claw (`models.js`)**: Flipped `fp_freddy_claw.glb` Y-rotation (`Math.PI + 0.18`) so the curved hook tips point outward/forward.
- **Steve Diamond Sword (`models.js`)**: Stood `weapon_diamond_sword.glb` upright (`rotation.x = Math.PI / 2`) from its flat XZ rest pose, hid hand/sleeve below the screen so only the blade from the crossguard upward is visible, slicing toward the center crosshair.
- **KAY/O X (`agents_tank_assassin.js`, `abilities.js`)**: Expanded `pulseRadius` from `15m` to `24m`.
- **Solid Walls (`entities.js`)**: Added `resolveCircleCollisions` for minions so Sage, Astra, and Deadlock walls block minions, allies, enemies, and projectiles.
- **Yoru X (`fp_yoru_mask.glb`, `models.js`, `abilities.js`, `game.js`, `entities.js`)**: Pressing `X` equips the non-spinning Oni Mask (`fp_yoru_mask.glb`), Left-Click wears it (`1.5s`), making Yoru untargetable by all champions/turrets/minions/pets and immune to stun/flash for `20s`; pressing `X` again exits with a `1.0s` mask-removal delay.
- **3D CC Status Visuals (`models.js`, `game.js`)**: Added `createStatusEffectRig()` on all champion meshes (`blind`: 2 yellow eye suns; `nearsight`: 2 black eye discs; `fragile`: green body membrane excluding head; `stun`: spinning yellow spiral above head; `root`: glowing ankle chains; `slow`: icy snow cuffs on lower legs).

## 2026-11-27 — Radii (Reyna 15m, Gekko 16m, Fade 20m), Steve X +20% Size & Brush Reveal-on-Damage
- **Radii (`agents_marksman_mage_support.js`, `abilities.js`)**: `reyna.C` (`15m`), `gekko.E` (`16m`), `fade.E` (`20m`).
- **Steve X (`game.js`)**: Scales Steve's 3D champion mesh (`1.2x`) and first-person eye height (`+20%`) while `steveUltUntil > now`.
- **Brush Reveal (`game.js`, `abilities.js`)**: Removed unconditional `revealedUntil` on gunshots/melee/casts; champions in brush are now only revealed (`3.0s`) when dealing damage (`dealt > 0`) to an **enemy champion** in `onUnitDamaged`.

## 2026-11-27 — Deadlock Wall Mesh, Neon 2-Line Preview, Jett 1/4/6/8/11h Knives & Turret Laser/Bomb SFX
- **Deadlock E (`agents_marksman_mage_support.js`, `vfx.js`, `abilities.js`)**: Dedicated `kind: 'deadlock_wall'` with X-nanowire `createDeadlockBarrierMesh` and horizontal `yaw: yawSnap` collision matching visual mesh.
- **Neon C Preview (`game.js`)**: Displays 2 parallel straight lines extending forward (`_neonWallPreviewGroup`) when equipped.
- **Jett X (`models.js`)**: Placed the 5 knives at clock positions **1h, 4h, 6h, 8h, 11h**, lying flat in the screen plane with tips pointing radially outward and handles inward toward Jett.
- **Turret Audio (`audio.js`)**: Upgraded `playTurretShot()` to a high-tech sci-fi laser cannon chirp and `playFireballImpact()` to a heavy bomb detonation.

## 2026-11-27 — Miks Champion GLB (`miks.glb`) & C Grenade (`fp_miks_grenade.glb`)
- **Models (`miks.glb`, `fp_miks_grenade.glb`, `models.js`, `agents_marksman_mage_support.js`)**:
  - Optimized `miks__valorant_agent.glb` -> `public/assets/models/miks.glb` and added `'miks'` to `GLB_AVAILABLE_AGENTS`.
  - Optimized `miks__grenade.glb` -> `public/assets/models/fp_miks_grenade.glb` and wired `fpProp: 'miks_grenade'` for Miks `C`.

## 2026-11-27 — Cypher Practice Dummy with Debuff Visuals & 0s Cooldown Toggle
- **Cypher Dummy (`models.js`, `entities.js`, `abilities.js`)**:
  - Added `'cypher'` to `GLB_AVAILABLE_AGENTS` (`cypher.glb`).
  - Replaced cylinder dummy in `spawnPracticeDummy` with Cypher champion mesh + `ccRig`, animated every frame in `entities.js` (`blind`, `nearsight`, `fragile`, `stun`, `root`, `slow`).
  - Separated `stun` (`stunUntil`) and `root` (`rootUntil`) in `_applyCC` so root chains render distinctly from stun spirals.
- **0s Cooldown Toggle (`game.js`, `index.html`)**: Converted `Hồi chiêu 0s` into a persistent toggle (`Hồi chiêu 0s: BẬT` / `TẮT`) that continuously resets cooldowns, charges, energy, and mana while enabled.

## 2026-11-27 — Miks Lobby Centering & Height (2.05m), Miks C Grenade Center, Practice Map Reset & Yoru X 12s
- **Miks Model (`models.js`)**: Added `ROTATE_Y_BY_AGENT = { miks: -Math.PI / 2 }` and `miks: 2.05` in `TARGET_HEIGHT_BY_AGENT` so Miks faces forward centered inside the lobby pedestal circle and matches standard champion height/hitbox (`2.05m` / `0.75m`).
- **Miks C Center (`models.js`, `abilities.js`)**: Added `loadMiksGrenadeMesh()` and attached `fp_miks_grenade.glb` to the center of Miks's `C` detonation zone.
- **Practice Mode Reset (`game.js`)**: Cleared `entities.dummies` and reset `practiceZeroCd` in `startMatch()` so every Practice Mode entry starts with a clean map and no leftover dummies.
- **Yoru X Duration (`agents_tank_assassin.js`, `abilities.js`)**: Set Yoru `X` (`yoru_ult`) duration to `12.0s`.

### 2026-11-27 — Raze Boombot Freeze Fix & Steve Diamond Sword Final Pose
- `public/js/engine/abilities.js`: Removed stray `pr.isRazeRocket` branch inside `this.boomBots` update loop (where `pr` was undefined and threw `ReferenceError` every frame, freezing the screen when Raze deployed Boombot).
- `public/js/engine/models.js`: Fixed `weapon_diamond_sword.glb` rotation (`-Math.PI / 2 - 0.36` on X) so the blade tip points upward and slightly forward (`-Z`), seated the bottom hilt inside Steve's restored right hand + cyan sleeve (`hand`, `sleeve`), and adjusted `basePos` for `mode === 'sword'` to `(0.30, -0.22, -0.46)`.

### 2026-11-28 — Raze Boombot GLB Model & Stationary Facing Viewmodels (Yoru X / Raze C)
- `public/assets/models/raze_boombot.glb`: Copied newest `raze_boom_bot__valorant.glb` from Downloads.
- `public/js/engine/models.js`, `public/js/engine/vfx.js`, `public/js/engine/abilities.js`: Added `loadRazeBoombotMesh()` and used `raze_boombot.glb` for both Raze `C` first-person hold viewmodel and deployed `boombot` pet on the map.
- `public/js/engine/models.js`, `public/js/engine/game.js`: Added `noBob` alongside `noSpin` for `yoru_mask` and `raze_boombot` so both stay completely still (`đứng im`) without spinning or bobbing when equipped, with faces oriented toward the screen (`+Z`).

### 2026-11-28 — Remove Legacy 3D Fallbacks & Cache Dedicated Ability Models
- `public/js/engine/models.js`: Added `specialPropProtoCache`, `getCachedSpecialProp()`, and `attachCachedSpecialProp()`, preloaded `fp_golden_apple.glb` alongside `fp_jett_knife.glb`, `fp_yoru_mask.glb`, `fp_miks_grenade.glb`, and `raze_boombot.glb`, and removed all legacy primitive 3D fallback meshes from `jett_knives`, `golden_apple`, `raze_boombot`, `miks_grenade`, and `yoru_mask`.
- `public/js/engine/vfx.js`: Removed legacy primitive chassis/bumper/eye/wheels/dish fallback meshes from `createPetMesh('boombot')` so deployed Boombot uses the cached `raze_boombot.glb` prototype directly.

### 2026-11-28 — Pet Target Detection Fix (Dummies + 8m Range)
- `public/js/config/agents_marksman_mage_support.js`: Expanded `raze_boombot` and `kj_alarmbot` `detectRange` from `4.0`m to `8.0`m.
- `public/js/engine/vfx.js`: Updated `createPetMesh('boombot')` default `coneR` to `8.0`m.
- `public/js/engine/abilities.js`: Fixed `boomBots` and all `isPet` seekers (`gekko_wingman`, `gekko_thrash`, `kj_alarmbot`, `skye_wolf`, `skye_hawk`, `fade_prowler`, `sova_drone`, `tejo_drone`, `skye_seeker`) so they detect `isDummy` targets in Practice Mode as well as champions (while respecting `yoruUltUntil`), added close-proximity `d <= 2.5` fallback lock-on so pets never run past targets at low FPS, and enforced `Math.max(8.0, ...)` minimum `detectRange`.

### 2026-11-28 — Custom Jungle Monster Attack Audio & Gekko E Flash
- `public/assets/audio/monster_attack.mp3`: Added user-uploaded jungle monster attack audio.
- `public/js/engine/audio.js`: Replaced the old synthesized "bạch bạch" thump + growl in `playJungleAttack()` with `./assets/audio/monster_attack.mp3` (decoded into `AudioBuffer` on `unlock()` with HTML5 `Audio` fallback).
- `public/js/engine/abilities.js`: Updated `gekko_dizzy` (`E`) to play `'flash'` audio on detonate, target both champions and Practice Mode dummies (`isDummy`), respect Yoru `X` flash immunity (`yoruUltUntil`), and apply `'blind'` (flash) + ability damage.

### 2026-11-28 — Remove Champion Overhead HP Bars & Show Hit-Target HP Above Crosshair
- `public/js/ui/hud_ui.js`: Removed champions from `_updateWorldHealthBars()` so champions no longer see each other's overhead HP bars; added `showHitTargetHp()` / `_updateHitTargetHp()` to display the hit enemy's current HP (`hp / maxHp` + bar) above the crosshair for 1.8s.
- `public/index.html`, `public/css/styles.css`, `public/js/engine/game.js`: Added `#hit-target-hp` inside `#crosshair-wrap` and wired `onUnitDamaged` to trigger `this.hud.showHitTargetHp(target)`.

### 2026-11-28 — Fix Red Buff Broken Front Arms / Ground-Stuck Claws
- `public/js/engine/entities.js`: Added a dedicated `c.type === 'red'` branch in `_animateMonster()` keeping `ArmL`/`ArmR`/`LegL`/`LegR` locked to `baseRot` (because `monster_red.glb` has the front claws baked into `LegL`/`LegR` while upper arms are in `ArmL`/`ArmR`) and animating the whole `modelRoot` with stomp/lunge/slam motion instead.

### 2026-11-28 — Waylay E2 Gold-Silver Screen FX, Q 15m/14m 3D Dash, X 1s Warning Delay
- `public/js/config/agents_tank_assassin.js`: Updated Waylay `Q` (`distSingle: 15`, `distDouble: 14`), `E` (`tpDarkness: true`, `tpTint: 'tp-gold-silver'`), and `X` (`castDelay: 1.0`).
- `public/css/styles.css`, `public/js/engine/game.js`: Added `#fx-tp-darkness.tp-gold-silver` gold + silver recall vignette for Waylay E2 and skipped ground gravity clamp while `isDashing && c.dashing3D` so Waylay can dash upward into the sky.
- `public/js/engine/abilities.js`: Applied `d.dirY` vertical movement in `activeDashes` for 3D dashes (`waylay_q`), and added `castDelay` + ground warning zone (`warnGrp`) to `line_cc` (`waylay` X).

### 2026-11-28 — Brimstone C Yellow Wind Swirl & X 1s Red Circle Warning Delay
- `public/js/config/agents_marksman_mage_support.js`: Updated Brimstone `C` (`Stim Beacon`) to `color: 0xfacc15, element: 'wind'` and `X` (`Orbital Strike`) to `castDelay: 1.0`.
- `public/js/engine/vfx.js`: Added `stim_beacon` yellow beacon + rotating wind-swirl ring arcs in `createElementalZone()` (replacing fire flames).
- `public/js/engine/abilities.js`: Applied `p.element` override for `zone_buff`/`zone_dot` (`Stim Beacon` uses yellow `'wind'` trail/ring instead of fire), and added `p.castDelay` red ground circle warning (`CircleGeometry` + `createLandingReticle`) before `Orbital Strike` (`X`) detonates.

### 2026-11-28 — Waylay Mid-Air Hover Between Double Dash & Hinder (Trì Trệ) Visual FX
- `public/js/engine/abilities.js`, `public/js/engine/game.js`: Added `unit.hoverUntil = now + (p.doubleDelay || 0.7)` on Waylay double-dash (`waylay_q`) and suspended gravity while `hoverUntil > now` so Waylay hovers mid-air during the delay before the second dash.
- `public/js/engine/models.js`, `public/js/engine/game.js`, `public/js/engine/entities.js`: Added golden prismatic ring + orbiting shard visual (`hinderPrism`) for Waylay's `hinder` (`Trì Trệ`) debuff on both champions and Practice Mode dummies.

### 2026-11-28 — Clean Concise Ability Descriptions
- `public/js/config/agents_crossover.js`, `public/js/config/agents_marksman_mage_support.js`, `public/js/config/agents_tank_assassin.js`: Rewrote all champion ability `desc` strings to concisely state only the action/effect, damage, and debuffs/buffs with durations, removing redundant visual/flavor/range/internal-mechanic phrasing.

### 2026-11-28 — Freddy Q Empowered Claw, C/X Black Shockwaves & X 30s Pounce
- `public/js/config/agents_crossover.js`: Updated Freddy `C` (`width: 22.0`, `blackShockwave: true`), `Q` (`kind: 'freddy_q_buff'`, 5s claw empowerment + bonus physical AoE damage + slow + screen scratch), and `X` (`kind: 'freddy_ult'`, 40m black shockwave blind + 30s empowered pounce state with deferred cooldown).
- `public/js/engine/vfx.js`, `public/index.html`, `public/css/styles.css`: Replaced `spawnWhiteTripleClawSlash` with 3 jagged crimson-red dripping claw slashes, added `spawnBlackShockwave()`, and added `#fx-freddy-scratch` 3-claw red screen scratch overlay.
- `public/js/engine/abilities.js`, `public/js/engine/game.js`: Implemented `freddy_q_buff`, `freddy_ult`, `consumeFreddyX()`, melee AoE cleave + bonus damage during `freddyQUntil`, and `freddyScratchUntil` overlay trigger.

### 2026-11-28 — Reveal Glow, <4m Wall Throw Passthrough, Yoru Q Bounce, Raze Q +50% Lift
- `public/js/engine/game.js`: Enabled `glowOutline` for all enemy champions with `revealedUntil > now` (in addition to `glowingUntil`).
- `public/js/engine/abilities.js`: Updated `thrownProjectiles` so throws pass through/over walls `< 4m` high and detonate immediately below impact on `>= 4m` walls; added `bounceOnWall` (`0.2s` bounce-back detonation) for Yoru `Q`.
- `public/js/config/agents_tank_assassin.js`, `public/js/config/agents_marksman_mage_support.js`: Enabled `bounceOnWall: true` on Yoru `Q` and increased Raze `Q` `verticalLift` to `9.75` (`+50%`).

### 2026-11-28 — Pull Zones (Astra C, Kirby E): 50% Slow, Forced Continuous Pull & Center Lock
- `public/js/engine/abilities.js`: Updated `this.zones` loop for `z.pullCenter` zones to apply a continuous 50% slow (`isPullSlow`), continuously pull enemies inside the radius toward `(z.x, z.z)` at `3.2 m/s` (allowing outward walking at reduced net speed until exiting `z.radius`), and lock movement (`pullLockUntil`) when standing at the center (`dist <= 1.25`).
- `public/js/engine/game.js`, `public/js/engine/bot_ai.js`: Respected `pullLockUntil` and `rootUntil` in player and bot movement updates.

### 2026-12-01 — Fix Red Buff Continuous Burn Damage
- `public/js/engine/entities.js`: Removed continuous frame-by-frame `burnUntil` application from Red Buff's melee hit so Red Buff deals clean melee damage without nonstop burn ticks.
- `public/js/engine/game.js`: Cleared `burnUntil` and `redBurnUntil` on fountain recall.
