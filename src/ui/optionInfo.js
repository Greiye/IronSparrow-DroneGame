/* ⓘ beside an option: a short label stays on screen, the details open in a small box.
   Playtest, Dec 2026 (CJ): "overwhelming controls text; should there be an information symbol at the
   option text for more information? The symbol opens up a text window about the option."
   INFO is keyed by the control's id (or a data-info key on a controls-table cell). Click, tap, Enter, or
   Y on a gamepad with the option focused opens it; anything else closes it. */

export const INFO = {
  'flight-mode': 'How the Sparrow flies. Beginner levels itself and holds its height: start here. Level self-levels but you hold the throttle. Acro is real FPV rate mode, nothing levels for you. 3D is Acro with motors that can push upside down. M switches in flight.',
  'opt-aimstyle': 'Bodycam: the gun moves a little before the view turns, with no crosshair; a chest-camera feel. Classic: the crosshair is fixed in the centre and the view turns at once. With a gamepad, Classic feels quicker.',
  'opt-adsmode': 'Hold: aim while the button is held. Toggle: press once to aim, again to stop.',
  'opt-crouch': 'Toggle: press once to crouch, again to stand. Hold: crouch only while the button is held.',
  'opt-hints': 'Field notes explain each system once, the first time it matters. "Show again" brings them all back.',
  'opt-intro': 'Plays the crash-landing intro at the start of your next new run.',
  'opt-fs': 'Goes full screen when a run starts (browsers need a click or tap to allow it).',
  'opt-blackhot': 'Thermal view shows heat as black instead of white.',
  'opt-devdebug': 'For testing: jump to cages, forges and the Loom, take any gear, start or end writs, god mode. F9 toggles it; tap DEBUG in a run to open it on a phone.',
  'btn-runlog-csv': 'Every ward attempt is logged (time, kills, losses, silver) for balancing. Export it as CSV or JSON, or clear it.',
  'net-kind': 'How co-op connects. P2P needs no server. A WebSocket relay needs its address. Leave this alone unless you run a relay.',
  'opt-sens': 'Mouse and touch look speed.',
  'opt-adssens': 'Look speed while aiming down sights. 100% matches the zoom exactly; higher feels livelier.',
  'opt-invert': 'Pushing up looks down, like a flight stick.',
  'opt-padsens': 'How fast the right stick turns you at full tilt (before turn boost).',
  'opt-paddz': 'How far the stick must move before it counts. Raise it if the view drifts on its own; lower it if small moves feel ignored.',
  'opt-padcurve': 'Curved: small stick moves turn slowly for fine aim, full tilt turns fast. Linear: turn speed follows the stick evenly.',
  'opt-padboost': 'Holding the stick all the way to the side speeds the turn up over a third of a second, so you can turn around quickly.',
  'opt-radio': 'How the Sparrow reads your controller (Mode 2: throttle and yaw on the left stick). Auto tells an RC radio in USB joystick mode (EdgeTX, ExpressLRS) from a gamepad by its name.',
  'opt-padlag': 'With Show FPS on (Display), the FPS counter adds the age of the controller\'s newest input and the frame time. A high pad number is the controller or Bluetooth; a high frame number is the game. A wired USB cable or the controller\'s own 2.4 GHz dongle is faster than Bluetooth. Updating the controller\'s firmware, turning on the phone\'s game mode and closing other Bluetooth audio help too.',
  'opt-padtouch': 'On a phone with a gamepad: when to hide the on-screen sticks and buttons. Touch the screen to bring them back.',
  'opt-padlayout': 'Phone keeps the compact layout. Full uses the desktop layout, with nothing moved aside for thumbs.',
  'opt-padnav': 'Keeps the Menu and Full-screen buttons visible while a gamepad drives.',
  'opt-padscale': 'Scales the HUD while a gamepad drives on a phone.',
  'opt-hud': 'Field: a compass strip, thin bars and weapon cards. Diegetic: almost nothing on screen; check your magazine and body with I, and health shows in your vision. Classic: bars and counters always on.',
  'opt-hudskin': 'Terminal: a phosphor screen (green for the Falconer, red for the Host). Vellum: a manuscript page. Poster: gothic plates and gold.',
  'opt-hudmin': 'On phones: no boxes, small text on a shadow and thin bars, to keep the view clear.',
  'opt-shoulder': 'On foot, the camera sits over your shoulder. V or B switches to first person; leaning swaps shoulders.',
  'opt-bodycam': 'A chest-camera look on foot: lens distortion, grain and a timestamp.',
  'opt-wear': 'The screen is salvaged-terminal glass: it cracks as you bleed and glitches when you are hit.',
  'opt-telemetry': 'Scrolling terminal lines at the edge of the screen.',
  'opt-artfx': 'Scanlines and glitch on the menu and intro art.',
  'perf-fps': 'Shows the frame rate in a corner.',
  'perf-preset': 'Sets everything below at once. Low suits older phones. Change any single option and it becomes Custom.',
  'perf-scale': 'How many pixels the game draws. Auto lowers it when the frame rate drops and raises it again when there is room. 540p, 720p and 1080p draw that many pixels tall (never more than the screen has). Native draws every screen pixel (sharpest, slowest). The size in pixels shows beside the name.',
  'perf-fpscap': 'Caps the frame rate. 30 saves battery and heat on phones, but adds input delay, so a gamepad feels slower. Off runs as fast as the screen refreshes.',
  'perf-dist': 'How far the world is drawn. Near is fastest.',
  'opt-shadows': 'Sun shadows. Turning them off is a big speed-up on phones.',
  'opt-grade': 'A colour treatment over the world. Natural is plain; the others are painterly looks, and some cost a little speed.',
  'opt-fog': 'Distance fog. Thickness sets how close it comes.',
  'perf-shadowq': 'Sharper shadows cost memory and speed.',
  'perf-pixel': 'Chunky pixel-art textures on buildings and ground.',
  'perf-detail': 'Ledges, pipes and brackets on buildings.',
  'perf-grow': 'Hanging vines and rooftop plants.',
  'perf-fx': 'Sparks, debris and smoke puffs from hits and explosions.',
  'perf-fires': 'Fires light up their surroundings at night.',
  'perf-pip': 'A small Sparrow camera view while you are on foot.',
  'opt-dof': 'Blurs the far distance.',
  'opt-mvdither': 'When you ride a hijacked machine, its view is drawn in four colours with a pixel dither.',
  'opt-flatlight': 'Sunlight in clean low-poly bands. Applies after a reload.',
  'opt-vol': 'Overall game volume. 100% is the normal mix.',
  'opt-mutebg': 'Silences the game while you are in another tab or app.',
  // Controls tables (data-info on a cell).
  'ctl-reload': 'Tap: reload; the part-used magazine goes back in its pouch. Double-tap: fast reload; the old magazine drops (walk over it to pick it up). Hold: check the magazine; hold longer to count it exactly, longer still to pack loose bolts into your spare magazines.',
  'ctl-kit': 'Gadgets: smoke pot, rattler, snap-jaw, pavise, grapnel (reel up, or aim down to string a zipline), mimic-beacon, fibre spool, signal coffin. Crafting one costs scrap.',
  'ctl-climb': 'Jump toward a ledge to catch it. Left or right moves along, jump climbs up, jump with a direction leaps to the next ledge or off the wall, crouch lets go. Crouch while walking at an edge to hang from it. Lamp posts: jump at one, forward and back climb, crouch slides down. Hanging on costs stamina.',
  'ctl-sprint': 'Sprinting and jumping spend stamina. Run out and you are winded until you get your breath back. Heavier kit means less stamina.',
  'ctl-interact': 'Bell-posts, doors and loot. Hold near your Sparrow to weld and repair it. Hold standing still to rig a Field-Blind.',
  'ctl-heal': 'Treats the worst wound first: tourniquet for heavy bleeding, bandage for light, splint for a broken limb, or a physick kit.',
  'ctl-deploy': 'Pull your hood up to fly your Sparrow; your body stays where it stands, blind and deaf. Again to come back. Hold to redesign the Sparrow.',
  'ctl-birds': 'Y launches your other Sparrow (the first one parks) or switches between them. O: a parked, armed Sparrow fires on machines near it. J: frequency hop kicks an intruder off your link (short blackout).',
  'ctl-hack': 'With the hack slate: aim at a machine and fire to scan it, then pick an exploit, then a payload. Everything you send raises the ward\'s Trace. G with the slate out plays the Song-Harp.',
  'ctl-swim': 'Space climbs out. Only the hand-bow fires while treading water. Under the surface the Host can neither see nor feel your heat.',
  'ctl-throttle': 'Acro, Level and 3D use raw throttle: push the left stick up for thrust (3D: down is reverse thrust). On a keyboard Space and C raise and lower a held throttle. Sparrows recharge, repair and rearm inside your cyan aura; radio range is measured from you.',
  'ctl-wheel': 'Heal, grenade, gadgets, swap, lantern, prone, launch, hood up, camera, craft, Sentry and frequency hop. Gamepad: hold RB, point the right stick, let go. Touch: press ✦ and drag toward an item.',
};

export function initOptionInfo(root, { onOpen } = {}) {
  const pop = document.createElement('div');
  pop.className = 'opt-info-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog');
  (root.closest('#menu') || document.body).appendChild(pop);
  let openFor = null;
  const close = () => { pop.hidden = true; openFor?.setAttribute('aria-expanded', 'false'); openFor = null; };
  const show = (btn) => {
    if (openFor === btn) { close(); return; }
    close();
    pop.textContent = INFO[btn.dataset.key] || '';
    pop.hidden = false; openFor = btn; btn.setAttribute('aria-expanded', 'true');
    // Fixed to the viewport, beside the ⓘ: below it, or above when there is no room.
    const r = btn.getBoundingClientRect(), w = Math.min(320, innerWidth - 16);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    const h = pop.offsetHeight;
    pop.style.top = `${r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - 6 - h) : r.bottom + 6}px`;
    onOpen?.();
  };
  const make = (key, label) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'opt-info'; b.textContent = 'ⓘ'; b.dataset.key = key;
    b.setAttribute('aria-label', `About ${label}`); b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); show(b); });
    return b;
  };
  // Options: the label of each control with an entry.
  for (const key of Object.keys(INFO)) {
    if (key.startsWith('ctl-')) continue;
    const el = root.querySelector(`#${CSS.escape(key)}`); if (!el) continue;
    const label = root.querySelector(`label[for="${key}"]`) || el.closest('label') || el.closest('.runlog-row')?.querySelector('span');
    const host = label || el;
    if (host.querySelector?.('.opt-info')) continue;
    const name = (label?.textContent || key).trim().split('\n')[0];
    if (label?.tagName === 'LABEL' && label.classList.contains('check')) label.appendChild(make(key, name));
    else if (label) label.appendChild(make(key, name));
    else el.insertAdjacentElement('afterend', make(key, name));
  }
  // Controls tables.
  root.querySelectorAll('[data-info]').forEach((td) => { if (INFO[td.dataset.info] && !td.querySelector('.opt-info')) td.appendChild(make(td.dataset.info, td.textContent.trim())); });
  document.addEventListener('pointerdown', (e) => { if (openFor && !pop.contains(e.target) && e.target !== openFor) close(); }, true);
  root.addEventListener('scroll', close, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && openFor) { close(); e.stopPropagation(); } }, true);
  // Gamepad Y with an option focused: open its ⓘ (the focused control, or the ⓘ in its label).
  function padInfo() {
    const a = document.activeElement; if (!a || !root.contains(a)) return false;
    if (openFor) { close(); return true; }
    const btn = a.classList.contains('opt-info') ? a : (a.closest('label')?.querySelector('.opt-info') || root.querySelector(`label[for="${a.id}"] .opt-info`));
    if (btn) { show(btn); return true; }
    return false;
  }
  return { close, padInfo, get open() { return !!openFor; } };
}
