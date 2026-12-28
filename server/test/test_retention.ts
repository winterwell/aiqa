import tap from 'tap';
import { getDefaultRetentionDays, getRetentionDays } from '../dist/retention.js';

const free = { subscription: { type: 'free' } };
const freeCustom = { ...free, retentionPeriodDays: 60 };

function setEnv(value?: string) {
  if (value === undefined) delete process.env.RETENTION_DAYS_DEFAULT;
  else process.env.RETENTION_DAYS_DEFAULT = value;
}

const original = process.env.RETENTION_DAYS_DEFAULT;
tap.afterEach(() => setEnv(original));

tap.test('env var not set: own setting, then plan default', async (t) => {
  for (const unset of [undefined, '', ' ']) {
    setEnv(unset);
    t.equal(getRetentionDays(freeCustom), 60);
    t.equal(getRetentionDays(free), 7);
    t.equal(getRetentionDays(null), null, 'no account: keep');
  }
});

tap.test('env var beats plan default, but not own setting', async (t) => {
  setEnv('90');
  t.equal(getRetentionDays(freeCustom), 60);
  t.equal(getRetentionDays(free), 90);
  t.equal(getRetentionDays({ subscription: { type: 'enterprise' } }), 90);
  t.equal(getRetentionDays(null), 90, 'applies without an account');
  t.equal(getDefaultRetentionDays(freeCustom), 90);
});

tap.test('0 means no default clean-up', async (t) => {
  setEnv('0');
  t.equal(getRetentionDays(free), null);
  t.equal(getRetentionDays(null), null);
  t.equal(getRetentionDays(freeCustom), 60);
});

tap.test('bad values throw, so nothing is deleted', async (t) => {
  for (const bad of ['90d', '-1', '1.5', 'abc', '1e3']) {
    setEnv(bad);
    t.throws(() => getRetentionDays(free), /RETENTION_DAYS_DEFAULT/, bad);
  }
});
