import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchAllRequestTypes, saveRequestType, type RequestTypeInput } from '../api/caseApi'
import { ApiError, type FieldError } from '../api/http'
import type { FormData, FormSchema, RequestType } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { DynamicForm } from '../forms/DynamicForm'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { TableSkeleton } from '../components/Skeleton'

const TEMPLATE: RequestTypeInput = {
  code: 'NEW_REQUEST_TYPE',
  name: { ro: 'Denumire', en: 'Name' },
  description: { ro: 'Descriere', en: 'Description' },
  department: 'URBANISM',
  slaDays: 30,
  fee: 0,
  processKey: 'civicCase',
  requiresApproval: true,
  formSchema: {
    fields: [{ name: 'address', type: 'TEXT', required: true, label: { ro: 'Adresa', en: 'Address' } }],
  },
  requiredDocuments: [
    {
      code: 'ID_CARD',
      required: true,
      maxSizeMb: 10,
      acceptedTypes: ['application/pdf', 'image/jpeg', 'image/png'],
      label: { ro: 'Act de identitate', en: 'Identity document' },
    },
  ],
  active: true,
}

/** Admins manage request types without a deployment (ADR 0004): a JSON editor with a live form preview. */
export function AdminRequestTypesPage() {
  const { t } = useTranslation()
  const { text } = useLocalized()
  const token = useAccessToken()
  const { state, reload } = useAsync((signal) => fetchAllRequestTypes(token, signal), [token])
  const [editing, setEditing] = useState<{ json: string; isNew: boolean } | null>(null)

  const edit = (type: RequestType) => setEditing({ json: JSON.stringify(type, null, 2), isNew: false })

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="page-title">{t('admin.title')}</h1>
        <Link to="/admin/audit" className="text-brand-900 underline">
          {t('audit.title')}
        </Link>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setEditing({ json: JSON.stringify(TEMPLATE, null, 2), isNew: true })}
        >
          {t('admin.newType')}
        </button>
      </div>

      {state.status === 'loading' && <TableSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse bg-white text-left">
            <caption className="sr-only">{t('admin.title')}</caption>
            <thead>
              <tr className="border-b-2 border-slate-300">
                <th scope="col" className="p-3">{t('admin.code')}</th>
                <th scope="col" className="p-3">{t('admin.name')}</th>
                <th scope="col" className="p-3">{t('admin.department')}</th>
                <th scope="col" className="p-3">{t('services.deadline')}</th>
                <th scope="col" className="p-3">{t('admin.active')}</th>
                <th scope="col" className="p-3"><span className="sr-only">{t('admin.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {state.data.map((type) => (
                <tr key={type.code} className="border-b border-slate-200">
                  <td className="p-3 font-mono text-sm">{type.code}</td>
                  <td className="p-3">{text(type.name)}</td>
                  <td className="p-3">{type.department}</td>
                  <td className="p-3">{t('services.days', { count: type.slaDays })}</td>
                  <td className="p-3">{type.active ? t('common.yes') : t('common.no')}</td>
                  <td className="p-3">
                    <button type="button" className="text-brand-900 underline" onClick={() => edit(type)}>
                      {t('admin.edit')}
                      <span className="sr-only"> {text(type.name)}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <RequestTypeEditor
          key={editing.json}
          initialJson={editing.json}
          isNew={editing.isNew}
          token={token}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
    </section>
  )
}

function RequestTypeEditor(props: {
  initialJson: string
  isNew: boolean
  token: string
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const [json, setJson] = useState(props.initialJson)
  const [errors, setErrors] = useState<FieldError[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [preview, setPreview] = useState<FormData>({})

  let parsed: RequestTypeInput | null = null
  let parseError: string | null = null
  try {
    parsed = JSON.parse(json) as RequestTypeInput
  } catch (e) {
    parseError = e instanceof Error ? e.message : String(e)
  }
  const schema: FormSchema | null = parsed?.formSchema?.fields ? parsed.formSchema : null

  const save = async () => {
    if (!parsed) return
    setErrors([])
    setMessage(null)
    try {
      await saveRequestType(props.token, parsed, props.isNew)
      props.onSaved()
    } catch (e) {
      if (e instanceof ApiError && e.errors.length > 0) setErrors(e.errors)
      else setMessage(t(`errors.${e instanceof ApiError ? e.code : 'GENERIC'}`, { defaultValue: t('errors.GENERIC') }))
    }
  }

  return (
    <div className="card space-y-4">
      <h2 className="text-xl font-semibold">{props.isNew ? t('admin.newType') : t('admin.editType')}</h2>
      <p className="text-sm text-slate-600">{t('admin.editorHelp')}</p>

      {(errors.length > 0 || message) && (
        <div role="alert" className="rounded border-2 border-red-700 bg-red-50 p-4 text-red-800">
          {message}
          {errors.length > 0 && (
            <ul className="list-disc pl-6 font-mono text-sm">
              {errors.map((e) => (
                <li key={`${e.field}-${e.code}`}>
                  {e.field}: {e.code}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <label htmlFor="type-json" className="mb-1 block font-medium">
            {t('admin.definition')}
          </label>
          <textarea
            id="type-json"
            className="input h-[32rem] font-mono text-sm"
            spellCheck={false}
            value={json}
            onChange={(e) => setJson(e.target.value)}
            aria-invalid={parseError ? true : undefined}
            aria-describedby={parseError ? 'type-json-error' : undefined}
          />
          {parseError && (
            <p id="type-json-error" className="mt-1 text-sm text-red-800">
              {t('admin.invalidJson')}: {parseError}
            </p>
          )}
        </div>
        <div>
          <h3 className="mb-1 font-medium">{t('admin.preview')}</h3>
          <div className="rounded border border-dashed border-slate-400 p-4">
            {schema ? (
              <DynamicForm
                schema={schema}
                values={preview}
                errors={[]}
                onChange={(name, value) => setPreview((p) => ({ ...p, [name]: value }))}
              />
            ) : (
              <p>—</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex gap-3">
        <button type="button" className="btn-primary" disabled={!parsed} onClick={() => void save()}>
          {t('admin.save')}
        </button>
        <button type="button" className="btn-secondary" onClick={props.onClose}>
          {t('admin.cancel')}
        </button>
      </div>
    </div>
  )
}
