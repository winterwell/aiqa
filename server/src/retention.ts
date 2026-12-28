import type OrganisationAccount from './common/types/OrganisationAccount.js';
import { getSubscriptionDefaults } from './common/subscription_defaults.js';

type AccountRetentionInfo = Pick<OrganisationAccount, 'retentionPeriodDays'> & { subscription?: { type?: string } };

/**
 * Read the RETENTION_DAYS_DEFAULT env var.
 * Throws on a bad value, rather than guessing, because retention deletes data.
 *
 * @returns undefined if not set, or 0 for "no default clean-up"
 */
export function getRetentionDaysEnv(): number | undefined {
  const value = process.env.RETENTION_DAYS_DEFAULT?.trim();
  if (!value) return undefined;
  if (!/^\d{1,5}$/.test(value)) {
    throw new Error(`Invalid RETENTION_DAYS_DEFAULT "${value}". Use a whole number of days, or 0 for no default clean-up.`);
  }
  return Number(value);
}

/**
 * Retention for organisations without their own setting: RETENTION_DAYS_DEFAULT if set, otherwise the plan default.
 *
 * @param account - can be null, as account records are only created on demand
 * @returns days, or null to keep spans indefinitely
 */
export function getDefaultRetentionDays(account: AccountRetentionInfo | null): number | null {
  const envDays = getRetentionDaysEnv();
  if (envDays !== undefined) return envDays || null;
  return getSubscriptionDefaults(account?.subscription?.type)?.retentionPeriodDays ?? null;
}

/**
 * Retention for an organisation: its own setting, falling back to getDefaultRetentionDays().
 *
 * @returns days, or null to keep spans indefinitely
 */
export function getRetentionDays(account: AccountRetentionInfo | null): number | null {
  return account?.retentionPeriodDays ?? getDefaultRetentionDays(account);
}
