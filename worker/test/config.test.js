import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readConfig, configStatus } from '../src/config.js';

test('readConfig falls back to production defaults', () => {
  const config = readConfig({});
  assert.equal(config.appDomain, 'bansify.com');
  assert.equal(config.authHubUrl, 'https://api.bansify.com');
  assert.equal(config.authSigninUrl, 'https://api.bansify.com');
  assert.equal(config.notesUrl, 'https://notes.bansify.com');
  assert.equal(config.isProduction, true);
  assert.equal(config.devAuthUsername, null);
  assert.ok(config.allowedOrigins.includes('https://notes.bansify.com'));
});

test('readConfig honours env vars and strips trailing slashes', () => {
  const config = readConfig({
    APP_DOMAIN: 'example.com',
    AUTH_HUB_URL: 'https://api.example.com/',
    AUTH_SIGNIN_URL: 'https://accounts.example.com/',
    NOTES_URL: 'https://notes.example.com/',
    ALLOWED_ORIGINS: 'https://preview.example.com, https://x.example.com/',
  });
  assert.equal(config.appDomain, 'example.com');
  assert.equal(config.authHubUrl, 'https://api.example.com');
  assert.equal(config.authSigninUrl, 'https://accounts.example.com');
  assert.equal(config.notesUrl, 'https://notes.example.com');
  assert.ok(config.allowedOrigins.includes('https://preview.example.com'));
});

test('dev bypass is honoured only outside production', () => {
  const dev = readConfig({ ENVIRONMENT: 'development', DEV_AUTH_USERNAME: 'Pawan' });
  assert.equal(dev.isProduction, false);
  assert.equal(dev.devAuthUsername, 'pawan');

  const prod = readConfig({ ENVIRONMENT: 'production', DEV_AUTH_USERNAME: 'pawan' });
  assert.equal(prod.isProduction, true);
  assert.equal(prod.devAuthUsername, null);
});

test('configStatus reports booleans only, never values', () => {
  const status = configStatus({ DB: {}, VAULT: {}, AUTH_HUB_URL: 'https://x', DEV_AUTH_USERNAME: 'pawan' });
  assert.deepEqual(status, { d1Binding: true, kvBinding: true, authHubUrl: true, devAuth: true });
  const empty = configStatus({});
  assert.deepEqual(empty, { d1Binding: false, kvBinding: false, authHubUrl: false, devAuth: false });
});
