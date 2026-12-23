/* The machine AI budget: the most the Iron Host's brains may cost.

   Target: machine AI takes at most about a fifth of a frame, on average, in a full fight.
     phone:   30 FPS, 33 ms a frame -> about 6.5 ms of AI
     desktop: 60 FPS, 16.7 ms a frame -> about 3.5 ms of AI
   One machine's update costs about 0.12-0.15 ms on the machine that ran bench/ai.mjs (npm run bench:ai),
   taken as four times that on a mid-range phone. That turns the time into a number of updates per 30 Hz
   step, and the number is what the game enforces: never the clock, which would break replays.

     maxMachines    the ward's crowd limit: patrols, replacements, reinforcements and waves stop here.
                    Machines a mission places itself (its boss, its guards) always arrive.
     ambient        how many of those the ward starts with and refills to; the rest is room for waves.
     updatesPerStep machines that may think and move in one step. The others wait their turn.

   maxMachines / updatesPerStep / 30 stays at or under 0.12 s, the longest slice of time a machine moves
   in one update: even in a full ward where everyone is close, nobody walks in slow motion. */
export const MACHINE_BUDGET = {
  phone: { maxMachines: 40, ambient: 30, updatesPerStep: 12 },
  desktop: { maxMachines: 100, ambient: 90, updatesPerStep: 30 },
};

/* The budget for this device. unlock + count: "Raise the limit to 250 (fast PCs only)", which grows
   the desktop budget to fit the count asked for. */
export function machineBudget({ phone = false, unlock = false, count = 0 } = {}) {
  if (phone) return MACHINE_BUDGET.phone;
  const D = MACHINE_BUDGET.desktop;
  if (!unlock || count <= D.ambient) return D;
  const maxMachines = count + D.maxMachines - D.ambient;
  return { maxMachines, ambient: count, updatesPerStep: Math.ceil(maxMachines * D.updatesPerStep / D.maxMachines) };
}

/* Which of the machines due this step get their update: a Set, or null when they all fit.
   The longest wait goes first; a machine that sees its target counts its wait 1.5 times over. */
export function pickUpdates(due, cap) {
  if (due.length <= cap) return null;
  const urgency = (e) => (e.acc || 0) * (e.visible ? 1.5 : 1);
  return new Set([...due].sort((a, b) => urgency(b) - urgency(a) || a.id - b.id).slice(0, cap));
}
