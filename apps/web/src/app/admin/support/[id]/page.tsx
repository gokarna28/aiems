'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import {
  formatDateTime,
  prettyLabel,
  statusVariant,
  type BadgeTone,
} from '@/lib/admin-format';

interface AdminOption {
  id: string;
  name: string;
  email: string;
  platformRole: string;
}

interface TicketDetail {
  ticket: {
    id: string;
    subject: string;
    description: string;
    priority: string;
    status: string;
    organizationId: string;
    storeId: string | null;
    submittedByUserId: string | null;
    assignedAdminId: string | null;
    createdAt: string;
    updatedAt: string;
  };
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
  };
  store: {
    id: string;
    name: string;
    domain: string;
    platform: string;
    status: string;
  } | null;
  submittedBy: {
    id: string;
    name: string;
    email: string;
  } | null;
  assignedAdmin: {
    id: string;
    name: string;
    email: string;
  } | null;
  notes: Array<{
    id: string;
    note: string;
    isInternal: boolean;
    authorUserId: string | null;
    authorName: string | null;
    authorEmail: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    actorEmail: string | null;
    ipAddress: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
  admins: AdminOption[];
}

interface AdminMe {
  permissions: string[];
}

const TICKET_STATUSES = [
  'open',
  'in_progress',
  'waiting_for_response',
  'resolved',
  'closed',
];

const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'];

function priorityVariant(priority: string): BadgeTone {
  if (priority === 'urgent') return 'destructive';
  if (priority === 'high') return 'warning';
  if (priority === 'normal') return 'outline';
  return 'secondary';
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-800">{children}</dd>
    </div>
  );
}

export default function AdminSupportTicketDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusInput, setStatusInput] = useState('open');
  const [priorityInput, setPriorityInput] = useState('normal');
  const [assigneeInput, setAssigneeInput] = useState('');
  const [saving, setSaving] = useState(false);

  const [noteInput, setNoteInput] = useState('');
  const [isInternal, setIsInternal] = useState(true);
  const [addingNote, setAddingNote] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<TicketDetail>(
        `/api/v1/admin/support-tickets/${encodeURIComponent(id)}`,
      );
      setDetail(data);
      setStatusInput(data.ticket.status);
      setPriorityInput(data.ticket.priority);
      setAssigneeInput(data.ticket.assignedAdminId ?? '');
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load support ticket',
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<TicketDetail>(
      `/api/v1/admin/support-tickets/${encodeURIComponent(id)}`,
    )
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        setStatusInput(data.ticket.status);
        setPriorityInput(data.ticket.priority);
        setAssigneeInput(data.ticket.assignedAdminId ?? '');
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load support ticket',
        );
        setLoading(false);
      });
    apiFetch<AdminMe>('/api/v1/admin/me')
      .then((me) => {
        if (!cancelled) setPermissions(me.permissions);
      })
      .catch(() => {
        // Permissions are optional for viewing; actions stay hidden on failure.
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const canManage = permissions.includes('support:manage');

  const saveChanges = async () => {
    setSaving(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await apiFetch(
        `/api/v1/admin/support-tickets/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: statusInput,
            priority: priorityInput,
            assignedAdminId: assigneeInput || null,
          }),
        },
      );
      setActionMessage('Support ticket updated.');
      await load();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to update ticket',
      );
    } finally {
      setSaving(false);
    }
  };

  const addNote = async (event: React.FormEvent) => {
    event.preventDefault();
    if (noteInput.trim().length === 0) return;
    setAddingNote(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await apiFetch(
        `/api/v1/admin/support-tickets/${encodeURIComponent(id)}/notes`,
        {
          method: 'POST',
          body: JSON.stringify({
            note: noteInput.trim(),
            isInternal,
          }),
        },
      );
      setNoteInput('');
      setActionMessage('Note added.');
      await load();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to add note',
      );
    } finally {
      setAddingNote(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500">Loading support ticket...</p>;
  }

  if (loadError || !detail) {
    return (
      <Card className="border-red-200 bg-red-50">
        <CardContent className="pt-5 text-sm text-red-700">
          {loadError ?? 'Support ticket not found'}
        </CardContent>
      </Card>
    );
  }

  const { ticket, organization, store, submittedBy } = detail;
  const changed =
    statusInput !== ticket.status ||
    priorityInput !== ticket.priority ||
    (assigneeInput || null) !== ticket.assignedAdminId;

  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/admin/support"
          className="text-xs text-slate-500 hover:text-slate-900"
        >
          ← All support tickets
        </Link>
        <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">
          {ticket.subject}
          <Badge variant={statusVariant(ticket.status)}>
            {prettyLabel(ticket.status)}
          </Badge>
          <Badge variant={priorityVariant(ticket.priority)}>
            {prettyLabel(ticket.priority)} priority
          </Badge>
        </h1>
        <p className="text-sm text-slate-500">{organization.name}</p>
      </div>

      {actionMessage && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="pt-5 text-sm text-emerald-800">
            {actionMessage}
          </CardContent>
        </Card>
      )}
      {actionError && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">
            {actionError}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Ticket details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="whitespace-pre-wrap text-sm text-slate-700">
              {ticket.description}
            </p>
            <dl className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
              <Row label="Merchant">
                <Link
                  href={`/admin/merchants/${organization.id}`}
                  className="underline underline-offset-2"
                >
                  {organization.name}
                </Link>
              </Row>
              <Row label="Merchant status">
                <Badge variant={statusVariant(organization.registrationStatus)}>
                  {prettyLabel(organization.registrationStatus)}
                </Badge>
              </Row>
              <Row label="Store">
                {store ? (
                  <Link
                    href={`/admin/stores/${store.id}`}
                    className="underline underline-offset-2"
                  >
                    {store.name}
                  </Link>
                ) : (
                  '—'
                )}
              </Row>
              <Row label="Store domain">{store?.domain ?? '—'}</Row>
              <Row label="Submitted by">
                {submittedBy
                  ? `${submittedBy.name} (${submittedBy.email})`
                  : '—'}
              </Row>
              <Row label="Priority">
                <Badge variant={priorityVariant(ticket.priority)}>
                  {prettyLabel(ticket.priority)}
                </Badge>
              </Row>
              <Row label="Created">
                {formatDateTime(ticket.createdAt)}
              </Row>
              <Row label="Updated">
                {formatDateTime(ticket.updatedAt)}
              </Row>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Status, priority, and assignment</CardTitle>
            <CardDescription>
              Changes are written to the audit log.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {canManage ? (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Status
                  </label>
                  <select
                    value={statusInput}
                    onChange={(e) => setStatusInput(e.target.value)}
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    aria-label="Ticket status"
                  >
                    {TICKET_STATUSES.map((value) => (
                      <option key={value} value={value}>
                        {prettyLabel(value)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Priority
                  </label>
                  <select
                    value={priorityInput}
                    onChange={(e) => setPriorityInput(e.target.value)}
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    aria-label="Ticket priority"
                  >
                    {TICKET_PRIORITIES.map((value) => (
                      <option key={value} value={value}>
                        {prettyLabel(value)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Assigned admin
                  </label>
                  <select
                    value={assigneeInput}
                    onChange={(e) => setAssigneeInput(e.target.value)}
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    aria-label="Assigned admin"
                  >
                    <option value="">Unassigned</option>
                    {detail.admins.map((admin) => (
                      <option key={admin.id} value={admin.id}>
                        {admin.name} ({admin.email})
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  size="sm"
                  disabled={saving || !changed}
                  onClick={saveChanges}
                >
                  {saving ? 'Saving...' : 'Save changes'}
                </Button>
              </>
            ) : (
              <p className="text-xs text-slate-500">
                Your role can view this ticket but cannot change its status,
                priority, assignee, or notes.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Notes</CardTitle>
            <CardDescription>
              Internal notes are visible to platform admins only.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {canManage && (
              <form onSubmit={addNote} className="space-y-2">
                <textarea
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  rows={3}
                  placeholder="Add a note about this ticket"
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  aria-label="New note"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={isInternal}
                      onChange={(e) => setIsInternal(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    Internal note (admins only)
                  </label>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={addingNote || noteInput.trim().length === 0}
                  >
                    {addingNote ? 'Adding...' : 'Add note'}
                  </Button>
                </div>
              </form>
            )}
            {detail.notes.length === 0 ? (
              <p className="text-sm text-slate-500">No notes yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {detail.notes.map((note) => (
                  <div key={note.id} className="py-3">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <Badge variant={note.isInternal ? 'secondary' : 'outline'}>
                        {note.isInternal ? 'internal' : 'shared'}
                      </Badge>
                      <span className="text-xs text-slate-400">
                        {formatDateTime(note.createdAt)}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-slate-700">
                      {note.note}
                    </p>
                    <div className="mt-1 text-xs text-slate-500">
                      {note.authorName ?? 'system'}
                      {note.authorEmail ? ` · ${note.authorEmail}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Audit history</CardTitle>
            <CardDescription>Newest 20 entries</CardDescription>
          </CardHeader>
          <CardContent>
            {detail.auditLogs.length === 0 ? (
              <p className="text-sm text-slate-500">No audit entries yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {detail.auditLogs.map((entry) => (
                  <div key={entry.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <code className="truncate text-xs text-slate-700">
                        {entry.action}
                      </code>
                      <span className="shrink-0 text-xs text-slate-400">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {entry.actorEmail ?? 'system'}
                      {entry.actorRole ? ` · ${entry.actorRole}` : ''}
                      {entry.ipAddress ? ` · ${entry.ipAddress}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
