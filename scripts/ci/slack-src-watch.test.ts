import assert from 'node:assert/strict';
import test from 'node:test';
import { extractFingerprint, formatIssueBody, formatIssueTitle, ISSUE_MARKER, missingKey } from './slack-src-watch.ts';
import type { Reference } from '../slackSrc/check.ts';

const REFS: Reference[] = [
  { kind: 'component', name: 'MenuFromTemplate', file: 'src/plugins/FocusProfiles/index.tsx', line: 42 },
  { kind: 'component', name: 'MenuFromTemplate', file: 'src/plugins/Nicknames/index.tsx', line: 18 },
  { kind: 'thunk', name: 'handleDeepLink', file: 'src/plugins/InstalledApps/index.tsx', line: 91 },
];

test('missingKey deduplicates and sorts missing symbols', () => {
  assert.equal(missingKey(REFS), 'component:MenuFromTemplate,thunk:handleDeepLink');
});

test('formatIssueTitle counts unique missing symbols', () => {
  assert.equal(formatIssueTitle('gantry-123', REFS), 'Slack update broke 2 patched symbols (gantry-123)');
  assert.equal(formatIssueTitle('gantry-123', [REFS[0]]), 'Slack update broke 1 patched symbol (gantry-123)');
});

test('formatIssueBody embeds marker, fingerprint, grouped locations and repro steps', () => {
  const body = formatIssueBody('gantry-123', REFS, 80);
  assert.ok(body.includes(ISSUE_MARKER));
  assert.equal(extractFingerprint(body), 'component:MenuFromTemplate,thunk:handleDeepLink');
  assert.match(body, /`handleDeepLink` \(thunk\) — `src\/plugins\/InstalledApps\/index\.tsx:91`/);
  assert.match(
    body,
    /`MenuFromTemplate` \(component\) — `src\/plugins\/FocusProfiles\/index\.tsx:42`, `src\/plugins\/Nicknames\/index\.tsx:18`/,
  );
  assert.match(body, /bun run slack-src fetch && bun run slack-src check/);
});

test('extractFingerprint returns null when marker is absent', () => {
  assert.equal(extractFingerprint('plain issue body'), null);
});
