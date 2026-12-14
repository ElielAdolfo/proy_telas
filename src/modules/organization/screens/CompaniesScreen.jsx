import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { StatusBadge, EmptyState, Field, Switch } from '../../../shared/components/Common'
import { Modal } from '../../../shared/components/Modal'
import { Spinner } from '../../../shared/components/Spinner'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useConfirm } from '../../../shared/contexts/ConfirmContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { listAll } from '../../../shared/services/firestoreService'
import {
  createCompany,
  updateCompany,
  setCompanyEnabled,
  deleteCompany,
  listCompanyMembers,
  nextCode,
} from '../../../shared/services/organizationService'
import { byOrder, formatDate, initials } from '../../../shared/utils/format'
import { COUNTRIES, CURRENCIES } from '../../../seeding/initialData'

const MODULE_KEY = 'companies'

/** Etiqueta legible de una moneda del catálogo: "BOB · Boliviano" */
const currencyLabel = (code) => {
  const c = CURRENCIES.find((x) => x.code === code)
  return c ? `${c.code} · ${c.name}` : code || '—'
}

/**
 * ============================================================================
 * EMPRESAS (Organización) — requerimiento 4
 * ============================================================================
 * Listado global de empresas del entorno (Superadministrador):
 * - Búsqueda por nombre, código o nombre comercial + filtros de estado y país.
 * - Creación (el creador queda como miembro inicial con rol Administrador),
 *   edición, habilitación/deshabilitación y eliminación LÓGICA (el servicio
 *   bloquea la eliminación si la empresa tiene sucursales o almacenes activos).
 * - Vista de detalle con conteos de organización y miembros de la empresa.
 * - Los botones no autorizados NO se renderizan (permisos efectivos del
 *   contexto activo con `can`), y toda operación importante se confirma antes
 *   de ejecutarse (requerimiento 8).
 * ============================================================================
 */
export default function CompaniesScreen() {
  const { envId } = useEnvironment()
  const { can, user, profile } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()

  const [companies, setCompanies] = useState(null) // null = cargando
  const [branches, setBranches] = useState([])
  const [warehouses, setWarehouses] = useState([])
  const [memberships, setMemberships] = useState([])
  const [loadError, setLoadError] = useState(false)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all') // all | active | inactive
  const [countryFilter, setCountryFilter] = useState('')

  const [formModal, setFormModal] = useState(null) // null | { mode:'create' } | { mode:'edit', company }
  const [viewId, setViewId] = useState(null) // id de la empresa mostrada en el modal de detalle
  const [saving, setSaving] = useState(false)

  // Carga de empresas + colecciones relacionadas para los conteos (req. 4)
  const load = async () => {
    try {
      const [c, b, w, m] = await Promise.all([
        listAll(envId, 'companies'),
        listAll(envId, 'branches'),
        listAll(envId, 'warehouses'),
        listAll(envId, 'memberships'),
      ])
      setCompanies(c.filter((x) => !x.deleted).sort(byOrder))
      setBranches(b.filter((x) => !x.deleted))
      setWarehouses(w.filter((x) => !x.deleted))
      setMemberships(m.filter((x) => !x.deleted))
      setLoadError(false)
    } catch {
      setCompanies([])
      setLoadError(true)
      toast.error('No se pudo cargar las empresas.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId])

  // ---- Conteos de organización por empresa -------------------------------

  const branchCount = (id) => branches.filter((b) => b.companyId === id).length
  const warehouseCount = (id) => warehouses.filter((w) => w.companyId === id).length
  // Usuarios = membresías activas (habilitadas y no eliminadas) de la empresa
  const memberCount = (id) => memberships.filter((m) => m.companyId === id && m.enabled !== false).length

  // Países únicos de las empresas cargadas (para el filtro)
  const countries = useMemo(() => {
    if (!companies) return []
    return [...new Set(companies.map((c) => c.country).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'es')
    )
  }, [companies])

  // Filtro combinado: búsqueda (nombre, código o nombre comercial) + estado + país
  const visible = useMemo(() => {
    if (!companies) return null
    const q = search.trim().toLowerCase()
    return companies.filter((c) => {
      if (q && ![c.name, c.code, c.tradeName].some((v) => String(v || '').toLowerCase().includes(q))) {
        return false
      }
      if (statusFilter === 'active' && c.enabled === false) return false
      if (statusFilter === 'inactive' && c.enabled !== false) return false
      if (countryFilter && c.country !== countryFilter) return false
      return true
    })
  }, [companies, search, statusFilter, countryFilter])

  const hasFilters = Boolean(search.trim()) || statusFilter !== 'all' || Boolean(countryFilter)

  // Empresa mostrada en el modal de detalle (se refresca tras cada recarga)
  const viewed = viewId && companies ? companies.find((c) => c.id === viewId) || null : null

  // ---- Acciones -----------------------------------------------------------

  const handleSubmit = async (data) => {
    setSaving(true)
    try {
      if (formModal.mode === 'edit') {
        await updateCompany(envId, formModal.company.id, data)
        toast.success('Empresa actualizada correctamente.')
      } else {
        // Req. 4: el creador queda asociado como miembro inicial con el rol
        // Administrador (sin permisos globales).
        await createCompany(envId, {
          data,
          owner: { uid: user?.uid, fullName: profile?.fullName || '' },
        })
        toast.success('Empresa creada correctamente.')
      }
      setFormModal(null)
      load()
    } catch (e) {
      toast.error(e.message || 'No se pudo guardar la empresa.')
    } finally {
      setSaving(false)
    }
  }

  const handleToggle = async (c) => {
    const enabling = c.enabled === false
    const ok = await confirm({
      title: enabling ? 'Confirmar habilitación' : 'Confirmar deshabilitación',
      message: enabling
        ? `¿Está seguro de que desea habilitar la empresa "${c.name}"?`
        : `¿Está seguro de que desea deshabilitar la empresa "${c.name}"? No podrá seleccionarse como contexto de trabajo.`,
      type: enabling ? 'success' : 'warning',
      confirmText: enabling ? 'Habilitar' : 'Deshabilitar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      await setCompanyEnabled(envId, c.id, enabling)
      toast.success(enabling ? 'Empresa habilitada.' : 'Empresa deshabilitada.')
      load()
    } catch (e) {
      toast.error(e.message || 'No se pudo cambiar el estado de la empresa.')
    }
  }

  const handleDelete = async (c) => {
    const ok = await confirm({
      title: 'Confirmar eliminación',
      message: `¿Eliminar la empresa «${c.name}»? Se realizará una eliminación lógica. No es posible si tiene sucursales o almacenes activos.`,
      type: 'danger',
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
    })
    if (!ok) return
    try {
      // El servicio valida dependencias y lanza Error con el motivo detallado
      await deleteCompany(envId, c.id)
      toast.success('Empresa eliminada (eliminación lógica).')
      if (viewId === c.id) setViewId(null)
      load()
    } catch (e) {
      toast.error(e.message || 'No se pudo eliminar la empresa.')
    }
  }

  // ---- Render -------------------------------------------------------------

  return (
    <div>
      <PageHeader icon="globe" title="Empresas" description="Listado global de empresas del entorno." />

      {/* Barra de herramientas: búsqueda + filtros + nueva empresa (req. 4) */}
      <div className="toolbar">
        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="input"
            placeholder="Buscar por nombre, código o nombre comercial…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar empresas"
          />
        </div>
        <select
          className="select"
          aria-label="Filtrar por estado"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">Todos</option>
          <option value="active">Activas</option>
          <option value="inactive">Inactivas</option>
        </select>
        <select
          className="select"
          aria-label="Filtrar por país"
          value={countryFilter}
          onChange={(e) => setCountryFilter(e.target.value)}
        >
          <option value="">Todos los países</option>
          {countries.map((country) => (
            <option key={country} value={country}>
              {country}
            </option>
          ))}
        </select>
        <span className="list-count" style={{ marginLeft: 'auto' }}>
          {visible ? `${visible.length} empresa(s)` : ''}
        </span>
        {can(MODULE_KEY, 'create') ? (
          <button type="button" className="btn btn-primary" onClick={() => setFormModal({ mode: 'create' })}>
            <Icon name="plus" size={16} /> Nueva empresa
          </button>
        ) : null}
      </div>

      {loadError ? (
        <div className="alert alert-error mb-4">
          <Icon name="alert" size={16} /> No se pudo cargar las empresas. Intente de nuevo más tarde.
        </div>
      ) : visible === null ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <TableLoading rows={4} />
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="table-wrap">
          <div className="table-scroll">
            <EmptyState
              icon="building"
              title={hasFilters ? 'Sin resultados' : 'Aún no hay empresas'}
              description={
                hasFilters
                  ? 'Ajuste la búsqueda o los filtros para encontrar una empresa.'
                  : 'Cree la primera empresa del entorno para comenzar a organizar sucursales y almacenes.'
              }
            />
          </div>
        </div>
      ) : (
        <>
          {/* Vista de escritorio: tabla (se oculta en pantallas < 860px) */}
          <div className="org-table-desktop">
            <div className="table-wrap">
              <div className="table-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Empresa</th>
                      <th>Propietario</th>
                      <th>País</th>
                      <th>Sucursales</th>
                      <th>Almacenes</th>
                      <th>Usuarios</th>
                      <th>Estado</th>
                      <th style={{ textAlign: 'right' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <span className="chip">
                            <Icon name="building" size={13} /> {c.code || '—'}
                          </span>
                        </td>
                        <td>
                          <span className="cell-main">
                            <span className="org-logo">{initials(c.name)}</span>
                            <span>
                              {c.name}
                              <span className="cell-sub">{c.tradeName || 'Sin nombre comercial'}</span>
                            </span>
                          </span>
                        </td>
                        <td className="text-muted">{c.ownerName || '—'}</td>
                        <td>
                          <span className="cell-main">
                            <Icon name="flag" size={14} /> {c.country || '—'}
                          </span>
                        </td>
                        <td className="text-muted">{branchCount(c.id)}</td>
                        <td className="text-muted">{warehouseCount(c.id)}</td>
                        <td className="text-muted">{memberCount(c.id)}</td>
                        <td>
                          <StatusBadge enabled={c.enabled !== false} />
                        </td>
                        <td>
                          <span className="cell-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              title="Ver detalles"
                              aria-label={`Ver detalles de ${c.name}`}
                              onClick={() => setViewId(c.id)}
                            >
                              <Icon name="eye" size={16} />
                            </button>
                            {can(MODULE_KEY, 'toggle_status') ? (
                              <button
                                type="button"
                                className={`icon-btn ${c.enabled === false ? '' : 'warning'}`}
                                title={c.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                                aria-label={
                                  c.enabled === false ? `Habilitar ${c.name}` : `Deshabilitar ${c.name}`
                                }
                                onClick={() => handleToggle(c)}
                              >
                                <Icon name={c.enabled === false ? 'power' : 'ban'} size={16} />
                              </button>
                            ) : null}
                            {can(MODULE_KEY, 'delete') ? (
                              <button
                                type="button"
                                className="icon-btn danger"
                                title="Eliminar (eliminación lógica)"
                                aria-label={`Eliminar ${c.name}`}
                                onClick={() => handleDelete(c)}
                              >
                                <Icon name="trash" size={16} />
                              </button>
                            ) : null}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Vista móvil: tarjetas (solo visible en pantallas < 860px) */}
          <div className="org-cards-mobile">
            <div className="org-grid">
              {visible.map((c) => (
                <article className="org-card" key={c.id}>
                  <div className="org-card-head">
                    <span className="org-logo">{initials(c.name)}</span>
                    <div className="org-card-title">
                      <span className="name">{c.name}</span>
                      <span className="sub">
                        {c.code} · {c.country || '—'}
                      </span>
                    </div>
                    <StatusBadge enabled={c.enabled !== false} />
                  </div>
                  <div className="org-card-meta">
                    <span className="meta-item">
                      <Icon name="store" size={13} /> {branchCount(c.id)} sucursal(es)
                    </span>
                    <span className="meta-item">
                      <Icon name="warehouse" size={13} /> {warehouseCount(c.id)} almacén(es)
                    </span>
                    <span className="meta-item">
                      <Icon name="users" size={13} /> {memberCount(c.id)} usuario(s)
                    </span>
                  </div>
                  <div className="org-card-actions">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setViewId(c.id)}>
                      <Icon name="eye" size={14} /> Ver detalles
                    </button>
                    {can(MODULE_KEY, 'toggle_status') ? (
                      <button
                        type="button"
                        className={`btn btn-sm ${c.enabled === false ? 'btn-primary' : 'btn-outline'}`}
                        onClick={() => handleToggle(c)}
                      >
                        <Icon name={c.enabled === false ? 'power' : 'ban'} size={14} />
                        {c.enabled === false ? 'Habilitar' : 'Deshabilitar'}
                      </button>
                    ) : null}
                    {can(MODULE_KEY, 'delete') ? (
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="Eliminar (eliminación lógica)"
                        aria-label={`Eliminar ${c.name}`}
                        onClick={() => handleDelete(c)}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </>
      )}

      {formModal ? (
        <CompanyFormModal
          mode={formModal.mode}
          company={formModal.company || null}
          saving={saving}
          onClose={() => setFormModal(null)}
          onSubmit={handleSubmit}
        />
      ) : null}

      {viewed ? (
        <CompanyViewModal
          company={viewed}
          branchCount={branchCount(viewed.id)}
          warehouseCount={warehouseCount(viewed.id)}
          memberCount={memberCount(viewed.id)}
          onEdit={() => {
            // Abre el modal de edición con los datos cargados (req. 4)
            setViewId(null)
            setFormModal({ mode: 'edit', company: viewed })
          }}
          onClose={() => setViewId(null)}
        />
      ) : null}
    </div>
  )
}

/**
 * Modal reutilizable de creación/edición de empresa (req. 4).
 * En creación, el código se sugiere automáticamente (nextCode) y es de solo
 * lectura; en edición se muestra el código real. Valida nombre, país y moneda.
 */
function CompanyFormModal({ mode, company, saving, onClose, onSubmit }) {
  const { envId } = useEnvironment()
  const confirm = useConfirm()
  const isEdit = mode === 'edit'

  const [form, setForm] = useState(() =>
    isEdit
      ? {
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
        }
      : {
          name: '',
          tradeName: '',
          taxId: '',
          country: '',
          currency: '',
          address: '',
          phone: '',
          email: '',
          description: '',
          enabled: true,
        }
  )
  const [errors, setErrors] = useState({})
  const [suggestedCode, setSuggestedCode] = useState('')

  // Sugiere el siguiente código de empresa (EMP-00X) en modo creación
  useEffect(() => {
    if (isEdit) return undefined
    let cancelled = false
    nextCode(envId, 'companies', 'EMP')
      .then((code) => {
        if (!cancelled) setSuggestedCode(code)
      })
      .catch(() => {
        if (!cancelled) setSuggestedCode('')
      })
    return () => {
      cancelled = true
    }
  }, [envId, isEdit])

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
      title: isEdit ? 'Guardar cambios' : 'Crear empresa',
      message: isEdit
        ? `¿Guardar los cambios de la empresa "${form.name.trim()}"?`
        : `¿Crear la empresa "${form.name.trim()}"? El creador quedará asociado a ella como miembro inicial con el rol Administrador.`,
      type: 'info',
      confirmText: isEdit ? 'Guardar cambios' : 'Crear empresa',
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
    <Modal open title={isEdit ? 'Editar empresa' : 'Nueva empresa'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <Field label="Código" htmlFor="company-code" hint={isEdit ? undefined : 'Se genera automáticamente'}>
          <input
            id="company-code"
            className="input"
            readOnly
            value={isEdit ? company.code || '' : suggestedCode || '…'}
          />
        </Field>

        <Field label="Nombre" required error={errors.name} htmlFor="company-name">
          <input
            id="company-name"
            className="input"
            value={form.name}
            onChange={set('name')}
            autoFocus
          />
        </Field>

        <Field label="Nombre comercial" htmlFor="company-trade-name">
          <input id="company-trade-name" className="input" value={form.tradeName} onChange={set('tradeName')} />
        </Field>

        <Field label="Identificación tributaria" hint="Opcional según país" htmlFor="company-tax-id">
          <input id="company-tax-id" className="input" value={form.taxId} onChange={set('taxId')} />
        </Field>

        <Field label="País" required error={errors.country} htmlFor="company-country">
          <select id="company-country" className="select" value={form.country} onChange={set('country')}>
            <option value="">Selecciona un país…</option>
            {COUNTRIES.map((country) => (
              <option key={country} value={country}>
                {country}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Moneda principal" required error={errors.currency} htmlFor="company-currency">
          <select id="company-currency" className="select" value={form.currency} onChange={set('currency')}>
            <option value="">Selecciona una moneda…</option>
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} · {c.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Dirección" htmlFor="company-address">
          <input id="company-address" className="input" value={form.address} onChange={set('address')} />
        </Field>

        <Field label="Teléfono" htmlFor="company-phone">
          <input id="company-phone" className="input" value={form.phone} onChange={set('phone')} />
        </Field>

        <Field label="Correo" htmlFor="company-email">
          <input id="company-email" className="input" type="email" value={form.email} onChange={set('email')} />
        </Field>

        <div className="span-2">
          <Field label="Descripción" htmlFor="company-description">
            <textarea
              id="company-description"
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

        {!isEdit ? (
          <p className="span-2 text-muted" style={{ fontSize: 12.5, margin: 0 }}>
            El creador quedará asociado a la empresa como miembro inicial con el rol Administrador (sin
            permisos globales).
          </p>
        ) : null}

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

/**
 * Modal de detalle de empresa (req. 4): identidad, resumen de organización,
 * datos generales y miembros con sus roles de empresa.
 */
function CompanyViewModal({ company, branchCount, warehouseCount, memberCount, onEdit, onClose }) {
  const { envId } = useEnvironment()
  const { can, roles } = useAuth()
  const [members, setMembers] = useState(null) // null = cargando
  const [membersError, setMembersError] = useState(false)

  // Miembros de la empresa (membresías activas con perfil de usuario resuelto)
  useEffect(() => {
    let cancelled = false
    setMembers(null)
    setMembersError(false)
    listCompanyMembers(envId, company.id)
      .then((list) => {
        if (!cancelled) setMembers(list)
      })
      .catch(() => {
        if (!cancelled) setMembersError(true)
      })
    return () => {
      cancelled = true
    }
  }, [envId, company.id])

  // Resuelve los nombres de los roles de empresa de una membresía
  const rolesOf = (membership) =>
    (membership.roleIds || [])
      .map((id) => roles.find((r) => r.id === id))
      .filter(Boolean)

  const generalData = [
    { label: 'Nombre legal', value: company.name },
    { label: 'Nombre comercial', value: company.tradeName || '—' },
    { label: 'Identificación tributaria', value: company.taxId || '—' },
    { label: 'País', value: company.country || '—', icon: 'flag' },
    { label: 'Moneda', value: currencyLabel(company.currency) },
    { label: 'Dirección', value: company.address || '—' },
    { label: 'Teléfono', value: company.phone || '—' },
    { label: 'Correo', value: company.email || '—' },
    { label: 'Descripción', value: company.description || '—', span: true },
  ]

  return (
    <Modal
      open
      title={`Empresa · ${company.name}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          {can(MODULE_KEY, 'edit') ? (
            <button type="button" className="btn btn-outline" onClick={onEdit}>
              <Icon name="pencil" size={15} /> Editar
            </button>
          ) : null}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Cerrar
          </button>
        </>
      }
    >
      {/* Encabezado: identidad de la empresa */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <span className="org-logo" style={{ width: 56, height: 56, fontSize: 19, borderRadius: 16 }}>
          {initials(company.name)}
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 16.5, letterSpacing: '-0.01em' }}>{company.name}</strong>
            <span className="chip">{company.code}</span>
            <StatusBadge enabled={company.enabled !== false} />
          </div>
          <span className="text-muted" style={{ fontSize: 12.5 }}>
            {company.country || '—'} · Creada {formatDate(company.createdAt)}
          </span>
        </div>
      </div>

      {/* Resumen de organización */}
      <div className="summary-tiles" style={{ margin: '16px 0 14px' }}>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="store" size={13} /> Sucursales
          </span>
          <span className="st-value">{branchCount}</span>
        </div>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="warehouse" size={13} /> Almacenes
          </span>
          <span className="st-value">{warehouseCount}</span>
        </div>
        <div className="summary-tile">
          <span className="st-label">
            <Icon name="users" size={13} /> Usuarios
          </span>
          <span className="st-value">{memberCount}</span>
        </div>
      </div>

      {/* Datos generales */}
      <div className="detail-section">
        <div className="detail-section-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Icon name="building" size={15} /> Datos generales
          </span>
        </div>
        <div className="detail-section-body">
          <div className="data-grid">
            {generalData.map((d) => (
              <div className="data-item" key={d.label} style={d.span ? { gridColumn: '1 / -1' } : undefined}>
                <span className="di-label">{d.label}</span>
                <span className="di-value">
                  {d.icon ? <Icon name={d.icon} size={13} /> : null}
                  {d.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Miembros de la empresa con sus roles */}
      <div className="detail-section">
        <div className="detail-section-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Icon name="users" size={15} /> Miembros
          </span>
          {members ? (
            <span className="text-muted" style={{ fontSize: 12, fontWeight: 600 }}>
              {members.length} miembro(s)
            </span>
          ) : null}
        </div>
        <div className="detail-section-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {members === null && !membersError ? <TableLoading rows={2} /> : null}
          {membersError ? (
            <div className="alert alert-error">
              <Icon name="alert" size={14} /> No se pudo cargar los miembros de la empresa.
            </div>
          ) : null}
          {members && members.length === 0 ? (
            <EmptyState
              icon="users"
              title="Sin miembros"
              description="Aún no hay usuarios asociados a esta empresa."
            />
          ) : null}
          {members && members.length > 0
            ? members.map((m) => (
                <div
                  key={m.id}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
                >
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      minWidth: 0,
                      fontWeight: 600,
                      fontSize: 13.5,
                    }}
                  >
                    <span className="avatar sm">{initials(m.user?.fullName || m.user?.username)}</span>
                    <span style={{ minWidth: 0 }}>
                      {m.user?.fullName || m.user?.username || 'Usuario no disponible'}
                      <span
                        className="text-muted"
                        style={{ display: 'block', fontSize: 12.5, fontWeight: 400 }}
                      >
                        {m.user ? `@${m.user.username}` : '—'}
                      </span>
                    </span>
                  </span>
                  <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                    {rolesOf(m).length > 0 ? (
                      rolesOf(m).map((r) => (
                        <span className="chip" key={r.id}>
                          <Icon name="shield" size={13} /> {r.name}
                        </span>
                      ))
                    ) : (
                      <span className="text-muted" style={{ fontSize: 12.5 }}>
                        Sin roles de empresa
                      </span>
                    )}
                  </span>
                </div>
              ))
            : null}
        </div>
      </div>
    </Modal>
  )
}
