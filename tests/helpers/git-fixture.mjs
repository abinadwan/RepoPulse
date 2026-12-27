import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { stateStore } from '../../src/automation/state.mjs';

export const options = { repository: 'example/dashboard', repositoryId: '345', token: 'fixture.token' };
const ref = 'refs/heads/repopulse-state';
const digest = (type, bytes) => createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest('hex');

// Model immutable Git objects, independently calculating the SHA of each blob and tree.
export function fixture() {
  const blobs = new Map(), trees = new Map(), commits = new Map(), calls = [];
  const db = {
    blobs, trees, commits, calls, transport, head: null,
    metadata: { id: 345, full_name: options.repository, default_branch: 'main', archived: false },
    store: overrides => stateStore({ ...options, transport, ...overrides }),
    seed(bytes) {
      const blob = digest('blob', bytes);
      blobs.set(blob, bytes);
      const tree = makeTree(blob);
      const sha = digest('commit', Buffer.from(tree.sha));
      commits.set(sha, { sha, parents: [], tree: { sha: tree.sha } });
      db.head = sha;
    },
  };
  function makeTree(blob) {
    const sha = digest('tree', Buffer.concat([Buffer.from('100644 history.json\0'), Buffer.from(blob, 'hex')]));
    const tree = { sha, tree: [{ path: 'history.json', mode: '100644', type: 'blob', sha: blob, size: blobs.get(blob).length }], truncated: false };
    trees.set(sha, tree);
    return tree;
  }
  const reference = () => ({ ref, object: { type: 'commit', sha: db.head } });
  async function transport(url, init) {
    const { method, body, redirect, signal, headers } = init;
    const base = `https://api.github.com/repos/${options.repository}`;
    assert.ok(url.startsWith(base));
    assert.equal(redirect, 'error');
    assert.equal(headers.authorization, 'Bearer fixture.token');
    assert.ok(signal instanceof AbortSignal);
    const route = `${method} ${url.slice(base.length)}`;
    const data = body && JSON.parse(body);
    calls.push({ route, data });
    const response = await db.override?.(route, data);
    if (response) return response;
    const created = value => Response.json(value, { status: 201 });
    if (route === 'GET ') return Response.json(db.metadata);
    if (route === 'GET /git/ref/heads/repopulse-state') return db.head ? Response.json(reference()) : new Response(null, { status: 404 });
    const sha = route.split('/').at(-1);
    if (route.startsWith('GET /git/commits/')) return Response.json(commits.get(sha));
    if (route.startsWith('GET /git/trees/')) return Response.json(trees.get(sha));
    if (route.startsWith('GET /git/blobs/')) {
      assert.equal(headers.accept, 'application/vnd.github.raw+json');
      return new Response(blobs.get(sha));
    }
    if (route === 'POST /git/blobs') {
      assert.equal(data.encoding, 'base64');
      const bytes = Buffer.from(data.content, 'base64'), sha = digest('blob', bytes);
      blobs.set(sha, bytes);
      return created({ sha });
    }
    if (route === 'POST /git/trees') {
      const [entry] = data.tree;
      assert.deepEqual(data, { tree: [{ path: 'history.json', mode: '100644', type: 'blob', sha: entry.sha }] });
      return created(makeTree(entry.sha));
    }
    if (route === 'POST /git/commits') {
      const sha = digest('commit', Buffer.from(body));
      const commit = { sha, parents: data.parents.map(sha => ({ sha })), tree: { sha: data.tree } };
      commits.set(sha, commit);
      return created(commit);
    }
    if (route === 'POST /git/refs') {
      assert.deepEqual(data, { ref, sha: data.sha });
      assert.equal(db.head, null);
      assert.deepEqual(commits.get(data.sha).parents, []);
      db.head = data.sha;
      return created(reference());
    }
    assert.equal(route, 'PATCH /git/refs/heads/repopulse-state');
    assert.deepEqual(data, { sha: data.sha, force: false });
    assert.deepEqual(commits.get(data.sha).parents, [{ sha: db.head }]);
    db.head = data.sha;
    return Response.json(reference());
  }
  return db;
}
