import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeMajor, parseClientPage } from './cdn.ts';
import { missingReferences, scanReferences } from './check.ts';
import { formatModule, splitChunk } from './split.ts';
import { moduleFileName } from './store.ts';

const PAGE = `<html><head>
<script src="https://a.slack-edge.com/bv1-13/gantry-v2-vendors.52a151a0d60d0cd0.min.js?cacheKey=gantry-1797241056"></script>
<script src="https://a.slack-edge.com/bv1-13/client-boot.75f0cce8e94b28e2.min.js?cacheKey=gantry-1797241056"></script>
<script>(()=>{var R={};R.p="https://a.slack-edge.com/bv1-13/",R.u=e=>{var __cf={"client-boot-shared":"aaaaaaaaaaaaaaaa","huddle-device-permissions":"bbbbbbbbbbbbbbbb"};if(Object.prototype.hasOwnProperty.call(__cf,e))return "gantry-v2-async-"+e+"."+__cf[e]+".min.js?cacheKey=gantry-1797241056";if("emoji-search.worker"===e)return "gantry-v2-emoji-search.worker.06257d522ae962a7.js";return ""+e+".javascript";}})()</script>
</head></html>`;

test('parseClientPage reads the build, CDN path, entry bundles and async chunks', () => {
  const page = parseClientPage(PAGE);
  assert.equal(page.build, 'gantry-1797241056');
  assert.equal(page.publicPath, 'https://a.slack-edge.com/bv1-13/');
  assert.deepEqual(page.files, [
    'gantry-v2-vendors.52a151a0d60d0cd0.min.js',
    'client-boot.75f0cce8e94b28e2.min.js',
    'gantry-v2-async-client-boot-shared.aaaaaaaaaaaaaaaa.min.js',
    'gantry-v2-async-huddle-device-permissions.bbbbbbbbbbbbbbbb.min.js',
  ]);
});

test('parseClientPage says what is missing when Slack changes its loader', () => {
  assert.throws(() => parseClientPage('<html></html>'), /no cacheKey/);
  assert.throws(() => parseClientPage('cacheKey=gantry-1'), /no public path/);
  assert.throws(
    () => parseClientPage('<div id="deprecate_system" class="card"><h1>Please update your browser</h1></div>'),
    /update your browser/,
  );
});

test('the user agent claims a current Chrome', () => {
  assert.equal(chromeMajor(Date.UTC(2025, 8, 2)), 140);
  assert.equal(chromeMajor(Date.UTC(2025, 11, 2)), 143);
  assert.equal(chromeMajor(Date.UTC(2026, 11, 19)), 156);
});

const CHUNK = `"use strict";(globalThis.rspackChunkGantryV2||=[]).push([["huddle"],{
  "Ab/+":(function(e,t,n){function MessageWrapper(e){return null}MessageWrapper.displayName="MessageWrapper"}),
  aB12:(function(e,t,n){let x=1,Row=({a:e})=>e;const Memo=(0,n.memo)(Row);g.meta={name:"handleDeepLink"};let k=(0,h("4LBW").r)("filesInfoFetcher","files.info");api("conversations.history")})
}]);document.body.appendChild(1);`;

test('splitChunk reads module factories without running them', () => {
  const modules = splitChunk(CHUNK);
  assert.deepEqual(
    modules.map((m) => m.id),
    ['Ab/+', 'aB12'],
  );
  assert.match(modules[0].source, /^function\(e,t,n\)\{function MessageWrapper/);
});

test('formatModule pretty-prints and survives code it cannot parse', async () => {
  assert.equal(await formatModule('function(e){return e+1}'), '(function(e) {\n  return e + 1;\n});\n');
  assert.equal(await formatModule('function( {'), 'function( {');
});

test('referencesIn finds names Slick patches by string', () => {
  const source = [
    "this.api.patchComponent<{ href?: string }>('Favicon', (O) => O);",
    "patchComponent({ displayName: 'Tabs', filter: x }, r);",
    "await waitForComponent('MessageList');",
    "redux.getThunkCreator('blocksFormatFetcher');",
    "dispatchThunk('handleDeepLink', { uri });",
  ].join('\n');
  assert.deepEqual(
    scanReferences(source, 'x.ts').refs.map((r) => `${r.kind}:${r.name}@${r.line}`),
    [
      'component:Favicon@1',
      'component:Tabs@2',
      'component:MessageList@3',
      'thunk:blocksFormatFetcher@4',
      'thunk:handleDeepLink@5',
    ],
  );
});

test('scanReferences follows loops and generics, and reports what it cannot resolve', () => {
  const source = [
    "const ROWS = ['MessageWrapper', 'ThreadReplyGeneric'] as const;",
    'for (const name of ROWS) patchComponent<{ onClick: (e: Event) => void }>(name, (O) => O);',
    "for (const name of ['currentUserStartedTyping']) patchThunk(name, (o) => o);",
    "patchComponent<{ getTemplate?: () => Item[] }>('ChannelRowMenu', (O) => O);",
    "lazyComponent<P>(['NewRow', 'OldRow'], undefined, { eager: true });",
    'patchComponent(computed(), (O) => O);',
  ].join('\n');
  const { refs, unresolved } = scanReferences(source, 'x.ts');
  assert.deepEqual(
    refs.map((r) => r.name),
    ['MessageWrapper', 'ThreadReplyGeneric', 'currentUserStartedTyping', 'ChannelRowMenu', 'NewRow', 'OldRow'],
  );
  assert.deepEqual(unresolved, [{ kind: 'component', file: 'x.ts', line: 6 }]);
});

test('a name counts as present only where it reads as code', () => {
  const { refs } = scanReferences(
    "patchComponent('Tabs', r); patchComponent('Icon', r); patchComponent('Presence', r); getThunkCreator('a$b');",
    'x.ts',
  );
  const sources = ['function Tabs(){}', 'x.displayName="a$b"; t("Changes: Presence"); group("Presence"); BaseIcon()'];
  assert.deepEqual(
    missingReferences(refs, sources).map((r) => r.name),
    ['Icon', 'Presence'],
  );
});

test('a component Slack renamed counts as present under its new name', () => {
  const { refs } = scanReferences("patchComponent('MenuFromTemplate', r);", 'x.ts');
  assert.deepEqual(missingReferences(refs, ['(0, r.memo)(function MenuFromTemplateInner({ template })']), []);
  assert.deepEqual(
    missingReferences(refs, ['function Other(){}']).map((r) => r.name),
    ['MenuFromTemplate'],
  );
});

test('a connected component is checked by the name it wraps', () => {
  const { refs, unresolved } = scanReferences("waitForComponent<any>('Connect(EmojiMenuTrigger)');", 'x.ts');
  assert.deepEqual(unresolved, []);
  assert.deepEqual(missingReferences(refs, ['T.displayName = "BaseEmojiMenuTrigger"']), []);
  assert.deepEqual(
    missingReferences(refs, ['T.displayName = "BaseHuddleEmojiMenuTrigger"']).map((r) => r.name),
    ['EmojiMenuTrigger'],
  );
});

test('module file names never collide by case', () => {
  assert.notEqual(moduleFileName('abC').toLowerCase(), moduleFileName('ABc').toLowerCase());
  assert.equal(moduleFileName('Leo/'), ',leo%2f.js');
});
