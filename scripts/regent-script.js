#!/usr/bin/env node
/**
 * Prints the whole script for the regent@ Apps Script project in one piece: portal/apps-script/RegentGateway.gs and the
 * four files it uses, so the script sorts slides and writes the email exactly as the portal does.
 * Usage: node scripts/regent-script.js | pbcopy      then paste over everything in Code.gs, save, and deploy a new version.
 *        node scripts/regent-script.js --manifest    prints appsscript.json (its permissions)
 */
'use strict';
var fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
var FILES = ['portal/js/ops-core.js', 'portal/js/minutes-core.js', 'portal/js/minutes-import.js', 'portal/js/message-core.js', 'portal/apps-script/RegentGateway.gs'];
var MANIFEST = {
  timeZone: 'America/New_York', exceptionLogging: 'STACKDRIVER', runtimeVersion: 'V8',
  dependencies: { enabledAdvancedServices: [{ userSymbol: 'Slides', version: 'v1', serviceId: 'slides' }] },
  oauthScopes: ['https://www.googleapis.com/auth/script.external_request', 'https://www.googleapis.com/auth/presentations.readonly', 'https://www.googleapis.com/auth/script.send_mail', 'https://www.googleapis.com/auth/userinfo.email'],
  webapp: { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' }
};
function script() {
  return '// Made by scripts/regent-script.js from the files named below. Change them in the repository, never here.\nvar window = globalThis;\n\n' +
    FILES.map(function (f) { return '// ===== ' + f + ' =====\n' + fs.readFileSync(path.join(root, f), 'utf8').trim() + '\n'; }).join('\n');
}
module.exports = { script: script, MANIFEST: MANIFEST };
if (require.main === module) process.stdout.write(process.argv[2] === '--manifest' ? JSON.stringify(MANIFEST, null, 2) + '\n' : script());
