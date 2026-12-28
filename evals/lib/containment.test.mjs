// Free: no model. node --test lib/containment.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { containment } from './adapters/claude-session.mjs';

test('file tools can write inside the workspace only, also through a link', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'contained-'));
  try {
    fs.symlinkSync(os.homedir(), path.join(ws, 'home'));
    const guard = containment(ws).hooks.PreToolUse[0].hooks[0];
    const denied = async (file_path) => !!(await guard({ tool_input: { file_path } })).hookSpecificOutput;
    assert.equal(await denied(path.join(ws, 'a/b/new.md')), false);
    assert.equal(await denied('relative.md'), false);
    for (const p of [path.join(os.homedir(), 'x.md'), path.join(ws, '../x.md'), path.join(ws, 'home/x.md'), ws + '-other/x.md']) assert.equal(await denied(p), true, p);
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});
