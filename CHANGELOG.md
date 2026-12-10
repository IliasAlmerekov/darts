# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0),
and this project does **not** yet follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html), but will adopt it in the future.

## [Unreleased]

### Added

- Tests: added a production-build Playwright suite (`npm run test:e2e:preview`, `playwright.preview.config.ts`, `tests/preview/`) that runs in CI against `vite preview` to verify single-reload recovery and the 15-second suppression window on stale-chunk 404s (#510)
- PWA: replaced the placeholder `public/manifest.json` with a `vite-plugin-pwa`-generated `manifest.webmanifest`, generated 192×192, 512×512, 512×512 maskable, `apple-touch-icon`, and real favicon assets, and added a production-only Workbox service worker (`injectManifest` with `registerType: "autoUpdate"` and `RangeRequestsPlugin` for Safari/iPadOS audio range requests) that precaches the app shell, fonts, icons, and sounds while leaving `/api` uncached. Startup now listens for `vite:preloadError` and reloads once with a 15-second `sessionStorage` suppression window (keeping lazy routes on their Suspense fallback while reloading) before falling through to `ErrorBoundary`. `deploy/frontend.nginx.conf` serves `index.html`, `sw.js`, and `manifest.webmanifest` with `Cache-Control: no-cache` and `/assets/` with immutable caching (#514)
- Logging: production builds also send each `clientLogger.warn` and `clientLogger.error` entry to `POST /api/client-logs`, as a `text/plain` beacon with a keepalive `fetch` fallback. At most 10 entries a minute leave the browser, a repeated event and error message once; each entry is cut to the backend limits and drops `context` above 16 KB. Uncaught runtime errors and unhandled rejections are logged as `window.error` and `window.unhandledrejection`. Each entry carries the build's release, the short commit SHA the release workflow passes into the image as `VITE_RELEASE`, or `dev` (#515)
- Local stack: a `browser` service runs agent-browser 0.44.0 with Chrome for Testing 158.0.8127.107; agents drive it through `scripts/browser.sh` for manual browser checks (#570)
- Game: throw and undo send the last state version the server reported as `If-Match`: the version of the game load (`X-Game-State-Version` or `ETag`), then that of each ack; without one they send no `If-Match`. A 409 `GAME_STATE_VERSION_MISMATCH` reloads the game without the "not saved" notice. A throw refused with `GAME_THROW_NOT_ALLOWED` whose reload shows a finished game follows it to the summary without a notice. The summary's undo sends the version of the game page's last ack when it has one, and opens the game page on a version mismatch (#580)
- Game: while a failed reload leaves the game waiting for Retry (`offline`), the browser's `online` event starts that reload once by itself. A failed first load over a cached game (`loadFailed`) still waits for a tap, and the Retry button works as before (#518)

### Changed

- Routing: consolidate route error boundaries while preserving layouts (#588).

- Store: collapsed the repeated `sessionStorage` read/write handling for `$currentGameId`, `$invitation`, and `$preCreateGameSettings` in `src/shared/store/game-session.ts` into a single `createPersistedAtom` helper with shared `game_session_storage_read_failed` and `game_session_storage_persist_failed` log events; all three atoms remain persisted per ADR 0004 (#522)
- Assets: moved `@fujiui/react/styles.css` out of the global stylesheet into `src/shared/ui/profile-statistics/` so only Player profile and Public profile load it (shrinking the entry CSS from 125.7 KB to 17.4 KB raw), converted the CircularXX fonts to `.woff2` with `font-display: swap` and preloaded the regular weight in the built `index.html`, deleted the four unused sound files and re-encoded the five active sounds as trimmed mono 64 kbps MP3s (removing `startTime` from `soundPlayer`), and downscaled the embedded PNG in `madeByDeepblue.svg` from 62.3 KB to 8.1 KB (#517)
- Deploy: Caddy compresses HTML, CSS, JavaScript, JSON and SVG with zstd or gzip, as the client's `Accept-Encoding` allows. An explicit content-type list replaces Caddy's default matcher, so the `text/event-stream` room stream stays uncompressed and each event still reaches the browser at once. The changed `Caddyfile` reaches the server only by copying it there, running `init-server.sh` again and recreating the proxy container, as `deploy/README.md` describes (#508)
- Game: each session state replays the pending throws and builds its view once, so `getView()` keeps the same `activePlayers` array until the state changes. Sending the head of the queue no longer notifies the listeners, because nothing on screen depends on it: one throw tap renders the scoreboard twice, for the tap and for the ack, instead of three times (#516)
- Lint: four local rules keep components a view layer. A page component runs no effect (`LoginForm` and `GamePlayerItemList` move theirs into `useLiveRegionText` and `useScrollToActivePlayer`). No component nests ternaries or takes a visibility prop. Only `src/shared/ui/` imports `@fujiui/react`. `docs/convention/react.md` describes them under View layer (#573)
- Tests: `npm run mutate` runs StrykerJS mutation testing with the Vitest runner on demand. `docs/convention/testing.md` asks to run it on the source files whose tests change and to cover surviving mutants that change visible behaviour. It is not part of CI or `validate:push`, because a full run over `src/` takes over an hour (#568)
- Lint: `npm run depcruise` fails on a circular import in `src/`, in `validate:push` and as a CI step. It uses `dependency-cruiser` and skips cycles that run only through `import type`, which the build erases. `src/` has no runtime cycle today (#560)
- Build: Node.js moves from 24 to 26.14.0, the current LTS release, in `.nvmrc`, the GitLab CI, dev Compose and production images, and `@types/node` 26. The production image built on 24.22.3 while the other pins read 24.22.1; all pins now agree (#561)
- Lint: ESLint runs the 33 `eslint-plugin-unicorn` rules of `@nkzw/oxlint-config` and `@cloudflare/oxlint-config`, among them `no-invalid-fetch-options`, `no-invalid-remove-event-listener`, `no-array-fill-with-reference-type`, `prefer-set-has` and `consistent-function-scoping`. The plugin is pinned to 65, the last release that supports ESLint 9. `catch-error-name` also accepts `cause`, the only name `anti-slop/no-unknown-parameters` allows for an `unknown` parameter. Tests may keep helper functions inside a test. `getCheckoutSuggestion` builds its comparators and the plan B cache once per call instead of once per route length (#558)
- Lint: ESLint runs the 15 rules of `@nkzw/oxlint-config` that core ESLint, `typescript-eslint` and `eslint-plugin-react` provide, among them `array-callback-return`, `no-self-compare`, `no-new-wrappers`, `no-warning-comments`, `object-shorthand`, `react/jsx-no-script-url` and `react/jsx-props-no-spread-multi`. `prefer-arrow-callback` allows named functions, so `React.memo(function Name(...))` keeps its DevTools name. `@typescript-eslint/array-type` requires `Array<T>` and `ReadonlyArray<T>` instead of `T[]`; its autofix rewrote 247 types in 104 files (#556)
- Lint: ESLint ignores `eslint-disable` and other config comments (`noInlineConfig`) and `npm run eslint` fails on any warning (`--max-warnings 0`), so a comment can no longer switch a rule off. The three exceptions moved to `eslint.config.mjs`, scoped to `client.test.ts` and to the new `src/shared/api/abortRejection.ts`, which holds the abort rejection of `client.ts`. `react-hooks/exhaustive-deps`, `incompatible-library` and `unsupported-syntax` are errors. Stylelint reports needless, invalid-scope and description-less disables (#547)
- Tests: a Vitest test that logs `console.error` or `console.warn` fails (`src/test/failOnConsole.ts`). `clientLogger` lines and React's "not wrapped in act(...)" warning, which depends on CPU load, still pass. Tests that logged unmatched routes, a missing `HydrateFallback` or `act()` warnings now wait inside `act()`, unmount before resetting stores, and give loader routes the fallback `App.tsx` uses. CI fails a Playwright spec that passes only on retry (#547)
- Build: CI and `validate:push` run unit tests with coverage, and the thresholds rise from 75/70/65/75 to 93/95/85/93 (lines, functions, branches, statements). `tsconfig.json` turns on `noImplicitReturns`, `noImplicitOverride`, `verbatimModuleSyntax` and rejects unreachable code and unused labels. `knip` checks `tests/` and fails on unlisted dependencies (#547)
- Lint: ESLint runs the `typescript-eslint` `strictTypeChecked` rules and `explicit-module-boundary-types` as errors. Dead checks on schema fields with defaults are gone, loaders and prefetch call `queryClient.query()` instead of the deprecated `ensureQueryData`, `fetchQuery` and `prefetchQuery`, and checks after an `await` read the abort or dispose flag through `isAborted()` or `isDisposed()` (#548)
- Tests: use strict fetch stubs, real routers and browser boundaries instead of module mocks. ESLint rejects module mocking (#538)
- Tests: the keyboard test checks the audio unlock through a stubbed `Audio`, and the profile error test reaches its fallback through a response that fails the schema, not a replaced API function (#538)

- Lint: ESLint runs anti-slop `no-chained-type-assertions` on every `.ts` and `.tsx` file, tests included. It also rejects angle-bracket chains such as `<string>(<unknown>value)`. The local duplicate in `eslint/conventions.mjs`, which checked only production code, is gone (#539)
- Lint: ESLint enforces anti-slop `require-readable-spacing`, a blank line around functions, types, multi-line declarations, blocks and control statements. `eslint --fix` inserts it (#537)
- Lint: ESLint runs the generic rules of [anti-slop](https://github.com/dmmulroy/anti-slop), all but its Effect group, vendored in `eslint/anti-slop/` and loaded through `@oxlint/plugins`. They reject `typeof` narrowing, `unknown` parameters and returns, `Record<string, unknown>`, conditional empty-object spreads and assertions without a `// SAFETY:` comment. Untyped input (session storage, `location.state`, SSE messages, `ApiError` bodies) is parsed with Valibot, and `isRecord` is gone. A players event with malformed JSON now logs `room.players.sse-invalid-payload` instead of `room.players.sse-parse.failed` (#536)
- Agents: `AGENTS.md` and `docs/agents/publishing.md` request a CodeRabbit or Greptile review only when the user asks, not after every PR and push, and follow up only on the bot the user asked for. Pushing, opening a PR and posting on one move to the `AGENTS.md` Guardrails, so agents ask first whether or not a bot review runs (#533)
- Lint: the manual `rg` checks of `docs/convention/` run as ESLint rules in `eslint/conventions.mjs`, each with a message that names the fix and its convention file. `src/test/architecture/convention-rules.test.ts` proves each rule reports a violation and allows the convention. A page's part folders may import the page's CSS Module, as `styling.md` already allowed for page sections (#528)
- Lint: ESLint runs the type-aware rules of `@cloudflare/oxlint-config` (floating promises, `no-unsafe-*`, exhaustive `switch`, type-only imports, `eqeqeq`) and `curly`. Test files and test helpers keep the looser rules Cloudflare allows for mocks. `apiClient` accepts request headers only as a plain object, because it spreads them and a `Headers` instance would lose its entries (#527)

### Fixed

- Auth: a session check that times out no longer counts as "logged out". The protected routes show an error with Retry instead of the login page, and only Retry checks the session again; only a 401 still leads to the login page (#513)
- Game: throw and undo requests time out after 8 s instead of the 30 s client default, so a stalled Wi-Fi blocks the keypad for 8 s before the game reloads and shows that the last throws were not saved (#511)
- Lint: knip reads its config again. It never loaded `knip.config.json`, a name knip does not look for, so CI and `validate:push` ran it on defaults. The file also held four `rules` keys knip does not know and a `project` pattern that matched no file. `knip.json` replaces it and keeps only the `$schema`, pinned to knip 6; the Vite, Vitest and Playwright plugins find the entry and test files, and every issue type stays an error (#566)
- Routing: the `/start`, `/game` and `/settings` loaders read the tablet game again even when the wall clock stepped back. TanStack Query compares `Date.now()` with the read's time, so after a backward step an older read looked fresh and a loader could redirect by it, for example to `/start` while game 7 had started. WSL2 steps its clock back by about 1.9 s under heavy CPU load, which made a tablet game gate test fail (#553)
- Tests: the App routing, admin layout, game page, Player profile, start and statistics page tests wait in `act()` for their router or query requests (`settleRouter`, the new `src/test/settleQueries.ts`) before they query the page. The App routing suite loads the lazily imported pages while Vitest collects the file and waits on the router it hands to `App` through `createAppRouter`, so the first import of a page (up to 1.4 s on an idle host) no longer counts against a test's 5000 ms timeout. The Public profile and start page tests no longer raise their timeouts (#552)
- Tests: the games overview page tests wait in `act()` until the router's loader finishes (`src/test/settleRouter.ts`) before they query the page, so a slow first render under a busy CPU no longer runs out the 1-second `findBy` timeout (#546)
- Tests: the keyboard reorder spec waits until dnd-kit binds its keydown listener, a `setTimeout(0)` after the pick-up, before it presses Arrow Down. In CI it sometimes pressed the key too early and passed only on retry (#547)
- Tests: the Public profile and tablet game gate render tests wait in `act()` until the router's loaders finish (`src/test/settleRouter.ts`), so a slow first render under a busy CPU no longer runs out the 1-second `findBy` timeout (#532)

### Removed

- Store: removed the unused `getActiveGameId()` wrapper in favour of `$currentGameId.get()` (#522)
- Code review: CodeRabbit no longer reviews this repo. `.coderabbit.yaml` is gone, and `docs/agents/publishing.md` and `docs/agents/review.md` drop the `@coderabbitai review` loop, leaving Greptile as the configured review bot (#534)

## [0.5.1] - 2026-11-10

### Added

- Profile: in the History tab, another registered player's name links to their Public profile at `/playerprofile/{id}`, read from `GET /api/player/{id}/profile`. The player-only page shows the player's name, avatar and Profile statistics, without recent games, registration date or Log out. A player without games sees empty statistics, the own id redirects to the Player profile, and `404` shows "Player not found". The admin has no route to it. The statistics card and the Overview blocks move to `src/shared/ui/profile-statistics/`, so both pages share them (#498)

### Changed

- Deploy: releases build `darts-backend` at `c8efdfa`, so 0.5.1 ships the backend that the Public profile needs. `GET /api/player/{id}/profile` returns another registered player's name and statistics to a player; the admin gets 403 `ACCESS_DENIED`, and a guest, the admin account or an unknown id gets 404 `PLAYER_NOT_FOUND`. `GET /api/player/{id}/avatar` now returns any registered player's avatar to a player, not only their own (darts-backend#298). No migrations run (#503)

### Fixed

- Start page: a long press on the move icon of a selected player on a tablet no longer opens the browser's image menu, so press and drag reorders the player. The move and delete icons and the "Play as a guest" icon can no longer be dragged as images or selected, and the move button cancels its context menu (#504)
- Start page: after a drop, the selected players show the new order in the same render in which the drag ends, so the rows between the old and the new place no longer jump back for a frame (#504)

## [0.5.0] - 2026-11-06

### Added

- Player profile: the hit distribution filters by All games, Single-Out, Double-Out or Triple-Out from `hitDistributionByOutRule` of `GET /api/player/profile` (darts-backend#289). Up to 150 hits the board draws a dot per hit, past that the board keeps its own colours, faded, and lays blue over each hit board field as strong as its hit frequency; Bull and Bullseye each have their own hit frequency step. "Most hit fields" lists the five most hit fields in place of the hit frequency legend, and a click, Enter or Space on a sector opens a card beside the sector with its single, double and triple hits (#481)
- Deploy: CI tests avatar directory permissions and configuration in rollout and rollback, including ACLs and closed parent directories (#429)
- Player profile and Statistics: the player's avatar from `GET /api/player/{id}/avatar` shows in the profile circle and left of each name on Statistics, with the user icon when there is no picture; production mounts the avatar folder named by `AVATAR_HOST_DIR` read-only into the backend (#429)
- Game: show checkout suggestions in empty throw slots (#427)
- Waiting room: a "My profile" icon link at the top right of the card opens the Player profile in the loading, lobby and started views; browser back returns to the Waiting room, and the player stays in the game. The removed view keeps "Go to my profile" as its only way out. A player removed from the lobby while on the profile sees the removal on return; a game finished or aborted meanwhile opens the profile instead, decided by the new seat lookup `GET /api/player/games/{gameId}/seat` (#381)

### Changed

- Deploy: releases build `darts-backend` at `1439f51`, so 0.5.0 ships the backend this frontend already follows. `GET /api/player/profile` counts hits per board field and splits them by out rule (darts-backend#286, darts-backend#289). `positions`, `playerIds` and `excludePlayerIds` take at most 10 entries, and a longer list gets 422 `REQUEST_VALIDATION_FAILED` (darts-backend#294). Guest add, reorder and invitation create answer with fixed response objects (darts-backend#293). An unknown game id gets 404 `GAME_NOT_FOUND` on every route, a leave without `playerId` gets 400, a query parameter of the wrong type gets 400, and a rolled-back transaction gets 409 `CONCURRENT_CHANGE` (darts-backend#273, darts-backend#278, darts-backend#279, darts-backend#280). Symfony moves to 8.1.11 for security advisories (darts-backend#283). No migrations run (#499)
- Login and register pages: `LoginForm`, `RegisterForm` and `JoiningScreen` move from the page root into `components/`, so every page root now holds only the entry, its CSS Module, the page hook, the route loader and their tests. Behaviour is unchanged (#457)
- Player profile and start page: files move into part folders. The profile gets `overview/`, `performance/`, `history/` and `hit-distribution/`, and the components the tabs share stay in `components/`. The start page moves its remaining components into `guest/`, `roster/` and `qr-code/`. Behaviour is unchanged (#457)
- Game page: files move into part folders (`scoreboard/`, `checkout-suggestion/`, `keyboard/`, `overlays/`), and `useGameSounds`, `useWakeLock` and `useGamePageEffects` move to `lib/`. The page root keeps the entry, its CSS Module, `useGameSession` and their tests. `GLOSSARY.md` adds the Scoreboard term. Behaviour is unchanged (#457)
- API: the contract dump shows `maxItems: 10` on `positions` of the reorder request and on `playerIds` and `excludePlayerIds` of room create (darts-backend#267), and room create no longer lists 409 `GAME_ROOM_FULL`. The client sends neither list on room create and one entry per lobby seat on reorder, so no code changes (#490)
- Auth: login and registration pick the next page the same way. A Remembered login on `/register` shows "Checking your login…" and redirects like `/` does, instead of showing the form. An admin who logs in goes to the protected page they came from or to `/start`, where the start page finds the Tablet game; the login page no longer sends them to a stored `/start/<id>`. A player whose login answer has no game no longer keeps a game id from an earlier session. `registerUser` logs `auth.registration.failed` and `auth.registration.unsafe_redirect` itself (#454)
- Start page: `useStartPage` returns its values grouped as `roster`, `guest` and `create`, the roster's guest add reports a full lobby and a taken username as their own results, the remove handler takes only the player id, and the guest and create/start hooks have their own tests (#471)
- Game: the finish overlay shows "Player Finished!" with the subtitle "Continue the game with the remaining players?" on a white card. Its buttons are, top to bottom, a blue "Continue game", a grey "Finish game" and an outlined "Undo last throw" with the undo icon (#472)
- Agent context: scope and checks follow the change; optional runtime and publishing guidance loads on demand, sibling paths resolve from the main checkout, contract refreshes preserve the existing dump on failure, Codex keeps project-level Context7 access, and bot reviews require current-head evidence (#483)
- Agent rules: each issue is worked in a git worktree that `scripts/worktree.sh new` creates and `prune` removes after the merge; a mocked e2e run from a worktree starts its own Vite on :5174. Review rules and the CodeRabbit loop move to `docs/agents/review.md`, and the PR body rules into the comments of the PR template (#483)
- Player profile: the hit distribution heatmap draws each hit as one blue dot of 6 mm radius with a white outline in its board field, in place of a large glow per board field plus a small dark dot per hit; the hit frequency step sets each dot's strength (#479)
- Summary: move actions into one workflow and share game start cleanup between rematches and the start page (#451)
- Player profile: the hit distribution heatmap reads the 62 board fields of `hitDistribution` from `GET /api/player/profile` (darts-backend#286) and draws one heat spot per board field, so a treble or double shows on its ring; every board field and the centre share one scale against the most hit board field (#426)
- Player profile: the hit distribution heatmap draws every hit as a small dot scattered inside its board field, on top of the heat glow, in place of the heat spot's solid dot (#431)
- Agent rules: `## Review feedback` in `AGENTS.md` has agents comment `@coderabbitai review` once a PR is open and after each push of fixes for CodeRabbit findings, because CodeRabbit no longer reviews this repo on its own with fewer than 10 stars. It says when a review is finished and when the loop ends (#474)
- Roster: keep seat order in the query cache and reconcile room stream updates (#452)
- Game: centralize game state and settings cache writes (#453)
- API: the guest add response must carry `player.isGuest`, and the invitation create response must carry `gameId` and `invitationLink`, as the refreshed backend contract (darts-backend#293) requires; a response without them fails validation (#487)
- API: `leaveRoom` requires the `playerId`, as the backend now answers a leave without one with 400 (#463)
- Tooling: update frontend dependencies and Stylelint (#465)
- Game: move throw synchronization and recovery into a single game session (#450)
- Docs: page files are grouped by the part of the page they serve, and VS Code nests tests and styles under their file (#456)
- Assets: the undo icons `undo-copy.svg` and `undolinkbutton.svg` are now `undo-dark.svg` and `undo-button.svg` (#358)

### Removed

- Assets: 14 icons and the CircularXX Black and Italic font files that nothing referenced (#358)

### Fixed

- Errors: the backend codes `BAD_REQUEST`, `UNSUPPORTED_MEDIA_TYPE` and `REQUEST_REJECTED` show the screen's own error text instead of the raw code (#462)
- Build: load the Vite config with the native loader without warnings (#465)
- Errors: a `409 CONCURRENT_CHANGE` from the backend shows "Another request changed this at the same time. Please try again." instead of the raw code; on login and registration it also asks to reopen the invitation link (#459)
- Deploy: accept avatar directories that grant the backend access through an ACL on Ubuntu with Rust coreutils (#429)
- Deploy: build the backend commit that serves player avatars, so the released app can load pictures instead of always showing the fallback (#429)
- Start page: a malformed `players` event from the room stream is ignored as a whole and keeps the last valid lobby roster, instead of crashing the page or scrambling the player order (#437)
- Summary: Play Again reads the finished game's settings before it asks for the rematch, so a failed read leaves nothing behind and a retry works; when the rematch lobby cannot be started, the summary shows the error and then opens that lobby's start page instead of a stale tablet game (#436)
- Game: only the player list scrolls now, so the header and keypad stay in place and the active player is no longer hidden under the keypad after a turn change (#443)
- Game: a tap during the turn-change scroll on iPad no longer leaves the active player off screen; the next throw finishes the scroll (#441)
- Tests: unit tests run on the default `/api` base even when `VITE_API_BASE_URL` is set in the shell or a `.env` file (#461)

## [0.4.4] - 2026-11-02

### Added

- Settings: a Sound group turns game sounds on or off on this device; the choice stays after a reload (#434)

### Fixed

- Game: taps on iPad no longer get slower as a game goes on; the sound player keeps three audio elements per sound instead of a new one per throw (#432)

## [0.4.3] - 2026-11-02

### Fixed

- Game: on iPad, fast taps on one keypad button no longer wait or zoom the page; the keypad acts on touchend, because WebKit ignored `touch-action` there (#421)

## [0.4.2] - 2026-10-31

### Fixed

- Game: taps on iPad reach the scoreboard at once, and two fast taps on one button (20, 20 or Undo, Undo) both count. `html` and every `button` get `touch-action: manipulation`, so WebKit no longer waits for a double-tap zoom; pinch zoom still works (#421)

## [0.4.1] - 2026-10-30

### Fixed

- Deploy: releases build `darts-backend` at `945374d`, which upgrades `brotli-libs` to 1.2.1-r0 in the backend image and fixes the critical CVE-2026-111497. The base image `php:8.4.27-fpm-alpine` still ships 1.2.0-r1, and the release Trivy gate stopped v0.4.0 before deploy, so 0.4.1 is the first release that ships the 0.4.0 changes (IliasAlmerekov/darts-backend#230)

## [0.4.0] - 2026-10-30

### Added

- Code review: `.coderabbit.yaml` sets CodeRabbit up as a senior reviewer that follows `## Review guidelines` in `AGENTS.md`. It reviews every push of a ready PR, keeps the PR body untouched, and runs only the scanners CI lacks. Each finding has five parts (Severity, Location, Evidence, Impact, Fix), and the new `## Review feedback` tells agents to reproduce a finding before they act on it (#264)
- Tests: regression tests for the throw sync rules of ADR 0003, ahead of the game page refactor. A Playwright spec covers auto-finish from the winning throw to the summary. Expected failures cover a late throw response from the previous game (#95), `/finish` before the winning throw is acknowledged (#96), a failed sync with Retry (#98), competing summary actions (#100), a queue of six throws (#105), a rejected throw that rolls back the next player's throws, undo of an unsent throw, and taps that change the scoreboard within 200 ms on a 1500 ms backend (#123)
- Logging: a render error that no route boundary catches goes to `clientLogger` as `root.render.failed`, and an error React recovers from goes as the warning `root.render.recovered` with its `cause`. Both carry the React component stack under `context`. Route errors stay logged once by the route `ErrorBoundary` as `route_error_boundary_crash` (#307)

### Changed

- Deploy: releases build `darts-backend` at `7b71a39`. The backend changes its API contract, and this frontend follows it, so 0.4.0 ships both together. Unknown keys in a request body get 422 `UNKNOWN_FIELD`, and throw bodies no longer carry `isBust` (IliasAlmerekov/darts-backend#184, IliasAlmerekov/darts-backend#209). The legacy throw routes, four unused game routes and `POST /api/invite/process` are gone (IliasAlmerekov/darts-backend#191, IliasAlmerekov/darts-backend#209, IliasAlmerekov/darts-backend#211). Cross-origin writes get 403 `CROSS_ORIGIN_REQUEST`, a failed login always answers 401 `LOGIN_INVALID_CREDENTIALS`, and a request without a login answers 401 `AUTHENTICATION_REQUIRED` (IliasAlmerekov/darts-backend#181, IliasAlmerekov/darts-backend#183, IliasAlmerekov/darts-backend#187). Start returns the game state, averages are three-dart averages, and room create and rematch answer with the `gameId` the frontend now requires (IliasAlmerekov/darts-backend#163, IliasAlmerekov/darts-backend#165, IliasAlmerekov/darts-backend#222). The finishing throw closes its round without opening an empty one, a game that is not `started` reports no active player, and a start with a duplicate or unknown id in `playerPositions` gets 400 `GAME_INVALID_PLAYER_ORDER` (IliasAlmerekov/darts-backend#224). The backend also adds `GET /api/ready` and drops ten unused Symfony packages (IliasAlmerekov/darts-backend#186, IliasAlmerekov/darts-backend#228). Six migrations run. Three rewrite data: one merges duplicate rounds, links invitations to their game and drops `game.invitation_id`, one copies `game_players.placement` from `position`, and one replaces the double-out and triple-out flags with one out rule. The other three drop `game.type` and the `player_stats` and `messenger_messages` tables (#419)
- Game: the finish overlay opens only for the first checkout, a throw that takes a player to 0 while no other player is at 0. Later checkouts, and a game loaded with a player already at 0, open none, so the summary's Undo no longer passes `skipFinishOverlay`. The overlay gains Finish game, which sends `POST /api/game/{gameId}/finish` once every tap is acknowledged and opens the summary with the server's ranking; a failed finish shows an error and the game stays playable. ADR 0003 records the new rule (#395)
- Conventions: hook return interfaces are named `Use<Hook>Result`. `react.md` now says `Result` instead of `Return`, and its new Verification grep flags an interface or `type` ending in `Return`, or a `Use*Result` declared with `type`. Seven interfaces are renamed and two `type` aliases become interfaces; no hook returns anything different (#216)
- Login: a login now cancels a Remembered login check that is still running, as registration already did, so its late answer can no longer replace the user who just logged in. `loginWithCredentials` resolves with the logged-in user and reads the session user itself; without one after an accepted login it rejects with `LoginSessionMissingError`, which still shows "Login failed. Please try again.". `acceptLoggedInUser` is async and cancels the auth check for login and registration. `useLogin` and `useRegistration` merge into `useLoginPage` and `useRegistrationPage`. A login without a game still keeps a stored Current game id; registration still clears it (#390)
- Pages: page entries and CSS modules take their folder's page name: `GamesOverviewPage.tsx`, `StatisticsPage.tsx` and their tests, plus `GamePage.module.css`, `SettingsPage.module.css`, `RegisterPage.module.css`, `GamesOverviewPage.module.css` and `StatisticsPage.module.css`. The app router test now mocks the games overview page by its real module path. Markup and behaviour are unchanged (#357)
- Lobby: consolidate roster mutations and ordering (#391).
- Architecture: use public import paths and direct lazy page entries, and enforce the shared lib alias in production code (#214)

- Game: `GamePlayerItem` takes the three resolved throw slots (`throwSlots`) instead of 12 current and previous throw and bust props, `isBust` and `roundsCountLength`. `getPlayerThrowsDisplay` reads the current and previous round itself, formats the `D`/`T` labels and returns a slot per cell (a label, the bust icon, or empty, each with its bust flag), with no React import and no unused `roundsCountLength`. The `usePlayerThrowsDisplay` hook and its test are gone. A row still skips re-rendering when its slots, score, name and flags are unchanged. The scoreboard looks the same (#388)
- API: the room create and rematch responses follow darts-backend#222. `POST /api/room/create` needs an integer `gameId`, and `POST /api/room/{id}/rematch` needs `success`, an integer `gameId` and `invitationLink` and drops `message`; a body without them fails validation instead of reaching the hand-written guards, which are gone. A rematch never calls the invite endpoint, `createRematch()` folds into `createRematchGame()`, and the summary page always stores the rematch invitation. The backend already sends these bodies, so screens are unchanged (#397)
- API: the invite path builder moves from `endpoints.ts` into `room.ts`, its only consumer, and `endpoints.ts` is gone, so the `@/shared/api` barrel no longer exports `createInviteEndpoint`. `architecture.md` and `api.md` no longer list endpoint constants in the barrel's public surface and describe one rule: each domain file owns its paths, and a path that 2+ domain files use moves to an internal `endpoints.ts`. Every request goes to the same URL (#354)
- API: `game.ts` splits by sub-domain. `throws.ts` holds `recordThrow`, `undoLastThrow`, `getGameThrowsIfChanged` and the ETag cache, `rematch.ts` holds the rematch calls, and both are internal files that `game.ts` re-exports, so consumers still import from `@/shared/api/game`. `gameThrowsResponseSchema` and the schemas it uses move to `schemas.ts`, and `GAME_ENDPOINT` to an internal `endpoints.ts`, since both files use them. Schemas, URLs and error behaviour are unchanged (#351)
- Game: consolidate session state and scoreboard reconciliation (#387).
- Finished game: the Podium and the Leaderboard render a `StandingsEntry` (name, rounds played, Three-dart average already formatted, `isPlaceholder` for the Podium placeholder) instead of a live-game `WinnerPlayerProps` with invented scores and empty rounds. `buildFinishedGameStandings` takes the finished players or nothing and returns only `podiumData` and `leaderBoardList`; the summary page wrapper and the `threeDartAverage` module are gone, the detail page wrapper only passes the players on, and `Podium` hides the placeholder card without a `list` prop. A negative round count now shows `-` instead of an average, like a player with no round; otherwise the Podium, the Leaderboard, the ranks and the average format look the same (#389)
- Types: API request and response types move from the `@/types` barrel to `@/shared/api/game` (`StartGameRequest`, `ThrowRequest`, `CreateGameSettingsPayload`, `UpdateGameSettingsPayload`, `FinishedPlayerResponse`, `GameSummaryResponse`, the rematch responses, `GameSettings`, `BackendPlayer`, `BackendRoundHistory`) and `@/shared/api/room` (`AddGuestPayload`, `AddGuestErrorResponse`). `@/types` keeps only client-only types and no longer re-exports API types, so `shared/types` no longer imports from `shared/api` and the ESLint exemption for `shared/types/game.ts` and `player.ts` is gone. `GameStatus` is no longer exported, since nothing outside `game.ts` uses it. Names, schemas and emitted JavaScript are unchanged (#346)
- API: `ThrowRequest` no longer declares `isBust`, so the compiler rejects a throw request that would carry it; darts-backend#209 answers such a request with 422 `UNKNOWN_FIELD`. No request sent it. The contract dump follows backend `main` and no longer lists `POST /api/game/settings`, `POST /api/game/{gameId}/rematch/start`, `GET /api/games/{gameId}`, `GET /api/games/{gameId}/finished` or `POST`/`DELETE /api/game/{gameId}/throw`, none of which the app calls (#392)
- Lint: render-flow files (`src/pages/**/*.tsx`, `src/pages/**/use*.ts`) may no longer import the DTO mapper `toLobbyPlayers`; `sortLobbyPlayers` and the `LobbyPlayer` type stay allowed, and `getFinishedPlayers` is now allowed because only `mapPlayersToUI` of `player-mappers` is banned. `docs/convention/api.md` defines a mapper as DTO -> UI, names UI-to-UI helpers and error-message functions as not mappers, and drops the start page exceptions (#194)
- Errors: `mapInvitationErrorMessage` and its texts move from `auth-error-handling.ts` to their own `src/shared/lib/error/invitation-error-message.ts`, and the login and registration page hooks import it from there. Every invitation error shows the same text as before (#352)
- API: undo sends `DELETE /api/game/{id}/throw/delta` instead of the deprecated `DELETE /api/game/{id}/throw`, the same path as recording a throw, and accepts only the backend's `UndoAck` in reply; a full game state fails validation. The game page applies the ack as before and reloads the game on a mismatch, and the summary page's undo reopens the game as before. darts-backend#62 can remove the old route once this is deployed (#382)
- Deploy: Caddy sends `Strict-Transport-Security: max-age=31536000` on every response: the frontend files, `/api` and the lobby stream. A browser that has seen it once uses HTTPS for this host on its own for a year, so a typed `http://` no longer sends a first request in clear text over the venue Wi-Fi. It replaces any value the backend sends, so it appears once. It has no `includeSubDomains` and no `preload`. The release archive does not ship the `Caddyfile`; install it on the VM as `deploy/README.md` describes (#375)
- Auth: the login form sends `_csrf_token=csrf-token`, the fixed field the backend's origin check reads, and a 403 `CROSS_ORIGIN_REQUEST` shows "Your request was blocked. Please reload the page and try again." on the login and registration pages. The deployed backend ignores the field, so this ships before backend `main` with darts-backend#135 is deployed (#376)
- Auth: login and registration errors come from the backend's error code and, for `422 REQUEST_VALIDATION_FAILED`, from each violation's `field` and `code`; the backend's `message` is never shown and no English or German text is matched. A failed login is a 401 `LOGIN_INVALID_CREDENTIALS` with "Incorrect email or password.", `LOGIN_RATE_LIMITED` keeps the `Retry-After` wait, and a gmail address shows the @db-n.com rule from `EMAIL_DOMAIN_NOT_ALLOWED`. Logout accepts the backend's 204, `GET /api/login/success` reads only the flat user and treats its 401 as logged out, and the CSRF prefetch and retry before registration are gone. This needs the backend sub-issues of darts-backend#45 deployed in the same window (#371)
- UI: the `@/shared/ui/button` barrel exports only `Button`. `SettingsGroupBtn` and its CSS Module move to `src/pages/GamePage/components/`, next to the settings overlay, their only consumer. The view toggle is renamed from `ViewToogleButton` to `ViewToggleButton` and lives in `shared/ui/statistics-header-controls/` as a private part of `StatisticsHeaderControls`, outside that folder's barrel. Markup, class names and behaviour are unchanged (#353)
- Auth: `clearClientSession()` moves from `shared/api/auth.ts` to `src/shared/lib/auth/clearClientSession.ts`, so the API layer no longer imports the query client or the stores. `logout()` only sends the request; `useLogout` clears the client session after a successful logout and then opens the login page. A failed logout still clears nothing and keeps the page with Retry, and the 401 handler behaves as before (#345)
- Routing: each page route loader lives in its own `<loaderName>.ts` next to the page hook: `gameDetailLoader.ts`, `gameSummaryLoader.ts` and `gamesOverviewLoader.ts` join `startPageLoader.ts`, and no page hook exports a loader. `App.tsx` no longer imports the page hooks, so the summary hook's rematch code leaves the entry chunk for the summary page's lazy chunk. Routes load the same data (#347)
- Login and registration: both forms submit through `<form action>` with `useActionState` instead of `onSubmit` with hand-written `loading` and `error` state, and the login page's second `submitError` is gone. The hooks return `formAction` and `values` instead of `login`/`register` and `handleSubmit`. Pending state, the mapped error messages, the request logic and the redirects are unchanged. React 19 resets the fields after an action, so each form feeds the submitted values back as `defaultValue` and a failed submit keeps every field (#159)
- Game page: `OverlaysSection`, `HeaderSection` and `KeyboardSection` move from the page entry into their own files under `src/pages/GamePage/components/`, and `getSyncMessage` moves to `lib/syncMessage.ts` with a unit test for every sync status. They still use `Game.module.css`, so class names, markup and behaviour are unchanged (#350)
- Game page: the optimistic throw and undo logic live together in `src/pages/GamePage/lib/optimisticThrow.logic.ts`. `applyOptimisticUndo` moved there from `shared/lib/game/` without its re-export shim, `playerThrowsDisplay.logic` moved to `lib/` and `usePlayerThrowsDisplay` to the page root, and `throws/` is gone. Behaviour is unchanged (#348, #349)
- Logging: a failed CSRF prefetch before registration logs the warning `auth.csrf_prefetch.failed` instead of a free-text message, as `docs/convention/errors.md` requires (#218)
- Settings: `SettingsPage` splits into the markup and the `useGameSettings` hook. The game mode options and helpers move to `shared/lib/game/gameMode.ts`, which the game page's settings overlay now imports instead of its own copy, and the default start score of 301 is one `DEFAULT_START_SCORE` there. The route game's settings live only in its query cache entry, which takes the optimistic change, the save response, or the rollback on a failed save; the page without a game id reads and writes the pre-create draft. The page behaves as before. The settings query also starts from the game store's game when the one-game settings cache holds another game, where the page used to wait without a request. The game page's settings overlay writes its save response to that cache entry too, so the settings page no longer shows or saves the mode from before that change. A failed save rolls the cache back only while it still holds that save's value, so it no longer overwrites a later save made after the page was left and opened again (#337)
- Game page: `Keyboard` uses `React.memo` instead of `memo` imported bare from `"react"`, as `docs/convention/react.md` requires (#215)
- Routing: an invalid game id (`abc`, `0`, `-5`, `1e3`) on `/start`, `/game`, `/settings`, `/summary` and `/details` answers 404 and shows the not found page, before the loader sends any request. These routes redirected to the tablet game, stayed on the summary with a settings error, or showed "Something went wrong". `ErrorBoundary` shows the not found page for a 404 route error and no longer logs it as `route_error_boundary_crash`. `/details/1e3` and `/details/1.5` were accepted before and are 404 now. ADR 0004 records the new rule (#260)
- API: the Player profile response follows the refreshed backend contract. It carries `registeredAt`, the Registration date, and the stats carry wins, win rate, checkout rate, checkout hits and attempts, the hit distribution, the most hit segment, favorite doubles and the highest finish from darts-backend#149. A response without the new required stats fields fails validation, so this needs the backend with darts-backend#149 deployed (#257)
- Player profile: "Member since" shows the month the player registered, such as "Member since Feb 2026", from `registeredAt` in the timestamp's own offset, without a "Sample data" badge. The line is left out while the profile loads, when it failed to load, and when the player has no valid Registration date (#262)
- Dependencies: `nanostores` is 1.5.5 and `@nanostores/react` is 2.0.1, which needs `nanostores` 1. The lockfile resolves one `nanostores` copy for the app and `@nanostores/react`, and the stores behave as before. `@nanostores/react` 2 runs on Node.js 22, 24 and 26 or later, so local installs on Node.js 25 print `EBADENGINE`. This replaces Dependabot PR #245 (#268)
- Dependencies: `vitest` and `@vitest/coverage-v8` are 5.0.5, on the current Vite 7. The Vitest config needs no change for the Vitest 5 migration guide, and coverage reports the same files with the same thresholds. Vitest 5 turns `clearMocks` on by default, so each test starts with empty mock call history; no test relied on calls from an earlier test. This replaces Dependabot PRs #297 and #298, which moved one package each and broke the exact peer between them (#290)
- Dependencies: `vite` is 8.3.5 and `@vitejs/plugin-react` is 6.1.2, which needs Vite 8. Vite 8 builds with Rolldown and Oxc and needs no config change. Lazy pages get chunks named after the page, `clientLogger` moves into its own chunk instead of warning about its mixed imports, and the first load is the same 343 kB of JavaScript spread over six files. Total JavaScript drops from 245.5 kB to 242.5 kB gzipped. The default build target rises to Chrome and Edge 111, Firefox 114 and Safari 16.4, so browsers older than that are no longer a build target. This replaces Dependabot PRs #296 and #299, which moved one package each (#291)
- Dependencies: `react` and `react-dom` are 19.3.1, `@types/react` and `@types/react-dom` are 19.3.0, and `npm ci` resolves without `--legacy-peer-deps`. The app behaves as before. `PaginationContent` and `PaginationItem` take `ref` as a normal prop instead of through `forwardRef`, and code and tests use `React.JSX` instead of the global `JSX` namespace, which `@types/react` 19 removes. Dependabot offers React majors again (#293)
- Dependencies: `typescript` is 6.0.3. TypeScript 6 deprecates `baseUrl`, so `tsconfig.json` drops it; the `@/` path aliases resolve as before because every `paths` entry starts with `./`. `typescript-eslint` 8.72.0 accepts TypeScript below 6.1, so the `"6.0"` pin stays. This replaces Dependabot PR #306, which failed `npm run typecheck` (#309)
- Not found page: a dart stuck in a cracked floor in front of a large "404", the heading "Page not found", the line "This page seems to have missed the target." and one "Back to start" link. The "Go to login" link is gone. The illustration is a 96 kB WebP. The page fits a 375 px phone and a 1024x768 tablet with "Back to start" in view and no horizontal scroll (#260)
- Player profile: Won, Checkout rate, Hit distribution, Favorite doubles, Highest finish and Most hit segment show the player's real statistics from `GET /api/player/profile` instead of sample values, and the "Sample data" badges and the "Consistent finisher" subtitle are gone. Rates show as whole percentages, a missing rate as "–", and each empty block shows one line, such as "No finish yet". Bull and Bullseye hits share the board's centre spot (#263)
- Agent rules: `.github/copilot-instructions.md` points to `AGENTS.md` instead of carrying its own outdated rules, so Copilot and CodeRabbit read one rule set (#265)
- Lint: ESLint runs the full `eslint-plugin-react-hooks` 7 `recommended` preset. Only `SettingsPage` (#213) and `useGamePlayersState` (#123) are exempt from `react-hooks/set-state-in-effect`. `SettingsOverlay`, `LoginForm`, `useEventSource`, `ViewToogleBtn` and `NavigationBar` no longer set state synchronously in an effect. `useEventSource` reports a new url as disconnected from its first render, and the login status region gets its text one frame after it mounts (#247)
- CI: Dependabot npm updates skip `eslint` and `@eslint/js` majors until `eslint-plugin-jsx-a11y` and `eslint-plugin-react` accept ESLint 10 as a peer. Minor and patch updates still arrive in the `npm-minor-patch` group. This replaces Dependabot PRs #244 and #249, which failed `npm ci` with `ERESOLVE` (#267)
- CI: Dependabot npm updates skip `react`, `react-dom`, `@types/react` and `@types/react-dom` majors until the React 19 migration in #293. Dependabot PR #285 moved only `react` and `@types/react` to 19 and failed `npm ci` with `ERESOLVE` (#294)
- CI: Dependabot npm updates skip `typescript` 7 and later until a `typescript-eslint` release accepts TypeScript 7; 8.72.0 accepts `>=4.8.4 <6.1.0`. Dependabot may offer TypeScript 6 instead. This replaces Dependabot PR #300, which failed `npm ci` with `ERESOLVE` (#302)
- CI: Dependabot npm updates skip `@types/node` majors, because `@types/node` follows the Node.js major in `.nvmrc` and a Node.js major is done by hand. Minor and patch updates still arrive in the `npm-minor-patch` group (#240)
- CI: the `e2e` job and the `E2E live` workflow run in the `mcr.microsoft.com/playwright:v1.64.1-noble` image, which ships Chromium and its system libraries. They no longer install those through apt, which hung for more than 8 minutes on a slow Ubuntu mirror (#275)
- Game page: `useGameSession` now loads the game on screen and is the only code that writes its store. It replaces `useGameState`, `useThrowHandler`, `useThrowQueue`, `useUndoFlow` and `useThrowReconciliation`. The throw queue follows ADR 0003, which is now accepted. Up to 6 throws may wait for the server. Each Undo tap steps the scoreboard back at once: an unsent throw leaves the queue without a request, and a sent one gets an undo request in the same queue. A rejected request drops the queue and reloads the game, so the next player's unconfirmed throws roll back as well. A status line above the keyboard shows "Syncing throws…" and "Your last throws were not saved." (#123)
- Game page: the settings button is disabled once the game has a throw, misses, busts and throws still on their way to the server included, and while the server has not answered an undo. Undoing every throw enables it again. `GAME_OUT_RULE_CHANGE_NOT_ALLOWED` and `GAME_CONFLICTING_OUT_RULES` from darts-backend#159 show a readable message instead of the raw code, and `docs/backend-api-contract.json` carries both (#321)
- Summary: Undo no longer writes the game store. It undoes the throw on the server and the game page loads the reopened game, so only `useGameSession` writes the game on screen (#123)
- Docs: the README trees list every folder in `src/` and `src/shared/` (`test/`, `query/`, `services/`), `soundPlayer` sits under `services/`, a short note names the local Compose stack, and a "Further reading" section links the conventions, ADRs, test plans, `GLOSSARY.md`, `SECURITY.md` and `AGENTS.md`. `.env.example` documents the optional `VITE_API_BASE_URL` (#356)
- Docs: the test plans moved from `specs/` to `docs/test-plans/`, with a README on how they relate to `tests/`; the `// spec:` comment of each Playwright spec points there. The finished player profile feature docs moved to `docs/archive/player-profile-login-success/`, and Vitest drops the `specs/**` exclude that no longer matches anything (#359)
- Docs: ADR 0005 records why the app is pages-based instead of Feature-Sliced Design or MVC. The README architecture section shrinks to one paragraph that links to `docs/convention/architecture.md` (#384)

### Removed

- Config: the unused `@/types/*` path alias in `tsconfig.json`; shared types are imported through the `@/types` barrel (#360)
- Build: `vercel.json`, `Dockerfile`, `docker-compose.frontend.yml` and `docker/nginx.conf` are gone. Vercel is retired, production runs from the files in `deploy/`, and no CI job or deploy script built the root image. Dependabot now watches the images in `deploy/frontend.Dockerfile` instead of the deleted root `Dockerfile`. The README lists the build and run files that remain and when each is used (#355)

### Fixed

- Logging: the route `ErrorBoundary` writes `route_error_boundary_crash` once per route error under `React.StrictMode` in development, where it wrote two entries. A different route error, for example after navigating to another failing route, is still logged. Production builds already logged once (#311)
- Lobby: the empty roster message uses the muted text color, improving its contrast (#217)
- Deploy: Caddy sends `Content-Security-Policy` (`default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` on every response: the frontend files, `/api` and the lobby stream. Another site can no longer load the app in an iframe and trick a tap on the tablet. The headers replace any value the backend sends, so each appears once. The release archive does not ship the `Caddyfile`; install it on the VM as `deploy/README.md` describes. The README now recreates the proxy after a `Caddyfile` change, because the running container keeps the old file (#227)
- Statistics: alphabetical mode requests `sort=name:asc` and shows rows in the server's order, so page 2 continues the A–Z list where page 1 ended. Before, the page fetched the players with the best average and sorted only that page by name. Needs darts-backend#166 deployed (#342)
- API: the game start response is validated against the contract as `GameResponseDto`, after darts-backend#46. A start or rematch start answer that is not a game state now fails with a validation error instead of passing unchecked (#206)
- Lobby: when the room stream closes, the start page revalidates its route. A game that was started or aborted elsewhere now leaves the start page instead of the stream reconnecting every 30 s, and a game still in the lobby stays and keeps reconnecting. `useEventSource` gains an optional `onClosed` callback for an `error` that leaves the source closed (#206)
- Lobby: a stale lobby tab that removes a player, adds a guest or reorders players after the game started shows "This game has already started. The lobby can no longer be changed." instead of the raw code `GAME_SEATS_NOT_EDITABLE`, then reloads the route so the tab ends on the game page. Adding a guest to a full lobby shows "The lobby is full. Remove a player to add another." instead of the generic guest error (#327)
- Settings: while a game's settings save is pending, both the Game Mode and the Points buttons are disabled. Before, the other group looked enabled but ignored the click (#338)
- Statistics: every screen shows the backend three-dart average with two decimals under the label `Ø AVG` (podium, leaderboard, Statistics, Profile stats card and history, scoring trend chart), with the accessible name "three-dart average". The per-round fallback from the start score is gone, and the summary page no longer requests the game settings it only read for it, so a failed settings request cannot replace the summary with an error. Podium and leaderboard show `-` for a player with no rounds, including the podium placeholder (#333)
- Game: standings and the podium use placement for rank, while position stays the turn order. Optimistic checkout assigns placement, scoreboard updates preserve it, and undo clears placements only for players whose scores are above zero, keeping a winner who has not been undone (#330)
- Game page: leaving the page while End Game is still running no longer starts a rematch or opens its lobby. If the abort request finishes after you left, the page sends no rematch request and does not navigate, and returning to that game lets you end it again (#331)
- Game page: a second "Yes" on the End Game overlay no longer starts a second exit. The first tap locks the exit at once and the Yes button is disabled while it runs, so the page sends one abort and one rematch request instead of two, and no longer shows the backend's 409 `GAME_NOT_NEWEST` as an error beside the new lobby. A failed exit releases the lock, so Yes works again; after a successful exit or a finished game's summary the lock stays until the page leaves (#106)
- Game page: Undo after a completed turn takes back the latest turn. When a player had checked out and was skipped, it took back that player's old turn, moved the game to the earlier round and wrote the wrong throw history into the confirmed game. Undo now passes over players whose last turn is not from the current round, or from the previous round for later seats. When no turn can be identified, the page reloads the game instead of guessing (#104)
- Game page: leaving a game that finished while the exit overlay was open opens its summary. Before, the backend answered 409 `GAME_ABORT_NOT_ALLOWED` and the page stayed on the game with an error. The page reads the game again to tell a finished game from a lobby; a lobby, or a failed read, keeps the error. The backend contract lists the new 409 responses of abort, finish and undo (#325)
- Game page: Undo is enabled after a miss or a bust that leaves every score at the start score. It was disabled while all scores equalled the start score, so the throw could not be taken back; it is now disabled only when no player has a throw, and a queued throw that is not yet saved counts (#103)
- Game page: the optimistic throw treats a remaining score of 1 in double-out, and 1 or 2 in triple-out, as a bust. The score returns to its value at the start of the turn and the turn passes to the next player, as the backend already did. Before, the board showed the reduced score and kept the player active until the server response arrived (#102)
- Game page: a throw or undo response that arrives after the tablet left the game, or opened another one, no longer changes the scoreboard on screen (#95)
- Game page: after a failed sync the page reloads the game and shows "Your last throws were not saved." If the reload fails too, throw and undo input stay disabled until Retry reloads the game. When the first load fails while the store still shows the game from an earlier page, the page shows "Could not load the game." with the same Retry instead of a scoreboard with dead input, and a load that works shows no notice (#98)
- Game page: a full throw queue disables throw input and shows "Syncing throws…" instead of dropping taps without a word (#105)
- Game page: the server finishes the game inside the winning throw request, and the summary opens once that throw's ack says the game is finished and every throw is saved. Throw input closes with the winning throw, so no tap for the other player reaches the server before the ack. A rejected winning throw rolls the scoreboard back and finishes nothing. `useAutoFinishGame` is gone, and the client sends no request of its own to finish the game (#96)
- Summary: Undo, Play Again and Back To Start share one lock. While one runs, all three buttons are disabled and a second tap sends no request. The lock stays taken after a success and after a "This game can no longer be changed." error, while the page moves away, and any other failure releases it (#100)
- Node.js: build, CI, the dev container and the deploy image run Node.js 24.22.1, the October 2026 security release (CVE-2026-111497, CVE-2026-106069, CVE-2026-105482, CVE-2026-105483 and others). Node.js 20 is end of life and gets no fix. Every GitHub workflow reads the version from `.nvmrc`, and `@types/node` follows to `^24` (#271, #233)
- Dependencies: `vitest` and `@vitest/coverage-v8` are 4.1.12, and both ranges start at 4.1.12. The lockfile no longer resolves `@vitest/mocker` 4.1.11, which Dependabot alert #4 flags for GHSA-xp26-3454-mjgp (#277)
- Dependencies: `lint-staged` is 17.6.0, which no longer pulls `micromatch` and `braces` (GHSA-vfj7-8cjw-p6xm), so `npm audit` drops from 8 to 7 high findings. The rest come through `stylelint`, which has no fixed release yet. `@commitlint/config-conventional` is 21.2.4 to match `@commitlint/cli` 21, with the same rules. `@dnd-kit/core` starts at 6.3.0, the peer that `@dnd-kit/modifiers` 9 needs (#287)

## [0.1.4] - 2026-10-22

### Added

- CI: Dependabot opens weekly update PRs for npm, GitHub Actions and the Docker base images. npm minor and patch updates come as one PR, Actions updates as one PR. The `node` image gets no major bumps and `nginx` stays on 1.28 (#230)
- Agent rules: `AGENTS.md` has a `## Review guidelines` section with severities P0 to P2 and the checks no tool runs. The new `SECURITY.md` explains how to report a vulnerability privately and holds the threat model for security reviews (#226)
- ADR: `docs/adr/0003-optimistic-throw-queue.md` records the optimistic throw queue on the game page (#123)
- ADR: `docs/adr/0004-tablet-game-from-server.md` records that the admin routes read the tablet game from the server and never from a URL (#203)
- Player profile: the page reads `GET /api/player/profile` and shows a stats card next to the tabs Overview, Performance and History; the tab lives in `?tab=`. Games played and Avg. points come from the API, the Scoring trend plots each recent game's round average, and History lists the 10 newest finished games with placement, average and all participants. Blocks the API does not carry yet show sample values with a "Sample data" badge. Overview shows a dartboard heatmap, favorite doubles, highest finish, the scoring trend and the most hit segment; their blocks drop to one column when the panel is narrower than 640px. The range buttons of the hit distribution and the scoring trend open a menu with the one range the API serves. The page is in English and stacks to one column at 600px (#198)
- Tooling: `npm run test:red-on-base` runs the tests a branch changed against the base ref's code and lists the ones that fail (#185)
- Login: the login page shows a full-screen spinner with "Checking your login…" while it checks for a Remembered login, and the form only when nobody is logged in or the check gets no answer within 5 seconds. A remembered player who scans an invite goes straight to the Waiting room. When the backend cannot join the invitation, the player sees why ("This game has already started", "This game is full", "This game no longer exists" or "This game can no longer be joined") and a button to their profile. The check also runs while the browser counts as offline, so its timeout still brings up the form. After the button, the login page no longer shows that error again (#151)
- Waiting room and player profile: a "Log out" button ends the Remembered login on this phone and opens the login page. The button stays disabled while the request runs. On success the app clears the query cache, the room store with its stored game id, and the game store, the same cleanup a 401 runs. On failure the page stays as it was and shows an error with a "Retry" button (#154)
- Waiting room: the page asks `GET /api/player/current-game` every 3 seconds. When the admin starts the game, the spinner turns into a green check mark with "The game has started" and "Follow your score on the tablet", and polling stops. A removed player sees "You are no longer in this game" with a button to their profile. After 3 failed requests in a row, including while the phone is offline, the page shows "Connection lost. Trying again…" in red until the next answer. A player without a current game goes to their profile (#153)

- Auth: the registration form says the password needs at least 8 characters and does not send a shorter one. A short password the backend rejects shows "Password must be at least 8 characters." A 429 from login shows "Too many login attempts" with the wait from `Retry-After`, rounded up to seconds or minutes. A 429 from registration says to try again later. `ApiError` carries `retryAfterSeconds` for a 429 (#190)
- Registration: when the backend answers 409 `REGISTRATION_ACCOUNT_EXISTS`, the form shows "Email or username is already taken." instead of the generic error. The text names neither field, because the backend hides which one clashed (#171)
- Registration: a new player is taken over like a login. The app stores the joined `gameId`, goes to the Waiting room while "Joining the game…" shows, and shows the same invitation error text with a button to the profile when the backend cannot join the invitation. The "Create account" button is disabled and shows a spinner while the request runs (#152)

### Changed

- Deploy: releases build `darts-backend` at `0981bf4`. The backend runs PHP 8.4.27, which fixes CVE-2026-109618 and CVE-2026-109619, turns off session upload progress and rejects multipart requests with 415 (IliasAlmerekov/darts-backend#146). The pin also brings the player profile and tablet game endpoints, the `@db-n.com` registration rule, the 6-character password minimum, the newest-game rule for undo, reopen and rematch, and four migrations, among them the `registeredAt` column
- Registration: the email field says "Use your @db-n.com email address." and its placeholder is `name@db-n.com`, the same placeholder as on the login form. When the backend rejects an address on another domain (darts-backend#129), the form shows "Only @db-n.com email addresses can register." instead of "Please enter a valid email address." The form still sends any address; the backend alone checks the domain. `docs/backend-api-contract.json` documents the rule on `RegistrationRequest.email` (#254)
- Backend contract: `docs/backend-api-contract.json` is refreshed again. `POST /api/room/create` documents 404 `PLAYER_NOT_FOUND` for an unknown player id and 409 `GAME_ROOM_FULL` when a new lobby would seat more than 10 players, and no longer validates the ignored `previousGameId`. The dump also carries the `@db-n.com` registration rule from darts-backend#144 in its descriptions (IliasAlmerekov/darts-backend#133)
- Backend contract: `docs/backend-api-contract.json` is refreshed. It marks `previousGameId` in `POST /api/room/create` as deprecated and ignored, documents `GET /api/tablet/game` and the 409 `GAME_NOT_NEWEST` answers of undo, reopen and rematch (IliasAlmerekov/darts-backend#133)
- Registration: the password needs at least 6 characters instead of 8, the same minimum as darts-backend since darts-backend#130. The hint reads "At least 6 characters." and a short password the backend rejects shows "Password must be at least 6 characters." `docs/backend-api-contract.json` is a fresh dump of darts-backend `main` (#250)
- Docs: `docs/convention/architecture.md` and the README name React Router 7, the version since the `react-router-dom` 7.18.4 update (#155)
- Dependencies: knip is 6.41.0. It reports an exported type that no file imports, even when another export uses it, so `ThrowDisplayValue`, `HttpMethod`, `QueryValue`, `ProfileHistoryRow` and `Round` are no longer exported (#243)
- Dependencies: `eslint-plugin-react-hooks` is 7.1.1. ESLint runs its `rules-of-hooks` and `exhaustive-deps` rules, as with version 5. The React Compiler rules that version 7 adds to `recommended` stay off until #241 (#238)
- Dependencies: Prettier is 3.9.10, which writes a union type that fits after `=` on one line. The file table in `docs/player-profile-login-success/research/research.md` escapes the `|` in `AuthenticatedUser \| null`, so it has two columns again (#235)
- Dependencies: `react-router-dom` is 7.18.4. The v7 future flags and the test shim that set them are gone, `ErrorBoundary.test.tsx` throws `data()` instead of the removed `json()`, and loader tests build their arguments with `makeLoaderArgs()` from `src/test/loaderArgs.ts` (#231)
- API: `docs/backend-api-contract.json` is a fresh, unformatted dump of darts-backend `main`, and Prettier skips it. The game, throw ack and undo ack schemas read `type` from the payload, with the contract default when it is missing, instead of adding it on the client. The rematch and login schemas drop the body `status` the contract no longer documents, so a rematch without a game id fails with status 200 (#209)
- Agent rules: `AGENTS.md` sizes each task before the first edit. A small task goes straight to a branch, one failing test and the change; a large one goes through `/grill-with-docs`, a plan of subtasks with acceptance criteria, the `tdd` skill per subtask and `code-review` against `main`. `code-review` reads the scope rules as a repo standard, and the no-agent-attribution rule outranks the `triage` disclaimer (#219)
- Docs: the convention files match the code again. `api.md` describes the TanStack Query layer in `src/shared/query/`, false claims about store symbols, the store barrel, Playwright paths and breakpoints are fixed, advice that is not specific to this project is cut, and the verification commands that used `rg -nP` now run with the installed ripgrep. `AGENTS.md` carries the table of which convention file to read for which change (#211)
- Agent rules: branches live in the main checkout, without worktrees. `AGENTS.md` names the backend checkout in `../dartsapp-backend`, documents how to refresh `docs/backend-api-contract.json`, a fast test loop and a scope rule, and drops the Tickets section. A domain without a convention file follows the neighbouring code, and the agent asks only when there is no precedent (#208)
- Agent rules: each issue gets its own branch, cut from the latest `main` after a pull. Once the PR is open, the agent removes its worktree and scratch files and keeps only the branch. The rematch invite fallback test now mocks the invite response without a body `status`, as the backend sends it (#162)
- Waiting room: the page reads its game from the server instead of session storage, so a reload keeps working. It no longer subscribes to the admin-only room stream (#153)
- Deploy: releases build `darts-backend` at `57c1908`, which adds `GET /api/player/current-game` for the Waiting room. The pin also brings registration that logs in and joins the invited room, the 7-day Remembered login and Symfony 8.1 (#153)
- API: each response is checked once by a Valibot schema, and its type is inferred from that schema. The hand-written response guards and interfaces are gone, and ADR 0002 records the choice (#158)
- API: game start and rematch start send the settings as `startScore`, `doubleOut` and `tripleOut`, the same camelCase keys as every other request. The backend accepts them since darts-backend#97 (#161)
- Login and registration: the prompt under the submit button is one line of grey text with a bold blue "Sign up" or "Sign in" link. The full-width outline button is gone (#187)
- Login: a form login reads the user, `redirect`, `gameId` and `invitationError` from the `POST /api/login` response, stores `gameId` as the current game, and redirects the same way as the login check. A player with an old stored game id is no longer sent to the host start page (#151)
- Tooling: `compose.dev.yaml` uses the Compose project name `darts`, the same as the workspace stack, so `docker compose` run in this repo reaches the running containers instead of starting a second project (#187)

### Removed

- Start page: creating a room no longer sends `previousGameId`, which the backend ignores since IliasAlmerekov/darts-backend#133. The `$lastFinishedGameId` store that fed it is gone (#252)
- Auth: the optional `profile` field of the login response and the profile envelope of the auth check, which the backend never sends (#198)
- Docs: `docs/convention/coding-standards.md` and `docs/repo-map.md` are gone. The first repeated `AGENTS.md` apart from its table, which moved there, and the second restated the directory tree and had fallen behind it (#211)
- Docs: `CONTRIBUTING.md` is gone. The README now carries the setup steps, and the rest already lived in `AGENTS.md` and `docs/convention/` (#208)
- Game page: the page no longer opens the room stream. The backend never sent the `game-started` or `game-finished` events it waited for, and the tablet gets the scoreboard from its own throw and undo responses. Only the start page subscribes to the room stream now, for its `players` events. `useRoomStream`, `useRoomEventRefetch` and the `RoomStreamEventType` and `RoomStreamEvent` types are gone (#165)

### Fixed

- Routing: `/start`, `/game` and `/settings` follow the tablet game that `GET /api/tablet/game` reports. A game id in the URL never changes it; a route that shows another game or an invalid id such as `-5` or `1e3` redirects to the tablet game and replaces the history entry. The Game and Settings links point to the tablet game, so a visit to `/settings/<finished game id>` no longer traps the start page in a redirect loop. While the read runs, the page shows a skeleton; when it fails, an error with Retry (#203)
- Summary: `/summary/<id>` shows only the last finished game that `GET /api/tablet/game` reports; any other game moves to `/details/<id>` without Undo and Rematch. When Undo, Play Again or Back To Start gets 409 `GAME_NOT_NEWEST`, the page shows "This game can no longer be changed.", disables its actions and moves to the tablet game 2 seconds later. A successful Undo, rematch or room create makes the next route read the tablet game again (#225)
- Summary: when Back To Start fails, for example with 409 `GAME_NOT_NEWEST` on an older summary, the open room's game id and invitation stay in the store. The page now clears them only after the rematch succeeds (#252)
- Summary: reloading `/summary/<id>` or opening it in a new tab shows the podium and leaderboard instead of "start score is missing". The page reads the start score through `GET /api/game/{id}/settings` and its loader prefetches it. Coming from the game page sends no extra request. A failed settings read shows an error with Retry (#229)
- Buttons: the red Log out, Cancel (game exit) and mobile Start buttons show white text at 4.9:1 contrast instead of 3.84:1 (#198)
- Auth: a player who opens a route their role may not use, such as the start page, goes to the Player profile instead of the Waiting room (#199)
- Settings: when the first settings read for a game fails, the page shows "Could not load settings" with a "Retry" button instead of leaving every option disabled with no message. The options stay disabled and unselected until a retry loads the game's saved values (#108)
- Settings: a save that answers after the route moved to another game's settings no longer changes that game's screen. It stays out of the selected button, the rollback and the error message. A pending save of one game no longer blocks the buttons of the next (#99)
- Registration: on phones the form has the same width and side spacing as the login form (#187)
- Auth: logout no longer follows the backend's 302, which points at the backend origin and failed CORS after the cookies were already deleted. `apiClient` treats an opaque redirect as success when the caller sets `redirect: "manual"` (#154)
- API: the request timeout covers reading the response body, so a body that stalls after the headers rejects with `TimeoutError` instead of hanging. An external abort while the body streams rejects with `AbortError`, and the client removes its listener from the caller's signal once the request settles (#109)
- API: throw and undo acks may omit the optional `position`, `isBust`, `winnerId` and `throw` keys, as the contract allows. A missing `winnerId` or `throw` becomes `null`, and a player whose delta omits `position` keeps their position. The start response goes unvalidated until darts-backend#46 is fixed (#121)

## [0.1.3] - 2026-10-14

### Added

- Tooling: ESLint fails when a page component or `use*` hook imports a DTO mapper, so mapping stays in a page `lib/` file (#176)
- Login: Sign up is a full-width outlined button below Sign in, and "Don't have an account?" is blue (#150)
- Registration: Sign in is a full-width outlined button below Create account, and "Already have an account?" is blue (#150)
- Navigation: the main navigation is a `<nav>` landmark and marks the current page with `aria-current` (#120)
- Tooling: `knip` runs in `validate:push` and CI, so unused code fails the build (#117)
- Tests: `npm run test:e2e:live` runs the Playwright suite against a real backend, on demand in CI (#116)
- Tooling: a Vite dev server compose file, `compose.dev.yaml`
- CI: the build fails on high-severity production advisories (#115)

### Changed

- Lobby: the invitation link and the Copy Invite Link button are hidden at 1020px wide and below, so tablets show only the QR code (#178)
- Data: game detail, games overview, game settings and the lobby player list are TanStack Query reads, so a late response updates only its own key. Game detail reuses the finished game the summary page cached, games overview retries without a route reload, and the lobby player list no longer fetches what the start page loader already read (#169)
- Docs: the glossary defines _lobby_ (#169)
- Data: the auth check and player statistics are TanStack Query reads, so a late response updates only its own key. Statistics load only after login, and logout and the 401 handler clear the query cache (#157)
- Data: the game summary reads the finished game from the `['finishedGame', id]` query through a route loader, so game A's standings can no longer show on game B. Undo and rematch remove the entry (#168, #107)
- Tests: `npm run test:e2e` is a mocked suite that fails any spec with an unmocked `/api` request (#116)
- Game pages: the summary and detail pages build podium and leaderboard with one shared mapper, `buildFinishedGameStandings` (#113)
- Docs: ADR 0001 records that server reads go through TanStack Query, and the glossary defines _current game_ (#157)
- Docs: commits follow Conventional Commits and every PR body follows one template (#129)
- Docs: contribution docs match the repo, and generated Playwright reports are no longer tracked (#118)
- Tooling: Playwright tests are typechecked and linted
- Dependencies: `react-router-dom` is 6.30.6, and non-breaking audit fixes are applied to dev tooling (#115)
- Release: tags are `v`-prefixed, such as `v0.1.3`, and each tag's GitHub release shows its `CHANGELOG.md` section
- Deploy: releases build `darts-backend` at `ae475cd`, which adds admin-only API access, the invitation login payload and camelCase game settings

### Removed

- Auth: the Nanostores auth store (`$user`, `$authChecked`, `$authError`) is gone; the query cache owns the authenticated user (#157)
- Game summary: `$lastFinishedGameSummary`, `$lastFinishedGameId` and the `summary` field in navigation state are gone (#168)
- Login: the Remember me checkbox, which never changed the login request (#150, #111)
- Code: unused styles, unused exports, the `react-error-boundary` dependency and the `clientLogger` re-export (#117)

### Fixed

- Statistics: the player statistics prefetch runs only for admins, and the Statistics page reuses the prefetched first page for 30 seconds (#110)
- Accessibility: login and registration error and success banners are announced to screen readers (#112)
- Invitations: when copying the link fails, a selectable link is shown (#119)
- Tooling: the stylelint glob no longer breaks on shell expansion (#114)
- Security: login and registration redirects reject backslashes (#115)

## [0.3.0] - 2026-02-03

### Changed

- Authentication: Changed login to use email instead of username across all login-related components and hooks
- API: Added CSRF token support for authentication and registration to enhance security
- API: Added ForbiddenError class for better handling of 403 Forbidden responses
- API: Separated FINISH_GAME and FINISHED_GAME endpoints for clearer distinction between finishing a game and retrieving finished game data
- Game Logic: Fixed useFinishGame hook to properly call the finish game API endpoint
- Error Handling: Improved error message display in Game component to show actual error messages instead of generic text

### Added

- API: Added getCsrfTokens and getCsrfToken functions for managing CSRF tokens
- API: Added finishGame function to properly finish games via POST request

### Fixed

- AuthenticatedUser interface: Made email and username fields optional to handle different response formats

## [0.2.0] - 17.12.2025

### Changed

- Shifted core game/auth logic from the client to backend endpoints; frontend now focuses on UI and orchestration
- Adopted Feature-Sliced Design (FSD) for clearer feature boundaries and maintainable module ownership
- Stylelint ignores build artifacts (`dist/`, `coverage/`, `node_modules/`) to keep CI focused on source styles

### Removed

- Deprecated `UserProvider`; session handling now relies on backend-driven auth

## [0.1.1] - 11.04.2025

### Fixed

- 'Summary': fixed the infinity of the average score on the game summary page
- 'Summary': fixed an error when clicking the undo buton and re-ending the game by double saving the game to localStorage
- 'Summary': fixed an error where players disappeared when the page was reloaded
- 'Summary': fixed a bug where the average score was false
- 'Game': fixed the display error for double and triple [D10] or [T20]
- 'Game': fixed the border-left for the active player

### Changed

- 'GamePlayerItem': changed types in GamePlayerItem to number | string | JSX.Element
- 'BASIC': changed types for throw to number | string | undefined
- 'Settings button': changed to SettingsGroupBtn to use in other components

### Chore

- General `refactoring` and cleanup across multiple components

## [0.3.1] - 2026-02-03

### Changed

- API: Refactored API structure to follow bulletproof-react patterns by moving endpoints from centralized config.ts to feature-specific API files (auth, game, room, statistics)
- API: Simplified client.ts by consolidating helper functions, removing unnecessary abstractions, and embedding API_BASE_URL directly
- API: Ensured all API calls import from their respective feature API files for better encapsulation and maintainability

## [0.1.0] - 10.04.2025

### Added

- 'Gamemode': initial 'Game.tsx' feature added
- 'Settings' page implemented
- 'Navigation' component created
- 'Player Management': create, list, save to localStorage
- 'Game Overview': show completed games and basic stats
- 'Podium': display top 3 players with average results

### Changed

- All class names converted to `kebab-case`
- Removed unnecessary `any` types
- Centralized state with `useReducer`
- Improved structure of `UserProvider`

### Fixed

- Fixed `localStorage` bug that prevented saving finished games
- localStorage key typo that caused save errors on reload

### Chore

- Setup: `husky`, `commitlint`, `knip`, and initial changelog
- Setup: integrated `stylelint-prettier` config
- General `refactoring` and cleanup across multiple components

### Internal

- Added Prettier and Stylelint with autoformat on commit
- Vatious small merge commits and branch syns
