'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';

export default function ApprovalsPage() {
  return (
    <DashboardShell>
      {({ activeOrg }) => (
        <div className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight">Approvals</h1>
          <Card>
            <CardHeader>
              <CardTitle>Approval workflow inbox</CardTitle>
              <CardDescription>
                Sensitive AI-proposed store actions for {activeOrg.name} require explicit approval here before execution.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-slate-500">
              No pending action proposals.
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
