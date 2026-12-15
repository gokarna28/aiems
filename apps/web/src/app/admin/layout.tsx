'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BadgeCheck,
  BellRing,
  Building2,
  CreditCard,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, cn } from '@aiem/ui';
import { authClient } from '@/lib/auth-client';
import { apiFetch } from '@/lib/api-client';

type GateState = 'checking' | 'allowed' | 'denied';

interface AdminMe {
  userId: string;
  email: string;
  name: string;
  platformRole: string;
  permissions: string[];
}

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  ready: boolean;
}> = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard, ready: true },
  { href: '/admin/merchants', label: 'Merchants', icon: Building2, ready: true },
  { href: '/admin/stores', label: 'Stores', icon: Store, ready: true },
  {
    href: '/admin/integration-requests',
    label: 'Integration requests',
    icon: Plug,
    ready: false,
  },
  {
    href: '/admin/subscriptions',
    label: 'Subscriptions',
    icon: CreditCard,
    ready: true,
  },
  { href: '/admin/usage', label: 'Usage', icon: Activity, ready: false },
  { href: '/admin/support', label: 'Support', icon: LifeBuoy, ready: false },
  {
    href: '/admin/announcements',
    label: 'Announcements',
    icon: BellRing,
    ready: false,
  },
  { href: '/admin/team', label: 'Team', icon: ShieldCheck, ready: false },
  { href: '/admin/audit-logs', label: 'Audit logs', icon: ScrollText, ready: false },
  { href: '/admin/settings', label: 'Platform settings', icon: Settings, ready: false },
];

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const [state, setState] = useState<GateState>('checking');
  const [me, setMe] = useState<AdminMe | null>(null);
  const isLoginRoute = pathname === '/admin/login';

  useEffect(() => {
    if (isLoginRoute || isPending) return;
    if (!session?.user) {
      router.replace('/admin/login');
      return;
    }
    let cancelled = false;
    apiFetch<AdminMe>('/api/v1/admin/me')
      .then((data) => {
        if (cancelled) return;
        setMe(data);
        setState('allowed');
      })
      .catch(() => {
        if (!cancelled) setState('denied');
      });
    return () => {
      cancelled = true;
    };
  }, [isLoginRoute, isPending, session?.user, router]);

  if (isLoginRoute) {
    return <>{children}</>;
  }

  if (isPending || state === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Checking admin access...
      </div>
    );
  }

  if (!session?.user) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Admin sign in required</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <p>Your session ended. Please sign in again.</p>
            <Link href="/admin/login">
              <Button>Go to admin sign in</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (state === 'denied') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>No platform admin access</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-slate-600">
            <p>
              You are signed in as <strong>{session.user.email}</strong>, but this
              account is not an active platform admin.
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={async () => {
                  await authClient.signOut();
                  router.replace('/admin/login');
                }}
              >
                Sign out
              </Button>
              <Link href="/dashboard">
                <Button variant="ghost">Merchant dashboard</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100">
      <div className="flex min-h-screen">
        <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
          <div className="border-b border-slate-200 p-4">
            <div className="flex items-center justify-between">
              <span className="text-base font-bold tracking-tight">AIEM</span>
              <Badge variant="default">Admin</Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">Platform operations</p>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto p-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (item.href !== '/admin' && pathname.startsWith(`${item.href}/`));
              if (!item.ready) {
                return (
                  <div
                    key={item.href}
                    className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-slate-400"
                    title="Arrives in a later phase"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </span>
                    <span className="text-[10px] font-medium uppercase tracking-wide">
                      Soon
                    </span>
                  </div>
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
            <div className="truncate px-2 text-xs text-slate-500">
              {session.user.email}
            </div>
            <div className="mt-1 flex items-center gap-1 px-2 text-xs text-slate-500">
              <BadgeCheck className="h-3.5 w-3.5" />
              {me?.platformRole ?? 'admin'}
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 w-full justify-start gap-2"
              onClick={async () => {
                await authClient.signOut();
                router.replace('/admin/login');
              }}
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:px-6">
            <div className="flex items-center gap-2 md:hidden">
              <span className="text-sm font-bold tracking-tight">AIEM</span>
              <Badge variant="default">Admin</Badge>
            </div>
            <div className="hidden text-sm text-slate-500 md:block">
              Internal platform console
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden text-xs text-slate-500 sm:inline">
                {session.user.email}
              </span>
              <Badge variant="secondary">{me?.platformRole ?? 'admin'}</Badge>
              <Button
                variant="ghost"
                size="sm"
                className="gap-2 md:hidden"
                onClick={async () => {
                  await authClient.signOut();
                  router.replace('/admin/login');
                }}
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </header>

          <main className="flex-1 px-4 py-6 md:px-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
