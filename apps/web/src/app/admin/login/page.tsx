'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@aiem/ui';
import { authClient } from '@/lib/auth-client';
import { apiFetch } from '@/lib/api-client';

interface AdminMe {
  userId: string;
  email: string;
  name: string;
  platformRole: string;
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authClient.signIn.email({ email, password });
      if (res.error) throw new Error(res.error.message);

      try {
        await apiFetch<AdminMe>('/api/v1/admin/me');
      } catch (err) {
        await authClient.signOut();
        const message =
          err instanceof Error ? err.message : 'Access denied';
        if (
          message.includes('Authentication required') ||
          message.includes('401')
        ) {
          throw new Error(
            'Session could not be verified by the API. Please try again.',
          );
        }
        throw new Error('This account does not have platform admin access.');
      }
      router.replace('/admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Platform admin sign in</CardTitle>
          <CardDescription>
            Internal AIEM operations console. Admin accounts are issued by a
            super admin. There is no public admin sign-up.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Admin email
              </label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Password
              </label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                required
              />
            </div>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Checking access...' : 'Sign in'}
            </Button>
          </form>
          <p className="mt-4 text-center text-xs text-slate-500">
            Merchant?{' '}
            <Link href="/login" className="font-medium text-slate-900 underline">
              Use the merchant sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}