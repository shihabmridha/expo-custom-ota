import type { DeviceMetrics, DeviceSnapshot, deviceMetricsQuerySchema } from '@ota/contracts';
import type { OtaDatabase } from '@ota/db';
import { type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';

// Retention may remove a send before its confirmation. Only pair events
// from the same identity and update in chronological order for launch rates.
export const matchedLaunches = sql<number>`count(CASE WHEN kind = 'confirmed' AND EXISTS (
  SELECT 1 FROM device_update_events s
  WHERE s.application_id = device_update_events.application_id
    AND s.client_id = device_update_events.client_id
    AND s.update_id = device_update_events.update_id
    AND s.kind = 'served' AND s.created_at <= device_update_events.created_at
) THEN 1 END)`;

const DAY = 86_400_000;

type Group = DeviceMetrics['groups'][number];
type CountRow = Omit<
  DeviceSnapshot['groups'][number],
  | 'activeEligible'
  | 'activeOnTarget'
  | 'unknownCurrentUpdate'
  | 'adoptionPercent'
  | 'deployedAt'
  | 'running'
> & {
  deployedAt: number | null;
};
type RunningRow = Group['running'][number] &
  Pick<Group, 'channelName' | 'platform' | 'runtimeVersion'>;
type TimelineRow = Group['timeline'][number] & { updateId: string; matchedLaunches: number };

const cohortKey = (row: Pick<Group, 'channelName' | 'platform' | 'runtimeVersion'>) =>
  JSON.stringify([row.channelName, row.platform, row.runtimeVersion]);

/** Retained observations only; never consulted by update selection. */
export async function getDeviceSnapshot(
  db: OtaDatabase,
  applicationId: string,
  query: z.infer<typeof deviceMetricsQuerySchema>,
  trackingEnabled: boolean,
  retentionDays: number,
  now = new Date(),
): Promise<DeviceSnapshot> {
  const timestamp = now.getTime();
  const activeCutoff = timestamp - query.activeWithinDays * DAY;
  const scope = sql`application_id = ${applicationId}
    ${query.channel ? sql`AND channel_name = ${query.channel}` : sql``}
    ${query.platform ? sql`AND platform = ${query.platform}` : sql``}
    ${query.runtimeVersion ? sql`AND runtime_version = ${query.runtimeVersion}` : sql``}`;
  const [totals] = await db.all<
    DeviceMetrics['inactivity'] & { userFallbackRecords: number; last1d: number; last30d: number }
  >(sql`
    SELECT
      count(CASE WHEN client_id_source = 'user' THEN 1 END) AS userFallbackRecords,
      count(CASE WHEN client_id_source != 'user' AND last_seen_at >= ${timestamp - DAY} THEN 1 END) AS last1d,
      count(CASE WHEN client_id_source != 'user' AND last_seen_at >= ${timestamp - 7 * DAY} THEN 1 END) AS within7d,
      count(CASE WHEN client_id_source != 'user' AND last_seen_at >= ${timestamp - 30 * DAY} THEN 1 END) AS last30d,
      count(CASE WHEN client_id_source != 'user' AND last_seen_at < ${timestamp - 7 * DAY} AND last_seen_at >= ${timestamp - 30 * DAY} THEN 1 END) AS over7Through30d,
      count(CASE WHEN client_id_source != 'user' AND last_seen_at < ${timestamp - 30 * DAY} AND last_seen_at >= ${timestamp - 60 * DAY} THEN 1 END) AS over30Through60d,
      count(CASE WHEN client_id_source != 'user' AND last_seen_at < ${timestamp - 60 * DAY} THEN 1 END) AS over60d
    FROM device_installs WHERE ${scope}
  `);
  const counts = await db.all<CountRow>(sql`
    WITH targets AS (
      SELECT d.application_id, c.name AS channel_name, d.platform, d.runtime_version,
        v.update_id, r.id as release_id, r.release_number, d.updated_at,
        CASE WHEN d.directive IS NOT NULL THEN 'rollback' ELSE 'update' END AS state
      FROM deployments d JOIN channels c ON c.id = d.channel_id AND c.application_id = d.application_id
      LEFT JOIN release_variants v ON v.id = d.release_variant_id
      LEFT JOIN releases r ON r.id = v.release_id
      WHERE d.application_id = ${applicationId}
    ), cohorts AS (
      SELECT application_id, channel_name, platform, runtime_version FROM device_installs
        WHERE ${scope} AND client_id_source != 'user'
      UNION
      SELECT application_id, channel_name, platform, runtime_version FROM targets WHERE ${scope}
    )
    SELECT g.channel_name AS channelName, g.platform, g.runtime_version AS runtimeVersion,
      coalesce(t.state, 'none') AS deploymentState, t.update_id AS updateId,
      t.release_id AS releaseId, t.release_number AS releaseNumber, t.updated_at AS deployedAt
    FROM cohorts g LEFT JOIN targets t ON t.channel_name = g.channel_name
      AND t.platform = g.platform AND t.runtime_version = g.runtime_version
    ORDER BY channelName, g.platform, runtimeVersion
  `);

  // What each cohort's active installs run. The filtered subquery keeps the
  // unqualified scope columns unambiguous against the joined release tables;
  // the release join is application-scoped so another tenant's update id never
  // lends this one a release number.
  const running = await db.all<RunningRow>(sql`
    SELECT i.channel_name AS channelName, i.platform, i.runtime_version AS runtimeVersion,
      i.current_update_id AS updateId, r.release_number AS releaseNumber,
      CASE WHEN i.current_update_id IS NULL OR i.embedded_update_id IS NULL THEN 'unknown'
        WHEN i.current_update_id = i.embedded_update_id THEN 'embedded'
        ELSE 'downloaded' END AS launchKind,
      count(*) AS installs
    FROM (SELECT * FROM device_installs WHERE ${scope} AND client_id_source != 'user'
      AND last_seen_at >= ${activeCutoff}) i
    LEFT JOIN release_variants v ON v.update_id = i.current_update_id
    LEFT JOIN releases r ON r.id = v.release_id AND r.application_id = i.application_id
    GROUP BY channelName, i.platform, runtimeVersion, updateId, releaseNumber, launchKind
    ORDER BY installs DESC, releaseNumber DESC NULLS LAST, updateId NULLS LAST, launchKind
  `);

  const runningByCohort = groupBy(running, cohortKey);

  return {
    calculatedAt: now.toISOString(),
    trackingEnabled,
    retentionDays,
    activeWithinDays: query.activeWithinDays,
    userFallbackRecords: totals?.userFallbackRecords ?? 0,
    activeInstalls: {
      last1d: totals?.last1d ?? 0,
      last7d: totals?.within7d ?? 0,
      last30d: totals?.last30d ?? 0,
    },
    inactivity: {
      within7d: totals?.within7d ?? 0,
      over7Through30d: totals?.over7Through30d ?? 0,
      over30Through60d: totals?.over30Through60d ?? 0,
      over60d: totals?.over60d ?? 0,
    },
    groups: counts.map(({ deployedAt, ...group }) => {
      // Derive both the denominator and the breakdown from the same observations.
      const distribution = runningByCohort.get(cohortKey(group)) ?? [];
      let activeEligible = 0;
      let activeOnTarget = 0;
      let unknownCurrentUpdate = 0;
      for (const row of distribution) {
        activeEligible += row.installs;
        if (!row.updateId) unknownCurrentUpdate += row.installs;
        else if (row.updateId === group.updateId) activeOnTarget += row.installs;
      }
      return {
        ...group,
        activeEligible,
        activeOnTarget,
        unknownCurrentUpdate,
        adoptionPercent:
          group.deploymentState === 'update' && group.updateId && activeEligible
            ? (100 * activeOnTarget) / activeEligible
            : null,

        deployedAt: deployedAt === null ? null : new Date(deployedAt).toISOString(),

        running: distribution.map(({ updateId, releaseNumber, launchKind, installs }) => ({
          updateId,
          releaseNumber,
          launchKind,
          installs,
        })),
      };
    }),
  };
}

export async function getDeviceMetrics(
  db: OtaDatabase,
  applicationId: string,
  query: z.infer<typeof deviceMetricsQuerySchema>,
  trackingEnabled: boolean,
  retentionDays: number,
  now = new Date(),
): Promise<DeviceMetrics> {
  const snapshot = await getDeviceSnapshot(
    db,
    applicationId,
    query,
    trackingEnabled,
    retentionDays,
    now,
  );
  const targetIds = [...new Set(snapshot.groups.flatMap((g) => (g.updateId ? [g.updateId] : [])))];
  const timeline: TimelineRow[] =
    targetIds.length === 0
      ? []
      : await db.all<TimelineRow>(sql`
          SELECT update_id AS updateId,
            strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day,
            count(CASE WHEN kind = 'served' THEN 1 END) AS served,
            count(CASE WHEN kind = 'confirmed' THEN 1 END) AS confirmed,
            ${matchedLaunches} AS matchedLaunches
          FROM device_update_events
          WHERE application_id = ${applicationId} AND update_id IN ${inList(targetIds)}
          GROUP BY update_id, day ORDER BY day
        `);

  const timelineByUpdate = groupBy(timeline, (row) => row.updateId);
  return {
    ...snapshot,
    groups: snapshot.groups.map((group) => {
      const days = (group.updateId && timelineByUpdate.get(group.updateId)) || [];
      return {
        ...group,
        matchedLaunches: days.reduce((sum, d) => sum + d.matchedLaunches, 0),
        served: days.reduce((sum, d) => sum + d.served, 0),
        confirmed: days.reduce((sum, d) => sum + d.confirmed, 0),
        timeline: days.map(({ day, served, confirmed }) => ({ day, served, confirmed })),
      };
    }),
  };
}

function inList(values: string[]): SQL {
  return sql`(${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )})`;
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = groups.get(k);
    if (list) list.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}
