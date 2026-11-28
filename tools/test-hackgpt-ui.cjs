const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.HACKGPT_PLAYWRIGHT_MODULE || 'playwright-core');
(async () => {
  const browser = await chromium.launch({executablePath: process.env.HACKGPT_TEST_BROWSER, headless: true});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('android-app'));
      window.testRequests = [];
      window.testAnswered = [];
      window.testConnections = [];
      window.testNotificationPermissions = 0;
      window.testNotifications = [];
      window.HackGptCodex = {
        loadConnectionProfile: mode => JSON.stringify(mode === 'codex' ? {endpoint: 'wss://test.invalid/', project: 'C:\\Project', hasToken: true} : {}),
        connectProfile(...values) { window.testConnections.push(values); setTimeout(() => window.hackGptCodexEvent('open', ''), 0); return null; },
        send(raw) { const request = JSON.parse(raw); if ('id' in request) window.testRequests.push(request); return true; },
        disconnect() {}, loadThreadSnapshot() {}, saveThreadSnapshot() {},
        requestTaskNotifications() { window.testNotificationPermissions++; },
        showTaskNotification(state) { window.testNotifications.push(state); }
      };
    });
    await page.goto(pathToFileURL(path.resolve('preview/index.html')).href);
    await page.waitForFunction(() => window.hackGptCodexEvent && document.documentElement.classList.contains('android-app'));
    for (const height of [844, 480, 844, 480, 844]) {
      if (height === 480) await page.locator('#prompt').focus();
      else await page.locator('#prompt').blur();
      await page.setViewportSize({width: 390, height});
      const geometry = await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const messages = document.querySelector('#messages');
        const area = messages.getBoundingClientRect();
        const padding = getComputedStyle(messages);
        const logo = document.querySelector('#signal').getBoundingClientRect();
        return {
          deltaY: (logo.top + logo.bottom) / 2 - 422,
          deltaX: (logo.left + logo.right) / 2 - (area.left + area.right) / 2,
          overflow: messages.scrollHeight - messages.clientHeight,
        };
      });
      assert(Math.abs(geometry.deltaY) <= 1, JSON.stringify({height, ...geometry}));
      assert(Math.abs(geometry.deltaX) <= 1);
      assert(geometry.overflow <= 1, 'empty chat should not scroll after keyboard resize');
    }
    for (const tucked of [true, false, true, false]) {
      await page.evaluate(tucked => { immersiveEnabled = true; showImmersiveComposer(tucked); setToolbarTucked(false); }, tucked);
      const y = await page.locator('#signal').evaluate(element => { const r = element.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
      assert(Math.abs(y - 422) <= 1, 'composer show/hide must not move the logo');
    }
    await page.locator('#prompt').fill(Array(40).fill('Long draft for textarea scroll testing.').join('\n'));
    for(const height of [844,480,340,844]){
      await page.setViewportSize({width:390,height});
      await page.locator('#prompt').focus();
      const baseline=await page.evaluate(()=>({toolbar:document.querySelector('#chat-toolbar').getBoundingClientRect().top,composer:document.querySelector('#composer').getBoundingClientRect().bottom}));
      await page.locator('#prompt').hover();
      await page.mouse.wheel(0,-600);
      await page.mouse.wheel(0,600);
      const grip=await page.locator('.resize-grip.left').boundingBox();
      await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);
      await page.mouse.down();
      await page.mouse.move(grip.x+grip.width/2,Math.max(4,grip.y-200),{steps:8});
      await page.mouse.up();
      const layout=await page.evaluate(async()=>{
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const app=document.querySelector('main').getBoundingClientRect();
        const toolbar=document.querySelector('#chat-toolbar').getBoundingClientRect();
        const composer=document.querySelector('#composer').getBoundingClientRect();
        return{appTop:app.top,appBottom:app.bottom,toolbar:toolbar.top,composer:composer.bottom,windowY:scrollY,overflow:document.scrollingElement.scrollHeight-document.scrollingElement.clientHeight};
      });
      assert.equal(layout.windowY,0,'textarea swipes must not pan the outer page');
      assert(Math.abs(layout.appTop)<1&&Math.abs(layout.appBottom-height)<1,JSON.stringify({height,layout}));
      assert(Math.abs(layout.toolbar-baseline.toolbar)<1,'composer resize must not move the toolbar');
      assert(Math.abs(layout.composer-baseline.composer)<1,'composer bottom remains anchored');
      assert(layout.overflow<=1,'no blank outer-page scroll space');
    }
    await page.locator('#prompt').fill('');
    await page.locator('#prompt').evaluate(element=>element.style.removeProperty('height'));
    await page.locator('#prompt').blur();
    await page.screenshot({path: 'output/hackgpt-v1.0.40-regular-chat.png'});
    const hidden = id => page.locator('#' + id).evaluate(element => element.hidden && getComputedStyle(element).display === 'none');
    const assertSyncRow = async () => {
      await page.waitForFunction(() => {
        const row = document.querySelector('#chat-status');
        const button = document.querySelector('#codex-session-status');
        const text = document.querySelector('#codex-sync-label');
        const r = row.getBoundingClientRect(), b = button.getBoundingClientRect(), t = text.getBoundingClientRect();
        return row.getAttribute('aria-busy') === 'true'
          && getComputedStyle(document.querySelector('#codex-model-status')).opacity === '0'
          && getComputedStyle(document.querySelector('#codex-quick-controls')).opacity === '0'
          && getComputedStyle(document.querySelector('#codex-attach')).opacity === '0'
          && getComputedStyle(text).opacity === '1'
          && Math.abs((b.left + 10 + t.right) / 2 - (r.left + r.right) / 2) < 2;
      });
      assert.equal(await page.locator('#codex-session-status').getAttribute('aria-label'), 'Syncing');
      assert.equal(await page.locator('#codex-session-status').evaluate(element => getComputedStyle(element, '::before').animationName), 'codex-spin');
    };
    const assertSettledRow = async () => {
      await page.waitForFunction(() => {
        const row = document.querySelector('#chat-status'), button = document.querySelector('#codex-session-status');
        const r = row.getBoundingClientRect(), b = button.getBoundingClientRect();
        return row.getAttribute('aria-busy') === 'false'
          && Math.abs((b.left + b.right) / 2 - (r.right - 16)) < 1
          && getComputedStyle(document.querySelector('#codex-model-status')).opacity === '1'
          && getComputedStyle(document.querySelector('#codex-sync-label')).opacity === '0';
      });
    };
    for (const id of ['codex-approval-shortcut', 'codex-quota-shortcut', 'codex-refresh']) assert(await hidden(id));
    await page.locator('#codex-settings').click();
    assert.equal(await page.locator('#codex-connection-details').isVisible(), false);
    await page.screenshot({path: 'output/hackgpt-v1.0.40-connection-picker.png'});
    // An unconfigured provider opens setup instead of attempting a connection.
    await page.locator('[data-mode="antigravity"]').click();
    assert(await page.locator('#codex-connection-details').isVisible());
    assert.equal(await page.evaluate(() => window.testConnections.length), 0);
    await page.locator('#codex-dialog').evaluate(dialog => dialog.close());
    await page.locator('#codex-settings').click();
    await page.locator('#codex-new-setting').click();
    assert(await page.locator('#codex-new-mode').isVisible());
    assert(await page.locator('#codex-connection-details').isVisible());
    await page.locator('#codex-dialog').evaluate(dialog => dialog.close());
    await page.locator('#codex-settings').click();
    await page.locator('[data-mode="codex"]').hover();
    await page.mouse.down();
    await page.waitForTimeout(500);
    await page.mouse.up();
    assert(await page.locator('#codex-connection-details').isVisible());
    assert.equal(await page.evaluate(() => window.testConnections.length), 0, 'long press must edit without connecting');
    await page.locator('#codex-dialog').evaluate(dialog => dialog.close());
    await page.locator('#codex-settings').click();
    await page.locator('[data-mode="codex"]').click();
    await page.waitForFunction(() => window.testConnections.length === 1);
    assert.equal(await page.locator('#codex-dialog').isVisible(), false);
    await assertSyncRow();
    await page.screenshot({path: 'output/hackgpt-v1.0.43-syncing.png'});
    const reply = async (method, result) => {
      await page.waitForFunction(method => window.testRequests.some(request => request.method === method && !window.testAnswered.includes(request.id)), method);
      await page.evaluate(({method, result}) => {
        const request = window.testRequests.find(request => request.method === method && !window.testAnswered.includes(request.id));
        window.testAnswered.push(request.id);
        return window.hackGptCodexEvent('message', JSON.stringify({id: request.id, result}));
      }, {method, result});
    };
    for (const id of ['codex-approval-shortcut', 'codex-quota-shortcut', 'codex-refresh']) assert(await hidden(id));
    await reply('initialize', {});
    await reply('thread/list', {data: [{id: 'desktop-thread', name: 'Desktop session'}], nextCursor: null});
    await reply('model/list', {data:[
      {model:'gpt-6.2-pro',displayName:'GPT 6.2 Pro',supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}],defaultReasoningEffort:'high'},
      {model:'gpt-5.1-mini',displayName:'GPT 5.1 Mini',supportedReasoningEfforts:[{reasoningEffort:'low'}]},
      {model:'gpt-6.1-sol',displayName:'GPT 6.1 Sol',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]},
      {model:'gpt-5.3',displayName:'GPT 5.3',supportedReasoningEfforts:[{reasoningEffort:'low'}]}
    ],nextCursor:null});
    await page.waitForFunction(() => !document.querySelector('#codex-refresh').hidden);
    assert.equal(await hidden('codex-approval-shortcut'), false);
    assert(await hidden('codex-quota-shortcut'), 'quota remains hidden while loading');
    await reply('account/rateLimits/read', {rateLimits: {primary: {windowDurationMins: 300, usedPercent: 20}}});
    assert.equal(await hidden('codex-quota-shortcut'), false);
    assert.equal(await page.locator('#codex-quota-five-badge').evaluate(e => e.hidden), false);
    assert.equal(await page.locator('#codex-quota-week-badge').evaluate(e => e.hidden), true);
    await page.evaluate(() => window.hackGptCodexEvent('message', JSON.stringify({method: 'account/rateLimits/updated', params: {rateLimits: {primary: {windowDurationMins: 300, usedPercent: 20, resetsAt:Date.now()/1000+7200}, secondary: {windowDurationMins: 10080, usedPercent: 45, resetsAt:Date.now()/1000+259200}}}})));
    assert.equal(await page.locator('#codex-quota-week-badge').evaluate(e => e.hidden), false);
    assert.equal(await page.locator('#codex-quota-five').textContent(), '80%');
    assert.equal(await page.locator('#codex-quota-week').textContent(), '55%');
    await page.locator('#codex-thread-dialog').evaluate(dialog=>dialog.close());
    await page.locator('#codex-quota-shortcut').click();
    assert.equal(await page.locator('#codex-status').textContent(),'');
    assert.equal(await page.locator('#codex-status').getAttribute('aria-label'),'Connected');
    assert.equal(await page.locator('#codex-connect-button').textContent(),'');
    assert.equal(await page.locator('#codex-connect-button').getAttribute('aria-label'),'Reconnect');
    assert.equal(await page.locator('#codex-approval-toggle').getAttribute('aria-pressed'),'false');
    await page.locator('#codex-approval-toggle').click();
    assert.equal(await page.locator('#codex-approval-toggle').getAttribute('aria-pressed'),'true');
    assert((await page.locator('#codex-approval-toggle').getAttribute('aria-label')).includes('Always approve'));
    assert.notEqual(await page.locator('#codex-approval-toggle .icon-body').evaluate(element=>getComputedStyle(element).fill),'none');
    await page.locator('#codex-approval-toggle').click();
    assert.equal(await page.locator('#codex-approval-toggle').getAttribute('aria-pressed'),'false');
    assert.equal(await page.locator('#codex-approval-toggle .icon-body').evaluate(element=>getComputedStyle(element).fill),'none');
    await page.locator('#codex-notifications').click();
    assert.equal(await page.locator('#codex-notifications').getAttribute('aria-pressed'),'true');
    assert.equal(await page.evaluate(()=>window.testNotificationPermissions),1);
    await page.locator('#codex-notifications').click();
    assert.equal(await page.locator('#codex-notifications').getAttribute('aria-pressed'),'false');
    assert.equal(await page.locator('#codex-model-label').textContent(),'GPT 6.1 Sol');
    assert(await page.locator('#codex-effort').isVisible());
    await page.locator('#codex-model-slider').fill('0');
    await page.locator('#codex-model-slider').dispatchEvent('input');
    assert.equal(await page.locator('#codex-model-label').textContent(),'GPT 5.1 Mini');
    assert.equal(await page.locator('#codex-model').inputValue(),'gpt-5.1-mini');
    await page.locator('#codex-model-slider').fill('3');
    await page.locator('#codex-model-slider').dispatchEvent('input');
    assert.equal(await page.locator('#codex-model-label').textContent(),'GPT 6.2 Pro');
    assert.equal(await page.locator('#codex-model-slider').getAttribute('aria-valuetext'),'GPT 6.2 Pro');
    assert.equal(await page.locator('#codex-model-dots i').count(),4);
    assert.equal(await page.locator('#codex-model-dots i[data-selected="true"]').count(),1);
    await page.locator('#codex-effort').selectOption('high');
    assert.equal(await page.locator('#codex-effort').inputValue(),'high');
    assert.equal(await page.locator('#codex-quota').isVisible(),false,'new rows replace the old reset-date text');
    assert.equal(await page.locator('#codex-quota-meters .quota-window:not([hidden])').count(),2);
    assert.equal(await page.locator('.quota-window[data-window="300"] [data-kind="quota"] .quota-value').textContent(),'80%');
    assert.equal(await page.locator('.quota-window[data-window="300"] [data-kind="reset"] .quota-value').textContent(),'60%');
    assert.equal(await page.locator('.quota-window[data-window="10080"] [data-kind="quota"] .quota-value').textContent(),'55%');
    assert.equal(await page.locator('.quota-window[data-window="300"] [data-kind="quota"] .quota-detail').textContent(),'— tok');
    for(const width of [390,320]){
      await page.setViewportSize({width,height:844});
      const metrics=await page.locator('#codex-quota-meters .quota-window').evaluateAll(rows=>rows.map(row=>{
        const bars=[...row.querySelectorAll('.quota-meter')].map(element=>element.getBoundingClientRect());
        const symbol=row.querySelector('.quota-symbol').getBoundingClientRect(),area=row.getBoundingClientRect();
        const fonts=[...row.querySelectorAll('.quota-detail,.quota-value')].map(element=>getComputedStyle(element).fontSize);
        const values=[...row.querySelectorAll('.quota-value')].map(element=>element.getBoundingClientRect());
        return{barDifference:Math.abs(bars[0].width-bars[1].width),centerDifference:Math.abs((symbol.left+symbol.right)/2-(area.left+area.right)/2),textSizes:new Set(fonts).size,overflow:row.scrollWidth-row.clientWidth,nearCenter:values[0].left>bars[0].right&&values[1].right<bars[1].left};
      }));
      assert(metrics.every(row=>row.barDifference<1&&row.centerDifference<1&&row.textSizes===1&&row.overflow<=1&&row.nearCenter),JSON.stringify({width,metrics}));
      const menu=await page.locator('#codex-connect-row').evaluate(row=>{
        const items=[...row.children].filter(element=>getComputedStyle(element).display!=='none');
        const rects=items.map(element=>element.getBoundingClientRect());
        return{count:items.length,oneLine:rects.every(rect=>Math.abs(rect.top-rects[0].top)<1),order:items.map(element=>element.id).join(',')};
      });
      assert.equal(menu.count,4);assert(menu.oneLine);
      const boxes=await page.locator('#codex-model-options label').evaluateAll(labels=>labels.map(label=>{const r=label.getBoundingClientRect();return {width:r.width,height:r.height};}));
      assert(Math.abs(boxes[0].width-boxes[1].width)<1&&Math.abs(boxes[0].height-boxes[1].height)<1,'model and reasoning containers match');
      assert(await page.locator('#codex-connect-row').evaluate(row=>row.scrollWidth<=row.clientWidth),'icon container fits');
      assert.equal(menu.order,'codex-status,codex-connect-button,codex-notifications,codex-approval-toggle');
    }
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:'output/hackgpt-v1.0.46-icon-menu.png'});
    await page.locator('#codex-dialog').evaluate(dialog=>dialog.close());
    await page.locator('#codex-pick').click();
    await page.locator('.codex-thread-open').click();
    await assertSyncRow();
    await reply('thread/read', {thread: {id: 'desktop-thread', model: 'test-model', status: {type: 'idle'}}});
    const recent = {id: 'turn-recent', status: 'completed', items: [{type: 'userMessage', content: [{type: 'text', text: 'Recent question'}]}, {type: 'agentMessage', id: 'reply-recent', text: 'Recent answer'}]};
    const imageData = fs.readFileSync(path.resolve('output/hackgpt-reset-bars-prototype.png')).toString('base64');
    const generated = {type: 'imageGeneration', id: 'generated-image', status: 'completed', savedPath: 'C:\\Project\\generated.png'};
    recent.items.push(generated, {type: 'mcpToolCall', id: 'inline-image', status: 'completed', result: {content: [{type: 'image', mimeType: 'image/png', data: imageData}]}});
    await reply('thread/turns/list', {data: [recent], nextCursor: 'older-page'});
    await page.waitForFunction(() => window.testRequests.some(request => request.method === 'fs/readFile'));
    assert.equal(await page.evaluate(() => window.testRequests.findLast(request => request.method === 'fs/readFile').params.path), 'C:\\Project\\generated.png');
    await reply('fs/readFile', {dataBase64: imageData});
    await page.waitForFunction(() => document.querySelectorAll('#codex-log .reply-image').length === 2
      && [...document.querySelectorAll('#codex-log .reply-image')].every(image => image.complete && image.naturalWidth > 0));
    await page.locator('#codex-log .reply-image').first().click();
    await page.waitForFunction(() => document.querySelector('#image-viewer').open && document.querySelector('#image-viewer img').naturalWidth > 0);
    await page.locator('#image-viewer').evaluate(dialog => dialog.close());
    await page.evaluate(generated => window.hackGptCodexEvent('message', JSON.stringify({method:'item/completed',params:{threadId:'desktop-thread',item:generated}})), generated);
    assert.equal(await page.locator('#codex-log .codex-image-card').count(), 2, 'live completion must not duplicate restored image cards');
    await page.screenshot({path: 'output/hackgpt-v1.0.44-image-preview.png'});
    await assertSettledRow();
    await page.screenshot({path: 'output/hackgpt-v1.0.43-synced.png'});
    await page.waitForFunction(() => document.querySelector('#codex-log').textContent.includes('Recent answer'));
    assert.equal(await page.evaluate(() => window.testRequests.some(request => request.method === 'thread/resume')), false,
      'reading desktop history must not acquire its active writer');
    assert(await page.locator('#codex-older-history').isVisible());
    await page.locator('#codex-older-history').click();
    const older = {id: 'turn-older', status: 'completed', items: [{type: 'agentMessage', id: 'reply-older', text: 'Older answer'}]};
    await reply('thread/turns/list', {data: [older], nextCursor: null});
    await page.waitForFunction(() => document.querySelector('#codex-older-history').hidden);
    assert((await page.locator('#codex-log').textContent()).indexOf('Older answer') < (await page.locator('#codex-log').textContent()).indexOf('Recent answer'));
    await assertSettledRow();
    await page.locator('#codex-refresh').click();
    await assertSyncRow();
    await reply('thread/list', {data: [{id: 'desktop-thread', name: 'Desktop session'}], nextCursor: null});
    await reply('thread/read', {thread: {id: 'desktop-thread', model: 'test-model', status: {type: 'idle'}}});
    assert.equal(await page.locator('#chat-status').getAttribute('aria-busy'), 'true', 'nested thread loading stays centered until the history page arrives');
    await reply('thread/turns/list', {data: [recent], nextCursor: null});
    await assertSettledRow();
    assert.equal(await page.evaluate(() => window.testRequests.filter(request => request.method === 'fs/readFile').length), 1, 'refresh reuses the bounded image cache');
    await page.locator('#prompt').fill('Keep this draft if desktop owns the writer');
    await page.evaluate(() => { window.testSending = window.hackGptCodexMode.send(); });
    await page.waitForFunction(() => window.testRequests.some(request => request.method === 'thread/resume'));
    assert.equal(await page.evaluate(() => window.testRequests.findLast(request => request.method === 'thread/resume').params.excludeTurns), true);
    assert.equal(await page.evaluate(() => window.testRequests.some(request => request.method === 'turn/start')), false);
    await page.evaluate(() => {
      const request = window.testRequests.findLast(request => request.method === 'thread/resume');
      window.testAnswered.push(request.id);
      return window.hackGptCodexEvent('message', JSON.stringify({id: request.id, error: {code: -32600, message: 'thread already has an active writer'}}));
    });
    await page.evaluate(() => window.testSending);
    assert.equal(await page.locator('#prompt').inputValue(), 'Keep this draft if desktop owns the writer');
    assert((await page.locator('#codex-session-detail').textContent()).includes('Your message was not sent'));
    assert(await page.locator('#codex-handoff-notice').isVisible());
    assert((await page.locator('#codex-handoff-message').textContent()).includes('Close the chat'));
    assert.equal(await page.evaluate(() => window.testRequests.some(request => request.method === 'turn/start')), false);
    await page.evaluate(() => { window.testSending = window.hackGptCodexMode.send(); });
    await page.waitForFunction(() => window.testRequests.filter(request => request.method === 'thread/resume').length === 2);
    await reply('thread/resume', {thread: {id: 'desktop-thread', status: {type: 'idle'}, turns: []}});
    await reply('thread/read', {thread: {id: 'desktop-thread', status: {type: 'idle'}}});
    await reply('thread/turns/list', {data: [recent], nextCursor: null});
    await reply('turn/start', {turn: {id: 'mobile-turn', status: 'inProgress'}});
    await page.evaluate(() => window.testSending);
    assert.equal(await page.locator('#prompt').inputValue(), '');
    assert.equal(await page.evaluate(() => window.testRequests.filter(request => request.method === 'turn/start').length), 1);
    assert.equal(await page.locator('#chat-status').getAttribute('aria-busy'), 'false', 'normal reply generation keeps the indicator on the right');
    await page.evaluate(() => window.hackGptCodexEvent('message', JSON.stringify({method:'turn/completed',params:{threadId:'desktop-thread',turn:{id:'mobile-turn',status:'completed',items:[]}}})));
    await reply('thread/unsubscribe', {status:'unsubscribed'});
    await page.waitForFunction(()=>document.querySelector('#codex-handoff-button').getAttribute('aria-pressed')==='false');
    assert.equal(await page.locator('#prompt').inputValue(),'');
    await page.locator('#codex-quota-shortcut').click();
    await page.locator('#codex-handoff-button').click();
    await reply('thread/resume', {thread:{id:'desktop-thread',status:{type:'idle'}}});
    await reply('thread/read', {thread:{id:'desktop-thread',status:{type:'idle'}}});
    await reply('thread/turns/list', {data:[recent],nextCursor:null});
    await page.waitForFunction(()=>document.querySelector('#codex-handoff-button').getAttribute('aria-pressed')==='true');
    assert.equal(await page.evaluate(()=>window.testRequests.filter(r=>r.method==='turn/start').length),1,'claiming a chat never sends a prompt');
    await page.locator('#codex-handoff-button').click();
    await page.waitForFunction(()=>window.testRequests.some(r=>r.method==='thread/unsubscribe'&&!window.testAnswered.includes(r.id)));
    await page.evaluate(()=>{
      const request=window.testRequests.find(r=>r.method==='thread/unsubscribe'&&!window.testAnswered.includes(r.id));
      window.testAnswered.push(request.id);
      return window.hackGptCodexEvent('message',JSON.stringify({id:request.id,error:{message:'Release connection failed'}}));
    });
    await page.waitForFunction(()=>!document.querySelector('#codex-handoff-button').disabled);
    assert.equal(await page.locator('#codex-handoff-button').getAttribute('aria-pressed'),'true','failed release must not falsely claim ownership was released');
    await page.locator('#codex-dialog').evaluate(dialog=>dialog.close());
    await page.locator('#prompt').fill('Draft kept while switching to PC');
    await page.evaluate(()=>window.hackGptCodexPause());
    await reply('thread/unsubscribe', {status:'unsubscribed'});
    await page.waitForFunction(()=>document.querySelector('#codex-handoff-button').getAttribute('aria-pressed')==='false');
    assert.equal(await page.locator('#prompt').inputValue(),'Draft kept while switching to PC');
    await page.locator('#codex-refresh').click();
    await reply('thread/list',{data:[{id:'desktop-thread',name:'Desktop session'}],nextCursor:null});
    await reply('thread/read',{thread:{id:'desktop-thread',status:{type:'active'}}});
    const running={id:'old-phone-task',status:'inProgress',items:[]};
    await reply('thread/turns/list',{data:[running],nextCursor:null});
    await page.waitForFunction(()=>!document.querySelector('#codex-handoff-notice').hidden);
    assert.equal(await page.locator('#codex-handoff-retry').textContent(),'Follow task');
    await page.locator('#codex-handoff-retry').click();
    await reply('thread/resume',{thread:{id:'desktop-thread',status:{type:'active'}}});
    await reply('thread/read',{thread:{id:'desktop-thread',status:{type:'active'}}});
    await reply('thread/turns/list',{data:[running],nextCursor:null});
    await page.waitForFunction(()=>document.querySelector('#codex-session-status').dataset.working==='true');
    const releasesBeforePause=await page.evaluate(()=>window.testRequests.filter(r=>r.method==='thread/unsubscribe').length);
    await page.evaluate(()=>window.hackGptCodexPause());
    assert.equal(await page.evaluate(()=>window.testRequests.filter(r=>r.method==='thread/unsubscribe').length),releasesBeforePause,'backgrounding must not detach a running task');
    await page.evaluate(()=>{window.testStopping=window.hackGptCodexMode.stop();});
    await reply('turn/interrupt',{});
    await page.evaluate(()=>window.testStopping);
    await page.evaluate(()=>window.hackGptCodexEvent('message',JSON.stringify({method:'turn/completed',params:{threadId:'desktop-thread',turn:{id:'old-phone-task',status:'interrupted',items:[]}}})));
    await reply('thread/unsubscribe',{status:'unsubscribed'});
    await page.waitForFunction(()=>document.querySelector('#codex-handoff-button').getAttribute('aria-pressed')==='false');
    assert.equal(await page.locator('#prompt').inputValue(),'Draft kept while switching to PC');
    await page.evaluate(() => window.hackGptCodexEvent('closed', 'Test disconnect'));
    for (const id of ['codex-approval-shortcut', 'codex-quota-shortcut', 'codex-refresh']) assert(await hidden(id));
    assert.deepEqual(errors, []);
    console.log('PASS: layout, menu, quota/image/sync, exclusive ownership, preserved drafts, failed-release retry, background release, running-task rejoin/stop, and automatic release; no browser errors.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
