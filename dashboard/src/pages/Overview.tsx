import type { DeviceSnapshot } from '@ota/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { formatCount, formatPercent, Meter } from '../components/charts.tsx';
import { groupKey } from '../components/Rollout.tsx';
import { Button, Card, EmptyState, formatBytes, formatDate, timeAgo } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { qk } from '../lib/queryClient.ts';

type Target = DeviceSnapshot['groups'][number];

function TargetRow({ group, tracking }: { group: Target; tracking: boolean }) {
  const {
    channelName: channel,
    platform,
    runtimeVersion,
    activeEligible,
    activeOnTarget,
    unknownCurrentUpdate,
  } = group;
  const query = new URLSearchParams({ channel, platform, runtimeVersion });
  const fraction = group.adoptionPercent === null ? null : group.adoptionPercent / 100;
  const embedded = group.running.reduce(
    (n, r) => n + (r.launchKind === 'embedded' ? r.installs : 0),
    0,
  );
  return (
    <li className="grid gap-3 py-4 text-sm sm:grid-cols-[1fr_1fr_1.5fr_auto] sm:items-center">
      <div className="min-w-0 break-words">
        <strong>{channel}</strong>
        <p className="text-xs text-neutral-500">
          {platform === 'ios' ? 'iOS' : 'Android'} · Runtime {runtimeVersion}
        </p>
      </div>
      <div>
        {group.deploymentState === 'rollback' ? (
          <strong className="text-red-600">Rollback to embedded</strong>
        ) : group.releaseId ? (
          <Link
            className="font-medium underline decoration-dotted underline-offset-4"
            to={`releases/${group.releaseId}`}
          >
            Release #{group.releaseNumber}
          </Link>
        ) : (
          <span className="font-medium text-amber-700 dark:text-amber-400">No deployment</span>
        )}
        {group.deployedAt && (
          <p className="text-xs text-neutral-500" title={formatDate(group.deployedAt)}>
            Live {timeAgo(group.deployedAt)}
          </p>
        )}
      </div>
      {tracking && (
        <>
          <div className="space-y-1.5 tabular-nums">
            {fraction !== null ? (
              <>
                <div className="flex justify-between gap-2">
                  <span>
                    {formatCount(activeOnTarget)} of {formatCount(activeEligible)} on target
                  </span>
                  <strong>{formatPercent(fraction)}</strong>
                </div>
                <Meter fraction={fraction} />
              </>
            ) : (
              <p>
                {activeEligible === 0
                  ? 'No active installs'
                  : group.deploymentState === 'rollback'
                    ? `${formatCount(embedded)} of ${formatCount(activeEligible)} on embedded`
                    : `${formatCount(activeEligible)} active install${activeEligible === 1 ? '' : 's'}`}
              </p>
            )}
            {unknownCurrentUpdate > 0 && (
              <p className="text-xs text-neutral-500">
                {formatCount(unknownCurrentUpdate)} without an update ID
              </p>
            )}
          </div>
          <Link
            className="font-medium underline underline-offset-4 sm:ml-4"
            to={`devices?${query}`}
          >
            Inspect →
          </Link>
        </>
      )}
    </li>
  );
}

export function OverviewPage() {
  const { id } = useParams<{ id: string }>();

  const rollout = useQuery({
    queryKey: qk.deviceSnapshot(id!),
    queryFn: () => api.devices.snapshot({ params: { id: id! } }),
  });
  const metrics = useQuery({
    queryKey: qk.metrics(id!),
    queryFn: () => api.applications.metrics({ params: { id: id! } }),
  });
  const data = rollout.data;
  const groups =
    data?.groups.filter(
      (g) => g.deploymentState !== 'none' || (data.trackingEnabled && g.activeEligible > 0),
    ) ?? [];
  const uncovered = groups.reduce(
    (n, g) => n + (g.deploymentState === 'none' ? g.activeEligible : 0),
    0,
  );
  const deployed = groups.filter((g) => g.deploymentState === 'update');
  const eligible = deployed.reduce((n, g) => n + g.activeEligible, 0);
  const onTarget = deployed.reduce((n, g) => n + g.activeOnTarget, 0);
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Rollout overview</h2>
          {data && (
            <p className="text-xs text-neutral-500">
              Updated {formatDate(data.calculatedAt)} ·{' '}
              {data.trackingEnabled
                ? 'Last check per install in the past 7 days'
                : 'Device tracking is off'}
            </p>
          )}
        </div>
        <Button
          disabled={rollout.isFetching}
          onClick={() => {
            void rollout.refetch();
            void metrics.refetch();
          }}
        >
          Refresh
        </Button>
      </div>
      {rollout.isPending && <p role="status">Loading deployments…</p>}
      {rollout.isError && (
        <p role="alert">
          Could not refresh rollout data.{' '}
          <Link className="underline" to="deployments">
            View deployments
          </Link>
        </p>
      )}
      {data?.trackingEnabled && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            [
              'Active installs',
              formatCount(data.activeInstalls.last7d),
              'Across all channels and runtimes',
            ],
            [
              'On deployed release',
              eligible ? formatPercent(onTarget / eligible) : '—',
              `${formatCount(onTarget)} of ${formatCount(eligible)} with an update target`,
            ],
            ['No deployment', formatCount(uncovered), 'Active installs without a matching target'],
          ].map(([label, value, note]) => (
            <Card key={label}>
              <div className="text-sm">{label}</div>
              <p className="my-1 text-3xl font-semibold tabular-nums">{value}</p>
              <p className="text-xs text-neutral-500">{note}</p>
            </Card>
          ))}
        </div>
      )}
      {data &&
        (groups.length === 0 ? (
          <EmptyState
            title="Nothing deployed"
            hint="Upload a release, then publish it to a channel."
          />
        ) : (
          <Card>
            <h2 className="font-semibold">Deployment targets</h2>
            <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {groups.map((group) => (
                <TargetRow key={groupKey(group)} group={group} tracking={data.trackingEnabled} />
              ))}
            </ul>
            {data.trackingEnabled && (
              <p className="text-xs text-neutral-500">
                On target means the last check reported the deployed update ID. Rollbacks and
                user-only records are excluded from the adoption rate.
              </p>
            )}
          </Card>
        ))}
      {metrics.data && (
        <p className="text-sm text-neutral-500">
          {formatCount(metrics.data.totals.releases)}{' '}
          {metrics.data.totals.releases === 1 ? 'release' : 'releases'} ·{' '}
          {formatCount(metrics.data.totals.assets)}{' '}
          {metrics.data.totals.assets === 1 ? 'asset' : 'assets'} ·{' '}
          {formatBytes(metrics.data.totals.storageBytes)} stored
        </p>
      )}
    </div>
  );
}
