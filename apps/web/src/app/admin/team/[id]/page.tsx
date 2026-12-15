'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { ArrowLeft, Users, ShieldCheck, Trash2 } from 'lucide-react';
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

interface TeamMember {
  userId: string;
  name: string | null;
  email: string | null;
  role: string;
  joinedAt: string | null;
}

interface TeamDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  members: TeamMember[];
}

export default function AdminTeamDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const organizationId = searchParams.get('organizationId') ?? '';
  const [teamId, setTeamId] = useState<string>('');
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    params.then((p) => setTeamId(p.id));
  }, [params]);

  useEffect(() => {
    if (!teamId || !organizationId) return;

    const fetchTeam = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await apiFetch<TeamDetail>(`/api/v1/admin/teams/${teamId}?organizationId=${organizationId}`);
        setTeam(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load team');
      } finally {
        setLoading(false);
      }
    };

    fetchTeam();
  }, [teamId, organizationId]);

  const handleDeleteTeam = async () => {
    if (!confirm('Delete this team? This cannot be undone.')) return;
    
    try {
      await apiFetch(`/api/v1/admin/teams/${teamId}?organizationId=${organizationId}`, {
        method: 'DELETE',
      });
      router.push('/admin/team');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete team');
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!confirm('Remove this member from the team?')) return;
    
    try {
      await apiFetch(`/api/v1/admin/teams/${teamId}/members/${userId}?organizationId=${organizationId}`, {
        method: 'DELETE',
      });
      // Refresh team data
      const data = await apiFetch<TeamDetail>(`/api/v1/admin/teams/${teamId}?organizationId=${organizationId}`);
      setTeam(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member');
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500">Loading team details...</p>;
  }

  if (error || !team) {
    return (
      <div className="space-y-4">
        <Link href="/admin/team">
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Teams
          </Button>
        </Link>
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">
            {error ?? 'Team not found'}
          </CardContent>
        </Card>
      </div>
    );
  }

  const filteredMembers = team.members.filter((m) =>
    search === '' ||
    m.name?.toLowerCase().includes(search.toLowerCase()) ||
    m.email?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link href="/admin/team">
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Teams
          </Button>
        </Link>
        <Button variant="destructive" size="sm" onClick={handleDeleteTeam}>
          <Trash2 className="h-4 w-4 mr-2" />
          Delete Team
        </Button>
      </div>

      <div>
        <h1 className="text-2xl font-bold tracking-tight">{team.name}</h1>
        <p className="text-sm text-slate-500 mt-1">
          Slug: {team.slug} · {team.members.length} member{team.members.length !== 1 ? 's' : ''}
          {team.description && ` · ${team.description}`}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Team Members
          </CardTitle>
          <CardDescription>
            Members of this team and their roles in the organization.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-4">
            <Input
              placeholder="Search members..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="max-w-md"
            />
          </div>

          {filteredMembers.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No members found.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredMembers.map((member) => (
                <div key={member.userId} className="flex items-center justify-between py-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 text-sm font-medium">
                      {member.name?.charAt(0) ?? '?'}
                    </div>
                    <div>
                      <div className="font-medium">{member.name ?? 'Unknown'}</div>
                      <div className="text-sm text-slate-500">{member.email ?? 'No email'}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={member.role === 'admin' ? 'default' : 'secondary'}>
                      {member.role}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemoveMember(member.userId)}
                    >
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" />
            Team Details
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <div className="text-slate-500">Created</div>
            <div className="font-medium">{new Date(team.createdAt).toLocaleString()}</div>
          </div>
          <div>
            <div className="text-slate-500">Last updated</div>
            <div className="font-medium">{new Date(team.updatedAt).toLocaleString()}</div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
