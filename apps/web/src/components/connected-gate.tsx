import Link from 'next/link';
import { Plug } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';

export function ConnectStoreGate({ pageName }: { pageName: string }) {
  return (
    <Card>
      <CardHeader>
        <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900">
          <Plug className="h-4 w-4 text-white" />
        </div>
        <CardTitle>Connect a store to see {pageName}</CardTitle>
        <CardDescription>
          Sales, products, orders, alerts, and approvals are shown only for
          connected stores.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm text-slate-600">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Open Stores and register your store.</li>
          <li>Copy the store API key that is shown once.</li>
          <li>
            From your store server, call{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">
              POST /api/v1/ingest/ping
            </code>{' '}
            with the header{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">
              Authorization: Bearer &lt;apiKey&gt;
            </code>
            .
          </li>
        </ol>
        <Link href="/stores">
          <Button>Go to stores</Button>
        </Link>
      </CardContent>
    </Card>
  );
}
