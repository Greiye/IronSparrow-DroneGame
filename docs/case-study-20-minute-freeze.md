# Debugging case study: the 20-minute freeze

**Project:** Iron Sparrow, a browser game using Three.js and Rapier 0.21 ([package.json](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/package.json))
**Symptom:** the game froze in mid-play ([recovery commit](https://github.com/Greiye/IronSparrow-DroneGame/commit/f7dcd16dc25ea9b90e2449850207d4048cfb4fd6))
**Root cause:** two code paths removed a physics body and then used it again in the same update ([fix](https://github.com/Greiye/IronSparrow-DroneGame/commit/8d90092e59c3a39ae86d0e06943604d320e9b7de))
**Fix:** return once the object is dead, make `removeBody` safe to call twice, add tests and a nightly soak

## Symptom

The hang hunter, a headless soak that crosses wards, ran 60 wards across two runs. Once, after 19 wards, Rapier panicked ([TESTING.md, "Hang hunter"](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/docs/TESTING.md)):

```
RuntimeError: unreachable
recursive use of an object detected which would lead to unsafe aliasing in rust
```

After the first error, every physics call failed. Rapier's wasm memory stayed at 14–20 MB, so memory exhaustion was ruled out ([same section](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/docs/TESTING.md)).

## Containment first

The panic did not reproduce on demand, so the first change was a safety net: detect the poisoned world, save the run, reload and continue the same ward in solo play; co-op returns to the menu ([commit](https://github.com/Greiye/IronSparrow-DroneGame/commit/f7dcd16dc25ea9b90e2449850207d4048cfb4fd6), [browser test](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/tests/e2e/09-physics-fault.cjs)). This made the freeze survivable without fixing its cause.

## Root cause

In Rapier's wasm build, using a removed body panics and leaves the world borrowed, so every later `world.step()` throws ([test header](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/tests/unit/stale-bodies.test.mjs), [fix commit](https://github.com/Greiye/IronSparrow-DroneGame/commit/8d90092e59c3a39ae86d0e06943604d320e9b7de)). Eight modules call `removeBody` (`npc`, `bot`, `enemies`, `combat`, `gadgets`, `human`, `mercs`, `session`; [source tree](https://github.com/Greiye/IronSparrow-DroneGame/tree/8d90092e59c3a39ae86d0e06943604d320e9b7de/src)). Two paths let an object die inside its own update and keep going:

1. **Enemy killed by its own landing.** Fall damage removed the body, then `Enemy.update` read `this.body.translation()` ([fixed code](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/src/enemies/enemies.js#L959-L964)).
2. **Drone destroyed by flooding.** `Bot.step` kept applying drag and running locomotion after the drone was disposed ([fixed code](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/src/bots/bot.js#L438-L446)).

## Fix

- `Enemy.update` returns if the landing killed the enemy ([enemies.js](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/src/enemies/enemies.js#L959-L964)).
- `Bot.step` returns if flooding destroyed the drone ([bot.js](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/src/bots/bot.js#L438-L446)).
- `removeBody` checks `body.isValid()`, so a second removal is a no-op ([physics.js](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/src/core/physics.js#L48-L54)).
- The first fault's message and stack are kept in `window.__physFault`, session storage and the console; later errors only say "recursive use" ([main.js](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/src/main.js#L1142-L1154)).

The save-and-reload safety net stays ([TESTING.md](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/docs/TESTING.md)).

## Keeping it fixed

- [`stale-bodies.test.mjs`](https://github.com/Greiye/IronSparrow-DroneGame/blob/8d90092e59c3a39ae86d0e06943604d320e9b7de/tests/unit/stale-bodies.test.mjs) covers the landing kill, the flooded drone and the double removal, and checks that the world still steps. With `src/` from before the fix, all three fail with `unreachable`; with the fix, all three pass.
- A [nightly workflow](https://github.com/Greiye/IronSparrow-DroneGame/blob/6706301b80bb0630ae854985fd08ca361c5471ba/.github/workflows/soak.yml) runs a 75-minute headless soak, then 18 hang-hunter loops with a ward crossing every third ([workflow commit](https://github.com/Greiye/IronSparrow-DroneGame/commit/6706301b80bb0630ae854985fd08ca361c5471ba)). Without a GPU, 75 minutes of wall time covers about 20–25 minutes of play, estimated from the first PR run ([TESTING.md, "Nightly soak"](https://github.com/Greiye/IronSparrow-DroneGame/blob/6706301b80bb0630ae854985fd08ca361c5471ba/docs/TESTING.md)).
- The tools exit 4 on a physics fault, and the soak exits 3 if frames stop; logs are kept as an artifact ([soak.cjs](https://github.com/Greiye/IronSparrow-DroneGame/blob/6706301b80bb0630ae854985fd08ca361c5471ba/tools/soak.cjs), [workflow](https://github.com/Greiye/IronSparrow-DroneGame/blob/6706301b80bb0630ae854985fd08ca361c5471ba/.github/workflows/soak.yml)).

## Takeaways

- Check memory before assuming a long-session freeze is a leak.
- When a wasm library panics, log the first error; later ones can hide it.
- After any call that can destroy `this`, check that it is still alive before using its resources.
