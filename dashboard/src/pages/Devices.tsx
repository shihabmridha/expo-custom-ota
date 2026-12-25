import type { DeviceAdoption, DeviceInstall, DeviceMetrics } from '@ota/contracts';
import { DEVICE_CHECK_RESULTS, type DeviceCheckResult } from '@ota/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, type ReactNode, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import {
  DailyColumns,
  formatCount,
  formatPercent,
  LabelledBars,
  Meter,
} from '../components/charts.tsx';
import { RolloutPanel } from '../components/Rollout.tsx';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  formatDate,
  Input,
  PageHeader,
  Segmented,
  Select,
  timeAgo,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { qk } from '../lib/queryClient.ts';

const PAGE_SIZE = 25;
const CHECK_DAYS = 30;

type Platform = 'ios' | 'android';
type ActiveWindow = 1 | 7 | 30;

const PLATFORM_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'android', label: 'Android' },
  { value: 'ios', label: 'iOS' },
] as const;
const WINDOW_OPTIONS = [
  { value: 1, label: '24 hours' },
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
] as const;

/** A client id is a UUID; the head is enough to tell installs apart by eye. */
function shortId(value: string): string {
  return value.startsWith('user:') ? value : value.slice(0, 8);
}

/** "Apple iPhone15,2, iOS 17.5.1", or whichever parts the app chose to send. */
function deviceLabel(row: {
  deviceBrand: string | null;
  deviceModel: string | null;
  osVersion: string | null;
}): string {
  const hardware = [row.deviceBrand, row.deviceModel].filter(Boolean).join(' ');
  return [hardware, row.osVersion].filter(Boolean).join(', ') || '—';
}

function Retry({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      Could not load {what}.{' '}
      <button type="button" className="underline" onClick={onRetry}>
        Try again
      </button>
    </p>
  );
}

function Section({
  id,
  title,
  description,
  children,
  aside,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-4 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-medium">{title}</h2>
          {description && (
            <p className="mt-0.5 max-w-prose text-sm text-neutral-600 dark:text-neutral-400">
              {description}
            </p>
          )}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function DevicesPage() {
  const { id } = useParams<{ id: string }>();

  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const channel = params.get('channel') ?? '';
  const platform = PLATFORM_OPTIONS.find((o) => o.value === params.get('platform'))?.value ?? '';
  const runtimeVersion = params.get('runtimeVersion') ?? '';
  const activeWithinDays =
    WINDOW_OPTIONS.find((o) => String(o.value) === params.get('days'))?.value ?? 7;
  function change(key: string, value: string | number) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, String(value));
    else next.delete(key);
    setParams(next);
  }

  const cohort = {
    activeWithinDays,
    ...(channel ? { channel } : {}),
    ...(platform ? { platform } : {}),
    ...(runtimeVersion ? { runtimeVersion } : {}),
  };

  const metrics = useQuery({
    queryKey: qk.deviceMetrics(id!, cohort),
    queryFn: () => api.devices.metrics({ params: { id: id! }, query: cohort }),
  });
  const channels = useQuery({
    queryKey: qk.channels(id!),
    queryFn: () => api.channels.list({ params: { id: id! } }),
  });
  const deployments = useQuery({
    queryKey: qk.deployments(id!),
    queryFn: () => api.deployments.list({ params: { id: id! } }),
  });

  if (metrics.data && !metrics.data.trackingEnabled) {
    return (
      <div className="space-y-6">
        <PageHeader title="Devices" />
        <EmptyState
          title="Device tracking is off"
          hint="Set DEVICE_TRACKING_ENABLED=true to see how updates reach installs. Nothing is recorded while it is off."
        />
      </div>
    );
  }

  const runtimes = [
    ...new Set([
      ...(deployments.data ?? []).map((d) => d.runtimeVersion),
      ...(metrics.data?.groups ?? []).map((g) => g.runtimeVersion),
      ...(runtimeVersion ? [runtimeVersion] : []),
    ]),
  ].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Devices"
        description="Compare the deployed update with each install’s last report."
        actions={
          <Button
            onClick={() => void queryClient.invalidateQueries({ queryKey: qk.application(id!) })}
          >
            Refresh
          </Button>
        }
      />

      <div className="-mt-4 flex flex-wrap items-end gap-x-5 gap-y-3">
        <Field label="Channel">
          <Select value={channel} onChange={(e) => change('channel', e.target.value)}>
            <option value="">All channels</option>
            {channel && !channels.data?.some((c) => c.name === channel) && (
              <option value={channel}>{channel}</option>
            )}
            {channels.data?.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Segmented
          label="Platform"
          value={platform}
          options={PLATFORM_OPTIONS}
          onChange={(v) => change('platform', v)}
        />
        <Field label="Runtime">
          <Select value={runtimeVersion} onChange={(e) => change('runtimeVersion', e.target.value)}>
            <option value="">All runtimes</option>
            {runtimes.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </Field>
        <Segmented
          label="Active within"
          value={activeWithinDays}
          options={WINDOW_OPTIONS}
          onChange={(v) => change('days', v)}
        />
      </div>

      <nav
        className="-mt-3 flex flex-wrap gap-5 text-sm underline underline-offset-4"
        aria-label="Device reports"
      >
        <a href="#installs">Find an install ↓</a>
        <a href="#history">Update history ↓</a>
      </nav>
      {metrics.isPending && <p className="text-sm text-neutral-500">Loading rollouts…</p>}
      {metrics.isError && <Retry what="device metrics" onRetry={() => void metrics.refetch()} />}
      {metrics.data && <RolloutPanel data={metrics.data} />}

      {metrics.data && <Activity applicationId={id!} data={metrics.data} platform={platform} />}

      <UpdateHistory applicationId={id!} platform={platform} runtimeVersion={runtimeVersion} />

      <InstallLookup applicationId={id!} cohort={cohort} />

      {metrics.data && <Methodology data={metrics.data} />}
    </div>
  );
}

// --- Activity ----------------------------------------------------------------

const CHECK_SERIES = [
  { key: 'update_served', label: 'Manifest served', color: 'var(--viz-latest)' },
  { key: 'no_update_available', label: 'No update offered', color: 'var(--viz-baseline)' },
  { key: 'roll_back_to_embedded', label: 'Told to roll back', color: 'var(--viz-rollback)' },
];

function Activity({
  applicationId,
  data,
  platform,
}: {
  applicationId: string;
  data: DeviceMetrics;
  platform: '' | Platform;
}) {
  const usage = useQuery({
    queryKey: qk.metrics(applicationId),
    queryFn: () => api.applications.metrics({ params: { id: applicationId } }),
  });

  // Fill every day of the window so quiet days read as zero, not as a gap.
  const end = new Date(data.calculatedAt);
  const days = Array.from({ length: CHECK_DAYS }, (_, i) => {
    const date = new Date(end);
    date.setUTCDate(date.getUTCDate() - (CHECK_DAYS - 1 - i));
    return { day: date.toISOString().slice(0, 10), values: {} as Record<string, number> };
  });
  const byDay = new Map(days.map((d) => [d.day, d.values]));
  for (const row of usage.data?.daily ?? []) {
    if (platform && row.platform !== platform) continue;
    const values = byDay.get(row.day);
    if (values) values[row.result] = (values[row.result] ?? 0) + row.count;
  }
  const totalChecks = days.reduce(
    (sum, d) => sum + Object.values(d.values).reduce((a, b) => a + b, 0),
    0,
  );

  const { activeInstalls, inactivity } = data;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <Card className="space-y-5">
        <div>
          <h2 className="font-medium">Active installs</h2>
          <dl className="mt-3 grid grid-cols-3 gap-3">
            {(
              [
                ['24 hours', activeInstalls.last1d],
                ['7 days', activeInstalls.last7d],
                ['30 days', activeInstalls.last30d],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-neutral-600 dark:text-neutral-400">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{formatCount(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-medium">Last update check</h3>
          <LabelledBars
            rows={[
              { label: 'Within 7 days', value: inactivity.within7d },
              { label: '8 to 30 days ago', value: inactivity.over7Through30d },
              { label: '31 to 60 days ago', value: inactivity.over30Through60d },
              { label: 'Over 60 days ago', value: inactivity.over60d },
            ]}
          />
          <p className="mt-3 text-xs text-neutral-500">
            Check frequency depends on the app. Inactivity alone cannot establish an uninstall.
          </p>
        </div>
      </Card>

      <Card>
        <h2 className="font-medium">Update checks per day</h2>
        <p className="mt-0.5 mb-4 text-sm text-neutral-600 dark:text-neutral-400">
          {formatCount(totalChecks)} checks in the last {CHECK_DAYS} days across all channels and
          runtimes. A device may check multiple times.
        </p>
        {usage.isError ? (
          <Retry what="update checks" onRetry={() => void usage.refetch()} />
        ) : (
          <DailyColumns days={days} series={CHECK_SERIES} />
        )}
      </Card>
    </div>
  );
}

// --- Update history ----------------------------------------------------------

function UpdateHistory({
  applicationId,
  platform,
  runtimeVersion,
}: {
  applicationId: string;
  platform: '' | Platform;
  runtimeVersion: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const adoption = useQuery({
    queryKey: qk.deviceAdoption(applicationId),
    queryFn: () => api.devices.adoption({ params: { id: applicationId } }),
  });

  // The history is application-wide; platform and runtime narrow it client-side.
  const rows = (adoption.data?.byUpdate ?? []).filter(
    (row) =>
      (!platform || row.platform === null || row.platform === platform) &&
      (!runtimeVersion || row.runtimeVersion === runtimeVersion),
  );

  return (
    <Section
      id="history"
      title="Every update"
      description="Retained history across all channels and activity windows, including user-only records. Select an update to inspect recipients."
    >
      <Card className="overflow-x-auto p-0">
        {adoption.isPending && <p className="p-4 text-sm text-neutral-500">Loading updates…</p>}
        {adoption.isError && (
          <div className="p-4">
            <Retry what="update history" onRetry={() => void adoption.refetch()} />
          </div>
        )}
        {adoption.data && rows.length === 0 && (
          <p className="p-4 text-sm text-neutral-500">No updates match these filters.</p>
        )}
        {rows.length > 0 && (
          <table className="w-full text-sm [&_td]:pr-3 [&_th]:pr-3">
            <thead className="text-left text-xs text-neutral-600 dark:text-neutral-400">
              <tr className="border-b border-neutral-200 dark:border-neutral-800">
                <th className="px-4 py-2.5 font-medium">Update</th>
                <th className="px-4 py-2.5 font-medium">Platform</th>
                <th className="px-4 py-2.5 font-medium">Runtime</th>
                <th className="px-4 py-2.5 text-right font-medium">Last reported</th>
                <th className="px-4 py-2.5 text-right font-medium">Sent</th>
                <th className="px-4 py-2.5 text-right font-medium">Matched launches</th>
                <th className="w-40 px-4 py-2.5 font-medium">Launch rate</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Fragment key={row.updateId}>
                  <HistoryRow
                    row={row}
                    expanded={selected === row.updateId}
                    onToggle={() => setSelected(selected === row.updateId ? null : row.updateId)}
                  />
                  {selected === row.updateId && (
                    <tr>
                      <td colSpan={7} className="bg-neutral-50 px-4 py-4 dark:bg-neutral-950/50">
                        <Recipients applicationId={applicationId} updateId={row.updateId} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </Section>
  );
}

function HistoryRow({
  row,
  expanded,
  onToggle,
}: {
  row: DeviceAdoption['byUpdate'][number];
  expanded: boolean;
  onToggle: () => void;
}) {
  const rate = row.served > 0 ? row.matchedLaunches / row.served : null;
  return (
    <tr className="border-t border-neutral-200 first:border-t-0 dark:border-neutral-800">
      <td className="px-4 py-2.5">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="group flex items-baseline gap-2 text-left focus-visible:outline-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white"
        >
          <span
            aria-hidden
            className="text-neutral-400 transition-transform group-aria-expanded:rotate-90"
          >
            ›
          </span>
          {row.releaseNumber === null ? (
            <span>Unmapped update</span>
          ) : (
            <span className="font-medium">Release #{row.releaseNumber}</span>
          )}
          <span className="font-mono text-xs text-neutral-500">{shortId(row.updateId)}</span>
        </button>
      </td>
      <td className="px-4 py-2.5">
        {row.platform === null ? '—' : row.platform === 'ios' ? 'iOS' : 'Android'}
      </td>
      <td className="px-4 py-2.5 font-mono text-xs">{row.runtimeVersion ?? '—'}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{formatCount(row.running)}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{formatCount(row.served)}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{formatCount(row.matchedLaunches)}</td>
      <td className="px-4 py-2.5">
        {rate === null ? (
          <span className="text-neutral-400">—</span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="w-10 text-right tabular-nums">{formatPercent(rate)}</span>
            <Meter fraction={rate} />
          </span>
        )}
      </td>
    </tr>
  );
}

export function Recipients({
  applicationId,
  updateId,
}: {
  applicationId: string;
  updateId: string;
}) {
  const [offset, setOffset] = useState(0);
  const [kind, setKind] = useState<'any' | 'matched' | 'unconfirmed'>('any');
  const recipients = useQuery({
    queryKey: [...qk.deviceRecipients(applicationId, updateId, offset), kind],
    queryFn: () =>
      api.devices.recipients({
        params: { id: applicationId, updateId },
        query: { kind, limit: PAGE_SIZE, offset },
      }),
  });

  if (recipients.isPending) return <p className="text-sm text-neutral-500">Loading installs…</p>;
  if (recipients.isError) {
    return <Retry what="installs" onRetry={() => void recipients.refetch()} />;
  }
  const data = recipients.data;
  const unmatched = data.confirmed - data.matchedLaunches;

  return (
    <div className="space-y-3 overflow-x-auto">
      <p className="break-all font-mono text-xs">{updateId}</p>
      <p className="text-sm">
        {formatCount(data.served)} sent · {formatCount(data.matchedLaunches)} matched{' '}
        {data.matchedLaunches === 1 ? 'launch' : 'launches'} · All channels, retained history
      </p>
      {unmatched > 0 && (
        <p className="text-xs text-neutral-500">
          The launch rate excludes {formatCount(unmatched)} launch{' '}
          {unmatched === 1 ? 'report' : 'reports'} without a matching earlier send in retained
          history.
        </p>
      )}
      <Segmented
        label="Recipients"
        value={kind}
        options={
          [
            { value: 'any', label: 'All' },
            { value: 'matched', label: 'Matched launches' },
            { value: 'unconfirmed', label: 'No launch report' },
          ] as const
        }
        onChange={(v) => {
          setKind(v);
          setOffset(0);
        }}
      />
      {data.items.length === 0 ? (
        <p className="text-sm text-neutral-500">
          {data.total ? 'No more records on this page.' : 'No matching records.'}
        </p>
      ) : (
        <table className="w-full text-sm [&_td]:pr-3 [&_th]:pr-3">
          <thead className="text-left text-xs text-neutral-600 dark:text-neutral-400">
            <tr>
              <th className="pb-2 font-medium">Install</th>
              <th className="pb-2 font-medium">User</th>
              <th className="pb-2 font-medium">Device</th>
              <th className="pb-2 font-medium">Sent</th>
              <th className="pb-2 font-medium">Launched</th>
              <th className="pb-2 font-medium">Last report</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((row) => (
              <tr
                key={row.clientId}
                className="border-t border-neutral-200 dark:border-neutral-800"
              >
                <td className="py-2 font-mono text-xs">
                  <details>
                    <summary className="cursor-pointer">{shortId(row.clientId)}</summary>
                    <span className="block w-44 break-all">{row.clientId}</span>
                  </details>
                  {row.clientIdSource === 'user' && <Badge value="per user" />}
                </td>
                <td className="py-2">{row.userId ?? '—'}</td>
                <td className="py-2 text-xs">{deviceLabel(row)}</td>
                <td className="py-2 text-xs text-neutral-600 dark:text-neutral-400">
                  {row.servedAt ? (
                    <time title={formatDate(row.servedAt)}>{timeAgo(row.servedAt)}</time>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="py-2 text-xs text-neutral-600 dark:text-neutral-400">
                  {row.confirmedAt ? (
                    <>
                      <time title={formatDate(row.confirmedAt)}>{timeAgo(row.confirmedAt)}</time>
                      {row.servedAt && row.confirmedAt < row.servedAt && (
                        <div>Before this send</div>
                      )}
                    </>
                  ) : (
                    'Unconfirmed'
                  )}
                </td>
                <td className="py-2 text-xs">
                  {row.lastSeenAt === null
                    ? 'Record pruned'
                    : row.stillRunning
                      ? 'This update'
                      : row.currentUpdateId
                        ? 'Different update'
                        : 'No update ID'}
                  {row.lastSeenAt && (
                    <div title={formatDate(row.lastSeenAt)} className="text-neutral-500">
                      {timeAgo(row.lastSeenAt)}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager offset={offset} total={data.total} onChange={setOffset} />
    </div>
  );
}

// --- Install lookup ----------------------------------------------------------

const RESULTS: Record<DeviceCheckResult, string> = {
  update_served: 'Manifest served',
  roll_back_to_embedded: 'Rollback sent',
  already_current: 'On target',
  already_embedded: 'Already embedded',
  no_channel: 'No channel',
  no_deployment: 'No matching deployment',
  rollback_unavailable: 'Missing embedded ID',
  signing_unavailable: 'Signing unavailable',
  directive_unsupported: 'Directive unsupported',
};
function runningLabel(row: DeviceInstall): string {
  if (row.currentReleaseNumber !== null) return `Release #${row.currentReleaseNumber}`;
  if (row.launchKind === 'embedded') return 'Embedded build';
  if (row.currentUpdateId) return 'Unrecognized update';
  return 'Not reported';
}

function InstallLookup({
  applicationId,
  cohort,
}: {
  applicationId: string;
  cohort: {
    activeWithinDays: ActiveWindow;
    channel?: string;
    platform?: Platform;
    runtimeVersion?: string;
  };
}) {
  const [allDates, setAllDates] = useState(false);
  const [clientId, setClientId] = useState('');
  const [result, setResult] = useState<DeviceCheckResult | ''>('');
  const [userId, setUserId] = useState('');
  const [deviceBrand, setDeviceBrand] = useState('');
  const [osVersion, setOsVersion] = useState('');
  const [offset, setOffset] = useState(0);

  const filters = {
    ...cohort,
    activeWithinDays: allDates ? undefined : cohort.activeWithinDays,
    limit: PAGE_SIZE,
    offset,
    ...(clientId ? { clientId } : {}),
    ...(result ? { lastCheckResult: result } : {}),
    ...(userId ? { userId } : {}),
    ...(osVersion ? { osVersion } : {}),
    ...(deviceBrand ? { deviceBrand } : {}),
  };
  const devices = useQuery({
    queryKey: qk.devices(applicationId, filters),
    queryFn: () => api.devices.list({ params: { id: applicationId }, query: filters }),
  });

  // Any filter change returns to the first page.
  const filterKey = JSON.stringify([
    cohort,
    allDates,
    clientId,
    result,
    userId,
    deviceBrand,
    osVersion,
  ]);
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  if (filterKey !== lastFilterKey) {
    setLastFilterKey(filterKey);
    setOffset(0);
  }

  return (
    <Section
      id="installs"
      title="Find an install"
      description="Most recent checks first. Filters match exactly. Expand an ID for the full report. User and device details are last known."
    >
      <Card className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Install ID">
            <Input
              maxLength={160}
              value={clientId}
              placeholder="Full client ID"
              onChange={(e) => setClientId(e.target.value)}
            />
          </Field>
          <Field label="Last check result">
            <Select
              value={result}
              onChange={(e) => setResult(e.target.value as DeviceCheckResult | '')}
            >
              <option value="">All results</option>
              {DEVICE_CHECK_RESULTS.map((r) => (
                <option key={r} value={r}>
                  {RESULTS[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="User id">
            <Input value={userId} placeholder="Any" onChange={(e) => setUserId(e.target.value)} />
          </Field>
          <Field label="Device brand">
            <Input
              value={deviceBrand}
              placeholder="Any, e.g. Google"
              onChange={(e) => setDeviceBrand(e.target.value)}
            />
          </Field>
          <Field label="OS version">
            <Input
              value={osVersion}
              placeholder="Any, e.g. 17.5.1"
              onChange={(e) => setOsVersion(e.target.value)}
            />
          </Field>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allDates}
            onChange={(e) => setAllDates(e.target.checked)}
          />{' '}
          Include retained records outside the active window
        </label>
        {devices.data && (
          <p className="text-sm text-neutral-500" role="status">
            Matching records · {formatCount(devices.data.total)}
          </p>
        )}
        {devices.isPending && <p className="text-sm text-neutral-500">Loading installs…</p>}
        {devices.isError && <Retry what="installs" onRetry={() => void devices.refetch()} />}
        {devices.data?.items.length === 0 && (
          <p className="text-sm text-neutral-500">
            {devices.data.total ? 'No more installs on this page.' : 'No installs match.'}
          </p>
        )}

        {(devices.data?.items.length ?? 0) > 0 && (
          <div className="-mx-4 overflow-x-auto px-4">
            <table className="w-full text-sm [&_td]:pr-3 [&_th]:pr-3">
              <thead className="text-left text-xs text-neutral-600 dark:text-neutral-400">
                <tr>
                  <th className="pb-2 font-medium">Install</th>
                  <th className="pb-2 font-medium">User</th>
                  <th className="pb-2 font-medium">Device</th>
                  <th className="pb-2 font-medium">Channel</th>
                  <th className="pb-2 font-medium">Last reported</th>
                  <th className="pb-2 font-medium">Last manifest</th>
                  <th className="pb-2 font-medium">Last check</th>
                </tr>
              </thead>
              <tbody>
                {devices.data?.items.map((row) => (
                  <tr
                    key={row.clientId}
                    className="border-t border-neutral-200 dark:border-neutral-800"
                  >
                    <td className="py-2">
                      <details>
                        <summary className="cursor-pointer font-mono text-xs underline decoration-dotted">
                          {shortId(row.clientId)}
                        </summary>
                        <div className="w-52 space-y-2 break-all py-2 pr-3 text-xs">
                          <p>
                            {row.clientId} ({row.clientIdSource})
                          </p>
                          <p>
                            First seen {formatDate(row.firstSeenAt)} ·{' '}
                            {formatCount(row.requestCount)} checks
                          </p>
                          <p>Reported ID {row.currentUpdateId ?? 'unknown'}</p>
                          <p>Embedded ID {row.embeddedUpdateId ?? 'unknown'}</p>
                          <p>Last served ID {row.lastServedUpdateId ?? 'none recorded'}</p>
                          {row.sourceRevision && <p>Revision {row.sourceRevision}</p>}
                        </div>
                      </details>
                      {/* A `user` row is one person, not one install — their
                          devices collapse together, so the source has to show. */}
                      {row.clientIdSource === 'user' && (
                        <span className="ml-2">
                          <Badge value="per user" />
                        </span>
                      )}
                    </td>
                    <td className="py-2">{row.userId ?? '—'}</td>
                    <td className="py-2 text-xs">
                      {row.platform === 'ios' ? 'iOS' : 'Android'}
                      <span className="block text-neutral-500">{deviceLabel(row)}</span>
                    </td>
                    <td className="py-2 text-xs">
                      {row.channelName}
                      <span className="block font-mono text-neutral-500">{row.runtimeVersion}</span>
                    </td>
                    <td className="py-2 text-xs">
                      <span className="font-medium">{runningLabel(row)}</span>
                      {row.currentUpdateId && row.currentUpdateSince && (
                        <div title={formatDate(row.currentUpdateSince)}>
                          Since {timeAgo(row.currentUpdateSince)}
                        </div>
                      )}
                      {row.sourceRevision && (
                        <span
                          className="block max-w-56 truncate font-mono text-neutral-500"
                          title={row.sourceRevision}
                        >
                          {row.sourceRevision}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-xs text-neutral-600 dark:text-neutral-400">
                      {row.lastServedReleaseNumber !== null
                        ? `Release #${row.lastServedReleaseNumber}`
                        : row.lastServedUpdateId
                          ? shortId(row.lastServedUpdateId)
                          : '—'}
                      {row.lastServedAt && (
                        <div title={formatDate(row.lastServedAt)}>{timeAgo(row.lastServedAt)}</div>
                      )}
                    </td>
                    <td className="py-2 text-xs">
                      <div>
                        {row.lastCheckResult ? RESULTS[row.lastCheckResult] : 'Result unknown'}
                      </div>
                      <time title={formatDate(row.lastSeenAt)}>{timeAgo(row.lastSeenAt)}</time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {devices.data && <Pager offset={offset} total={devices.data.total} onChange={setOffset} />}
      </Card>
    </Section>
  );
}

function Pager({
  offset,
  total,
  onChange,
}: {
  offset: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  // A refresh can shrink the pending list while the operator is on a later page.
  if (offset > 0 && offset >= total) {
    return (
      <button type="button" className="text-sm underline" onClick={() => onChange(0)}>
        Back to first page
      </button>
    );
  }
  if (total <= PAGE_SIZE) return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <button
        type="button"
        className="underline disabled:no-underline disabled:opacity-40"
        disabled={offset === 0}
        onClick={() => onChange(Math.max(0, offset - PAGE_SIZE))}
      >
        Previous
      </button>
      <span className="text-xs text-neutral-500 tabular-nums">
        {formatCount(offset + 1)}–{formatCount(Math.min(offset + PAGE_SIZE, total))} of{' '}
        {formatCount(total)}
      </span>
      <button
        type="button"
        className="underline disabled:no-underline disabled:opacity-40"
        disabled={offset + PAGE_SIZE >= total}
        onClick={() => onChange(offset + PAGE_SIZE)}
      >
        Next
      </button>
    </div>
  );
}

// --- Methodology -------------------------------------------------------------

function Methodology({ data }: { data: DeviceMetrics }) {
  return (
    <details className="rounded-lg border border-neutral-200 px-4 py-3 text-sm dark:border-neutral-800">
      <summary className="cursor-pointer font-medium">How these numbers work</summary>
      <dl className="mt-3 max-w-prose space-y-3 text-neutral-700 dark:text-neutral-300">
        <div>
          <dt className="font-medium">Adoption</dt>
          <dd>
            Installs on a target that checked in during the selected window and reported running the
            deployed update, divided by every install on that target that checked in during the
            window, including those on the embedded build or not reporting an update id.
          </dd>
        </div>
        <div>
          <dt className="font-medium">Sent and launched</dt>
          <dd>
            Sent counts identities served a manifest. A launch requires a later check reporting that
            update. Launch rate uses only sends with matching launch reports divided by retained
            sends. History includes user-only records. Downloads and failures cannot be inferred
            from missing reports.
          </dd>
        </div>
        <div>
          <dt className="font-medium">Who counts as an install</dt>
          <dd>
            Installs identified by the Expo client id or an app-supplied install id.
            {data.userFallbackRecords > 0 &&
              ` ${formatCount(data.userFallbackRecords)} records keyed only by user id stand for people rather than installs and are excluded from active counts and adoption. They appear in Find an install.`}
          </dd>
        </div>
        <div>
          <dt className="font-medium">Retention</dt>
          <dd>
            {data.retentionDays === 0
              ? 'Records are kept indefinitely.'
              : `Records older than ${data.retentionDays} days are pruned, which removes them from every count here. Totals that span a pruning boundary are not comparable.`}{' '}
            Calculated {formatDate(data.calculatedAt)}.
          </dd>
        </div>
      </dl>
    </details>
  );
}
