'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('generated Xcode project matches project.yml version, signing style, and Xcode 26 check', () => {
  const yml = fs.readFileSync(path.join(ROOT, 'ios/project.yml'), 'utf8');
  const pbx = fs.readFileSync(path.join(ROOT, 'ios/XTJ.xcodeproj/project.pbxproj'), 'utf8');
  assert.match(yml, /xcodeVersion: "26\.0"/);
  assert.match(yml, /MARKETING_VERSION: 1\.1\.0/);
  assert.match(yml, /CURRENT_PROJECT_VERSION: 2/);
  assert.match(yml, /CODE_SIGN_STYLE: Automatic/);
  assert.match(pbx, /MARKETING_VERSION = 1\.1\.0/);
  assert.match(pbx, /CURRENT_PROJECT_VERSION = 2/);
  assert.match(pbx, /CODE_SIGN_STYLE = Automatic/);
  assert.match(pbx, /LastUpgradeCheck = 2600/);
  assert.equal(yml.includes('DEVELOPMENT_TEAM'), pbx.includes('DEVELOPMENT_TEAM'));
});
