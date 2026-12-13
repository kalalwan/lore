// Routing, imagined as a railway yard worked from a switch tower.
//
// Why this machine: a router's job is to send each request down exactly one path, chosen by its
// address, and to do it with one lookup rather than by trying every path. A yard does exactly that.
// A wagon (the request) arrives on the single entry track (the front door). The tower reads the
// address chalked on its side, throws one lever in its frame (the lookup in the route table), and
// the points send the wagon along the ladder onto one siding, which ends at a buffer stop stamped
// with that route (the handler).
//
// Mapping:
//   the entry track        → the one front door every request comes through
//   the address on a wagon → the request path
//   the lever frame        → the route table, built once at startup
//   one thrown lever       → one lookup, not a search
//   a siding and its stop  → a registered route and the function that handles it
export function routingMachine({ routes = [], request = null, project = 'the app' } = {}) {
  // real route names only: no test query strings, nothing too long to read on a plaque
  const clean = [...new Set(routes.filter((r) => typeof r === 'string' && r.startsWith('/') && r.length <= 18 && !/[?=&#]/.test(r)))].slice(0, 4);
  const names = clean.length >= 2 ? clean : ['/', '/users', '/login', '/static'];
  const N = names.length;
  const want = names.indexOf(request);
  const pick = want >= 1 ? want : Math.min(N - 1, 2);
  const second = 0;
  const Z = 8, RAIL = Z + 2.8, Y0 = 122, DX = 46, DY = 32, X0 = 92, STOP_X = 300, WL = 40, WW = 13;
  const L = (i) => [X0 + DX * i, Y0 - DY * i]; // ladder point where siding i leaves
  const parts = [];
  parts.push({ id: 'base', kind: 'plate', plan: [0, 0, 330, 170], z: 0, h: Z, r: 8, ruler: { y: 4, from: 70, to: 250 }, label: { text: `${project} · yard`, at: [14, 12] } });
  // the tower and its lever frame: the route table
  parts.push({ id: 'tower', kind: 'cabin', on: 'base', plan: [12, 146, 50, 18], z: Z, h: 30, sign: 'url_map' });
  parts.push({ id: 'frame', kind: 'block', on: 'base', plan: [14, 132, 46, 11], z: Z, h: 3, r: 1.2, screws: true });
  for (let i = 0; i < N; i++) parts.push({ id: `lever-${i}`, kind: 'lever', on: 'frame', at: [20 + (i * 34) / Math.max(1, N - 1), 137.5], z: Z + 3, len: 20, angle: 0.36, plate: String(i + 1) });
  // track: entry → ladder → sidings
  parts.push({ id: 'main', kind: 'track', on: 'base', from: [4, Y0], to: [STOP_X, Y0], z: Z });
  for (let i = 1; i < N; i++) {
    parts.push({ id: `ladder-${i}`, kind: 'track', on: 'base', from: L(i - 1), to: L(i), z: Z });
    parts.push({ id: `siding-${i}`, kind: 'track', on: 'base', from: L(i), to: [STOP_X, Y0 - DY * i], z: Z });
  }
  // points: a blade at each ladder point, thrown by its lever
  for (let i = 0; i < N - 1; i++) { const [x, y] = L(i); parts.push({ id: `blade-${i + 1}`, kind: 'rod', on: 'base', from: [x - 16, y - 3.2, RAIL - 0.5], to: [x, y - 3.2, RAIL - 0.5], r: 1, tone: 'hi' }); }
  for (let i = 0; i < N; i++) {
    parts.push({ id: `stop-${i}`, kind: 'stop', on: 'base', at: [STOP_X, Y0 - DY * i], z: Z });
    parts.push({ id: `name-${i}`, kind: 'plaque', on: 'base', at: [STOP_X - 60, Y0 - DY * i - 10], z: Z, under: false, w: 56, h: 8, text: names[i], size: 4.8 });
  }
  const req = names[pick];
  parts.push({ id: 'wagon', kind: 'wagon', on: 'base', at: [6, Y0 - WW / 2, RAIL], len: WL, width: WW, h: 13, label: `GET ${req}`, labelSize: 4.6, lit: true });
  parts.push({ id: 'wagon2', kind: 'wagon', on: 'base', at: [6, Y0 - WW / 2, RAIL], len: WL, width: WW, h: 13, label: `GET ${names[second]}`, labelSize: 4.6 });

  const at = ([x, y]) => [x - WL / 2, y - WW / 2, RAIL];
  const pathFor = (i) => {
    const pts = [[6, Y0 - WW / 2, RAIL], at([X0 - 10, Y0])];
    for (let k = 1; k <= i; k++) pts.push(at(L(k)));
    pts.push([STOP_X - WL - 1, Y0 - DY * i - WW / 2, RAIL]);
    return pts;
  };
  const rigs = [
    { id: 'roll', parts: ['wagon'], path: pathFor(pick), keys: [{ t: 0.04, v: 0 }, { t: 0.24, v: 0.2 }, { t: 0.4, v: 0.2 }, { t: 0.72, v: 1 }] },
    { id: 'throw', parts: [`lever-${pick}`], turn: -0.72, keys: [{ t: 0.27, v: 0 }, { t: 0.35, v: 1 }, { t: 0.84, v: 1 }, { t: 0.9, v: 0 }] },
    ...Array.from({ length: pick }, (_, k) => ({ id: `points-${k + 1}`, parts: [`blade-${k + 1}`], rotate: { axis: [0, 0, 1], about: [L(k)[0], L(k)[1] - 3.2, RAIL], angle: -0.5 }, keys: [{ t: 0.3 + k * 0.02, v: 0 }, { t: 0.38 + k * 0.02, v: 1 }, { t: 0.84, v: 1 }, { t: 0.9, v: 0 }] })),
    { id: 'arrive', parts: [`stop-${pick}`, `siding-${pick}`, `name-${pick}`], light: true, keys: [{ t: 0.68, v: 0 }, { t: 0.71, v: 1 }] },
    { id: 'roll2', parts: ['wagon2'], path: pathFor(second), keys: [{ t: 0.76, v: 0 }, { t: 0.99, v: 0.55 }] },
    { id: 'show2', parts: ['wagon2'], appear: true, keys: [{ t: 0.755, v: 0 }, { t: 0.76, v: 1 }] },
  ];
  const beats = [
    { t: 0, readout: `incoming · GET ${req}`, hint: 'one entry track · one front door' },
    { t: 0.2, readout: `tower reads the address · ${req}` },
    { t: 0.3, readout: `lever ${pick + 1} of ${N} thrown · 1 lookup`, hint: 'the lever frame is the route table' },
    { t: 0.7, readout: `arrived at ${req} · no other siding tried` },
    { t: 0.78, readout: `next wagon · GET ${names[second]}`, hint: 'every route has its own lever' },
  ];
  return {
    kind: 'machine', version: 1,
    fig: 'Fig 1', title: 'Switch tower · routing',
    concept: 'Routing: how one front door sends each request to exactly one handler',
    object: 'A railway yard worked from a switch tower',
    moves: 'The tower throws one lever, the points move, and the wagon runs onto exactly one siding.',
    mapping: [
      { idea: 'the front door', part: 'the single entry track' },
      { idea: 'the request path', part: 'the address on the wagon' },
      { idea: 'the route table, built at startup', part: 'the lever frame' },
      { idea: 'one lookup', part: 'one thrown lever' },
      { idea: 'a route and its handler', part: 'a siding and its buffer stop' },
    ],
    proof: {
      q: `A request arrives for ${req}, and the app has ${N > 2 ? 'many' : 'several'} routes. What does the router do?`,
      right: 'Looks the path up in the table built at startup, and calls that one handler',
      wrong: 'Tries the routes one by one until one matches',
      other: 'Asks every handler whether it wants the request',
    },
    camera: { azimuth: -62, elevation: 30 },
    parts, rigs, beats,
  };
}
