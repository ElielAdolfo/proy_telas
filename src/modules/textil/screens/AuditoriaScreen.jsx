import { useEffect, useMemo, useState } from 'react'
import { PageHeader, TableLoading } from '../../../shared/components/PageHeader'
import { Icon } from '../../../shared/components/Icon'
import { EmptyState } from '../../../shared/components/Common'
import { useEnvironment } from '../../../shared/contexts/EnvironmentContext'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useToast } from '../../../shared/contexts/ToastContext'
import { formatDate } from '../../../shared/utils/format'
import { TEXTIL_COLS, listarTextilTodo, normalizeResponsable } from '../../../shared/services/textilService'

const MODULE_KEY = 'textil_audit'

// Operaciones conocidas del módulo textil (las demás caen en «otro»)
const KNOWN_OPS = [
  'crear',
  'editar',
  'eliminar',
  'habilitar',
  'deshabilitar',
  'avanzar',
  'devolver',
  'finalizar',
  'revisar',
]

// Estilo de la etiqueta según la operación
function opBadgeCls(operacion) {
  switch (operacion) {
    case 'crear':
      return 'badge badge-success'
    case 'editar':
      return 'badge badge-muted'
    case 'eliminar':
      return 'badge badge-danger'
    case 'habilitar':
    case 'deshabilitar':
      return 'badge badge-warning'
    case 'avanzar':
    case 'devolver':
    case 'finalizar':
      return 'chip'
    case 'revisar':
      return 'badge badge-soft'
    default:
      return 'badge'
  }
}

function opLabel(operacion) {
  const op = String(operacion || '')
  if (!op) return '—'
  return op.charAt(0).toUpperCase() + op.slice(1)
}

// Clave de ordenación: createdAt (ISO string) o fecha+hora legadas
function claveOrden(entry) {
  return String(entry.createdAt || `${entry.fecha || ''} ${entry.hora || ''}`)
}

// ============================================================================
// PANTALLA: TEXTIL → CONFIGURACIÓN → AUDITORÍA (solo lectura)
// ============================================================================
// Registro de auditoría del módulo textil (colección textil_audit): cada
// escritura hecha con crear/editar/eliminar/habilitar/etc. registra el
// usuario de la SESIÓN que la ejecutó (nunca se pregunta), la empresa activa,
// fecha, hora, colección/registro afectado, responsable asignado y las
// diferencias antes → después. Esta pantalla SOLO CONSULTA: no tiene acciones
// de escritura (permiso «view»).
// ============================================================================
export default function AuditoriaScreen() {
  const { envId } = useEnvironment()
  const { isSuperAdmin, visibleCompanies, activeCompany, can } = useAuth()
  const toast = useToast()

  // Pantalla de SOLO LECTURA: el único permiso relevante es «view»
  const canView = can(MODULE_KEY, 'view')

  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [search, setSearch] = useState('')
  const [opFilter, setOpFilter] = useState('all')
  const [entries, setEntries] = useState(null)

  // Ámbito de empresa: el superadmin elige; el resto usa la activa
  const company = isSuperAdmin
    ? visibleCompanies.find((c) => c.id === selectedCompanyId) || null
    : activeCompany
  const companyId = company?.id || null

  const load = async () => {
    if (!companyId) {
      setEntries(null)
      return
    }
    try {
      const lista = await listarTextilTodo(envId, TEXTIL_COLS.audit, companyId)
      // Más recientes primero: createdAt llega como ISO string del sandbox
      lista.sort((a, b) => claveOrden(b).localeCompare(claveOrden(a)))
      setEntries(lista)
    } catch {
      setEntries([])
      toast.error('No se pudo cargar la auditoría.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envId, companyId])

  useEffect(() => {
    setSelectedCompanyId('')
  }, [envId])

  const filtered = useMemo(() => {
    if (!entries) return null
    let list = entries
    const q = search.trim().toLowerCase()
    if (q) {
      list = list.filter((e) =>
        [e.usuarioNombre, e.usuarioUsername, e.registroLabel, e.coleccion].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      )
    }
    if (opFilter !== 'all') {
      list = list.filter((e) =>
        opFilter === 'otro' ? !KNOWN_OPS.includes(e.operacion) : e.operacion === opFilter
      )
    }
    return list
  }, [entries, search, opFilter])

  const filtersActive = Boolean(search.trim()) || opFilter !== 'all'

  if (!companyId) {
    return (
      <div>
        <PageHeader icon="history" title="Auditoría (Textil)" description="Registro de operaciones del módulo textil." />
        {isSuperAdmin ? (
          <div className="toolbar">
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              aria-label="Seleccionar empresa"
            >
              <option value="">Seleccione una empresa…</option>
              {visibleCompanies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <EmptyState
          icon="history"
          title={isSuperAdmin ? 'Seleccione una empresa' : 'Sin empresa activa'}
          description={
            isSuperAdmin
              ? 'Seleccione la empresa cuyo registro de auditoría textil desea consultar.'
              : 'Active una empresa en la barra de contexto para consultar su auditoría textil.'
          }
        />
      </div>
    )
  }

  if (!canView) {
    return (
      <div>
        <PageHeader icon="history" title="Auditoría (Textil)" description="Registro de operaciones del módulo textil." />
        <EmptyState
          icon="ban"
          title="Sin permiso de consulta"
          description="No tiene permiso para consultar el registro de auditoría del módulo textil. Solicite el permiso «Ver/listar» a un administrador."
        />
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        icon="history"
        title="Auditoría (Textil)"
        description="Registro de solo lectura de todas las operaciones del módulo textil de la empresa (usuario, empresa, operación, registro y diferencias)."
      />

      <div className="toolbar">
        {isSuperAdmin ? (
          <select
            className="select"
            value={selectedCompanyId}
            onChange={(e) => setSelectedCompanyId(e.target.value)}
            aria-label="Seleccionar empresa"
          >
            <option value="">Seleccione una empresa…</option>
            {visibleCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}

        <div className="search">
          <span className="lead-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            className="input"
            placeholder="Buscar por usuario, registro o colección…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar en la auditoría"
          />
        </div>

        <select
          className="select"
          value={opFilter}
          onChange={(e) => setOpFilter(e.target.value)}
          aria-label="Filtrar por operación"
        >
          <option value="all">Todas las operaciones</option>
          <option value="crear">Crear</option>
          <option value="editar">Editar</option>
          <option value="eliminar">Eliminar</option>
          <option value="habilitar">Habilitar</option>
          <option value="deshabilitar">Deshabilitar</option>
          <option value="avanzar">Avanzar</option>
          <option value="devolver">Devolver</option>
          <option value="finalizar">Finalizar</option>
          <option value="revisar">Revisar</option>
          <option value="otro">Otro</option>
        </select>

        <span className="list-count">{filtered ? `${filtered.length} operación(es)` : ''}</span>
      </div>

      <div className="table-wrap">
        <table className="table" aria-label="Auditoría del módulo textil">
          <thead>
            <tr>
              <th>Fecha y Hora</th>
              <th>Usuario</th>
              <th>Empresa</th>
              <th>Operación</th>
              <th>Colección / Registro</th>
              <th>Responsable Asignado</th>
              <th>Diferencias</th>
            </tr>
          </thead>
          <tbody>
            {!filtered ? (
              <tr>
                <td colSpan={7}>
                  <TableLoading />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    icon="history"
                    title={filtersActive ? 'Sin resultados' : 'Aún no hay operaciones registradas'}
                    description={
                      filtersActive
                        ? 'Ajuste la búsqueda o el filtro de operación para encontrar registros.'
                        : 'Las operaciones del módulo textil (crear, editar, eliminar, habilitar, avanzar…) aparecerán aquí automáticamente.'
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((entry) => {
                const fecha = entry.createdAt ? formatDate(entry.createdAt) : entry.fecha || '—'
                const hora = entry.hora || ''
                const diffs = Array.isArray(entry.diferencias) ? entry.diferencias : []
                const resp = entry.responsable ? normalizeResponsable(entry.responsable) : null
                return (
                  <tr key={entry.id}>
                    <td>
                      <span className="cell-main">{fecha}</span>
                      {hora ? <span className="cell-sub">{hora}</span> : null}
                    </td>
                    <td>
                      <span className="cell-main">{entry.usuarioNombre || '—'}</span>
                      {entry.usuarioUsername ? (
                        <span className="cell-sub">@{entry.usuarioUsername}</span>
                      ) : null}
                    </td>
                    <td>{entry.empresaNombre || '—'}</td>
                    <td>
                      <span className={opBadgeCls(entry.operacion)}>{opLabel(entry.operacion)}</span>
                    </td>
                    <td>
                      <span className="cell-main">{entry.registroLabel || '—'}</span>
                      {entry.coleccion ? <span className="cell-sub">{entry.coleccion}</span> : null}
                    </td>
                    <td>
                      {resp && resp.nombre ? (
                        <>
                          <span className="cell-main">{resp.nombre}</span>
                          <span className="cell-sub">
                            {resp.tipo === 'usuario' ? 'Tipo: Usuario' : 'Tipo: Manual'}
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {diffs.length === 0 ? (
                        '—'
                      ) : diffs.length <= 3 ? (
                        <div className="git-diff">
                          {diffs.map((d, i) => (
                            <div key={`${entry.id}-d${i}`}>
                              {d.campo}: {String(d.antes)} → {String(d.despues)}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <details>
                          <summary>{`${diffs.length} cambio(s) — mostrar/ocultar`}</summary>
                          <div className="git-diff">
                            {diffs.map((d, i) => (
                              <div key={`${entry.id}-d${i}`}>
                                {d.campo}: {String(d.antes)} → {String(d.despues)}
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
