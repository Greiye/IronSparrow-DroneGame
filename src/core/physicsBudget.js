/* The physics budget: the most rigid-body physics may cost.

   Target: about a fifth of a frame at worst, with the full amount of wreckage tumbling at once.
     phone:   30 FPS, 33 ms a frame, two 60 Hz steps -> about 6.5 ms; a third step keeps full speed down to 20 FPS (50 ms)
     desktop: 60 FPS, 16.7 ms a frame, one step -> about 1 ms of a 3.5 ms allowance
   Only bodies that are awake cost anything worth counting; sleeping ones and the ward's 35,000 fixed
   colliders are close to free. Measure with npm run bench:physics (phone = this machine's time x 4).
   Like the machine AI budget (ai/budget.js) the limits are counts, never the clock.

     debris        loose pieces of wreckage kept at once; the oldest go first. A machine leaves about 15.
     stepsPerFrame most 60 Hz steps one frame may run to catch up; past that the game slows down instead. */
export const PHYSICS_BUDGET = {
  phone: { debris: 80, stepsPerFrame: 3 },
  desktop: { debris: 160, stepsPerFrame: 4 },
};
export const physicsBudget = ({ phone = false } = {}) => (phone ? PHYSICS_BUDGET.phone : PHYSICS_BUDGET.desktop);

/* Steps the ward's crates and barrels get to land behind the loading screen (2 s). Dropped in play
   instead, about a thousand of them made the first second the heaviest physics of the whole ward. */
export const SETTLE_STEPS = 120;
