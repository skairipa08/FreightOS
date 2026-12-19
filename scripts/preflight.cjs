#!/usr/bin/env node
'use strict';

const { execSync } = require('node:child_process');
const path = require('node:path');

const EXPECTED_REMOTE = 'skairipa08/FreightOS';
const OBSOLETE_MAIN_SHA = '065dfd67712e26fcb4a6407306ac4c1862f4bec3';

function git(cmd) {
  return execSync(`git ${cmd}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

try {
  const root = path.resolve(git('rev-parse --show-toplevel'));
  const remoteUrl = git('remote get-url origin');
  const branch = git('branch --show-current') || '(detached HEAD)';
  const head = git('rev-parse HEAD');
  const shortHead = head.slice(0, 7);
  const status = git('status --short');
  const dirtyCount = status ? status.split(/\r?\n/).length : 0;

  console.log('FreightOS Preflight Check');
  console.log('-------------------------');
  console.log(`Repository : ${remoteUrl}`);
  console.log(`Worktree   : ${root}`);
  console.log(`Branch     : ${branch}`);
  console.log(`HEAD       : ${head} (${shortHead})`);
  console.log(`Dirty files: ${dirtyCount}`);

  if (!remoteUrl.includes(EXPECTED_REMOTE)) {
    console.error(`ERROR: Unexpected origin remote. Expected ${EXPECTED_REMOTE}.`);
    process.exit(1);
  }

  if (head === OBSOLETE_MAIN_SHA || branch === 'main') {
    console.error('ERROR: You are on the obsolete Sprint 03 main baseline (065dfd6).');
    console.error('Switch to an authorized integration/development branch from origin/codex/pilot-release-baseline.');
    process.exit(1);
  }

  console.log('OK: Authorized repository and non-obsolete baseline confirmed.');
} catch (error) {
  console.error('Preflight check failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
}
