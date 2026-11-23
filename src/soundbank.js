'use strict';
// Sample bank: which file plays for each sound key and how.
// Files live in assets/sfx (effects) and assets/music. Every key also has a synth fallback in audio.js,
// so a missing/failed file never makes the game silent.
//   f      file name (no .mp3), default = key
//   off    start offset (s)          dur   length to play (s, default = rest of file)
//   v      loudness target (peak normalised; for loops RMS normalised)
//   r      random playback-rate range [lo, hi] (pitch variation)
//   sl     slices [[off, dur], ...] -> one is picked at random each time (footsteps etc.)
//   loop   seamless loop (crossfaded at load)
//   fade   fade-out at the end of the cut (s)
module.exports = {
  // ---- guns (one clean shot each, cut from the onset)
  gun_pistol: { off: 0.15, dur: 0.85, v: 0.6, r: [0.95, 1.06] },
  gun_smg: { off: 0, dur: 0.3, v: 0.5, r: [0.94, 1.06] },
  gun_ar: { off: 0, dur: 0.7, v: 0.58, r: [0.95, 1.05] },
  gun_lmg: { off: 0, dur: 0.24, v: 0.62, r: [0.88, 0.96], fade: 0.08 },
  gun_dmr: { off: 0.02, dur: 1.3, v: 0.68, r: [0.97, 1.03] },
  gun_sg: { off: 0.03, dur: 1.3, v: 0.72, r: [0.96, 1.03] },
  gun_sniper: { off: 0.02, dur: 2.6, v: 0.78, r: [0.98, 1.02], fade: 0.6 },
  casing: { off: 0, dur: 0.4, v: 0.13, r: [0.85, 1.25] },
  whiz: { off: 0.55, dur: 0.4, v: 0.45, r: [0.9, 1.15] },
  impact_ground: { off: 0, dur: 0.35, v: 0.35, r: [0.85, 1.2] },
  impact_metal: { off: 0.28, dur: 0.5, v: 0.4, r: [0.9, 1.15] },
  shield_break: { off: 0.2, dur: 1.2, v: 0.42, r: [1.05, 1.15] },
  // ---- weapon handling
  reload_mag: { off: 0, dur: 1.5, v: 0.5 },
  reload_shell: { off: 0.1, dur: 0.35, v: 0.5, r: [0.95, 1.08] },
  reload_bolt: { off: 0.25, dur: 1.05, v: 0.5 },
  weapon_draw: { off: 0.08, dur: 0.6, v: 0.35, r: [1, 1.1] },
  inspect: { off: 0.55, dur: 2.6, v: 0.32 },
  // ---- movement (robot)
  step: { v: 0.5, r: [0.9, 1.1], sl: [[1.04, 0.2], [1.36, 0.2], [1.7, 0.2], [2.02, 0.2], [2.35, 0.2], [2.69, 0.2], [3.05, 0.2], [3.39, 0.2]] },
  step2: { v: 0.42, r: [0.95, 1.15], sl: [[0.29, 0.3], [1.54, 0.3], [2.48, 0.3], [3.9, 0.3]] },
  // per-legend footsteps
  step_vex: { v: 0.4, r: [1.0, 1.12], sl: [[0.28, 0.24], [1.62, 0.24], [2.72, 0.24], [3.17, 0.24], [3.66, 0.24], [4.12, 0.24], [4.55, 0.24], [6.07, 0.24]] },
  step_pulse: { v: 0.42, r: [0.95, 1.08], sl: [[0.1, 0.3], [0.63, 0.3], [1.4, 0.3], [2.04, 0.3], [2.62, 0.3], [3.29, 0.3], [3.88, 0.3]] },
  step_blitz: { v: 0.5, r: [0.92, 1.05], sl: [[0.1, 0.34], [1.09, 0.34], [2.09, 0.34], [3.09, 0.34], [4.1, 0.34]] },
  step_bastion: { v: 0.55, r: [0.85, 0.95], sl: [[0.06, 0.32], [0.54, 0.32], [1.04, 0.32], [1.54, 0.32], [2.05, 0.32], [2.54, 0.32], [3.04, 0.32], [3.53, 0.32], [4.04, 0.32], [4.53, 0.32]] },
  step_phase: { v: 0.36, r: [1.15, 1.3], sl: [[2.25, 0.22], [2.81, 0.22], [3.84, 0.22], [4.42, 0.22], [4.88, 0.22], [5.86, 0.22], [6.45, 0.22], [7.53, 0.22], [8.09, 0.22], [8.67, 0.22], [9.77, 0.22], [10.36, 0.22]] },
  step_mend: { v: 0.38, r: [0.95, 1.08], sl: [[0.38, 0.3], [1.08, 0.3], [1.78, 0.3], [2.46, 0.3], [3.12, 0.3], [3.78, 0.3], [4.47, 0.3], [5.13, 0.3], [5.82, 0.3], [6.51, 0.3]] },
  jump: { off: 0.04, dur: 0.3, v: 0.3, r: [0.9, 1.1] },
  land: { off: 0.08, dur: 0.85, v: 0.55, r: [0.9, 1.1] },
  land_heavy: { off: 0.18, dur: 0.75, v: 0.7 },
  slide: { off: 0.28, dur: 0.65, v: 0.38, r: [0.92, 1.08], fade: 0.22 },   // air whoosh (no scrape)
  servo: { off: 0.15, dur: 0.8, v: 0.25, r: [0.9, 1.2], fade: 0.2 },
  punch: { off: 0.06, dur: 0.45, v: 0.6, r: [0.9, 1.1] },
  // ---- skills
  grapple: { off: 0.08, dur: 1.1, v: 0.6, fade: 0.3 },
  grapple_hit: { off: 0.05, dur: 0.5, v: 0.55 },
  pad_deploy: { off: 0.02, dur: 0.8, v: 0.6 },
  pad_launch: { off: 0.35, dur: 1.2, v: 0.75 },
  sonar: { off: 0, dur: 2.5, v: 0.6, fade: 0.8 },
  overwatch: { off: 0.12, dur: 1.0, v: 0.55 },
  stim: { off: 0.22, dur: 0.4, v: 0.7 },
  whistle: { off: 0.05, dur: 1.4, v: 0.5, fade: 0.2 },
  dome_up: { off: 0, dur: 2.2, v: 0.6, fade: 0.8 },
  wall_up: { off: 0.08, dur: 2.0, v: 0.55, fade: 0.6 },
  phase_in: { off: 0.08, dur: 1.15, v: 0.6 },
  blink: { off: 0.02, dur: 0.9, v: 0.55, fade: 0.4 },
  drone_up: { off: 0.02, dur: 1.6, v: 0.35, fade: 0.6 },
  supply_call: { off: 0.6, dur: 5, v: 0.6, fade: 1.2 },
  thud: { off: 0.08, dur: 1.8, v: 0.7, fade: 0.6 },
  // ---- grenades
  nade_pin: { off: 0.2, dur: 0.3, v: 0.5 },
  nade_throw: { off: 0.06, dur: 0.3, v: 0.4, r: [0.95, 1.1] },
  nade_bounce: { off: 0.02, dur: 0.15, v: 0.4, r: [0.85, 1.15] },
  explosion: { off: 0.03, dur: 2.9, v: 0.8, r: [0.9, 1.05], fade: 0.8 },
  smoke: { off: 0.06, dur: 1.2, v: 0.6 },
  // ---- items / heals
  loot_open: { off: 0.3, dur: 0.2, v: 0.5, r: [0.95, 1.05] },
  pickup_item: { off: 0.04, dur: 0.4, v: 0.35, r: [0.95, 1.1] },
  bag: { off: 0.06, dur: 0.8, v: 0.4, r: [0.95, 1.1] },
  heal_syringe: { f: 'stim', off: 0.22, dur: 0.5, v: 0.75 },
  heal_medkit: { off: 0.06, dur: 2.5, v: 0.4, fade: 0.4 },
  heal_cell: { off: 0, dur: 1.25, v: 0.4 },
  heal_battery: { off: 0.12, dur: 2.3, v: 0.4, fade: 0.4 },
  heal_done: { off: 0.04, dur: 0.9, v: 0.45 },
  // ---- player / match
  knock: { off: 0.03, dur: 1.8, v: 0.6 },
  bot_down: { off: 0.06, dur: 2.0, v: 0.6, fade: 0.5 },
  death: { off: 0.35, dur: 1.15, v: 0.65 },
  revive: { off: 0, dur: 2.5, v: 0.55, fade: 0.6 },
  ring_warn: { off: 0, dur: 2.9, v: 0.35, fade: 0.5 },
  ring_hurt: { off: 0.19, dur: 0.6, v: 0.35, r: [0.9, 1.15] },
  match_start: { off: 0.1, dur: 1.9, v: 0.5 },
  // ---- UI
  ui_hover: { off: 0, dur: 0.1, v: 0.18 },
  ui_click: { off: 0.02, dur: 0.15, v: 0.35 },
  ui_confirm: { off: 0.04, dur: 0.4, v: 0.45 },
  ui_back: { off: 0.04, dur: 0.25, v: 0.35 },
  ui_select: { off: 0, dur: 0.6, v: 0.4 },
  ui_notify: { off: 0, dur: 1.0, v: 0.35 },
  wheel_open: { off: 0.01, dur: 0.33, v: 0.3 },
  wheel_tick: { off: 0.01, dur: 0.2, v: 0.25 },
  // ---- ambience loops (RMS normalised; volume driven every frame)
  amb_wind: { loop: 1, v: 0.5 },
  amb_city: { loop: 1, v: 0.4 },
  amb_jungle: { loop: 1, v: 0.6 },
  amb_alien: { loop: 1, v: 0.45 },
  amb_water: { loop: 1, v: 0.55 },
  amb_hum: { loop: 1, v: 0.45 },
  amb_neon: { loop: 1, v: 0.35 },
  amb_crowd: { loop: 1, v: 0.5 },
  amb_fire: { loop: 1, v: 0.5 },
  amb_chimes: { loop: 1, v: 0.4 },
  amb_street: { loop: 1, v: 0.45 },
  amb_metal: { loop: 1, v: 0.4 },
  amb_cliff: { loop: 1, v: 0.55 },
  skydive_wind: { loop: 1, v: 0.9 },
};
// music (assets/music) — streamed through <audio>, looped where it makes sense
module.exports.MUSIC = {
  lobby: { f: 'music_lobby', loop: true, v: 0.55 },
  match: { f: 'music_match', loop: true, v: 0.28 },
  final: { f: 'music_final', loop: true, v: 0.17 },
  victory: { f: 'music_victory', loop: false, v: 0.9, next: 'champ' },   // sci-fi reveal stinger
  champ: { f: 'music_champ', loop: true, v: 0.6 },                       // cyberpunk track, loops
  defeat: { f: 'music_defeat', loop: false, v: 0.6 },
};
