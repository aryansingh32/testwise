import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api, can } from '../lib/api';
import { Button, ErrorBox, Field, Select, Textarea } from './ui';

export function IncidentForm({ onSaved }: { onSaved: () => void }) {
  const [draft, setDraft] = useState({ title: '', description: '', severity: 'SEV3', type: 'outage', affectedServices: '' });
  const save = useMutation({
    mutationFn: () => api('/v1/admin/enterprise/incidents', { method: 'POST', json: { ...draft, affectedServices: draft.affectedServices.split(',').map(value => value.trim()).filter(Boolean) } }),
    onSuccess: onSaved,
  });
  return <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (!save.isPending) save.mutate(); }}>
    <Field label="Title"><input required maxLength={200} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></Field>
    <Field label="Description"><Textarea required maxLength={2000} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></Field>
    <Field label="Severity"><Select value={draft.severity} onChange={event => setDraft({ ...draft, severity: event.target.value })}>{['SEV1','SEV2','SEV3','SEV4'].map(value => <option key={value}>{value}</option>)}</Select></Field>
    <Field label="Type"><Select value={draft.type} onChange={event => setDraft({ ...draft, type: event.target.value })}>{['outage','degradation','security','data','performance','payment','fraud'].map(value => <option key={value}>{value}</option>)}</Select></Field>
    <Field label="Affected services (comma-separated)"><input maxLength={1000} value={draft.affectedServices} onChange={event => setDraft({ ...draft, affectedServices: event.target.value })} /></Field>
    {save.error && <ErrorBox error={save.error} />}
    <Button type="submit" disabled={save.isPending || !can('incidents.write')}>{save.isPending ? 'Creating…' : 'Create incident'}</Button>
  </form>;
}

export function IncidentStatus({ id, status, onSaved }: { id: string; status: string; onSaved: (status: string) => void }) {
  const save = useMutation({ mutationFn: (next: string) => api(`/v1/admin/enterprise/incidents/${encodeURIComponent(id)}`, { method: 'PATCH', json: { status: next } }), onSuccess: (_, next) => onSaved(next) });
  return <div className="space-y-3"><Field label="Status"><Select value={status} disabled={save.isPending || !can('incidents.write')} onChange={event => save.mutate(event.target.value)}>{['open','investigating','mitigating','resolved','closed'].map(value => <option key={value}>{value}</option>)}</Select></Field>{save.error && <ErrorBox error={save.error} />}</div>;
}
