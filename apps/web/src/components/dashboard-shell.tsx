'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  Box,
  CheckSquare,
  CreditCard,
  LayoutDashboard,
  Lock,
  LogOut,
  Plug,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
} from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, cn } from '@aiem/ui';
import { authClient } from '@/lib/auth-client';
import { apiFetch } from '@/lib/api-client';
import {
  hasConnectedStore,
  type WorkspaceSummary,
} from '@/lib/workspace';

export interface OrganizationItem {
  id: string;
  name: string;
  slug: string | null;
  role: string;
}

export interface DashboardShellContext {
  activeOrg: OrganizationItem;
  organizations: OrganizationItem[];
  summary: WorkspaceSummary | null;
  summaryLoaded: boolean;
  connected: boolean;
  refreshSummary: () => void;
}

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/stores', label: 'Stores', icon: Store },
  { href: '/products', label: 'Products', icon: Box, requiresStore: true },
  { href: '/orders', label: 'Orders', icon: ShoppingCart, requiresStore: true },
  { href: '/alerts', label: 'Alerts', icon: Bell, requiresStore: true },
  { href: '/approvals', label: 'Approvals', icon: CheckSquare, requiresStore: true },
  { href: '/subscription', label: 'Subscription', icon: CreditCard },
  { href: '/billing', label: 'Billing', icon: Receipt },
  { href: '/integration', label: 'Integration', icon: Plug },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function DashboardShell({
  children,
}: {
  children: (ctx: DashboardShellContext) => React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const [orgs, setOrgs] = useState<OrganizationItem[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>('');
  const [loadingOrgs, setLoadingOrgs] = useState(true);
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [orgError, setOrgError] = useState<string | null>(null);
  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [summaryLoaded, setSummaryLoaded] = useState(false);

  useEffect(() => {
    if (!isPending && !session?.user) {
      router.replace('/login');
    }
  }, [isPending, session, router]);

  useEffect(() => {
    if (!session?.user) return;
    apiFetch<OrganizationItem[]>('/api/v1/organizations')
      .then((list) => {
        setOrgs(list);
        const stored =
          typeof window !== 'undefined'
            ? window.localStorage.getItem('aiem_active_org')
            : null;
        const chosen =
          list.find((o) => o.id === stored) ?? list[0] ?? null;
        if (chosen) {
          setActiveOrgId(chosen.id);
        }
      })
      .catch(() => {
        setOrgs([]);
      })
      .finally(() => setLoadingOrgs(false));
  }, [session?.user]);

  const refreshSummary = useCallback(() => {
    if (!activeOrgId) return;
    apiFetch<WorkspaceSummary>('/api/v1/workspace/summary', {
      organizationId: activeOrgId,
    })
      .then((data) => setSummary(data))
      .catch(() => setSummary(null))
      .finally(() => setSummaryLoaded(true));
  }, [activeOrgId]);

  useEffect(() => {
    refreshSummary();
  }, [refreshSummary]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrgError(null);
    try {
      const created = await apiFetch<OrganizationItem>('/api/v1/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: orgName, slug: orgSlug }),
      });
      setOrgs((prev) => [...prev, created]);
      setSummary(null);
      setSummaryLoaded(false);
      setActiveOrgId(created.id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('aiem_active_org', created.id);
      }
      setOrgName('');
      setOrgSlug('');
    } catch (err) {
      setOrgError(err instanceof Error ? err.message : 'Failed to create organization');
    }
  };

  if (isPending || !session?.user || loadingOrgs) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading workspace...
      </div>
    );
  }

  const activeOrg = orgs.find((o) => o.id === activeOrgId) ?? orgs[0];
  const connected = hasConnectedStore(summary);

  if (!activeOrg) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Create your organization</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateOrg} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Organization name
                </label>
                <Input
                  value={orgName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOrgName(val);
                    setOrgSlug(
                      val
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-|-$/g, ''),
                    );
                  }}
                  placeholder="Acme Commerce"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Workspace slug
                </label>
                <Input
                  value={orgSlug}
                  onChange={(e) => setOrgSlug(e.target.value)}
                  placeholder="acme-commerce"
                  required
                />
              </div>
              {orgError && (
                <p className="text-xs text-red-600">{orgError}</p>
              )}
              <Button type="submit" className="w-full">
                Create workspace
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-64 flex-col border-r border-slate-200 bg-white">
        <div className="border-b border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <span className="text-base font-bold tracking-tight">AIEM</span>
            <Badge variant="secondary">Merchant</Badge>
          </div>
          <select
            aria-label="Active organization"
            value={activeOrg.id}
            onChange={(e) => {
              setSummary(null);
              setSummaryLoaded(false);
              setActiveOrgId(e.target.value);
              window.localStorage.setItem('aiem_active_org', e.target.value);
            }}
            className="mt-3 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-medium"
          >
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.role})
              </option>
            ))}
          </select>
          <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                connected ? 'bg-emerald-500' : 'bg-slate-300',
              )}
            />
            {summaryLoaded
              ? connected
                ? 'Store connected'
                : 'No connected store'
              : 'Checking store...'}
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            const locked = Boolean(item.requiresStore) && !connected;

            if (locked) {
              return (
                <Link
                  key={item.href}
                  href="/stores"
                  title="Connect a store to unlock this page"
                  className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-slate-400 hover:bg-slate-50 hover:text-slate-500"
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                  <Lock className="ml-auto h-3.5 w-3.5" />
                </Link>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3">
          <div className="mb-2 truncate px-2 text-xs text-slate-500">
            {session.user.email}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2"
            onClick={async () => {
              await authClient.signOut();
              router.replace('/login');
            }}
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </aside>

      <main className="flex-1 p-8">
        {children({
          activeOrg,
          organizations: orgs,
          summary,
          summaryLoaded,
          connected,
          refreshSummary,
        })}
      </main>
    </div>
  );
}
