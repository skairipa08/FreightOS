import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { driverBaseStatusSchema, driverInputSchema, driverPageSchema, driverQuerySchema, driverSchema, driverStatusSchema,
  type DriverQuery } from '@freightos/contracts';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/shell/app-shell';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { StatusBadge, Toast } from '@/components/ui/feedback';
import { FilterBar } from '@/components/ui/filter-bar';
import { FormField } from '@/components/ui/form-field';
import { AssetAssignments } from './asset-assignments';
import { ApiError } from './api-client';
import { useDocumentsApi } from './documents-api';
import { useDocumentsCopy } from './documents-copy';
import { useOperationsCopy } from './operations-copy';
import { formText, operationKey, OperationPager, OperationResult, OperationTable, queryPath, type OperationContext } from './operations-ui';

const defaults = driverQuerySchema.parse({});

export function Drivers(context: OperationContext) {
  const request = useWorkspaceRequest();
  const { organization, userId, expire } = context;
  const { t, label } = useOperationsCopy();
  const [filters, setFilters] = useState<DriverQuery>(defaults);
  const [dialog, setDialog] = useState<string | null>(null);
  const [notice, setNotice] = useState(false);
  const key = operationKey(userId, organization.id);
  const canManage = organization.role === 'OWNER' || organization.role === 'ADMIN';
  const list = useQuery({ queryKey: [...key, 'drivers', filters], queryFn: ({ signal }) =>
    request(queryPath('/drivers', filters), driverPageSchema, { organizationId: organization.id, signal }) });
  const data = list.data;

  return <section>
    <PageHeader title={label('drivers')} actions={canManage && <Button onClick={() => { setNotice(false); setDialog('new'); }}>
      <Plus size={17} aria-hidden="true" />{label('newDriver')}</Button>} />
    <FilterBar className="private-filter-bar"><form className="private-actions private-filters operation-filters" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setFilters(driverQuerySchema.parse({ search: formText(form, 'search') || undefined, archived: form.get('archived'),
        status: form.get('status') || undefined, sort: form.get('sort') }));
    }}>
      <FormField label={label('driverSearch')}><input name="search" type="search" maxLength={80} /></FormField>
      <FormField label={t.status}><select name="status"><option value="">{label('all')}</option>
        {driverStatusSchema.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></FormField>
      <FormField label={label('archiveFilter')}><select name="archived"><option value="false">{t.active}</option><option value="true">{t.archived}</option></select></FormField>
      <FormField label={t.order}><select name="sort"><option value="name">{label('fullName')}</option><option value="newest">{t.newest}</option></select></FormField>
      <Button className="secondary" type="submit">{t.search}</Button>
    </form></FilterBar>
    {notice && <Toast>{label('saved')}</Toast>}
    <OperationResult pending={list.isPending} error={list.error} retry={() => list.error instanceof ApiError && list.error.status === 401 ? expire() : void list.refetch()}
      empty={data?.items.length === 0} />
    {data && <>
      {data.items.length > 0 && <OperationTable title={label('drivers')} items={data.items} fields={[
        { id: 'name', label: label('fullName'), render: d => <strong>{d.firstName} {d.lastName}</strong> },
        { id: 'license', label: label('licenseClass'), render: d => d.licenseClass },
        { id: 'status', label: t.status, render: d => <StatusBadge muted={!!d.archivedAt || d.status === 'OUT_OF_SERVICE'}>{d.archivedAt ? t.archived : label(d.status)}</StatusBadge> },
        { id: 'trip', label: label('activeTrip'), render: d => d.activeTrip ? d.activeTrip.reference + ' · ' + d.activeTrip.plate : '—' },
        { id: 'actions', label: t.actions, render: d => <Button className="secondary" onClick={() => { setNotice(false); setDialog(d.id); }}>{label('details')}</Button> },
      ]} />}
      <OperationPager {...data} change={page => setFilters(value => ({ ...value, page }))} />
    </>}
    {dialog && <DriverDialog key={dialog} context={context} id={dialog === 'new' ? undefined : dialog} canManage={canManage}
      close={() => setDialog(null)} saved={created => { setNotice(true); if (created) setDialog(created); }} />}
  </section>;
}

function DriverDialog({ context, id, canManage, close, saved }: {
  context: OperationContext; id?: string; canManage: boolean; close: () => void; saved: (id?: string) => void;
}) {
  const request = useWorkspaceRequest();
  const router = useRouter();
  const { t, label, locale, errorText } = useOperationsCopy();
  const [mode, setMode] = useState<'detail' | 'edit' | 'archive'>(id ? 'detail' : 'edit');
  const [invalid, setInvalid] = useState(false);
  const client = useQueryClient();
  const organizationId = context.organization.id;
  const key = operationKey(context.userId, organizationId);
  const path = '/drivers' + (id ? '/' + id : '');
  const detail = useQuery({ queryKey: [...key, 'drivers', id], enabled: !!id, queryFn: ({ signal }) =>
    request(path, driverSchema, { organizationId, signal }) });
  const driver = detail.data;
  const save = useMutation({ mutationFn: (body: unknown) =>
    request(path, driverSchema, { organizationId, method: id ? 'PATCH' : 'POST', body }),
    onSuccess: async row => {
      client.setQueryData([...key, 'drivers', row.id], row);
      await client.invalidateQueries({ queryKey: key });
      setMode('detail');
      saved(id ? undefined : row.id);
    },
    onError: error => { if (error instanceof ApiError && error.status === 401) context.expire(); },
  });

  function change(next: typeof mode) { save.reset(); setInvalid(false); setMode(next); }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const shift = ['shiftFrom', 'shiftUntil'].map(key => formText(form, key));
    const input = driverInputSchema.safeParse({
      shiftWindow: shift.some(Boolean) ? shift.map(value => value && value + ':00.000Z') : [],
      firstName: formText(form, 'firstName'), lastName: formText(form, 'lastName'),
      workEmail: formText(form, 'workEmail') || null, workPhone: formText(form, 'workPhone') || null,
      licenseClass: formText(form, 'licenseClass'), licenseExpires: formText(form, 'licenseExpires') || null,
      status: form.get('status'),
    });
    setInvalid(!input.success);
    if (input.success) save.mutate(input.data);
  }

  const title = mode === 'edit' ? label(id ? 'editDriver' : 'newDriver') : driver ? driver.firstName + ' ' + driver.lastName : label('details');
  return <Dialog open drawer visibleTitle onOpenChange={open => { if (!open && !save.isPending) close(); }}
    title={title} className="private-workspace private-dialog" closeLabel={t.close}>
    {id && <OperationResult pending={detail.isPending} error={detail.error} retry={() => void detail.refetch()} />}
    {invalid && <p role="alert">{t.bad}</p>}
    {save.error && <p role="alert">{errorText(save.error)}</p>}
    {mode === 'edit' && <form className="private-panel private-form" autoComplete="off" onSubmit={submit}>
      <div className="operations-form-grid">
        <FormField label={label('firstName')}><input name="firstName" required maxLength={80} defaultValue={driver?.firstName} /></FormField>
        <FormField label={label('lastName')}><input name="lastName" required maxLength={80} defaultValue={driver?.lastName} /></FormField>
        <FormField label={label('licenseClass')}><input name="licenseClass" required maxLength={24} defaultValue={driver?.licenseClass} /></FormField>
        <FormField label="Vardiya başlangıcı (UTC)"><input type="datetime-local" name="shiftFrom" defaultValue={driver?.shiftWindow?.[0]?.slice(0, 16)} /></FormField>
        <FormField label="Vardiya sonu (UTC)"><input type="datetime-local" name="shiftUntil" defaultValue={driver?.shiftWindow?.[1]?.slice(0, 16)} /></FormField>
        <FormField label={label('licenseExpires')}><input name="licenseExpires" type="date" defaultValue={driver?.licenseExpires ?? undefined} /></FormField>
        <FormField label={label('workEmail')}><input name="workEmail" type="email" maxLength={254} defaultValue={driver?.workEmail ?? undefined} /></FormField>
        <FormField label={label('workPhone')}><input name="workPhone" type="tel" maxLength={32} defaultValue={driver?.workPhone ?? undefined} /></FormField>
        <FormField label={t.status}><select name="status" defaultValue={driver?.baseStatus ?? 'AVAILABLE'}>
          {driverBaseStatusSchema.options.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></FormField>
      </div>
      <div className="private-actions"><Button className="secondary" disabled={save.isPending} onClick={id ? () => change('detail') : close}>{t.cancel}</Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? t.loading : t.save}</Button></div>
    </form>}
    {mode === 'detail' && driver && <section className="private-panel operations-detail">
      <p><StatusBadge muted={!!driver.archivedAt}>{driver.archivedAt ? t.archived : label(driver.status)}</StatusBadge></p>
      <dl>{[
        [label('licenseClass'), driver.licenseClass],
        ['Vardiya (UTC)', driver.shiftWindow?.map(value => value.slice(0, 16).replace('T', ' ')).join(' → ') || '—'],
        [label('licenseExpires'), driver.licenseExpires ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(driver.licenseExpires)) : '—'],
        [label('workEmail'), driver.workEmail ?? '—'], [label('workPhone'), driver.workPhone ?? '—'],
        [label('activeTrip'), driver.activeTrip?.reference ?? '—'],
      ].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      {canManage && !driver.archivedAt && <div className="private-actions">
        <Button className="secondary" onClick={() => change('edit')}>{t.edit}</Button>
        <Button className="secondary" onClick={() => change('archive')}>{t.archive}</Button>
      </div>}
      <div className="private-actions">
        <Button
          type="button"
          className="secondary"
          data-testid="driver-open-smart-rest"
          onClick={() =>
            router.push(
              context.demo
                ? '/app/routes'
                : `/private-workspace?view=routes&organization=${encodeURIComponent(organizationId)}`,
            )
          }
        >
          Akıllı Mola &amp; Yakıt Planla (TR)
        </Button>
      </div>
      <AssetAssignments context={context} filter={{ driverId: driver.id }} />
      <DriverDocumentCompliance context={context} driverId={driver.id} />
    </section>}
    {mode === 'archive' && <section className="private-panel"><p>{label('archiveDriverConfirm')}</p>
      <div className="private-actions"><Button className="secondary" disabled={save.isPending} onClick={() => change('detail')}>{t.cancel}</Button>
        <Button disabled={save.isPending} onClick={() => save.mutate({ archived: true })}>{t.archive}</Button></div>
    </section>}
  </Dialog>;
}

function DriverDocumentCompliance({ context, driverId }: { context: OperationContext; driverId: string }) {
  const request = useWorkspaceRequest();
  const docsApi = useDocumentsApi(request);
  const { d, tr, labelOrKey } = useDocumentsCopy();
  const router = useRouter();
  const orgId = context.organization.id;
  const today = new Date().toISOString().slice(0, 10);

  const docsQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'driver-docs', driverId],
    queryFn: ({ signal }) => docsApi.listDocuments(orgId, { entityKind: 'DRIVER', entityId: driverId, limit: 20 }, signal),
  });

  const evalQuery = useQuery({
    queryKey: [...operationKey(context.userId, orgId), 'driver-compliance', driverId],
    queryFn: () =>
      docsApi.evaluateRequirements(orgId, {
        todayUtc: today,
        plannedTransportDate: today,
        driverId,
        adrRequired: true,
      }),
  });

  function openArchiveUpload() {
    const qs = new URLSearchParams({ docTab: 'archive', docEntityKind: 'DRIVER', docEntityId: driverId, docCategory: 'DRIVER_LICENSE' });
    if (context.demo) router.push(`/app/documents?${qs.toString()}`);
    else {
      qs.set('view', 'documents');
      qs.set('organization', orgId);
      router.push(`/private-workspace?${qs.toString()}`);
    }
  }

  return (
    <section className="operations-history" data-testid="driver-documents-panel">
      <div className="private-section-head">
        <h2>{d('tabCompliance')}</h2>
        {context.organization.role !== 'VIEWER' && (
          <Button className="secondary" type="button" onClick={openArchiveUpload}>{d('uploadDocument')}</Button>
        )}
      </div>
      {evalQuery.data && (
        <div className="docs-compliance-box">
          <p>
            <StatusBadge muted={evalQuery.data.overallStatus !== 'COMPLIANT_VERIFIED'}>
              {labelOrKey(evalQuery.data.overallStatus)}
            </StatusBadge>
          </p>
          <ul className="account-records">
            {evalQuery.data.items.filter(i => i.scopeKind === 'DRIVER').map((item, idx) => (
              <li key={item.ruleKey + idx}>
                <div>
                  <strong>{d(item.requiredCategory)}</strong> · {labelOrKey(item.complianceStatus)}
                  <p className="finance-meta">{tr('Geçerlilik:', 'Valid until:', 'Gültig bis:')} {item.validUntil ?? '—'}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {docsQuery.data && docsQuery.data.items.length > 0 && (
        <ul className="account-records" style={{ marginTop: 8 }}>
          {docsQuery.data.items.map(doc => (
            <li key={doc.id}>
              <div>
                <strong>{doc.title}</strong> ({d(doc.category)}) · {labelOrKey(doc.verificationStatus)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
