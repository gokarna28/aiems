'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';

export default function SettingsPage() {
  return (
    <DashboardShell>
      {({ activeOrg }) => (
        <div className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight">Workspace Settings</h1>
          <Card>
            <CardHeader>
              <CardTitle>{activeOrg.name}</CardTitle>
              <CardDescription>
                Organization slug: {activeOrg.slug ?? '—'} · Your role: {activeOrg.role}
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-slate-500">
              Team invitations and granular role permissions are managed through the organization membership foundation.
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
