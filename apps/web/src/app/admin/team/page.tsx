'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Users, ShieldCheck, Eye } from 'lucide-react';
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

interface Team {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  memberCount: number;
}

interface TeamListResult {
  items: Team[];
  total: number;
  totalPages: number;
}

export default function AdminTeamPage() {
  const [organizationId, setOrganizationId] = useState('');
  const [search, setSearch] = useState('');
  const [teams, setTeams] = useState<Team[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTeams = async () => {
    if (!organizationId) {
      setError('Please enter an organization ID');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        organizationId,
        page: String(page),
        pageSize: '20',
      });
      if (search) params.set('search', search);

      const data = await apiFetch<TeamListResult>(`/api/v1/admin/teams?${params.toString()}`);
      setTeams(data.items);
      setTotalPages(data.totalPages > 0 ? data.totalPages : 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load teams');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!organizationId) return;
    
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          organizationId,
          page: String(page),
          pageSize: '20',
        });
        if (search) params.set('search', search);
        
        const data = await apiFetch<TeamListResult>(`/api/v1/admin/teams?${params.toString()}`);
        if (!cancelled) {
          setTeams(data.items);
          setTotalPages(data.totalPages > 0 ? data.totalPages : 1);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load teams');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    
    return () => { cancelled = true; };
  }, [organizationId, page, search]);

  const handleSearch = () => {
    setPage(1);
    fetchTeams();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Team Management</h1>
        <p className="text-sm text-slate-500 mt-1">
          Manage teams within merchant organizations. Teams help organize staff and permissions for stores and products.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            Teams by Organization
          </CardTitle>
          <CardDescription>
            Enter an organization ID to view its teams. Teams show member roles and permissions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-3">
            <Input
              placeholder="Organization ID"
              value={organizationId}
              onChange={(e) => setOrganizationId(e.target.value)}
              className="flex-1 max-w-md"
            />
            <Input
              placeholder="Search teams..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 max-w-xs"
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
            <Button onClick={handleSearch} disabled={loading}>
              {loading ? 'Loading...' : 'Search'}
            </Button>
          </div>

          {error && (
            <div className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-600">
              {error}
            </div>
          )}

          {teams.length > 0 ? (
            <div className="mt-6 space-y-3">
              {teams.map((team) => (
                <div
                  key={team.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 p-4 hover:bg-slate-50"
                >
                  <div className="flex items-center gap-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900 text-white">
                      <Users className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="font-medium">{team.name}</div>
                      <div className="text-sm text-slate-500">
                        slug: {team.slug}
                        {team.description && ` · ${team.description}`}
                      </div>
                    </div>
                    <Badge variant="secondary">{team.memberCount} members</Badge>
                  </div>
                  <Link href={`/admin/team/${team.id}?organizationId=${organizationId}`}>
                    <Button variant="outline" size="sm">
                      <Eye className="h-4 w-4 mr-2" />
                      View Details
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-6 text-center py-8 text-sm text-slate-500">
              {organizationId ? 'No teams found for this organization.' : 'Enter an organization ID to view teams.'}
            </div>
          )}

          {totalPages > 1 && (
            <div className="mt-6 flex items-center justify-between">
              <Button
                variant="outline"
                onClick={() => setPage(Math.max(1, page - 1))}
                disabled={page === 1}
              >
                Previous
              </Button>
              <span className="text-sm text-slate-500">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="outline"
                onClick={() => setPage(Math.min(totalPages, page + 1))}
                disabled={page === totalPages}
              >
                Next
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" />
            Team Roles
          </CardTitle>
          <CardDescription>
            Available roles for team members
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium">Admin</span>
                <Badge>Full access</Badge>
              </div>
              <p className="mt-1 text-sm text-slate-500">Can manage team members and settings</p>
            </div>
            <div className="rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium">Member</span>
                <Badge variant="secondary">Standard</Badge>
              </div>
              <p className="mt-1 text-sm text-slate-500">Basic access to team resources</p>
            </div>
            <div className="rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium">Viewer</span>
                <Badge variant="outline">Read only</Badge>
              </div>
              <p className="mt-1 text-sm text-slate-500">Can view but not modify</p>
            </div>
            <div className="rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <span className="font-medium">Guest</span>
                <Badge variant="outline">Limited</Badge>
              </div>
              <p className="mt-1 text-sm text-slate-500">Limited access for external users</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
