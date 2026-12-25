import { DEVICE_CHECK_RESULTS } from '@ota/types/domain';
import { z } from 'zod';
import { paginationQuerySchema, platformSchema } from './common.ts';
import { sourceRevisionSchema } from './source-metadata.ts';

/**
 * Per-install tracking, read side.
 *
 * `clientIdSource` is part of every install payload on purpose: an `eas` or
 * `extra` row is one install, but a `user` row is one *user* with their devices
 * collapsed together, so a UI that hides the source quietly misreports.
 */
export const deviceClientIdSourceSchema = z.enum(['eas', 'extra', 'user']);

/** Derived from current versus embedded update ids; `unknown` when either is missing. */
const launchKindSchema = z.enum(['embedded', 'downloaded', 'unknown']);

/** App-supplied via `expo-extra-params`; any of them may be absent. */
const deviceFactsSchema = {
  osVersion: z.string().nullable(),
  deviceBrand: z.string().nullable(),
  deviceModel: z.string().nullable(),
};

export const deviceInstallSchema = z.object({
  clientId: z.string(),
  clientIdSource: deviceClientIdSourceSchema,
  userId: z.string().nullable(),
  ...deviceFactsSchema,
  platform: platformSchema,
  channelName: z.string(),
  runtimeVersion: z.string(),
  currentUpdateId: z.string().nullable(),
  sourceRevision: sourceRevisionSchema.nullable(),
  launchKind: launchKindSchema,
  currentUpdateSince: z.string().nullable(),
  /** Release number of `currentUpdateId`, when it is one of ours. */
  currentReleaseNumber: z.number().int().nullable(),
  embeddedUpdateId: z.string().nullable(),
  lastServedUpdateId: z.string().nullable(),
  lastCheckResult: z.enum(DEVICE_CHECK_RESULTS).nullable(),
  lastServedReleaseNumber: z.number().int().nullable(),
  lastServedAt: z.string().nullable(),
  requestCount: z.number().int(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
});

export const deviceListQuerySchema = paginationQuerySchema.extend({
  clientId: z.string().max(160).optional(),
  lastCheckResult: z.enum(DEVICE_CHECK_RESULTS).optional(),
  platform: platformSchema.optional(),
  // Inspect also opens unmatched client reports, which can exceed the limits
  // for creating a channel or publishing a runtime.
  channel: z.string().optional(),
  runtimeVersion: z.string().optional(),
  updateId: z.string().max(64).optional(),
  userId: z.string().max(128).optional(),
  /** Exact matches, like every other filter here. */
  osVersion: z.string().max(64).optional(),
  deviceBrand: z.string().max(64).optional(),
  /** Only installs seen within the last N days. */
  activeWithinDays: z.coerce.number().int().min(1).max(365).optional(),
});

export const deviceListSchema = z.object({
  items: z.array(deviceInstallSchema),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
});

/** The adoption funnel: how many installs are on each update. */
export const deviceAdoptionSchema = z.object({
  /** False when DEVICE_TRACKING_ENABLED is off, so the UI can say so plainly. */
  trackingEnabled: z.boolean(),
  totals: z.object({
    installs: z.number().int(),
    activeLast24h: z.number().int(),
    activeLast7d: z.number().int(),
  }),
  byUpdate: z.array(
    z.object({
      updateId: z.string(),
      releaseNumber: z.number().int().nullable(),
      platform: platformSchema.nullable(),
      runtimeVersion: z.string().nullable(),
      /** Installs whose `currentUpdateId` is this update right now. */
      running: z.number().int(),
      matchedLaunches: z.number().int(),
      served: z.number().int(),
      confirmed: z.number().int(),
    }),
  ),
});

export const deviceRecipientsQuerySchema = paginationQuerySchema.extend({
  // "confirmed" includes all historical reports. "matched" and "unconfirmed"
  // partition retained sends by whether a report followed that send.
  kind: z.enum(['served', 'confirmed', 'matched', 'unconfirmed', 'any']).default('any'),
});

/** "Who received update X." */
export const deviceRecipientsSchema = z.object({
  updateId: z.string(),
  served: z.number().int(),
  confirmed: z.number().int(),
  matchedLaunches: z.number().int(),
  items: z.array(
    z.object({
      clientId: z.string(),
      clientIdSource: deviceClientIdSourceSchema.nullable(),
      userId: z.string().nullable(),
      ...deviceFactsSchema,
      platform: platformSchema,
      servedAt: z.string().nullable(),
      confirmedAt: z.string().nullable(),
      currentUpdateId: z.string().nullable(),
      /** False once the install has moved on or stopped reporting an ID. */
      stillRunning: z.boolean(),
      lastSeenAt: z.string().nullable(),
    }),
  ),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
});

export type DeviceInstall = z.infer<typeof deviceInstallSchema>;
export type DeviceList = z.infer<typeof deviceListSchema>;
export type DeviceAdoption = z.infer<typeof deviceAdoptionSchema>;
export type DeviceRecipients = z.infer<typeof deviceRecipientsSchema>;

export const deviceMetricsQuerySchema = deviceListQuerySchema
  .pick({
    channel: true,
    platform: true,
    runtimeVersion: true,
  })
  .extend({
    activeWithinDays: z.coerce
      .number()
      .refine((n) => [1, 7, 30].includes(n), 'Expected 1, 7, or 30')
      .default(7),
  });

export const deviceMetricsSchema = z.object({
  calculatedAt: z.string(),
  trackingEnabled: z.boolean(),
  retentionDays: z.number().int(),
  activeWithinDays: z.number().int(),
  userFallbackRecords: z.number().int(),
  /** Install identities seen within each fixed window, respecting the cohort filters. */
  activeInstalls: z.object({
    last1d: z.number().int(),
    last7d: z.number().int(),
    last30d: z.number().int(),
  }),
  inactivity: z.object({
    within7d: z.number().int(),
    over7Through30d: z.number().int(),
    over30Through60d: z.number().int(),
    over60d: z.number().int(),
  }),
  groups: z.array(
    z.object({
      channelName: z.string(),
      platform: platformSchema,
      runtimeVersion: z.string(),
      deploymentState: z.enum(['update', 'rollback', 'none']),
      updateId: z.string().nullable(),
      releaseNumber: z.number().int().nullable(),
      matchedLaunches: z.number().int(),
      releaseId: z.string().nullable(),
      /** When the current deployment last changed — "live since". */
      deployedAt: z.string().nullable(),
      activeEligible: z.number().int(),
      activeOnTarget: z.number().int(),
      unknownCurrentUpdate: z.number().int(),
      adoptionPercent: z.number().nullable(),
      /** Retained served / confirmed events for the deployed update, all time. */
      served: z.number().int(),
      confirmed: z.number().int(),
      /** First-time served / confirmed events per UTC day for the deployed update. */
      timeline: z.array(
        z.object({
          day: z.string(),
          served: z.number().int(),
          confirmed: z.number().int(),
        }),
      ),
      /** What the cohort's active installs are running, largest first. */
      running: z.array(
        z.object({
          updateId: z.string().nullable(),
          releaseNumber: z.number().int().nullable(),
          launchKind: launchKindSchema,
          installs: z.number().int(),
        }),
      ),
    }),
  ),
});
export type DeviceMetrics = z.infer<typeof deviceMetricsSchema>;

export const deviceSnapshotSchema = deviceMetricsSchema.extend({
  groups: z.array(
    deviceMetricsSchema.shape.groups.element.omit({
      served: true,
      confirmed: true,
      matchedLaunches: true,
      timeline: true,
    }),
  ),
});
export type DeviceSnapshot = z.infer<typeof deviceSnapshotSchema>;

export const deviceSourceGroupsSchema = z.object({
  groups: z.array(
    z.object({
      channelName: z.string(),
      platform: platformSchema,
      runtimeVersion: z.string(),
      sourceRevision: sourceRevisionSchema.nullable(),
      installs: z.number().int(),
      updates: z.array(
        z.object({
          updateId: z.string().nullable(),
          launchKind: launchKindSchema,
          installs: z.number().int(),
        }),
      ),
    }),
  ),
});
