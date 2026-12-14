import { useEffect, useState } from 'react'
import { PageHeader } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState, Field, Switch } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listAll } from '../../../shared/services/firestoreService'
import { updateCompany } from '../../../shared/services/organizationService'
import { formatDate, initials } from '../../../shared/utils/format'
import { COUNTRIES, CURRENCIES, INVITATION_STATUS } from '../../../seeding/initialData'

const MODULE_KEY = 'mycompany'

/** Etiqueta legible de una moneda del catálogo: "BOB · Boliviano" */
const currencyLabel = (code) => {
  const c = CURRENCIES.find((x) => x.code === code)
  return c ? `${c.code} · ${c.name}` : code || '—'
}

/** Convierte un Timestamp/fecha a milisegundos (para ordenar por fecha) */
const ts = (value) => {
  try {
    const d = typeof value?.toDate === 'function' ? value.toDate() : value ? new Date(value) : null
    return d && !Number.isNaN(d.getTime()) ? d.getTime() : 0
  } catch {
    return 0
  }
}

/**
 * ============================================================================
 * ORGANIZACIÓN → EMPRESA (requerimiento 8)
 * ============================================================================
 * Datos de la empresa ACTIVA del contexto de trabajo (barra superior).
 * - Si el usuario no pertenece a ninguna empresa, se muestra un estado vacío
 *   que orienta hacia el Panel de control (invitaciones pendientes).
 * - El administrador de empresa puede editar los datos generales (sin tocar el
 *   código ni las membresías); ver todas las empresas NO implica poder
 *   modificarlas (regla 4.2), por lo que el botón Editar solo aparece con
 *   permiso efectivo `mycompany.edit`.
 * - Muestra indicadores (usuarios habilitados, sucursales, almacenes e
 *   invitaciones pendientes) y, solo con permiso de invitaciones, las últimas
 *   invitaciones recientes de la empresa.
 * ============================================================================
 */
export default function MyCompanyScreen() {
  const { envId } = useEnvironment()
  const { activeCompany, can } = useAuth()
  const toast = useToast()

  const [data, setData] = useState(null) // { company, members, branches, warehouses, pendingInvites }
  const [loadError, setLoadError] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  // Carga los datos frescos de la empresa activa y sus conteos (req. 8)
  const load = async () => {
    if (!activeCompany) return
    try {
      const [companies, memberships, branches, warehouses, invitations] = await Promise.all([
        listAll(envId, 'companies'),
        listAll(envId, 'memberships'),
        listAll(envId, 'branches'),
        listAll(envId, 'warehouses'),
        listAll(envId, 'invitations'),
      ])
      setData({
        company: companies.find((c) => c.id === activeCompany.id && !c.deleted) || null,
        // Usuarios habilitados = membresías activas de la empresa
        members: memberships.filter(
          (m) => m.companyId === activeCompany.id && !m.deleted && m.enabled !== false
        ),
        branches: branches.filter((b) => b.companyId === activeCompany.id && !b.deleted),
        warehouses: warehouses.filter((w) => w.companyId === activeCompany.id && !w.deleted),
        // Invitaciones pendientes (no eliminadas) de la empresa activa
        pendingInvites: invitations
          .filter((i) => i.companyId === activeCompany.id && !i.deleted && i.status === 'pending')
          .sort((a, b) => ts(b.createdAt) - ts(a.createdAt)),
      })
      setLoadError(false)
    } catch {
      setLoadError(true)
      toast.error('No se pudo cargar los datos de la empresa.')
    }
  }

  useEffect(() => {
    setData(null)
    setLoadError(false)
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, activeCompany?.id])

  // Sin empresa activa (superadministrador o usuario sin membresías)
  if (!activeCompany) {
    return (
      <div>
        <PageHeader icon="building" title="Empresa" description="Datos de la empresa activa." />
        <div className="table-wrap">
          <div className="table-scroll">
            <EmptyState
              icon="building"
              title="No pertenece a ninguna empresa"
              description="Consulte sus invitaciones pendientes en el Panel de control o solicite a un administrador que lo invite."
            />
          </div>
        </div>
      </div>
    )
  }

  // Datos frescos de Firestore con respaldo en el contexto de autenticación
  const company = data?.company || activeCompany

  const handleSubmit = async (payload) => {
    setSaving(true)
    try {
      // Edición de la empresa activa: no crea membresías ni modifica el código
      await updateCompany(envId, activeCompany.id, payload)
      toast.success('Empresa actualizada correctamente.')
      setEditOpen(false)
      load()
    } catch (e) {
      toast.error(e.message || 'No se pudo guardar los datos de la empresa.')
    } finally {
      setSaving(false)
    }
  }

  // Indicadores de la empresa activa (req. 8)
  const tiles = [
    { label: 'Usuarios habilitados', icon: 'users', value: data?.members.length },
    { label: 'Sucursales', icon: 'store', value: data?.branches.length },
    { label: 'Almacenes', icon: 'warehouse', value: data?.warehouses.length },
    { label: 'Invitaciones pendientes', icon: 'user-check', value: data?.pendingInvites.length },
  ]

  return (
    <div>
      <PageHeader icon="building" title="Empresa" description="Datos de la empresa activa." />

      {/* Encabezado: identidad de la empresa activa + indicadores */}
      <div className="detail-section">
        <div className="detail-section-title">
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              minWidth: 0,
              flexWrap: 'wrap',
            }}
          >
            <span className="org-logo">{initials(company.name)}</span>
            <span>{company.name}</span>
            <span className="chip">{company.code}</span>
            <StatusBadge enabled={company.enabled !== false} />
          </span>
          {/* Regla 4.2: ver la empresa no implica poder modificarla */}
          {can(MODULE_KEY, 'edit') ? (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditOpen(true)}>
              <Icon name="pencil" size={14} /> Editar
            </button>
          ) : null}
        </div>
        <div className="detail-section-body">
          <div className="summary-tiles" style={{ margin: 0 }}>
            {tiles.map((t) => (
              <div className="summary-tile" key={t.label}>
                <span className="st-label">
                  <Icon name={t.icon} size={13} /> {t.label}
                </span>
                <span className="st-value">
                  {data ? t.value : loadError ? '—' : (
                    <span className="skeleton" style={{ display: 'block', width: 44, height: 22 }} />
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {loadError ? (
        <div className="alert alert-error" style={{ marginTop: 14 }}>
          <Icon name="alert" size={16} /> No se pudo cargar los datos de la empresa. Intente de nuevo más tarde.
        </div>
      ) : data === null ? (
        // Esqueleto de carga de los datos generales
        <div style={{ padding: '18px 2px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span className="skeleton" style={{ height: 18, width: '62%' }} />
          <span className="skeleton" style={{ height: 18, width: '48%' }} />
          <span className="skeleton" style={{ height: 18, width: '70%' }} />
        </div>
      ) : (
        <>
          {/* Datos generales de la empresa */}
          <div className="detail-section">
            <div className="detail-section-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Icon name="building" size={15} /> Datos generales
              </span>
            </div>
            <div className="detail-section-body">
              <div className="data-grid">
                <div className="data-item">
                  <span className="di-label">Nombre legal</span>
                  <span className="di-value">{company.name}</span>
                </div>
                <div className="data-item">
                  <span className="di-label">Nombre comercial</span>
                  <span className="di-value">{company.tradeName || '—'}</span>
                </div>
                <div className="data-item">
                  <span className="di-label">Identificación tributaria</span>
                  <span className="di-value">{company.taxId || '—'}</span>
                </div>
                <div className="data-item">
                  <span className="di-label">País</span>
                  <span className="di-value">
                    <Icon name="flag" size={13} /> {company.country || '—'}
                  </span>
                </div>
                <div className="data-item">
                  <span className="di-label">Moneda</span>
                  <span className="di-value">{currencyLabel(company.currency)}</span>
                </div>
                <div className="data-item">
                  <span className="di-label">Dirección</span>
                  <span className="di-value">
                    <Icon name="map-pin" size={13} /> {company.address || '—'}
                  </span>
                </div>
                <div className="data-item">
                  <span className="di-label">Teléfono</span>
                  <span className="di-value">
                    <Icon name="phone" size={13} /> {company.phone || '—'}
                  </span>
                </div>
                <div className="data-item">
                  <span className="di-label">Correo</span>
                  <span className="di-value">
                    <Icon name="mail" size={13} /> {company.email || '—'}
                  </span>
                </div>
                <div className="data-item">
                  <span className="di-label">Fecha de creación</span>
                  <span className="di-value">
                    <Icon name="calendar" size={13} /> {formatDate(company.createdAt)}
                  </span>
                </div>
                <div className="data-item" style={{ gridColumn: '1 / -1' }}>
                  <span className="di-label">Descripción</span>
                  <span className="di-value">{company.description || '—'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Invitaciones recientes: solo visible con permiso de invitaciones */}
          {can('invitations', 'view') ? (
            <div className="detail-section">
              <div className="detail-section-title">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Icon name="user-plus" size={15} /> Invitaciones recientes
                </span>
                {data.pendingInvites.length > 0 ? (
                  <span className="text-muted" style={{ fontSize: 12, fontWeight: 600 }}>
                    {data.pendingInvites.length} pendiente(s)
                  </span>
                ) : null}
              </div>
              <div className="detail-section-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.pendingInvites.length === 0 ? (
                  <p className="text-muted" style={{ fontSize: 13.5, margin: 0 }}>
                    No hay invitaciones pendientes para esta empresa.
                  </p>
                ) : (
                  <>
                    {data.pendingInvites.slice(0, 5).map((i) => (
                      <div
                        key={i.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span style={{ fontSize: 13.5 }}>
                          <strong>{i.email}</strong>
                          <span className="text-muted" style={{ display: 'block', fontSize: 12.5 }}>
                            Invitada por {i.invitedByName || 'un administrador'} · {formatDate(i.createdAt)}
                          </span>
                        </span>
                        <span className={`invite-status ${i.status}`}>
                          <Icon name="clock" size={12} /> {INVITATION_STATUS[i.status] || i.status}
                        </span>
                      </div>
                    ))}
                    {data.pendingInvites.length > 5 ? (
                      <p className="text-muted" style={{ fontSize: 12.5, margin: 0 }}>
                        +{data.pendingInvites.length - 5} invitación(es) más en «Usuarios invitados».
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          ) : null}
        </>
      )}

      {editOpen ? (
        <MyCompanyEditModal
          company={company}
          saving={saving}
          onClose={() => setEditOpen(false)}
          onSubmit={handleSubmit}
        />
      ) : null}
    </div>
  )
}

/**
 * Modal de edición de la empresa activa (req. 8). Mismos campos que el alta de
 * empresas, pero SIN campo de código (solo lectura, como chip del encabezado)
 * y SIN crear membresías: aquí solo se actualizan los datos de la empresa.
 */
function MyCompanyEditModal({ company, saving, onClose, onSubmit }) {
  const confirm = useConfirm()
  const [form, setForm] = useState({
    name: company.name || '',
    tradeName: company.tradeName || '',
    taxId: company.taxId || '',
    country: company.country || '',
    currency: company.currency || '',
    address: company.address || '',
    phone: company.phone || '',
    email: company.email || '',
    description: company.description || '',
    enabled: company.enabled !== false,
  })
  const [errors, setErrors] = useState({})

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    setErrors((err) => ({ ...err, [key]: undefined }))
  }

  const submit = async (e) => {
    e.preventDefault()
    // Validación mínima: nombre, país y moneda requeridos (errores inline)
    const errs = {}
    if (!form.name.trim()) errs.name = 'El nombre de la empresa es obligatorio.'
    if (!form.country) errs.country = 'Seleccione el país de la empresa.'
    if (!form.currency) errs.currency = 'Seleccione la moneda principal.'
    if (Object.keys(errs).length > 0) {
      setErrors(errs)
      return
    }

    const ok = await confirm({
      title: 'Guardar cambios',
      message: `¿Guardar los cambios de la empresa "${form.name.trim()}"?`,
      type: 'info',
      confirmText: 'Guardar cambios',
      cancelText: 'Cancelar',
    })
    if (!ok) return

    await onSubmit({
      name: form.name.trim(),
      tradeName: form.tradeName.trim(),
      taxId: form.taxId.trim(),
      country: form.country,
      currency: form.currency,
      address: form.address.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      description: form.description.trim(),
      enabled: form.enabled,
    })
  }

  return (
    <Modal open title="Editar empresa" onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        {/* Código de solo lectura en el encabezado del modal (no editable) */}
        <div className="span-2" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="text-muted" style={{ fontSize: 12.5 }}>
            Código:
          </span>
          <span className="chip">
            <Icon name="building" size={13} /> {company.code || '—'}
          </span>
        </div>

        <Field label="Nombre" required error={errors.name} htmlFor="my-company-name">
          <input
            id="my-company-name"
            className="input"
            value={form.name}
            onChange={set('name')}
            autoFocus
          />
        </Field>

        <Field label="Nombre comercial" htmlFor="my-company-trade-name">
          <input
            id="my-company-trade-name"
            className="input"
            value={form.tradeName}
            onChange={set('tradeName')}
          />
        </Field>

        <Field label="Identificación tributaria" hint="Opcional según país" htmlFor="my-company-tax-id">
          <input id="my-company-tax-id" className="input" value={form.taxId} onChange={set('taxId')} />
        </Field>

        <Field label="País" required error={errors.country} htmlFor="my-company-country">
          <select id="my-company-country" className="select" value={form.country} onChange={set('country')}>
            <option value="">Selecciona un país…</option>
            {COUNTRIES.map((country) => (
              <option key={country} value={country}>
                {country}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Moneda principal" required error={errors.currency} htmlFor="my-company-currency">
          <select
            id="my-company-currency"
            className="select"
            value={form.currency}
            onChange={set('currency')}
          >
            <option value="">Selecciona una moneda…</option>
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Dirección" htmlFor="my-company-address">
          <input id="my-company-address" className="input" value={form.address} onChange={set('address')} />
        </Field>

        <Field label="Teléfono" htmlFor="my-company-phone">
          <input id="my-company-phone" className="input" value={form.phone} onChange={set('phone')} />
        </Field>

        <Field label="Correo" htmlFor="my-company-email">
          <input
            id="my-company-email"
            className="input"
            type="email"
            value={form.email}
            onChange={set('email')}
          />
        </Field>

        <div className="span-2">
          <Field label="Descripción" htmlFor="my-company-description">
            <textarea
              id="my-company-description"
              className="textarea"
              rows={2}
              value={form.description}
              onChange={set('description')}
            />
          </Field>
        </div>

        <div className="span-2">
          <Switch
            checked={form.enabled}
            onChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
            label="Empresa habilitada"
          />
        </div>

        <div className="modal-footer span-2">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Icon name="save" size={16} />} Guardar
          </button>
        </div>
      </form>
    </Modal>
  )
}
