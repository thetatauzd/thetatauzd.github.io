#!/usr/bin/env node
/**
 * Prints the whole script for the regent@ Apps Script project in one piece: portal/apps-script/RegentGateway.gs, RegentResumes.gs
 * and the four files they use, so the script sorts slides and writes the email exactly as the portal does.
 * Usage: node scripts/regent-script.js --weekly | pbcopy      then paste over everything in Code.gs, save, and deploy a new version.
 *        node scripts/regent-script.js --manifest --weekly    prints appsscript.json (its permissions)
 * Always with --weekly: the weekly emails run as a test at regent@, and without it nothing of them is printed, so the next
 * daily run fails. See portal/apps-script/README.md, "Weekly emails".
 */
'use strict';
var fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
var FILES = ['portal/js/ops-core.js', 'portal/js/minutes-core.js', 'portal/js/minutes-import.js', 'portal/js/message-core.js', 'portal/apps-script/RegentGateway.gs', 'portal/apps-script/RegentResumes.gs'];
var WEEKLY = ['portal/js/mail-core.js', 'portal/apps-script/RegentWeekly.gs'];
var WEEKLY_SCOPES = ['https://www.googleapis.com/auth/firebase.database', 'https://www.googleapis.com/auth/script.scriptapp'];
var MANIFEST = {
  timeZone: 'America/New_York', exceptionLogging: 'STACKDRIVER', runtimeVersion: 'V8',
  dependencies: { enabledAdvancedServices: [{ userSymbol: 'Slides', version: 'v1', serviceId: 'slides' }, { userSymbol: 'Gmail', version: 'v1', serviceId: 'gmail' }, { userSymbol: 'Drive', version: 'v3', serviceId: 'drive' }] },
  // drive.file: only the files the script made itself. Never the whole Drive.
  oauthScopes: ['https://www.googleapis.com/auth/script.external_request', 'https://www.googleapis.com/auth/presentations.readonly', 'https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/drive.file'],
  webapp: { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' }
};
function script(weekly) {
  return '// Made by scripts/regent-script.js from the files named below. Change them in the repository, never here.\nvar window = globalThis;\n\n' +
    (weekly ? FILES.concat(WEEKLY) : FILES).map(function (f) { return '// ===== ' + f + ' =====\n' + fs.readFileSync(path.join(root, f), 'utf8').trim() + '\n'; }).join('\n');
}
function manifest(weekly) { return weekly ? Object.assign({}, MANIFEST, { oauthScopes: MANIFEST.oauthScopes.concat(WEEKLY_SCOPES) }) : MANIFEST; }
module.exports = { script: script, manifest: manifest, MANIFEST: MANIFEST };
if (require.main === module) {
  var weekly = process.argv.indexOf('--weekly') !== -1;
  process.stdout.write(process.argv.indexOf('--manifest') !== -1 ? JSON.stringify(manifest(weekly), null, 2) + '\n' : script(weekly));
}
