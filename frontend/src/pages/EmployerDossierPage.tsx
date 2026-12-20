import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import {
  closeDossier,
  createDossier,
  DOSSIER_KINDS,
  fetchDossierApplications,
  fetchMyDossier,
  publishDossier,
  updateDossier,
  type DossierInput,
  type EmployerDossier,
  type RequirementInput,
} from '../api/dossierApi'
import { ApiError, type FieldError } from '../api/http'
import { useAccessToken } from '../auth/useAccessToken'
import { RequirementRules } from '../components/dossier/DossierParts'
import { ErrorSummary } from '../forms/ErrorSummary'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { DossierStatusBadge } from './EmployerDossiersPage'
import { PageSkeleton, TableSkeleton } from '../components/Skeleton'

/**
 * Limits that document-service checks (DossierEndpoints.Validate), by field name without the requirement prefix:
 * they fill the {{min}} and {{max}} of its TOO_LONG and OUT_OF_RANGE messages.
 */
const LIMITS: Record<string, { min?: number; max: number }> = {
  organization: { max: 200 },
  title: { max: 200 },
  description: { max: 4000 },
  name: { max: 120 },
  instructions: { max: 500 },
  maxAgeMonths: { min: 1, max: 120 },
  maxPages: { min: 1, max: 100 },
}

/** A hiring file to start from: the documents most employers in Romania ask for. */
function template(t: (key: string) => string): DossierInput {
  const requirement = (kind: RequirementInput['kind'], extra: Partial<RequirementInput> = {}): RequirementInput => ({
    name: t(`dossiers.kind.${kind}`),
    kind,
    required: true,
    maxAgeMonths: null,
    mustBeValid: false,
    maxPages: null,
    nameMustMatch: false,
    instructions: null,
    ...extra,
  })
  return {
    organization: '',
    title: '',
    description: null,
    deadline: null,
    requirements: [
      requirement('ID_CARD', { mustBeValid: true, nameMustMatch: true }),
      requirement('CV', { maxPages: 2 }),
      requirement('DIPLOMA'),
      requirement('MEDICAL_CERTIFICATE', { maxAgeMonths: 3 }),
      requirement('CRIMINAL_RECORD', { maxAgeMonths: 6 }),
    ],
  }
}

function toInput(d: EmployerDossier): DossierInput {
  return {
    organization: d.organization,
    title: d.title,
    description: d.description,
    deadline: d.deadline,
    requirements: d.requirements.map((r) => ({
      name: r.name,
      kind: r.kind,
      required: r.required,
      maxAgeMonths: r.maxAgeMonths,
      mustBeValid: r.mustBeValid,
      maxPages: r.maxPages,
      nameMustMatch: r.nameMustMatch,
      instructions: r.instructions,
    })),
  }
}

/** /employer/dossiers/new and /employer/dossiers/:id – a draft is edited, a published dossier shows its candidates. */
export function EmployerDossierPage() {
  const { id } = useParams()
  const { t } = useTranslation()
  const token = useAccessToken()
  const { state, reload } = useAsync(
    (signal) => (id ? fetchMyDossier(token, id, signal) : Promise.resolve(null)),
    [token, id],
  )

  if (state.status === 'loading') return <PageSkeleton />
  if (state.status === 'error') return <p role="alert">{t('errors.LOAD_FAILED')}</p>

  const dossier = state.data
  if (dossier === null || dossier.status === 'DRAFT') {
    return <DossierEditor key={dossier?.id ?? 'new'} dossier={dossier} onSaved={reload} />
  }
  return <PublishedDossier dossier={dossier} onChanged={reload} />
}

function DossierEditor({ dossier, onSaved }: { dossier: EmployerDossier | null; onSaved: () => void }) {
  const { t } = useTranslation()
  const token = useAccessToken()
  const navigate = useNavigate()
  const [input, setInput] = useState<DossierInput>(() => (dossier ? toInput(dossier) : template(t)))
  const [errors, setErrors] = useState<FieldError[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const set = (patch: Partial<DossierInput>) => setInput((current) => ({ ...current, ...patch }))
  const setRequirement = (index: number, patch: Partial<RequirementInput>) =>
    set({ requirements: input.requirements.map((r, i) => (i === index ? { ...r, ...patch } : r)) })
  const move = (index: number, by: number) => {
    const list = [...input.requirements]
    const [item] = list.splice(index, 1)
    if (!item) return
    list.splice(index + by, 0, item)
    set({ requirements: list })
  }

  const save = async (andPublish: boolean) => {
    setBusy(true)
    setErrors([])
    setMessage(null)
    try {
      const saved = dossier ? await updateDossier(token, dossier.id, input) : await createDossier(token, input)
      if (andPublish) await publishDossier(token, saved.id)
      if (!dossier || andPublish) {
        void navigate(`/employer/dossiers/${saved.id}`, { replace: !dossier })
        onSaved()
      } else {
        setMessage(t('employer.saved'))
      }
    } catch (e) {
      if (e instanceof ApiError && e.errors.length > 0) setErrors(e.errors)
      else setMessage(t(`errors.${e instanceof ApiError && e.code ? e.code : 'GENERIC'}`, { defaultValue: t('errors.GENERIC') }))
    } finally {
      setBusy(false)
    }
  }

  const labelOf = (field: string) => {
    const match = /^requirements\[(\d+)]\.(\w+)$/.exec(field)
    if (match) return `${t('employer.document')} ${Number(match[1]) + 1} – ${t(`employer.field.${match[2]}`)}`
    return t(`employer.field.${field}`, { defaultValue: field })
  }
  const targetOf = (field: string) => `dossier-${field.replace(/[[\].]/g, '-')}`
  const paramsOf = (field: string) => LIMITS[field.replace(/^requirements\[\d+]\./, '')] ?? {}
  const errorFor = (field: string) => errors.find((e) => e.field === field)

  const fieldProps = (field: string) => {
    const error = errorFor(field)
    return {
      id: targetOf(field),
      'aria-invalid': error ? true : undefined,
      'aria-describedby': error ? `${targetOf(field)}-error` : undefined,
    }
  }
  const fieldMessage = (field: string) => {
    const error = errorFor(field)
    return error ? (
      <p id={`${targetOf(field)}-error`} className="text-sm font-medium text-red-800">
        {t(`errors.${error.code}`, { defaultValue: t('errors.GENERIC'), ...paramsOf(field) })}
      </p>
    ) : null
  }

  return (
    <section className="space-y-8">
      <Link to="/employer" className="text-brand-900 underline">← {t('employer.title')}</Link>
      <div className="max-w-3xl space-y-3">
        <p className="eyebrow">{dossier ? t('employer.status.DRAFT') : t('employer.new')}</p>
        <h1 className="page-title">{dossier ? dossier.title : t('employer.newTitle')}</h1>
        <p className="text-lg text-slate-700">{t('employer.editorIntro')}</p>
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void save(false)
        }}
        className="space-y-6"
      >
        <ErrorSummary errors={errors} labelOf={labelOf} targetOf={targetOf} paramsOf={paramsOf} />

        <fieldset className="card grid gap-4 md:grid-cols-2">
          <legend className="section-title float-left mb-2 w-full">{t('employer.aboutTitle')}</legend>
          <div className="space-y-1">
            <label htmlFor={targetOf('organization')} className="font-medium">{t('employer.field.organization')}</label>
            <input className="input" {...fieldProps('organization')} value={input.organization} autoComplete="organization"
              onChange={(e) => set({ organization: e.target.value })} />
            {fieldMessage('organization')}
          </div>
          <div className="space-y-1">
            <label htmlFor={targetOf('title')} className="font-medium">{t('employer.field.title')}</label>
            <input className="input" {...fieldProps('title')} value={input.title} onChange={(e) => set({ title: e.target.value })} />
            {fieldMessage('title')}
          </div>
          <div className="space-y-1 md:col-span-2">
            <label htmlFor={targetOf('description')} className="font-medium">
              {t('employer.field.description')} <span className="font-normal text-slate-700">({t('form.optional')})</span>
            </label>
            <textarea className="input min-h-24" {...fieldProps('description')} value={input.description ?? ''}
              onChange={(e) => set({ description: e.target.value || null })} />
            {fieldMessage('description')}
          </div>
          <div className="space-y-1">
            <label htmlFor={targetOf('deadline')} className="font-medium">
              {t('employer.field.deadline')} <span className="font-normal text-slate-700">({t('form.optional')})</span>
            </label>
            <input type="date" className="input" {...fieldProps('deadline')} value={input.deadline ?? ''}
              onChange={(e) => set({ deadline: e.target.value || null })} />
            {fieldMessage('deadline')}
          </div>
        </fieldset>

        <section aria-labelledby="req-title" className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="req-title" className="section-title">{t('employer.requirementsTitle')}</h2>
            <span className="text-sm text-slate-700">
              {t('employer.requirementsCount', {
                count: input.requirements.length,
                required: input.requirements.filter((r) => r.required).length,
              })}
            </span>
          </div>
          {fieldMessage('requirements')}
          <ol className="space-y-4">
            {input.requirements.map((r, index) => {
              const field = (name: string) => `requirements[${index}].${name}`
              return (
                <li key={index} className="rounded-surface border border-slate-200 bg-slate-50 p-4">
                  <fieldset className="grid gap-4 md:grid-cols-2">
                    <legend className="mb-2 flex w-full flex-wrap items-center justify-between gap-2 font-semibold">
                      <span>{t('employer.document')} {index + 1}</span>
                    </legend>
                    <div className="space-y-1">
                      <label htmlFor={targetOf(field('name'))} className="font-medium">{t('employer.field.name')}</label>
                      <input className="input" {...fieldProps(field('name'))} value={r.name}
                        onChange={(e) => setRequirement(index, { name: e.target.value })} />
                      {fieldMessage(field('name'))}
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={targetOf(field('kind'))} className="font-medium">{t('employer.field.kind')}</label>
                      <select className="input" {...fieldProps(field('kind'))} value={r.kind}
                        onChange={(e) => setRequirement(index, { kind: e.target.value as RequirementInput['kind'] })}>
                        {DOSSIER_KINDS.map((kind) => (
                          <option key={kind} value={kind}>{t(`dossiers.kind.${kind}`)}</option>
                        ))}
                      </select>
                      {fieldMessage(field('kind'))}
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={targetOf(field('maxAgeMonths'))} className="font-medium">
                        {t('employer.field.maxAgeMonths')} <span className="font-normal text-slate-700">({t('form.optional')})</span>
                      </label>
                      <input type="number" min={1} max={120} inputMode="numeric" className="input" {...fieldProps(field('maxAgeMonths'))}
                        value={r.maxAgeMonths ?? ''}
                        onChange={(e) => setRequirement(index, { maxAgeMonths: e.target.value ? Number(e.target.value) : null })} />
                      {fieldMessage(field('maxAgeMonths'))}
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={targetOf(field('maxPages'))} className="font-medium">
                        {t('employer.field.maxPages')} <span className="font-normal text-slate-700">({t('form.optional')})</span>
                      </label>
                      <input type="number" min={1} max={100} inputMode="numeric" className="input" {...fieldProps(field('maxPages'))}
                        value={r.maxPages ?? ''}
                        onChange={(e) => setRequirement(index, { maxPages: e.target.value ? Number(e.target.value) : null })} />
                      {fieldMessage(field('maxPages'))}
                    </div>
                    <div className="space-y-1 md:col-span-2">
                      <label htmlFor={targetOf(field('instructions'))} className="font-medium">
                        {t('employer.field.instructions')} <span className="font-normal text-slate-700">({t('form.optional')})</span>
                      </label>
                      <input className="input" {...fieldProps(field('instructions'))} value={r.instructions ?? ''}
                        onChange={(e) => setRequirement(index, { instructions: e.target.value || null })} />
                      {fieldMessage(field('instructions'))}
                    </div>
                    <div className="flex flex-wrap gap-x-6 gap-y-2 md:col-span-2">
                      <Check label={t('employer.field.required')} checked={r.required}
                        onChange={(required) => setRequirement(index, { required })} />
                      <Check label={t('employer.field.mustBeValid')} checked={r.mustBeValid}
                        onChange={(mustBeValid) => setRequirement(index, { mustBeValid })} />
                      <Check label={t('employer.field.nameMustMatch')} checked={r.nameMustMatch}
                        onChange={(nameMustMatch) => setRequirement(index, { nameMustMatch })} />
                    </div>
                    <div className="flex flex-wrap gap-2 md:col-span-2">
                      <button type="button" className="btn-ghost" disabled={index === 0} onClick={() => move(index, -1)}>
                        {t('employer.moveUp')}<span className="sr-only"> – {r.name}</span>
                      </button>
                      <button type="button" className="btn-ghost" disabled={index === input.requirements.length - 1} onClick={() => move(index, 1)}>
                        {t('employer.moveDown')}<span className="sr-only"> – {r.name}</span>
                      </button>
                      <button type="button" className="btn-ghost text-red-800"
                        onClick={() => set({ requirements: input.requirements.filter((_, i) => i !== index) })}>
                        {t('employer.removeDocument')}<span className="sr-only"> – {r.name}</span>
                      </button>
                    </div>
                  </fieldset>
                </li>
              )
            })}
          </ol>
          <button
            type="button"
            className="w-full rounded-control border-2 border-dashed border-brand-200 bg-white px-4 py-3 font-semibold text-brand-900 hover:bg-brand-50 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-500"
            onClick={() =>
              set({
                requirements: [
                  ...input.requirements,
                  { name: '', kind: 'OTHER', required: true, maxAgeMonths: null, mustBeValid: false, maxPages: null, nameMustMatch: false, instructions: null },
                ],
              })
            }
          >
            + {t('employer.addDocument')}
          </button>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-secondary" disabled={busy}>
            {busy ? t('common.saving') : t('employer.saveDraft')}
          </button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void save(true)}>
            {t('employer.publish')}
          </button>
          <p className="text-sm text-slate-700">{t('employer.publishHint')}</p>
        </div>
        {message && <p role="status" className="font-medium">{message}</p>}
      </form>
    </section>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2">
      <input type="checkbox" className="size-5 accent-brand-900" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

function PublishedDossier({ dossier, onChanged }: { dossier: EmployerDossier; onChanged: () => void }) {
  const { t } = useTranslation()
  const { date, dateTime } = useLocalized()
  const token = useAccessToken()
  const { state } = useAsync((signal) => fetchDossierApplications(token, dossier.id, signal), [token, dossier.id])
  const [busy, setBusy] = useState(false)
  const publicUrl = `${window.location.origin}/dossiers/${dossier.code}`

  const close = async () => {
    setBusy(true)
    try {
      await closeDossier(token, dossier.id)
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-8">
      <Link to="/employer" className="text-brand-900 underline">← {t('employer.title')}</Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-3xl space-y-3">
          <p className="eyebrow">{dossier.organization}</p>
          <h1 className="page-title">{dossier.title}</h1>
          <p className="flex flex-wrap items-center gap-3 text-slate-700">
            <DossierStatusBadge status={dossier.status} />
            {dossier.deadline && <span>{t('dossiers.deadline', { date: date(dossier.deadline) })}</span>}
          </p>
        </div>
        {dossier.status === 'PUBLISHED' && (
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void close()}>
            {t('employer.close')}
          </button>
        )}
      </div>

      {dossier.status === 'PUBLISHED' && (
        <div className="navy-panel rounded-surface bg-brand-900 p-6 text-white">
          <p className="font-display text-lg font-semibold">{t('employer.shareTitle')}</p>
          <p className="mt-1 break-all text-brand-100">
            <Link to={`/dossiers/${dossier.code}`} className="text-white underline">{publicUrl}</Link>
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={t('employer.submitted')} value={dossier.submittedCount} tone="text-green-900" />
        <Stat label={t('employer.inProgress')} value={dossier.inProgressCount} tone="text-amber-900" />
        <Stat label={t('employer.documents')} value={dossier.requirements.length} tone="text-brand-900" />
      </div>

      <section aria-labelledby="candidates-title" className="space-y-4">
        <h2 id="candidates-title" className="section-title">{t('employer.candidatesTitle')}</h2>
        <p className="text-slate-700">{t('employer.candidatesIntro')}</p>
        {state.status === 'loading' && <TableSkeleton rows={3} />}
        {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
        {state.status === 'success' && state.data.length === 0 && <p className="card">{t('employer.noCandidates')}</p>}
        {state.status === 'success' && state.data.length > 0 && (
          <div className="overflow-x-auto rounded-control border border-slate-200 bg-white">
            <table className="w-full min-w-[40rem] text-left">
              <caption className="sr-only">{t('employer.candidatesTitle')}</caption>
              <thead className="bg-slate-50 text-sm text-slate-700">
                <tr>
                  <th scope="col" className="p-3">{t('employer.candidate')}</th>
                  <th scope="col" className="p-3">{t('employer.sentAt')}</th>
                  <th scope="col" className="p-3">{t('employer.complete')}</th>
                  <th scope="col" className="p-3">{t('employer.agentVerdict')}</th>
                </tr>
              </thead>
              <tbody>
                {state.data.map((a) => (
                  <tr key={a.id} className="border-t border-slate-200">
                    <th scope="row" className="p-3 font-semibold">
                      <Link to={`/employer/applications/${a.id}`} className="text-brand-900 underline">{a.applicantName}</Link>
                    </th>
                    <td className="p-3">{dateTime(a.submittedAt)}</td>
                    <td className="p-3">{a.summary.percent}%</td>
                    <td className="p-3">
                      {a.summary.errorCount === 0 && a.summary.warningCount === 0
                        ? t('employer.verdictClean')
                        : t('employer.verdictIssues', { errors: a.summary.errorCount, warnings: a.summary.warningCount })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="requested-title" className="card space-y-4">
        <h2 id="requested-title" className="section-title">{t('employer.requirementsTitle')}</h2>
        <ol className="space-y-3">
          {dossier.requirements.map((r) => (
            <li key={r.id} className="rounded-surface border border-slate-200 bg-slate-50 p-4">
              <p className="font-semibold">
                {r.position}. {r.name}
                {!r.required && <span className="font-normal text-slate-700"> ({t('form.optional')})</span>}
              </p>
              <p className="text-sm text-slate-700">{t(`dossiers.kind.${r.kind}`)}</p>
              <RequirementRules requirement={r} />
            </li>
          ))}
        </ol>
      </section>
    </section>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="card">
      <p className="text-sm text-slate-700">{label}</p>
      <p className={`font-display text-3xl font-bold ${tone}`}>{value}</p>
    </div>
  )
}
