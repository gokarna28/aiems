'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  KeyRound,
  PlugZap,
  Power,
  PowerOff,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  cn,
} from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, prettyLabel } from '@/lib/admin-format';

type BadgeTone = 'success' | 'destructive' | 'secondary' | 'warning' | 'outline';

interface ProviderMetadata {
  id: string;
  displayName: string;
  capabilities: {
    textGeneration: boolean;
    toolCalling: boolean;
    structuredOutput: boolean;
    modelListing: boolean;
  };
}

interface AiConfig {
  provider: string;
  availableProviders: ProviderMetadata[];
  model: string;
  enabled: boolean;
  apiKeyConfigured: boolean;
  apiKeyMasked: string | null;
  apiKeyUpdatedAt: string | null;
  connectionStatus: 'untested' | 'success' | 'failed';
  connectionError: string | null;
  lastTestErrorCode: string | null;
  lastTestDurationMs: number | null;
  lastTestedAt: string | null;
  lastConnectedAt: string | null;
  updatedAt: string | null;
  updatedByEmail: string | null;
  encryptionConfigured: boolean;
}

interface ModelOption {
  id: string;
  displayName: string;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
}

interface ModelsResponse {
  provider: string;
  configuredModel: string;
  models: ModelOption[];
}

interface ConnectionTestResponse {
  success: boolean;
  code: string | null;
  message: string;
  provider: string;
  model: string;
  httpStatus: number | null;
  durationMs: number;
  failedStage: 'model_access' | 'generation' | null;
  lastTestedAt: string;
  lastConnectedAt: string | null;
}

function formatDuration(durationMs: number | null): string {
  if (durationMs === null || !Number.isFinite(durationMs)) return '—';
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  return `${(durationMs / 1000).toFixed(1)} s`;
}

function failedStageLabel(stage: ConnectionTestResponse['failedStage']): string | null {
  if (stage === 'model_access') return 'Model access check';
  if (stage === 'generation') return 'Generation check';
  return null;
}

interface AdminMe {
  permissions: string[];
}

function connectionBadge(status: AiConfig['connectionStatus']): {
  label: string;
  variant: BadgeTone;
} {
  if (status === 'success') return { label: 'Connection verified', variant: 'success' };
  if (status === 'failed') return { label: 'Connection failed', variant: 'destructive' };
  return { label: 'Not tested', variant: 'secondary' };
}

export default function AdminAiSettingsPage() {
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [provider, setProvider] = useState('gemini');
  const [model, setModel] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [models, setModels] = useState<ModelOption[]>([]);

  const [busy, setBusy] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<ConnectionTestResponse | null>(null);

  const applyConfig = (next: AiConfig) => {
    setConfig(next);
    setProvider(next.provider);
    setModel(next.model);
  };

  const loadConfig = async () => {
    const [nextConfig, me] = await Promise.all([
      apiFetch<AiConfig>('/api/v1/admin/ai/config'),
      apiFetch<AdminMe>('/api/v1/admin/me').catch(
        (): AdminMe => ({ permissions: [] }),
      ),
    ]);
    applyConfig(nextConfig);
    setCanManage(me.permissions.includes('settings:manage'));
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch<AiConfig>('/api/v1/admin/ai/config'),
      apiFetch<AdminMe>('/api/v1/admin/me').catch(
        (): AdminMe => ({ permissions: [] }),
      ),
    ])
      .then(([nextConfig, me]) => {
        if (cancelled) return;
        applyConfig(nextConfig);
        setCanManage(me.permissions.includes('settings:manage'));
        setError(null);
      })
      .catch((err: unknown) => {
        setCanManage(false);
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load AI configuration',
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

  const runAction = async (
    action: string,
    work: () => Promise<void>,
  ) => {
    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(null);
    }
  };

  const patchConfig = async (
    patch: { provider?: string; model?: string; enabled?: boolean },
    successMessage: string,
  ) => {
    await runAction('config', async () => {
      const next = await apiFetch<AiConfig>('/api/v1/admin/ai/config', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      applyConfig(next);
      setNotice(successMessage);
    });
  };

  const handleSaveConfiguration = () => {
    const modelChanged = Boolean(
      config && model.trim() !== config.model,
    );
    return patchConfig(
      {
        provider,
        model: model.trim(),
        enabled: modelChanged ? false : (config?.enabled ?? false),
      },
      modelChanged
        ? 'AI configuration saved and AI disabled. Test the connection with the new model before enabling AI.'
        : 'AI configuration saved.',
    );
  };

  const handleSaveApiKey = () =>
    runAction('api-key', async () => {
      if (!apiKeyInput.trim()) {
        throw new Error('Enter a Gemini API key first.');
      }
      const next = await apiFetch<AiConfig>('/api/v1/admin/ai/api-key', {
        method: 'PUT',
        body: JSON.stringify({ apiKey: apiKeyInput.trim() }),
      });
      applyConfig(next);
      setApiKeyInput('');
      setModels([]);
      setTestResult(null);
      setNotice(
        config?.apiKeyConfigured
          ? 'Gemini API key replaced. Test the connection again.'
          : 'Gemini API key saved. Test the connection to verify it.',
      );
    });

  const handleRemoveApiKey = () => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        'Remove the saved Gemini API key? AI will be disabled until a new key is saved.',
      )
    ) {
      return;
    }
    void runAction('api-key', async () => {
      const next = await apiFetch<AiConfig>('/api/v1/admin/ai/api-key', {
        method: 'DELETE',
      });
      applyConfig(next);
      setApiKeyInput('');
      setModels([]);
      setTestResult(null);
      setNotice('Gemini API key removed and AI disabled.');
    });
  };

  const handleTestConnection = () =>
    runAction('test', async () => {
      const result = await apiFetch<ConnectionTestResponse>(
        '/api/v1/admin/ai/test-connection',
        { method: 'POST', body: JSON.stringify({}) },
      );
      setTestResult(result);
      await loadConfig();
      if (result.success) {
        setNotice(result.message);
      } else {
        setError(result.message);
      }
    });

  const handleLoadModels = () =>
    runAction('models', async () => {
      const result = await apiFetch<ModelsResponse>('/api/v1/admin/ai/models');
      setModels(result.models);
      if (result.models.length === 0) {
        setNotice('Gemini returned no models that support content generation.');
      } else {
        setNotice(`Loaded ${result.models.length} Gemini models.`);
      }
    });

  if (loading) {
    return (
      <div className="space-y-5">
        <SettingsTabs active="ai" />
        <p className="text-sm text-slate-500">Loading AI configuration...</p>
      </div>
    );
  }

  const connBadge = connectionBadge(config?.connectionStatus ?? 'untested');

  return (
    <div className="space-y-5">
      <SettingsTabs active="ai" />

      <div>
        <h1 className="text-2xl font-bold tracking-tight">AI configuration</h1>
        <p className="text-sm text-slate-500">
          Configure the platform AI provider, credentials, and model. Changes
          are recorded in the audit log without secret values.
        </p>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="flex items-start gap-2 pt-5 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </CardContent>
        </Card>
      )}
      {notice && (
        <Card className="border-green-200 bg-green-50">
          <CardContent className="flex items-start gap-2 pt-5 text-sm text-green-700">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </CardContent>
        </Card>
      )}
      {config && !config.encryptionConfigured && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="flex items-start gap-2 pt-5 text-sm text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              AI credential encryption is not configured on the server. Set
              AI_CREDENTIALS_ENCRYPTION_KEY to a 64-character hex key before
              saving credentials. See .env.example.
            </span>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bot className="h-5 w-5" />
              Provider and model
            </CardTitle>
            <CardDescription>
              Gemini is the first supported provider. The model ID can be
              replaced without a code change.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label htmlFor="ai-provider" className="mb-1 block text-sm font-medium">
                AI provider
              </label>
              <select
                id="ai-provider"
                value={provider}
                disabled={!canManage}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:bg-slate-50"
              >
                {(config?.availableProviders ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName}
                  </option>
                ))}
                {config && config.availableProviders.length === 0 && (
                  <option value="gemini">Google Gemini</option>
                )}
              </select>
            </div>

            <div>
              <label htmlFor="ai-model" className="mb-1 block text-sm font-medium">
                Gemini model ID
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="ai-model"
                  value={model}
                  disabled={!canManage}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="gemini-3.8-flash"
                  className="font-mono text-sm"
                />
                <Button
                  variant="outline"
                  onClick={handleLoadModels}
                  disabled={!canManage || !config?.apiKeyConfigured || busy !== null}
                >
                  <RefreshCw className={cn('mr-2 h-4 w-4', busy === 'models' && 'animate-spin')} />
                  {busy === 'models' ? 'Loading...' : 'Load models'}
                </Button>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Load models from Gemini to see which IDs support content
                generation with the saved key.
              </p>
              {models.length > 0 && (
                <select
                  aria-label="Available Gemini models"
                  value={models.some((m) => m.id === model) ? model : ''}
                  disabled={!canManage}
                  onChange={(e) => {
                    if (e.target.value) setModel(e.target.value);
                  }}
                  className="mt-2 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:bg-slate-50"
                >
                  <option value="">Select from available models...</option>
                  {models.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.displayName} ({item.id})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                onClick={handleSaveConfiguration}
                disabled={!canManage || busy !== null || !model.trim()}
              >
                <Save className="mr-2 h-4 w-4" />
                {busy === 'config' ? 'Saving...' : 'Save configuration'}
              </Button>
              <Button
                variant="outline"
                onClick={handleTestConnection}
                disabled={
                  !canManage ||
                  !config?.apiKeyConfigured ||
                  busy !== null
                }
              >
                <PlugZap className="mr-2 h-4 w-4" />
                {busy === 'test' ? 'Testing...' : 'Test connection'}
              </Button>
              {config?.enabled ? (
                <Button
                  variant="outline"
                  onClick={() =>
                    patchConfig(
                      { enabled: false },
                      'AI disabled.',
                    )
                  }
                  disabled={!canManage || busy !== null}
                >
                  <PowerOff className="mr-2 h-4 w-4" />
                  Disable AI
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() =>
                    patchConfig(
                      { enabled: true },
                      'AI enabled.',
                    )
                  }
                  disabled={
                    !canManage ||
                    !config?.apiKeyConfigured ||
                    config?.connectionStatus !== 'success' ||
                    busy !== null
                  }
                  title={
                    config?.connectionStatus === 'success'
                      ? undefined
                      : 'Test the connection successfully before enabling AI.'
                  }
                >
                  <Power className="mr-2 h-4 w-4" />
                  Enable AI
                </Button>
              )}
            </div>

            {testResult && (
              <div
                className={cn(
                  'rounded-lg border p-3 text-sm',
                  testResult.success
                    ? 'border-green-200 bg-green-50 text-green-700'
                    : 'border-red-200 bg-red-50 text-red-700',
                )}
              >
                <div className="font-medium">
                  {testResult.success
                    ? 'Connection test passed'
                    : 'Connection test failed'}
                </div>
                <div className="mt-1">{testResult.message}</div>
                <div className="mt-1 text-xs opacity-80">
                  Provider: {prettyLabel(testResult.provider)} · Model:{' '}
                  {testResult.model} · Duration: {formatDuration(testResult.durationMs)} · Tested{' '}
                  {formatDateTime(testResult.lastTestedAt)}
                  {testResult.lastConnectedAt &&
                    ` · Last success ${formatDateTime(testResult.lastConnectedAt)}`}
                  {testResult.failedStage &&
                    ` · Failed at: ${failedStageLabel(testResult.failedStage)}`}
                  {testResult.code && ` · Error code: ${testResult.code}`}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              API credentials
            </CardTitle>
            <CardDescription>
              The key is encrypted on the server and never returned to this page.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Saved credential
              </div>
              {config?.apiKeyConfigured ? (
                <div className="mt-1 space-y-1">
                  <div className="font-mono text-base">{config.apiKeyMasked}</div>
                  <div className="text-xs text-slate-500">
                    Configured {formatDateTime(config.apiKeyUpdatedAt)}
                  </div>
                </div>
              ) : (
                <div className="mt-1 text-slate-500">No API key configured</div>
              )}
            </div>

            <div>
              <label htmlFor="ai-api-key" className="mb-1 block text-sm font-medium">
                {config?.apiKeyConfigured ? 'Replace API key' : 'Gemini API key'}
              </label>
              <Input
                id="ai-api-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKeyInput}
                disabled={!canManage}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  config?.apiKeyConfigured
                    ? 'Enter a new API key'
                    : 'Paste the Gemini API key'
                }
              />
              <p className="mt-1 text-xs text-slate-500">
                Stored encrypted with AES-256-GCM. It is not written to browser
                storage.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                onClick={handleSaveApiKey}
                disabled={!canManage || busy !== null || !apiKeyInput.trim()}
              >
                <KeyRound className="mr-2 h-4 w-4" />
                {busy === 'api-key'
                  ? 'Saving...'
                  : config?.apiKeyConfigured
                    ? 'Replace API key'
                    : 'Save API key'}
              </Button>
              {config?.apiKeyConfigured && (
                <Button
                  variant="outline"
                  onClick={handleRemoveApiKey}
                  disabled={!canManage || busy !== null}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Remove API key
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>AI status</CardTitle>
          <CardDescription>
            Connection status only shows success after a real Gemini test.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                AI status
              </dt>
              <dd className="mt-1">
                <Badge variant={config?.enabled ? 'success' : 'secondary'}>
                  {config?.enabled ? 'Enabled' : 'Disabled'}
                </Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Provider
              </dt>
              <dd className="mt-1 font-medium">
                {config?.availableProviders.find((p) => p.id === config.provider)
                  ?.displayName ?? prettyLabel(config?.provider ?? 'gemini')}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Selected model
              </dt>
              <dd className="mt-1 font-mono">{config?.model ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Credentials
              </dt>
              <dd className="mt-1">
                <Badge variant={config?.apiKeyConfigured ? 'success' : 'warning'}>
                  {config?.apiKeyConfigured ? 'Configured' : 'Not configured'}
                </Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Connection test
              </dt>
              <dd className="mt-1 space-y-1">
                <Badge variant={connBadge.variant}>{connBadge.label}</Badge>
                {config?.connectionError && (
                  <div className="text-xs text-red-600">
                    {config.connectionError}
                  </div>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Last test attempt
              </dt>
              <dd className="mt-1">{formatDateTime(config?.lastTestedAt ?? null)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Last successful connection test
              </dt>
              <dd className="mt-1">{formatDateTime(config?.lastConnectedAt ?? null)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Response duration
              </dt>
              <dd className="mt-1">{formatDuration(config?.lastTestDurationMs ?? null)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Configuration status
              </dt>
              <dd className="mt-1">
                <Badge
                  variant={
                    config?.apiKeyConfigured && config?.encryptionConfigured
                      ? 'success'
                      : 'warning'
                  }
                >
                  {config?.apiKeyConfigured && config?.encryptionConfigured
                    ? 'Configured'
                    : 'Incomplete'}
                </Badge>
              </dd>
            </div>
            {config?.connectionStatus === 'failed' && config?.lastTestErrorCode && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Last error category
                </dt>
                <dd className="mt-1 font-mono text-xs">{config.lastTestErrorCode}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Last configuration update
              </dt>
              <dd className="mt-1">
                {formatDateTime(config?.updatedAt ?? null)}
                {config?.updatedByEmail && (
                  <span className="block text-xs text-slate-500">
                    by {config.updatedByEmail}
                  </span>
                )}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}

function SettingsTabs({ active }: { active: 'general' | 'ai' }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-slate-200">
      <Link
        href="/admin/settings"
        className={cn(
          'border-b-2 px-3 py-2 text-sm font-medium transition-colors',
          active === 'general'
            ? 'border-slate-900 text-slate-900'
            : 'border-transparent text-slate-500 hover:text-slate-900',
        )}
      >
        General settings
      </Link>
      <Link
        href="/admin/settings/ai"
        className={cn(
          'border-b-2 px-3 py-2 text-sm font-medium transition-colors',
          active === 'ai'
            ? 'border-slate-900 text-slate-900'
            : 'border-transparent text-slate-500 hover:text-slate-900',
        )}
      >
        AI configuration
      </Link>
    </div>
  );
}
