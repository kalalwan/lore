// Deferred registration (Flask blueprints and anything like them), imagined as a player piano.
//
// Stage 1, the idea: a blueprint records instructions before any app exists, and registering it
// replays them onto the app. A player piano does exactly that: the music is punched into a paper roll
// ahead of time, with no piano in the room; feeding the roll into a piano plays every hole, in order,
// on that piano. Feed it twice and the tune plays twice.
//
// Mapping:
//   the blueprint                  → a punched paper roll, made with no app present
//   @bp.route(...)                 → punching one hole: an instruction recorded for later (self.record)
//   register_blueprint(bp)         → feeding the roll into the app's player
//   url_prefix (BlueprintSetupState) → the transpose lever: shifts every note by the same amount
//   each replayed instruction      → a key goes down and one route is added to the app's url_map
//   registering twice              → the roll plays twice (Flask warns)
export function playerRollMachine({ blueprint = 'auth', prefix = '/auth', routes = ['/register', '/login', '/logout'], project = 'flask' } = {}) {
  const R = routes.slice(0, 4);
  const n = R.length;
  const Z = 8;
  const parts = [];
  parts.push({ id: 'base', kind: 'plate', plan: [0, 40, 330, 132], z: 0, h: Z, r: 8, ruler: { y: 44, from: 110, to: 300 }, label: { text: `${project} · player`, at: [14, 50] } });
  // the blueprint: a punched roll resting in its cradle, made before any app is involved
  parts.push({ id: 'cradle', kind: 'block', on: 'base', plan: [14, 112, 78, 22], z: Z, h: 10, r: 2, screws: true });
  parts.push({ id: 'post-l', kind: 'block', on: 'cradle', plan: [16, 116, 5, 14], z: Z + 10, h: 14, r: 1 });
  parts.push({ id: 'post-r', kind: 'block', on: 'cradle', plan: [85, 116, 5, 14], z: Z + 10, h: 14, r: 1 });
  const holes = R.map((_, i) => ({ s: 9 + i * 15, angle: 1.9 + i * 0.55 }));
  parts.push({ id: 'roll', kind: 'drum', on: 'cradle', at: [24, 123, Z + 30], len: 58, r: 9, marks: holes, lit: true });
  parts.push({ id: 'bp-name', kind: 'plaque', on: 'cradle', at: [18, 104], z: Z, w: 70, h: 8, text: `Blueprint("${blueprint}")`, size: 4.6 });
  // what was punched: the instructions the blueprint recorded
  parts.push({ id: 'card', kind: 'sheet', on: 'base', plan: [18, 58, 70, 34], z: Z, lines: R.map((r) => `@bp.route("${r}")`) });
  // the app's player: a cabinet whose bearings take the roll, and a row of keys in front of it
  parts.push({ id: 'cabinet', kind: 'block', on: 'base', plan: [112, 96, 100, 52], z: Z, h: 30, r: 2, sign: { text: 'app', face: 'near', size: 6 } });
  parts.push({ id: 'deck', kind: 'block', on: 'cabinet', plan: [116, 100, 92, 44], z: Z + 30, h: 3, r: 1.5, screws: true });
  parts.push({ id: 'bearing-l', kind: 'block', on: 'deck', plan: [120, 116, 6, 14], z: Z + 33, h: 14, r: 1 });
  parts.push({ id: 'bearing-r', kind: 'block', on: 'deck', plan: [192, 116, 6, 14], z: Z + 33, h: 14, r: 1 });
  for (let i = 0; i < n; i++) parts.push({ id: `key-${i}`, kind: 'lever', on: 'deck', at: [138 + i * 15, 106], z: Z + 33, len: 16, angle: 1.0, plate: '' });
  // url_prefix: the transpose lever beside the player
  parts.push({ id: 'transpose', kind: 'lever', on: 'base', at: [222, 112], z: Z, len: 24, angle: 0.5 });
  parts.push({ id: 'prefix', kind: 'plaque', on: 'base', at: [206, 86], z: Z, w: 60, h: 8, text: `url_prefix ${prefix}`, size: 4.4 });
  // the app's url_map: a board where each replayed instruction adds one route
  parts.push({ id: 'board', kind: 'block', on: 'base', plan: [244, 70, 74, 84], z: Z, h: 6, r: 2, engrave: 'url_map', textSize: 5 });
  for (let i = 0; i < n; i++) parts.push({ id: `route-${i}`, kind: 'plaque', on: 'board', at: [254, 138 - i * 18], z: Z + 6, w: 60, h: 8, text: `${prefix}${R[i]}`, size: 4.6, lift: 2 });
  for (let i = 0; i < n; i++) parts.push({ id: `pin-${i}`, kind: 'post', on: 'board', at: [250, 142 - i * 18], z: Z + 6, h: 6, r: 1.2 });

  const start = 0.36, step = (0.86 - start) / n;
  const rigs = [
    // loading: the roll lifts out of the cradle and drops into the player's bearings
    { id: 'load', parts: ['roll'], onto: 'deck', path: [[0, 0, 0], [0, 0, 18], [100, 0, 18], [100, 0, 3]], keys: [{ t: 0.16, v: 0 }, { t: 0.32, v: 1 }] },
    { id: 'play', parts: ['roll'], spin: 2 * Math.PI, keys: [{ t: start - 0.02, v: 0 }, { t: 0.9, v: 1 }] },
    { id: 'shift', parts: ['transpose'], turn: -0.7, keys: [{ t: 0.3, v: 0 }, { t: 0.36, v: 1 }] },
    ...R.flatMap((_, i) => {
      const at = start + i * step;
      return [
        { id: `strike-${i}`, parts: [`key-${i}`], turn: -0.85, keys: [{ t: at, v: 0 }, { t: at + 0.03, v: 1 }, { t: at + step * 0.8, v: 0 }] },
        { id: `add-${i}`, parts: [`route-${i}`], appear: true, keys: [{ t: at + 0.025, v: 0 }, { t: at + 0.03, v: 1 }] },
      ];
    }),
  ];
  const beats = [
    { t: 0, readout: `Blueprint("${blueprint}") · ${n} routes recorded · app has none`, hint: 'the roll is punched before any app exists' },
    { t: 0.16, readout: `register_blueprint(${blueprint}, url_prefix="${prefix}")`, hint: 'registering feeds the roll into the app' },
    ...R.map((r, i) => ({ t: start + i * step + 0.03, readout: `replaying ${i + 1} of ${n} · add_url_rule("${prefix}${r}")`, hint: 'every recorded instruction plays once, transposed by url_prefix' })),
    { t: 0.9, readout: `url_map gained ${n} routes · the roll is unchanged`, hint: 'feed it again and it plays again: Flask warns' },
  ];
  return {
    kind: 'machine', version: 1,
    fig: 'Fig 1', title: 'Player piano · blueprints',
    concept: 'Deferred registration: a blueprint records its routes, and registering replays them onto the app',
    object: 'A player piano reading a punched paper roll',
    moves: 'The roll feeds into the app\'s player; each hole strikes a key, and each key adds one route to the url_map.',
    narration: `Picture a player piano. The blueprint is the punched roll: each route decorator punched one hole, long before any app existed. Registering it feeds the roll into the app's player. Every hole plays once, shifted by the url prefix, and each note adds one route to the app's url map.`,
    mapping: [
      { idea: 'the blueprint', part: 'the punched roll' },
      { idea: '@bp.route records an instruction', part: 'one punched hole' },
      { idea: 'register_blueprint', part: 'feeding the roll into the player' },
      { idea: 'url_prefix', part: 'the transpose lever' },
      { idea: 'a route added to url_map', part: 'a key striking, a plaque on the board' },
    ],
    proof: {
      q: `A blueprint declares ${n} routes, and the app registers it with url_prefix "${prefix}". What does the app's url_map gain, and when?`,
      right: `${n} routes, each starting with ${prefix}, added at the moment it is registered`,
      wrong: `Nothing until the first request for ${prefix} arrives`,
      other: `One route, ${prefix}, that forwards every request to the blueprint`,
    },
    camera: { azimuth: -58, elevation: 30 },
    parts, rigs, beats,
  };
}
