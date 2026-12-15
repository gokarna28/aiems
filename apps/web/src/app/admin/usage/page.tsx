'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import { prettyLabel, statusVariant } from '@/lib/admin-format';

interface UsageTotals {
  apiRequests: number;
  aiUnits: number;
  aiTokens: number;
  webhookEvents: number;
  workerJobs: number;
  storageBytes: number;
}

interface UsagePercent {
  apiRequests: number | null;
  aiUnits: number | null;
  storage: number | null;
}

interface LimitWarning {
  metric: string;
  label: string;
  percent: number;
  level: 'warning' | 'over';
  message: string;
}

interface MerchantUsageRow {
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  registrationStatus: string;
  planCode: string | null;
  planName: string | null;
  subscriptionStatus: string | null;
  totals: UsageTotals;
  usagePercent: UsagePercent;
  limitWarnings: LimitWarning[];
  recordCount: number;
  demoRecords: number;
  liveRecords: number;
}

interface StoreUsageRow {
  organizationId: string;
  organizationName: string;
  storeId: string | null;
  storeName: string | null;
  storeDomain: string | null;
  storeStatus: string | null;
  totals: UsageTotals;
  recordCount: number;
  demoRecords: number;
  liveRecords: number;
}

interface PlanUsageRow {
  planCode: string | null;
  planName: string;
  merchantCount: number;
  totals: UsageTotals;
  recordCount: number;
  demoRecords: number;
  liveRecords: number;
}

interface UsageResult {
  generatedAt: string;
  range: { from: string | null; to: string | null };
  summary: {
    totals: UsageTotals;
    recordCount: number;
    demoRecords: number;
    liveRecords: number;
    hasDemoData: boolean;
  };
  byMerchant: MerchantUsageRow[];
  byStore: StoreUsageRow[];
  byPlan: PlanUsageRow[];
  filters: {
    merchants: Array<{ id: string; name: string }>;
    plans: Array<{ code: string; name: string }>;
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function currentMonthRange(): { from: string; to: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = pad(now.getMonth() + 1);
  const day = pad(now.getDate());
  return { from: `${year}-${month}-01`, to: `${year}-${month}-${day}` };
}

const INITIAL_RANGE = currentMonthRange();

function formatStorage(bytes: number): string {
  const mb = 1024 * 1024;
  if (bytes >= 1024 * mb) return `${(bytes / (1024 * mb)).toFixed(1)} GB`;
  if (bytes >= mb) return `${(bytes / mb).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatCount(value: number): string {
  return value.toLocaleString();
}

function SourceBadge({
  demoRecords,
  liveRecords,
}: {
  demoRecords: number;
  liveRecords: number;
}) {
  if (demoRecords === 0 && liveRecords === 0) {
    return <Badge variant="outline">no data</Badge>;
  }
  if (liveRecords === 0) return <Badge variant="warning">demo</Badge>;
  if (demoRecords === 0) return <Badge variant="success">live</Badge>;
  return <Badge variant="warning">demo + live</Badge>;
}

function PercentHint({ percent }: { percent: number | null | undefined }) {
  if (percent === null || percent === undefined) return null;
  const tone =
    percent >= 100
      ? 'text-red-600'
      : percent >= 80
        ? 'text-amber-600'
        : 'text-slate-500';
  return <div className={`text-xs ${tone}`}>{percent}% of plan limit</div>;
}

function MetricCell({
  value,
  percent,
}: {
  value: string;
  percent?: number | null;
}) {
  return (
    <div>
      <div className="tabular-nums">{value}</div>
      {percent !== undefined && <PercentHint percent={percent} />}
    </div>
  );
}

function SummaryCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <Card>
      <CardContent className="pt-5">
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {label}
        </div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">
          {value}
        </div>
      </CardContent>
    </Card>
  );
}

export default function AdminUsagePage() {
  const [merchant, setMerchant] = useState('');
  const [plan, setPlan] = useState('');
  const [from, setFrom] = useState(INITIAL_RANGE.from);
  const [to, setTo] = useState(INITIAL_RANGE.to);
  const [data, setData] = useState<UsageResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (merchant) params.set('organizationId', merchant);
    if (plan) params.set('plan', plan);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const query = params.toString();
    apiFetch<UsageResult>(`/api/v1/admin/usage${query ? `?${query}` : ''}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load usage');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [merchant, plan, from, to]);

  const selectClass =
    'h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300';

  const warnings = data
    ? data.byMerchant.flatMap((row) =>
        row.limitWarnings.map((warning) => ({
          merchant: row,
          warning,
        })),
      )
    : [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Usage</h1>
        <p className="text-sm text-slate-500">
          Platform usage per merchant, store, and plan. AI units count AI
          requests.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-5">
          <div>
            <label
              htmlFor="usage-merchant"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Merchant
            </label>
            <select
              id="usage-merchant"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              className={`${selectClass} w-56`}
            >
              <option value="">All merchants</option>
              {(data?.filters.merchants ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="usage-plan"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Plan
            </label>
            <select
              id="usage-plan"
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              className={`${selectClass} w-44`}
            >
              <option value="">All plans</option>
              {(data?.filters.plans ?? []).map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="usage-from"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              From
            </label>
            <Input
              id="usage-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-40"
            />
          </div>
          <div>
            <label
              htmlFor="usage-to"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              To
            </label>
            <Input
              id="usage-to"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-40"
            />
          </div>
          {(merchant || plan || from || to) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setMerchant('');
                setPlan('');
                setFrom('');
                setTo('');
              }}
            >
              Clear filters
            </Button>
          )}
        </CardContent>
      </Card>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}

      {data?.summary.hasDemoData && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="flex flex-wrap items-center gap-2 pt-5 text-sm text-amber-900">
            <Badge variant="warning">demo</Badge>
            This range includes demo telemetry: {data.summary.demoRecords}{' '}
            demo record(s) and {data.summary.liveRecords} live record(s).
          </CardContent>
        </Card>
      )}

      {!data && loading ? (
        <p className="text-sm text-slate-500">Loading usage...</p>
      ) : !data ? null : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <SummaryCard
              label="API requests"
              value={formatCount(data.summary.totals.apiRequests)}
            />
            <SummaryCard
              label="AI units"
              value={formatCount(data.summary.totals.aiUnits)}
            />
            <SummaryCard
              label="Webhook events"
              value={formatCount(data.summary.totals.webhookEvents)}
            />
            <SummaryCard
              label="Worker jobs"
              value={formatCount(data.summary.totals.workerJobs)}
            />
            <SummaryCard
              label="Storage used"
              value={formatStorage(data.summary.totals.storageBytes)}
            />
          </div>

          {warnings.length > 0 && (
            <Card className="border-amber-200 bg-amber-50">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  Plan limit warnings
                </CardTitle>
                <CardDescription>
                  Merchants at 80% or more of a plan limit.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {warnings.map(({ merchant: row, warning }) => (
                  <div
                    key={`${row.organizationId}-${warning.metric}`}
                    className="flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <Link
                      href={`/admin/merchants/${row.organizationId}`}
                      className="font-medium text-slate-900 underline-offset-2 hover:underline"
                    >
                      {row.organizationName}
                    </Link>
                    <Badge
                      variant={
                        warning.level === 'over' ? 'destructive' : 'warning'
                      }
                    >
                      {warning.message}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Usage by merchant</CardTitle>
              <CardDescription>
                Totals for the selected range and plan limits.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.byMerchant.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No merchants match your filters.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                        <th className="py-2 pr-3 font-medium">Merchant</th>
                        <th className="py-2 pr-3 font-medium">Plan</th>
                        <th className="py-2 pr-3 font-medium">API requests</th>
                        <th className="py-2 pr-3 font-medium">AI units</th>
                        <th className="py-2 pr-3 font-medium">Webhooks</th>
                        <th className="py-2 pr-3 font-medium">Worker jobs</th>
                        <th className="py-2 pr-3 font-medium">Storage</th>
                        <th className="py-2 font-medium">Data</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.byMerchant.map((row) => (
                        <tr key={row.organizationId} className="hover:bg-slate-50">
                          <td className="py-3 pr-3">
                            <Link
                              href={`/admin/merchants/${row.organizationId}`}
                              className="font-medium text-slate-900 underline-offset-2 hover:underline"
                            >
                              {row.organizationName}
                            </Link>
                            <div className="mt-0.5">
                              <Badge
                                variant={statusVariant(row.registrationStatus)}
                              >
                                {prettyLabel(row.registrationStatus)}
                              </Badge>
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            {row.planName ? (
                              <span className="flex items-center gap-1.5">
                                {row.planName}
                                {row.subscriptionStatus && (
                                  <Badge
                                    variant={statusVariant(
                                      row.subscriptionStatus,
                                    )}
                                  >
                                    {prettyLabel(row.subscriptionStatus)}
                                  </Badge>
                                )}
                              </span>
                            ) : (
                              <span className="text-slate-400">none</span>
                            )}
                          </td>
                          <td className="py-3 pr-3">
                            <MetricCell
                              value={formatCount(row.totals.apiRequests)}
                              percent={row.usagePercent.apiRequests}
                            />
                          </td>
                          <td className="py-3 pr-3">
                            <MetricCell
                              value={formatCount(row.totals.aiUnits)}
                              percent={row.usagePercent.aiUnits}
                            />
                          </td>
                          <td className="py-3 pr-3 tabular-nums">
                            {formatCount(row.totals.webhookEvents)}
                          </td>
                          <td className="py-3 pr-3 tabular-nums">
                            {formatCount(row.totals.workerJobs)}
                          </td>
                          <td className="py-3 pr-3">
                            <MetricCell
                              value={formatStorage(row.totals.storageBytes)}
                              percent={row.usagePercent.storage}
                            />
                          </td>
                          <td className="py-3">
                            <SourceBadge
                              demoRecords={row.demoRecords}
                              liveRecords={row.liveRecords}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Usage by store</CardTitle>
                <CardDescription>
                  Totals split by store and platform.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.byStore.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No store usage in this range.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                          <th className="py-2 pr-3 font-medium">Store</th>
                          <th className="py-2 pr-3 font-medium">API requests</th>
                          <th className="py-2 pr-3 font-medium">AI units</th>
                          <th className="py-2 pr-3 font-medium">Webhooks</th>
                          <th className="py-2 pr-3 font-medium">Worker jobs</th>
                          <th className="py-2 pr-3 font-medium">Storage</th>
                          <th className="py-2 font-medium">Data</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.byStore.map((row) => (
                          <tr
                            key={`${row.organizationId}:${row.storeId ?? 'none'}`}
                          >
                            <td className="py-2.5 pr-3">
                              {row.storeId ? (
                                <Link
                                  href={`/admin/stores/${row.storeId}`}
                                  className="font-medium text-slate-900 underline-offset-2 hover:underline"
                                >
                                  {row.storeName ?? 'Store'}
                                </Link>
                              ) : (
                                <span className="text-slate-500">No store</span>
                              )}
                              <div className="text-xs text-slate-500">
                                {row.organizationName}
                                {row.storeDomain ? ` · ${row.storeDomain}` : ''}
                              </div>
                              {row.storeStatus && (
                                <div className="mt-0.5">
                                  <Badge variant={statusVariant(row.storeStatus)}>
                                    {prettyLabel(row.storeStatus)}
                                  </Badge>
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatCount(row.totals.apiRequests)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatCount(row.totals.aiUnits)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatCount(row.totals.webhookEvents)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatCount(row.totals.workerJobs)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatStorage(row.totals.storageBytes)}
                            </td>
                            <td className="py-2.5">
                              <SourceBadge
                                demoRecords={row.demoRecords}
                                liveRecords={row.liveRecords}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Usage by plan</CardTitle>
                <CardDescription>
                  Totals grouped by the merchant's current plan.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.byPlan.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No plan usage in this range.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                          <th className="py-2 pr-3 font-medium">Plan</th>
                          <th className="py-2 pr-3 font-medium">Merchants</th>
                          <th className="py-2 pr-3 font-medium">API requests</th>
                          <th className="py-2 pr-3 font-medium">AI units</th>
                          <th className="py-2 pr-3 font-medium">Webhooks</th>
                          <th className="py-2 pr-3 font-medium">Worker jobs</th>
                          <th className="py-2 pr-3 font-medium">Storage</th>
                          <th className="py-2 font-medium">Data</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.byPlan.map((row) => (
                          <tr key={row.planCode ?? 'none'}>
                            <td className="py-2.5 pr-3 font-medium">
                              {row.planName}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {row.merchantCount}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatCount(row.totals.apiRequests)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatCount(row.totals.aiUnits)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatCount(row.totals.webhookEvents)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatCount(row.totals.workerJobs)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums">
                              {formatStorage(row.totals.storageBytes)}
                            </td>
                            <td className="py-2.5">
                              <SourceBadge
                                demoRecords={row.demoRecords}
                                liveRecords={row.liveRecords}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
