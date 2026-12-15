'use client';

import React, { useEffect, useState } from 'react';
import { Button, Input } from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import { formatMoney } from '@/lib/admin-format';

interface PlanOption {
  id: string;
  code: string;
  name: string;
  monthlyPriceCents: number;
  isActive: boolean;
}

interface Props {
  organizationId: string;
  subscription: { id: string; planId: string; status: string } | null;
  onUpdated: () => Promise<void> | void;
}

const STATUSES = ['trial', 'active', 'expired', 'cancelled'];
const selectClass =
  'h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300';

export function SubscriptionManager({
  organizationId,
  subscription,
  onUpdated,
}: Props) {
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [planId, setPlanId] = useState(subscription?.planId ?? '');
  const [status, setStatus] = useState(subscription?.status ?? 'trial');
  const [trialDays, setTrialDays] = useState('14');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<PlanOption[]>('/api/v1/admin/subscriptions/plans')
      .then((result) => {
        if (!cancelled) setPlans(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPlansError(err instanceof Error ? err.message : 'Failed to load plans');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const defaultPlanId =
    plans.find((plan) => plan.isActive)?.id ?? plans[0]?.id ?? '';
  const effectivePlanId = planId || defaultPlanId;
  const selectedPlan = plans.find((plan) => plan.id === effectivePlanId);
  const isTrial = status === 'trial';
  const statusOptions = subscription ? STATUSES : ['trial', 'active'];

  const save = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      if (!effectivePlanId) {
        throw new Error('Select a plan first');
      }
      const days = Number(trialDays);
      if (isTrial && (!Number.isInteger(days) || days < 0 || days > 90)) {
        throw new Error('Trial days must be a whole number from 0 to 90');
      }
      if (subscription) {
        await apiFetch(`/api/v1/admin/subscriptions/${subscription.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            planId: effectivePlanId,
            status,
            ...(isTrial ? { trialDays: days } : {}),
          }),
        });
        setMessage('Subscription updated.');
      } else {
        await apiFetch('/api/v1/admin/subscriptions', {
          method: 'POST',
          body: JSON.stringify({
            organizationId,
            planId: effectivePlanId,
            status,
            ...(isTrial ? { trialDays: days } : {}),
          }),
        });
        setMessage('Plan assigned.');
      }
      await onUpdated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save subscription');
    } finally {
      setSaving(false);
    }
  };

  if (plansError) {
    return <p className="text-xs text-red-600">{plansError}</p>;
  }

  return (
    <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {subscription ? 'Change plan or status' : 'Assign a plan'}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs text-slate-500">Plan</label>
          <select
            value={effectivePlanId}
            onChange={(e) => setPlanId(e.target.value)}
            className={selectClass}
            aria-label="Subscription plan"
          >
            {plans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} · {formatMoney(plan.monthlyPriceCents)}/month
                {plan.isActive ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-500">Status</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className={selectClass}
            aria-label="Subscription status"
          >
            {statusOptions.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        {isTrial && (
          <div>
            <label className="mb-1 block text-xs text-slate-500">
              Trial days (counted from today)
            </label>
            <Input
              type="number"
              min={0}
              max={90}
              value={trialDays}
              onChange={(e) => setTrialDays(e.target.value)}
            />
          </div>
        )}
      </div>
      {selectedPlan && !isTrial && (
        <p className="text-xs text-slate-500">
          Setting the status to active starts a fresh 30-day period from today.
        </p>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {message && <p className="text-xs text-emerald-700">{message}</p>}
      <Button size="sm" disabled={saving || plans.length === 0} onClick={save}>
        {saving
          ? 'Saving...'
          : subscription
            ? 'Save subscription'
            : 'Assign plan'}
      </Button>
    </div>
  );
}
