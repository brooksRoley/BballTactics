# Gameplay Loop Audit — Cycle 1 (2026-12-18)

*Five-lens audit of `main` at e0813b4. Method: read the shared-core engine, the Vue/Pixi client,
the server, and the design docs (`build-review-2026-10-20`, `balance-2026-10-21`, `full-court`);
ran `npm test` (17/17 files pass, incl. 300-game Full Court fuzz).*

> **Correction (same day):** this cycle was written against a stale local `main` (e0813b4).
> `origin/main` already had PR #16 (loss damage scales with the margin: 8–20 HP, OT losses cost
> the minimum, plus a result card that says why) and PR #17 (one coverage call, 20 s planning,
> rounds of 50 s of sim, about 7 shots a game). Win- and loss-streak gold already existed. So the
> Core Loop "flat −20" and the Game Feel "~4.5 shots" findings were already fixed. The placement
> claim was also wrong: shooters in the corners already won ~56%, though partly through a hidden
> roster-order pass rule. The follow-up work is in `balance-2026-12-18.md`.

## 0. Ingest: the brief vs. the build

The audit brief describes a **Neural-Net Basketball Auto-Battler**: tensor layers, ReLU/dot-product
passes, LLM "Ad-Lib" prompts, and Vegas odds as loss targets. **None of that exists in the repo.**
A grep for `tensor|relu|neural|attention|llm|vegas|ad-lib|dot product` across client, engine and docs
returns nothing relevant. The only "odds" are the TFT shop-tier weights (`client/game/economy.js:20`).

What ships:

| Surface | Rules live in | Notes |
|---|---|---|
| Hardwood autochess (shop → board → scheme → scout → 12 s sim → result) | C++ `shared-core` (sim) **plus JS** (economy, tactics multipliers, HP, win call) | 10 rounds, 100 HP, flat −20 per loss |
| Full Court 5v5 (one controlled player, QWER kits) | **JS only** (`client/moba/match.js`) | Seeded, replayable, state-hashed; C++ port planned for M2 |
| Open Gym / Film Room / How to Play | JS/Vue | Onboarding surfaces |

So each lens below scores the **shipped loop** and then rules on the **proposed ML layer** as a
design proposal. The scores are for the shipped loop only.

The "zero game rules in JS" constraint is **already broken**: the economy (`economy.js`), the
tactics matchup multipliers (`tactics.js:229 resolveMatchup`), the fallback sim (`fallbackSim.js`),
all of Full Court, and the win/loss verdict (`App.vue:792`) are JS.

---

## 1. AGENT_CORE_LOOP — Principal Systems Designer

**AAA Score: 5/10**

**Fatal flaw: a loss costs the same whatever the margin, and nothing forces a decision.** HP loss is
a fixed −20 (`App.vue:269`), so a 13–14 loss and a 2–12 blowout cost the same. That throws away the
closest thing the game has to a stakes gradient. There is **no prep timer at all** (no
countdown in `App.vue`), so the brief's 30-second shot-clock question is moot today. Planning is
open-ended and the decision stack (shop, board, offense, coverage, scout) has no tension clock. Five
rounds of losses end the run, so a bad start snowballs straight to elimination with no comeback lever
(no loss-streak gold).

**Ruling on the proposal:** layering "fill out an Ad-Lib prompt + arrange tensor layers" onto a
planning phase that already has five decisions would blow any timer. And **Vegas odds as a loss
function rewards throwing.** If the score is "distance from the spread", the dominant play in a round
you're favored to win by 4 is to win by *exactly* 4. Beating the opponent becomes a mistake. Veto
the line as a win condition or an HP source. Allowed: a side bet ("beat the line → +2 gold") that
only ever pays out and never punishes winning big.

**Concrete fix:** margin damage plus a loss-streak stipend.
`damage = clamp(4 + 2 × margin, 6, 20)`, and +1/+2/+3 gold on 2/3/4+ consecutive losses. Both go in
C++ (`GameEconomy`), not `App.vue`, so the server can verify them (see §4).

---

## 2. AGENT_GAME_FEEL — Lead Combat & Animation Director

**AAA Score: 6/10**

What's good: a fixed-timestep sim with render interpolation (`CourtCanvas.vue:257`), a trauma-model
shake with a real hierarchy (3PT > 2PT > steal, plus game-winner, `CourtFx.js:69–89`), rim ripples,
floaters, dust, and SFX on every click. The C++→Pixi bridge (JSON each tick into `interpolateState`)
holds 60 fps.

**Fatal flaw: event density.** A round is 12 s on screen. The balance sweep measured about 4.5
shots *per game* after the ball-flight change (`balance-2026-10-21.md`), so a round shows roughly two
makes per side. Juice can't land on beats that don't happen, and a 12-second fight with four shots
reads as players jogging. There is also **no hit-stop**: a made three and a pass share the same frame
cadence, and the shake is the only accent.

**Ruling on the proposal:** "ReLU activation" and "dot-product pass" have no visual grammar yet. If
they ship, they need a *spatial* tell (a lane that brightens with alignment, a player who "switches
on" past a threshold), not floating numbers. A `NaN` blow-up must render as a diegetic event (the
player stumbles, the ball goes dead) with a deterministic engine flag, never a console error or a
frozen frame.

**Concrete fix:** render-side hit-stop. On a `score` event, hold `stepper.advance()` at 0 for 70 ms
(2PT) / 110 ms (3PT) / 160 ms (game winner) while the FX layer keeps animating. It is
zero-risk for determinism because sim ticks are fixed-step and only wall-clock pacing changes. Pair
it with raising `SIM_DURATION` or `SIM_SPEED` until a round averages ≥ 8 shots.

---

## 3. AGENT_PEDAGOGY — Cognitive UX & Learning Architect

**AAA Score: 4/10**

**Fatal flaw: the court doesn't act out what the game teaches.** The onboarding teaches a shot-value
map ("the rim and the corners are bright, the mid-range is the worst shot"). The engine's three-point
line is a single 200 px radius (`Court.cpp:26`, `:210`), so a corner three is no shorter and no more
valuable than any other three. The October build review measured spread vs. clumped placement at
"≈ even" on win rate. A player who learns the lesson can't see it pay off, which is the opposite of
Koster's "the system is the teacher". Onboarding is still text-led: `howToPlay.js` ships 7 text
cards, and the coverage choice is asked twice.

**Ruling on the proposal:** "Linear algebra in rounds 1–3 through spatial cause and effect" only
works if a vector is something you *drag* and the court reacts. Vetoed as drafted: anything where the
player reads a formula, a weight matrix, or an attention heatmap to learn why a play failed. If the
ML layer ships, round 1's whole lesson should be "a pass succeeds when passer facing · receiver
direction is high", shown as a lane that brightens as you rotate the passer.

**Concrete fix:** spot roles in `Court.cpp`. Make the corner three shorter (the NBA's 22 ft vs
23.75 ft, as an eFG bonus at the two corner spots), give the dunker spot offensive-rebound priority,
and give the top of the key pass priority. About 30 lines, and the tutorial's glow becomes true.
Re-run `balance-sweep.mjs` to confirm that spread now beats clumped by ≥ 8 points of win rate.

---

## 4. AGENT_ECONOMY_DATA — Live-Ops & Data Integrity Engineer

**AAA Score: 3/10** (Full Court alone: 8/10)

Full Court is the model: seeded mulberry32 RNG, a command log, `replay()`, `stateHash()` with a test
that every field is hashed or explained, and a 300-game fuzz. Its known gap is documented:
`Math.sin/cos/hypot` aren't bit-identical across JS engines (`match.js:14`).

**Fatal flaw: Hardwood fights are neither reproducible nor verifiable.**
1. The live path never seeds the engine. `StartRound()` doesn't call `Reseed`, and `Court.h:42`
   initializes `std::mt19937` from `std::random_device`. Only the offline `SimulateGame()` takes a
   seed. The fallback sim seeds with `Date.now()` (`CourtCanvas.vue:437`).
2. **The client reports its own result.** `resolveMatch(runId, round, outcome)` posts
   `'win'|'loss'` and the server takes it (`server.py:127`). Anyone can POST `win` ten times.
3. The horn is wall-clock (`timeLeft -= dt`, `CourtCanvas.vue:242`) while the sim steps in fixed
   slices, so the tick the game ends on can drift by one substep with frame timing.
4. If WASM fails to load, the fight runs `fallbackSim.js`, a *different rule set*. The same two
   boards can produce different winners on two clients.
5. Ghost boards store units, not seeds, so a replay can't be checked.

The engine uses `float` with `std::sqrt/exp/pow/atan2` across `Court.cpp` (76 sites). Wasm floats
are IEEE-deterministic for `+ − × ÷ sqrt`, but `exp/pow/sin` come from Emscripten's libm build.
They're consistent across browsers *for one .wasm binary* and can change when the toolchain is
rebuilt. So pin the engine build hash per ruleset version.

**Ruling on the proposal:** live NBA data and Vegas lines mid-run are the opposite of
deterministic. Snapshot every external input (player tensor, line) into a versioned, content-hashed
season file at run start, and store that hash with the run. No API call may change a run already in
progress. An injury during the run takes effect at the next run.

**Concrete fix:** make the fight a pure function of `(rulesVersion, engineHash, seed, boardA,
boardB)`. Add `Reseed(seed)` to `StartRound`, have the server issue the seed in
`submit-and-fetch`, end the fight on a tick count instead of wall-clock, and have the server compute
the result by running the same wasm under Node (the balance sweep already does this) instead of
trusting the client. Gate CI on a Hardwood golden-hash test, the way Full Court does.

---

## 5. AGENT_PLAYER_ADVOCATE — FTUE & Accessibility

**AAA Score: 5/10**

Pointer events are used everywhere (`PlanningPhase.vue:395`, `FullCourt.vue:89`) with coarse-pointer
touch aiming and a touch e2e in CI, so touch parity is real.

*The basketball fan* opens on an autochess shop with five-tier odds and gold before seeing a single
possession. Their first 60 seconds are menus, and their first payoff is a 12 s fight they don't
control.
*The CS student* gets a 3-letter disc ("Car", "Alv") with no basketball reason why Caruso matters.
Placement barely matters (§3), so moving pieces feels like it changes nothing. That is the moment they
quit.

**Fatal flaw: the time to first basket is too long, and the first loss is unexplained.**
Shop → board → offense → coverage → scout → 1.8 s tip-off → sim, and the result is "Defeat −20 HP"
with the lesson pushed into a separate Film Room.

**Concrete fix:** open round 1 on the court, not the shop. Use a pre-filled starting five and a
single drag ("move your shooter to the corner"), and tip off within 15 s of load. Unlock the shop
from round 2. After a loss, replay the one decisive possession for 3 s on the court with the
mismatch ring drawn, instead of showing text.

---

## Synthesis & gatekeeping

**Conflicts resolved**
- *Pedagogy (more simulation realism) vs. Core Loop (no planning bloat):* realism goes into the
  **engine** (spot roles), not the UI. It adds zero decisions to planning, and the existing placement
  decision starts to matter. Pedagogy wins on substance, Core Loop wins on surface.
- *Game Feel (longer, denser rounds) vs. Core Loop (pacing):* raise density, not duration. Raise
  `SIM_SPEED` first and keep the round about 12–15 s on screen. Hit-stop adds at most about 1 s.
- *Economy/Data (server-authoritative sim) vs. "zero rules in JS":* agreed direction. The verdict
  moves server-side to the same wasm. The JS fallback sim is demoted to "display only, unranked".
- *The ML/Vegas layer:* **not admitted to the build** until §0's gap is acknowledged in a design
  doc. The Vegas line may only pay bonus gold and never decide a win or HP. Every external input is
  snapshotted per run.

### Top 3 action items (before the next build diff merges)

1. **Deterministic, server-verified Hardwood fights.** Add `Reseed(seed)` in `StartRound`, have the
   server issue the seed, end fights on a tick count, and have the server re-run the wasm to decide
   win/loss. Add a Hardwood golden-hash CI test. *This blocks everything downstream: ghost replays,
   margin damage, leaderboards, and any odds-based scoring.*
2. **Make placement matter: spot roles in `Court.cpp`.** Shorter corner three, dunker-spot
   rebounding, top-of-key passing. Acceptance: in `balance-sweep.mjs`, spread beats clumped by
   ≥ 8 points of win rate, and the tutorial's shot glow matches the engine.
3. **Stakes and beats: margin damage plus hit-stop.** Use `clamp(4 + 2·margin, 6, 20)` HP and a
   loss-streak stipend in `GameEconomy` (C++). Add 70/110/160 ms render hit-stop on makes. Raise
   `SIM_SPEED` until there are ≥ 8 shots a round.

**Deferred to cycle 2:** round-1-on-court FTUE, replaying the decisive possession on a loss, and a
written spec for the ML layer (vector-as-passing-lane prototype in Open Gym first).
