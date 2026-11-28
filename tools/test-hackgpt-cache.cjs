const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(require('node:path').join(__dirname, '../preview/index.html'), 'utf8');
const factoryStart = html.indexOf('  function createThreadSnapshotCache(');
const factoryEnd = html.indexOf('  const threadSnapshots', factoryStart);
const context = vm.createContext({});
vm.runInContext(html.slice(factoryStart, factoryEnd), context);
let now = 100;
const cache = context.createThreadSnapshotCache(() => now);
const snapshot = () => ({savedAt: now, label: 'Example', rows: [{label: 'You', value: 'hello'}]});
for (let i = 0; i < 4; i++) assert(cache.put('thread-' + i, snapshot()));
assert(cache.get('thread-0'));
cache.put('thread-4', snapshot());
assert.equal(cache.get('thread-1'), null, 'evict least recently used thread');
assert(cache.get('thread-0'));
assert.equal(cache.get('other-project/thread-0'), null, 'cache keys isolate workspaces');
assert.equal(cache.put('large', {...snapshot(), rows: [{label: 'You', value: 'x'.repeat(100001)}]}), false);
assert.equal(cache.put('bad', {...snapshot(), rows: [{label: 'approval', value: 'allow'}]}), false);
assert.equal(cache.put('bad', {...snapshot(), rows: Array(61).fill({label: 'You', value: 'x'})}), false);
assert.equal(cache.put('bad', {...snapshot(), savedAt: now + 1}), false);
now += 86400000;
assert.equal(cache.get('thread-0'), null, 'expire previews after 24 hours');
cache.put('delete-me', snapshot()); cache.remove('delete-me');
assert.equal(cache.get('delete-me'), null);

const previewStart = html.indexOf('  function showThreadSnapshot(');
const previewEnd = html.indexOf('  function previewThreadSnapshot(', previewStart);
const previewCalls = [];
const preview = {
  snapshotRequest: null, connectionAttempt: 2, queued: {id: 'recent'}, connecting: false,
  threadId: 'recent', cachedView: false, threadSnapshots: {put() { previewCalls.push('cache'); return true; }},
  threadLabels: new Map(), log: {children: [{}]}, window: {hackGptCodexMode: null},
  sessionDetail: {}, sync() { previewCalls.push('sync'); }
};
vm.createContext(preview);
vm.runInContext(html.slice(previewStart, previewEnd), preview);
const previewRequest = preview.snapshotRequest = {id: 'recent', attempt: 2, revision: 5, key: 'scope'};
preview.window.hackGptCodexSnapshot(4, JSON.stringify(snapshot()));
assert.equal(previewCalls.length, 0, 'old callback revisions are ignored');
preview.window.hackGptCodexSnapshot(5, '{broken');
assert.equal(previewCalls.length, 0, 'corrupt disk cache does not affect the connection');
preview.window.hackGptCodexSnapshot(5, JSON.stringify(snapshot()));
assert.equal(preview.cachedView, true);
assert.equal(preview.sessionDetail.textContent, '', 'loading spinner replaces redundant cache status text');
preview.snapshotRequest = null;
previewCalls.length = 0;
preview.showThreadSnapshot(snapshot(), previewRequest);
assert.equal(previewCalls.length, 0, 'late cache data cannot replace confirmed server history');
preview.snapshotRequest = previewRequest;
preview.connectionAttempt++;
preview.showThreadSnapshot(snapshot(), previewRequest);
assert.equal(previewCalls.length, 0, 'cache responses from a previous connection are ignored');

// Run the real openThread function against a delayed server and minimal UI.
const openStart = html.indexOf('  async function openThread(id)');
const renderStart = html.indexOf('  function renderHistoryTurn(');
const renderEnd = html.indexOf('  olderHistory.onclick', renderStart);
const openEnd = html.indexOf('  const approvePending', openStart);
const calls = [];
let resolveResume;
const turns = [{id: 'last-turn', status: 'completed', items: [{type: 'userMessage', content: [{type: 'text', text: 'hello'}]}, {type: 'agentMessage', id: 'answer', text: 'world'}]}];
let serverTurns = turns;
const ui = {
  busy: false, cachedView: false, connectionAttempt: 1, threadId: 'same', project: 'project', settings: {},
  syncOperations: new Set(),
  olderHistory: {}, threadWritable: false, writableThreads: new Set(), observingActive: false, historyCursor: null, historyTurns: [],
  queued: null, snapshotRequest: null, renderedHistoryKey: '', renderedHistoryData: '',
  threadModel: '', threadEffort: '', antigravityTokens: null, turnId: '', outcome: '', connectionMode: 'codex',
  saveDraft() {}, sync() {},
  previewThreadSnapshot() { calls.push('preview'); ui.cachedView = true; ui.snapshotRequest = {}; },
  rpc(method) {
    calls.push(method);
    if (method === 'thread/turns/list') return Promise.resolve({data: serverTurns.slice().reverse(), nextCursor: 'older'});
    assert.equal(method, 'thread/read', 'opening existing history must not acquire a writer');
    return new Promise(resolve => { resolveResume = resolve; });
  },
  loadModelPreferences() {}, remember() {}, sessionKey: (kind, id) => kind + '/' + id,
  window: {hackGptCodexMode: null}, document: {createDocumentFragment: () => ({children: []})},
  replies: new Map(), fileChanges: new Map(), approvals: {replaceChildren() {}}, approvalCards: new Map(),
  append(label, value, target) { calls.push('render'); const row = {label, value}; target.children.push(row); return row; },
  showCodexActivity() {}, log: {children: [], isConnected: true, replaceChildren(fragment) { this.children = fragment.children; }},
  messages: {scrollTop: 0, scrollHeight: 500}, sessionDetail: {}, threadLabels: new Map(),
  threadOrder: () => new Map(), rememberThreadOrder() {}, updateThreadName() {}, reconcileSend() {}, saveThreadSnapshot() { calls.push('save-cache'); },
};
vm.createContext(ui);
vm.runInContext(html.slice(renderStart, renderEnd), ui);
vm.runInContext(html.slice(openStart, openEnd), ui);
(async () => {
  let operation = ui.openThread('same');
  assert.equal(ui.busy, true);
  assert.equal(ui.cachedView, true);
  assert.deepEqual(calls, ['preview', 'thread/read'], 'preview is requested before the server reply');
  resolveResume({thread: {id: 'same', turns}});
  await operation;
  assert.equal(ui.cachedView, false);
  assert.equal(ui.busy, false);
  assert.equal(ui.snapshotRequest, null, 'late disk callbacks cannot overwrite server history');
  assert.equal(ui.log.children.length, 2);
  assert.equal(ui.threadWritable, false);
  assert.equal(ui.olderHistory.hidden, false);
  calls.length = 0;
  ui.messages.scrollTop = 123;
  operation = ui.openThread('same');
  resolveResume({thread: {id: 'same', turns}});
  await operation;
  assert(!calls.includes('render'), 'unchanged live history must reuse existing rendered rows');
  assert.equal(ui.messages.scrollTop, 123, 'unchanged refresh preserves reading position');
  calls.length = 0;
  serverTurns = [{status: 'inProgress', id: 'running', items: turns[0].items}];
  operation = ui.openThread('same');
  resolveResume({thread: {id: 'same', status: {type: 'active'}}});
  await operation;
  assert.equal(ui.busy, false, 'observing a desktop turn must not block refresh forever');
  assert.equal(ui.observingActive, true);
  ui.writableThreads.add('writer/same');
  operation = ui.openThread('same');
  resolveResume({thread: {id: 'same', status: {type: 'active'}}});
  await operation;
  assert.equal(ui.busy, true, 'locally owned running turns remain busy');
  assert.equal(ui.turnId, 'running');
  ui.busy = false;
  ui.writableThreads.clear();
  operation = ui.openThread('same');
  resolveResume({thread: {id: 'same', status: {type: 'idle'}}});
  await operation;
  assert.equal(ui.observingActive, false, 'persisted in-progress turns must not override authoritative idle state');
  assert.equal(ui.busy, false, 'an interrupted old turn cannot disable input forever');
  const sendStart = html.indexOf('  async function send() {', openEnd);
  const guardEnd = html.indexOf('    if (!threadId)', sendStart);
  const guard = html.slice(sendStart, guardEnd) + '\nreturn true; }';
  const sender = {attachments: [], prompt: {value: 'hello'}, busy: false, handoffBusy: false, syncOperations: new Set(), cachedView: true, observingActive: false, readingFiles: false, connected: true, connecting: false};
  vm.createContext(sender); vm.runInContext(guard, sender);
  assert.equal(await sender.send(), undefined, 'cached-only history must never authorize sending');
  sender.cachedView = false;
  assert.equal(await sender.send(), true);
  sender.observingActive = true;
  assert.equal(await sender.send(), undefined, 'a desktop task in progress must not accept another send');
  console.log('PASS: bounded LRU/TTL cache, scope isolation, malformed/oversize rejection, cache-first loading, authoritative refresh, unchanged DOM reuse, active turns, and cached-send guard.');
})().catch(error => { console.error(error); process.exitCode = 1; });
