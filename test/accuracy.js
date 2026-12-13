import assert from 'node:assert/strict';
import { detectConcepts } from '../src/concepts.js';
import { extractSymbols } from '../src/symbols.js';
import { Planner } from '../src/plan.js';
import { seeded } from '../src/util.js';

function concept(path, family, text, id) {
  const file = { path, family, text };
  const symbols = new Map([[path, extractSymbols(file)]]);
  return detectConcepts([file], symbols).find(c => c.id === id);
}

// A worked example can be the only place a particular numeric value appears.
const pool = concept('pool.py', 'py', `
DEFAULT_POOLSIZE = 10
CONTENT_CHUNK_SIZE = 10240
class ConnectionPool:
    """
    >>> HTTPAdapter(max_retries=3)
    example_pool_size = 30
    """
    def borrow(self, pool):
        return pool.acquire()
    def release(self, pool):
        pool.release()
`, 'pool');
assert.deepEqual(pool.params, { DEFAULT_POOLSIZE: 10 });

const retry = concept('retry.py', 'py', `
DEFAULT_RETRIES = 0  # max_retries = 42
class Retry:
    '''
    max_retries = 3
    '''
    def retry(self, retries):
        return self.backoff(retries)
    def backoff(self, retries):
        return retries
retry_delay = 100 // 5
retry_attempts = 2 + 2
retry_factor = 2
retry_factor = 3
`, 'retry');
assert.deepEqual(retry.params, { DEFAULT_RETRIES: 0 });

const cache = concept('cache.js', 'js', `
/*
const maxSize = 50
*/
const maxSize = 100; // maxSize = 10
const cacheTTL = 60 * 1_000;
const example = \`
const cacheTTL = 300;
\`;
export class LRUCache {
  cacheLookup(cache, key) {
    return cache.get(key);
  }
  evict(cache, key) {
    cache.delete(key);
  }
}
`, 'cache');
assert.deepEqual(cache.params, { maxSize: 100, cacheTTL: 60000 });

// Session persistence, version tokens and outbound credentials do not prove
// that a project checks someone's identity.
assert.equal(concept('auth.py', 'py', `
class Session:
    """Example:
    authenticate(password)
    verify_password(password)
    """
    def attach_password(self, password):
        self.password = password
    def login(self):
        return self.password
`, 'auth'), undefined);
assert.equal(concept('version.rb', 'rb', `
class Token
  # A session token, a session token, a session token.
  class NullToken
  end
end
`, 'auth'), undefined);
assert.ok(concept('auth.js', 'js', `
export function authenticate(password, passwordHash) {
  return verifyPassword(password, passwordHash);
}
export function verifyPassword(password, passwordHash) {
  return checkPassword(password, passwordHash);
}
`, 'auth'));

// Documentation can exist yet be unusable as an answer.
const symbols = [
  { name: 'Session', doc: '@deprecated' },
  { name: 'read', doc: 'Reads the saved shopping list.', file: 'store.js' },
  { name: 'write', doc: 'Saves the current shopping list.' },
  { name: 'short', doc: 'See above.' },
];
const planner = new Planner({ name: 'Store', manifest: {}, languages: [], files: [{ path: 'store.js', symbols }], modules: [], entries: [], concepts: [] });
const rnd = seeded('accuracy');
assert.equal(planner.quizItem(rnd, 'Question?', '  ', ['A', 'B']), null);
assert.equal(planner.docQuiz(rnd, symbols.slice(0, 1)), null);
const question = planner.docQuiz(rnd, symbols);
assert.equal(question.options[question.answer], symbols[1].doc);
assert.equal(question.options.length, 2);
assert.ok(question.options.every(option => option.trim()));
console.log('Teaching accuracy checks passed');
