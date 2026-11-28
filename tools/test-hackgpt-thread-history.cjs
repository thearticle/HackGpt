const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(path.join(__dirname, '../preview/index.html'), 'utf8');
const start = html.indexOf('  function reconcileSend(thread) {');
const end = html.indexOf('  async function send() {', start);
const userTurn = (id, text) => ({id, items: [{type: 'userMessage', content: [{type: 'text', text}]}]});
function reconcile(record, turns, historyCursor = 'older') {
  const cleared = [];
  const state = {
    threadId: 'example', historyCursor,
    sessionKey: kind => kind, stored: () => JSON.stringify(record),
    remember: (key, value) => cleared.push([key, value]),
    clearSentAttachments: key => cleared.push(['attachments', key]),
    readDraft: () => record.text, window: {hackGptCodexMode: null}, sessionDetail: {},
  };
  vm.createContext(state);
  vm.runInContext(html.slice(start, end), state);
  state.reconcileSend({turns});
  return {cleared, state};
}
const duplicate = userTurn('old', 'same text');
const anchor = userTurn('anchor', 'last confirmed prompt');
const pending = {text: 'same text', priorTurnId: 'anchor', count: 1};
assert.equal(reconcile(pending, [duplicate, anchor]).cleared.length, 0,
  'an older identical prompt must not count as delivery');
assert(reconcile(pending, [duplicate, anchor]).state.sessionDetail.textContent.includes('unconfirmed'));
assert(reconcile(pending, [anchor, userTurn('new', 'same text')]).cleared.some(([key]) => key === 'pending'));
assert.equal(reconcile(pending, [userTurn('old-outside-anchor', 'same text')]).cleared.length, 0,
  'if the anchor is outside this page, preserve the uncertain send');
assert.equal(reconcile({text: 'same text', count: 0}, [duplicate], 'older').cleared.length, 0,
  'legacy row counts cannot acknowledge delivery from partial history');
assert(reconcile({text: 'first prompt', priorTurnId: '', count: 0}, [userTurn('first', 'first prompt')], null)
  .cleared.some(([key]) => key === 'pending'));
console.log('PASS: paged-history delivery reconciliation uses turn IDs, rejects old duplicate prompts, and preserves uncertainty when the anchor is missing.');
