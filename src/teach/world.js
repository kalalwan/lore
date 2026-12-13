// The world: one persistent place the whole course happens in.
//
// In The Goal, every idea happens somewhere in the same plant, so the reader builds one picture instead
// of a pile of diagrams. lore does the same: a course is set in one place (a railway station for a web
// app, a plant for everything else), each lesson happens at a set inside it, and each machine lore
// imagines is installed at its lesson's set. The story, the machines and the season map all read the
// world from here, so they always agree on where things are.
//
// Saved in .lore/world.json. The saved file always wins, so a team can rename the place or a set.

const WORLDS = {
  station: {
    kind: 'railway station',
    name: (a) => `${a.name} Central`,
    logline: (a, hero) => `Every ${hero} that reaches ${a.name} is a train arriving at one station. Each part of the code is a place in it.`,
    concept: {
      routing: 'the yard', middleware: 'the platform gates', cache: 'the left-luggage office', queue: 'the freight shed',
      ratelimit: 'the ticket barriers', pool: 'the taxi rank', events: 'the departure board', retry: 'the signal post',
      state: 'the timetable office', parsing: 'the sorting office', auth: "the inspector's gate", storage: 'the archive',
      scheduler: 'the station clock', cli: 'the booking office', concurrency: 'the platforms',
    },
    kind_: { overview: 'the concourse', setup: 'the engine shed', architecture: 'the station map', flow: 'the main line', module: 'the offices', topic: 'the concourse' },
    topics: [[/blueprint|register/i, 'the bandstand'], [/error|exception/i, 'the lost property office'], [/template|render/i, 'the printing room'], [/config|setting/i, "the stationmaster's office"], [/test/i, 'the inspection pit']],
  },
  plant: {
    kind: 'factory',
    name: (a) => `the ${a.name} plant`,
    logline: (a, hero) => `${a.name} is a plant: every ${hero} is an order moving through it. Each part of the code is a station on the floor.`,
    concept: {
      routing: 'the dispatch yard', middleware: 'the line', cache: 'the parts store', queue: 'the work-in-progress racks',
      ratelimit: 'the loading gate', pool: 'the tool crib', events: 'the PA system', retry: 'the test bench',
      state: 'the order board', parsing: 'the receiving dock', auth: 'the security gate', storage: 'the warehouse',
      scheduler: 'the shift clock', cli: 'the control panel', concurrency: 'the assembly line',
    },
    kind_: { overview: 'the plant floor', setup: 'the boiler room', architecture: 'the floor plan', flow: 'one order through the plant', module: 'the workshops', topic: 'the plant floor' },
    topics: [[/error|exception/i, 'the rework bay'], [/config|setting/i, "the manager's office"], [/test/i, 'quality control']],
  },
};

const worldIdFor = (archetype) => (archetype === 'web' ? 'station' : 'plant');

/** The set a lesson happens at. */
function setName(W, l) {
  if (l.concept && W.concept[l.concept.id]) return W.concept[l.concept.id];
  if (l.kind === 'topic') for (const [re, name] of W.topics) if (re.test(l.title)) return name;
  if (l.kind === 'module') return `${W.kind_.module.replace(/s$/, '')} for ${l.title}`;
  return W.kind_[l.kind] || W.kind_.topic;
}

/**
 * Make (or keep) the course's world. `prev` is the saved world.json, which wins for every name in it.
 * Returns { version, place: { id, name, kind, logline }, sets: { [lessonId]: { name, machine } } }.
 */
export function makeWorld(a, plan, lessons, { prev = null } = {}) {
  const id = prev?.place?.id || worldIdFor(plan.archetype);
  const W = WORLDS[id] || WORLDS.plant;
  const hero = (plan.hero?.phrase || 'request').replace(/^(a|an|the)\s+/, '').replace(/^request for .*/, 'request');
  const place = { id, kind: W.kind, name: W.name(a), logline: W.logline(a, hero), ...(prev?.place || {}) };
  const sets = {};
  for (const l of lessons) sets[l.id] = { name: prev?.sets?.[l.id]?.name || setName(W, l), machine: null };
  return { version: 1, place, sets };
}

/** What the production designer is told about where a machine must live. */
export function worldBrief(world, lessonId) {
  const set = world?.sets?.[lessonId];
  if (!world || !set) return '';
  return `This course takes place in one world: ${world.place.name}, a ${world.place.kind}. ${world.place.logline} This lesson happens at ${set.name}. The machine must be something that would really be found at ${set.name}, so it belongs to the same world as every other lesson.`;
}

export const capFirst = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
