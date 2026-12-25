import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('screenshot validation is skipped on a baseline-update dispatch', () => {
  const yml = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const screenshots = yml.split('screenshots:')[1].split('update-baselines:')[0];
  assert.match(screenshots, /if:\s*github\.event_name != 'workflow_dispatch' \|\| inputs\.update_baselines != true/);
  assert.match(yml, /update-baselines:[\s\S]*node tools\/screenshots\.mjs --update/);
});
