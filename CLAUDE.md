# CLAUDE.md

Guidance for coding agents working in this repository.

## Source of truth

- **`docs/MANUAL_SPEC.md`** holds every rule, number, screen and message of the original 1979 Atari
  STAR RAIDERS (manual + ROM). All gameplay and visual work follows it. Cite the section you implement
  in your PR (for example "MANUAL_SPEC §5").
- **`docs/OVERHAUL_PLAN.md`** is the audit of the pre-overhaul code and the phase plan (Part 3).
  Phases 0–13 have all merged; new tasks are fixes and refinements. Keep each task to the one area its
  brief names, and check the plan's Part 4 (deliberate modern bends) before bending a rule.
  In-game art is never generated (Part 5): sprites, HUD, chart, fonts, starfield and explosions are
  ROM bitmaps or code-drawn, even though the comfyui-art skill offers to make sprites. Only the
  title key art, rank insignia and app icon/splash/social card may be generated.
- **`docs/reference/manual/`** has the manual photos and reference screenshots.

Do not take rules, energy costs or colours from the current code or from memory: the code was rebuilt
phase by phase from the spec, but it can still drift from it, and the spec wins wherever they differ.
If the spec is silent, say so in the PR rather than inventing.

## Stack and commands

Vite + TypeScript, a 2D canvas pixel renderer (`src/render/`), plain DOM/CSS for menus and overlays,
Web Audio for sound.

```bash
npm run dev        # dev server
npm run build      # tsc + vite build; must pass
npm test           # Vitest; must pass
npm run capture -- --seed 1979   # about 60 standard screenshots into captures/seed-1979/
```

## Conventions

- **Randomness:** never call `Math.random()`. Use `random()` from `src/core/rng.ts` (or `createRng(seed)`
  for an independent stream) so games replay from `?seed=<n>`.
- **Debug hook:** `?debug=1` exposes `window.__sr` (`src/core/debug.ts`): `seed`, `state`, `start`,
  `session`, `galaxy`, `teleport`, `spawn`, `setView`, `step`, `resume`, `stick`, `press`, `hyperwarp`,
  `warp`, `dock`, `setEnergy`, `setDamage`, `setShields`, `zylons`, `meteor`, `torpedo`, `attack`,
  `ending`, `settings`, `audio`, `touch`, `setIdle`, `pause`, `abort` and more (see the file). Extend it when a phase needs a new way to reach a game state.
- **Screenshots:** reuse `scripts/capture.mjs` for evidence; add shots to its `SHOTS` list instead of
  writing a new harness. It freezes the page clock and advances the game only with `__sr.step()`, so
  keep new game logic driven by the update `deltaTime`, not wall-clock time.
- **Tests:** put unit tests next to the code as `*.test.ts`. Rules from the spec get tests.
- Keep the repo root to app files and docs; scratch notes do not belong in git.
