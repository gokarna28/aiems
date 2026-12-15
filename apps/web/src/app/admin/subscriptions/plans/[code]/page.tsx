'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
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

interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  limits: {
    maxStores: number;
    monthlyAiUnits: number;
    monthlyApiRequests: number;
    maxUsers: number;
    storageMb: number;
    features: string[];
  };
  isActive: boolean;
  subscriberCount: number;
}

interface AdminMe {
  permissions: string[];
}

export default function AdminPlanEditPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;

  const [plan, setPlan] = useState<PlanRow | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceDollars, setPriceDollars] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [maxStores, setMaxStores] = useState('');
  const [maxUsers, setMaxUsers] = useState('');
  const [monthlyAiUnits, setMonthlyAiUnits] = useState('');
  const [monthlyApiRequests, setMonthlyApiRequests] = useState('');
  const [storageMb, setStorageMb] = useState('');
  const [features, setFeatures] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const fillForm = (row: PlanRow) => {
    setName(row.name);
    setDescription(row.description);
    setPriceDollars(String(row.monthlyPriceCents / 100));
    setIsActive(row.isActive);
    setMaxStores(String(row.limits.maxStores));
    setMaxUsers(String(row.limits.maxUsers));
    setMonthlyAiUnits(String(row.limits.monthlyAiUnits));
    setMonthlyApiRequests(String(row.limits.monthlyApiRequests));
    setStorageMb(String(row.limits.storageMb));
    setFeatures(row.limits.features.join(', '));
  };

  useEffect(() => {
    let cancelled = false;
    apiFetch<PlanRow[]>('/api/v1/admin/subscriptions/plans')
      .then((rows) => {
        if (cancelled) return;
        const found = rows.find((row) => row.code === code);
        if (!found) {
          setLoadError('Plan not found');
        } else {
          setPlan(found);
          fillForm(found);
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load plan');
        setLoading(false);
      });
    apiFetch<AdminMe>('/api/v1/admin/me')
      .then((me) => {
        if (!cancelled) setPermissions(me.permissions);
      })
      .catch(() => {
        // View-only if permissions cannot be read.
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  const canManage = permissions.includes('subscriptions:manage');

  const save = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const priceNumber = Number(priceDollars);
      if (!Number.isFinite(priceNumber) || priceNumber < 0) {
        throw new Error('Price must be 0 or more');
      }
      const intFields: Array<[string, string, number]> = [
        ['Stores limit', maxStores, 1],
        ['Team limit', maxUsers, 1],
        ['AI units', monthlyAiUnits, 0],
        ['API requests', monthlyApiRequests, 0],
        ['Storage MB', storageMb, 1],
      ];
      const limits: Record<string, number> = {};
      for (const [label, raw, min] of intFields) {
        const value = Number(raw);
        if (!Number.isInteger(value) || value < min) {
          throw new Error(`${label} must be a whole number of at least ${min}`);
        }
        limits[label] = value;
      }
      await apiFetch(`/api/v1/admin/subscriptions/plans/${code}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          monthlyPriceCents: Math.round(priceNumber * 100),
          isActive,
          limits: {
            maxStores: limits['Stores limit'],
            maxUsers: limits['Team limit'],
            monthlyAiUnits: limits['AI units'],
            monthlyApiRequests: limits['API requests'],
            storageMb: limits['Storage MB'],
            features: features
              .split(',')
              .map((item) => item.trim())
              .filter((item) => item.length > 0),
          },
        }),
      });
      setMessage('Plan saved.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save plan');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500">Loading plan...</p>;
  }

  if (loadError || !plan) {
    return (
      <Card className="border-red-200 bg-red-50">
        <CardContent className="pt-5 text-sm text-red-700">
          {loadError ?? 'Plan not found'}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <Link
          href="/admin/subscriptions"
          className="text-xs text-slate-500 hover:text-slate-900"
        >
          ← Subscriptions
        </Link>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
          {plan.name}
          <Badge variant="outline">{plan.code}</Badge>
          <Badge variant={plan.isActive ? 'success' : 'destructive'}>
            {plan.isActive ? 'active' : 'inactive'}
          </Badge>
        </h1>
        <p className="text-sm text-slate-500">
          {plan.subscriberCount} active subscriber
          {plan.subscriberCount === 1 ? '' : 's'}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Plan details</CardTitle>
          <CardDescription>
            Changes apply to all merchants on this plan right away.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!canManage}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Monthly price (USD)
              </label>
              <Input
                type="number"
                min={0}
                step="1"
                value={priceDollars}
                onChange={(e) => setPriceDollars(e.target.value)}
                disabled={!canManage}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Description
              </label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={!canManage}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Stores limit
              </label>
              <Input
                type="number"
                min={1}
                value={maxStores}
                onChange={(e) => setMaxStores(e.target.value)}
                disabled={!canManage}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Team limit
              </label>
              <Input
                type="number"
                min={1}
                value={maxUsers}
                onChange={(e) => setMaxUsers(e.target.value)}
                disabled={!canManage}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Storage (MB)
              </label>
              <Input
                type="number"
                min={1}
                value={storageMb}
                onChange={(e) => setStorageMb(e.target.value)}
                disabled={!canManage}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                AI units / month
              </label>
              <Input
                type="number"
                min={0}
                value={monthlyAiUnits}
                onChange={(e) => setMonthlyAiUnits(e.target.value)}
                disabled={!canManage}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                API requests / month
              </label>
              <Input
                type="number"
                min={0}
                value={monthlyApiRequests}
                onChange={(e) => setMonthlyApiRequests(e.target.value)}
                disabled={!canManage}
              />
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  disabled={!canManage}
                />
                Plan is active
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Features (comma separated)
            </label>
            <Input
              value={features}
              onChange={(e) => setFeatures(e.target.value)}
              placeholder="dashboard, alerts, daily digest"
              disabled={!canManage}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
          {message && <p className="text-sm text-emerald-700">{message}</p>}

          {canManage ? (
            <div className="flex gap-2">
              <Button disabled={saving} onClick={save}>
                {saving ? 'Saving...' : 'Save plan'}
              </Button>
              <Button
                variant="ghost"
                disabled={saving}
                onClick={() => fillForm(plan)}
              >
                Reset
              </Button>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Your role can view plans but cannot edit them.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
