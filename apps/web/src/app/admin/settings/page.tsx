'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Settings, Save } from 'lucide-react';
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
import { formatDateTime, prettyLabel } from '@/lib/admin-format';

interface SettingItem {
  key: string;
  category: string;
  value: Record<string, unknown>;
  updatedAt: string | null;
  updatedByEmail: string | null;
}

interface SettingsResult {
  items: SettingItem[];
}

interface AdminMe {
  permissions: string[];
}

type DraftValue = string | boolean;
type Drafts = Record<string, Record<string, DraftValue>>;

function buildDraft(value: Record<string, unknown>): Record<string, DraftValue> {
  const draft: Record<string, DraftValue> = {};
  for (const [field, raw] of Object.entries(value)) {
    if (typeof raw === 'boolean') draft[field] = raw;
    else if (Array.isArray(raw)) draft[field] = raw.join(', ');
    else if (typeof raw === 'string' || typeof raw === 'number')
      draft[field] = String(raw);
    else draft[field] = JSON.stringify(raw ?? null, null, 2);
  }
  return draft;
}

function buildValue(
  original: Record<string, unknown>,
  draft: Record<string, DraftValue>,
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [field, raw] of Object.entries(original)) {
    const edited = draft[field];
    if (typeof raw === 'boolean') {
      next[field] = Boolean(edited);
    } else if (typeof raw === 'number') {
      const num = Number(edited);
      if (edited === '' || Number.isNaN(num)) {
        throw new Error(`"${prettyLabel(field)}" must be a number`);
      }
      next[field] = num;
    } else if (typeof raw === 'string') {
      next[field] = String(edited ?? '');
    } else if (Array.isArray(raw)) {
      next[field] = String(edited ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
    } else {
      const text = String(edited ?? '').trim();
      try {
        next[field] = text === '' ? null : JSON.parse(text);
      } catch {
        throw new Error(`"${prettyLabel(field)}" must be valid JSON`);
      }
    }
  }
  return next;
}

export default function AdminSettingsPage() {
  const [items, setItems] = useState<SettingItem[]>([]);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingCategory, setSavingCategory] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);

  const loadSettings = async () => {
    const result = await apiFetch<SettingsResult>('/api/v1/admin/settings');
    setItems(result.items);
    const nextDrafts: Drafts = {};
    for (const item of result.items) {
      nextDrafts[item.key] = buildDraft(item.value);
    }
    setDrafts(nextDrafts);
  };

  useEffect(() => {
    let cancelled = false;
    apiFetch<AdminMe>('/api/v1/admin/me')
      .then((me) => {
        if (!cancelled) {
          setCanManage(me.permissions.includes('settings:manage'));
        }
      })
      .catch(() => {
        if (!cancelled) setCanManage(false);
      });
    apiFetch<SettingsResult>('/api/v1/admin/settings')
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        const nextDrafts: Drafts = {};
        for (const item of result.items) {
          nextDrafts[item.key] = buildDraft(item.value);
        }
        setDrafts(nextDrafts);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load platform settings',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = Array.from(new Set(items.map((item) => item.category)));

  const setField = (
    settingKey: string,
    field: string,
    value: DraftValue,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [settingKey]: { ...prev[settingKey], [field]: value },
    }));
    setNotice(null);
  };

  const handleSave = async (category: string) => {
    const categoryItems = items.filter((item) => item.category === category);
    setSavingCategory(category);
    setError(null);
    setNotice(null);
    try {
      const settings = categoryItems.map((item) => ({
        key: item.key,
        category: item.category,
        value: buildValue(item.value, drafts[item.key] ?? {}),
      }));
      await apiFetch('/api/v1/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ settings }),
      });
      await loadSettings();
      setNotice(`${prettyLabel(category)} settings saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSavingCategory(null);
    }
  };

  const renderField = (
    settingKey: string,
    field: string,
    original: unknown,
    edited: DraftValue | undefined,
  ) => {
    const id = `${settingKey}-${field}`;
    const label = prettyLabel(field);
    const disabled = !canManage;

    if (typeof original === 'boolean') {
      return (
        <label key={field} htmlFor={id} className="flex items-center gap-2 text-sm">
          <input
            id={id}
            type="checkbox"
            checked={Boolean(edited)}
            disabled={disabled}
            onChange={(e) => setField(settingKey, field, e.target.checked)}
            className="h-4 w-4 rounded border-slate-300"
          />
          <span className="font-medium">{label}</span>
        </label>
      );
    }

    if (typeof original === 'number') {
      return (
        <div key={field}>
          <label htmlFor={id} className="block text-sm font-medium mb-1">
            {label}
          </label>
          <Input
            id={id}
            type="number"
            value={String(edited ?? '')}
            disabled={disabled}
            onChange={(e) => setField(settingKey, field, e.target.value)}
          />
        </div>
      );
    }

    if (typeof original === 'string' || Array.isArray(original)) {
      return (
        <div key={field}>
          <label htmlFor={id} className="block text-sm font-medium mb-1">
            {label}
            {Array.isArray(original) && (
              <span className="ml-1 text-xs font-normal text-slate-400">
                (comma separated)
              </span>
            )}
          </label>
          <Input
            id={id}
            value={String(edited ?? '')}
            disabled={disabled}
            onChange={(e) => setField(settingKey, field, e.target.value)}
          />
        </div>
      );
    }

    return (
      <div key={field}>
        <label htmlFor={id} className="block text-sm font-medium mb-1">
          {label}
        </label>
        <textarea
          id={id}
          value={String(edited ?? '')}
          disabled={disabled}
          onChange={(e) => setField(settingKey, field, e.target.value)}
          rows={3}
          className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:bg-slate-50"
        />
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        <Link
          href="/admin/settings"
          className="border-b-2 border-slate-900 px-3 py-2 text-sm font-medium text-slate-900"
        >
          General settings
        </Link>
        <Link
          href="/admin/settings/ai"
          className="border-b-2 border-transparent px-3 py-2 text-sm font-medium text-slate-500 transition-colors hover:text-slate-900"
        >
          AI configuration
        </Link>
      </div>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Platform settings</h1>
        <p className="text-sm text-slate-500">
          Global configuration for the platform. Changes are recorded in the
          audit log.
        </p>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}
      {notice && (
        <Card className="border-green-200 bg-green-50">
          <CardContent className="pt-5 text-sm text-green-700">{notice}</CardContent>
        </Card>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading platform settings...</p>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="pt-5 text-sm text-slate-500">
            No platform settings found. Run the database seed to create the
            default settings.
          </CardContent>
        </Card>
      ) : (
        categories.map((category) => {
          const categoryItems = items.filter((item) => item.category === category);
          return (
            <Card key={category}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Settings className="h-5 w-5" />
                  {prettyLabel(category).replace(/\b\w/g, (c) => c.toUpperCase())}
                </CardTitle>
                <CardDescription>
                  {categoryItems.length} setting
                  {categoryItems.length !== 1 ? 's' : ''} in this category
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {categoryItems.map((item) => (
                  <div key={item.key} className="space-y-3 rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-medium">{item.key}</div>
                        <div className="text-xs text-slate-500">
                          Updated {formatDateTime(item.updatedAt)}
                          {item.updatedByEmail && ` by ${item.updatedByEmail}`}
                        </div>
                      </div>
                      <Badge variant="secondary">{item.category}</Badge>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {Object.entries(item.value).map(([field, raw]) =>
                        renderField(
                          item.key,
                          field,
                          raw,
                          drafts[item.key]?.[field],
                        ),
                      )}
                    </div>
                  </div>
                ))}
                {canManage && (
                  <Button
                    onClick={() => handleSave(category)}
                    disabled={savingCategory === category}
                  >
                    <Save className="h-4 w-4 mr-2" />
                    {savingCategory === category ? 'Saving...' : 'Save changes'}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
