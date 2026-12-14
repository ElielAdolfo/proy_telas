// ============================================================================
// RESPONSABLE FIELD — campo dual del módulo textil
// ============================================================================
// Permite asignar el responsable de un registro de dos formas:
//   1. «Usuario de la empresa»: select con los usuarios VINCULADOS a la
//      empresa actual (modelo jerárquico). Se guarda el ID real del usuario
//      y su nombre.
//   2. «Manual»: input libre. Se guarda el nombre, tipo manual e ID null.
//
// Reglas cubiertas (requisitos de integración):
//   - La lista de usuarios la carga la pantalla POR EMPRESA (users prop);
//     al cambiar de empresa la pantalla recarga y el select se actualiza.
//   - Valida pertenencia: si el usuarioId guardado no está en la lista
//     actual (p. ej. usuario de otra empresa o inactivo) se muestra un
//     aviso y NO se inventa ni pierde información.
//   - Se puede editar y cambiar entre ambos tipos en cualquier momento.
//   - Compatibilidad: acepta responsables legados solo-texto (string) y
//     los normaliza a { tipo:'manual', usuarioId:null, nombre }.
// ============================================================================

import { useMemo } from 'react'
import { Field } from '../Common'
import { normalizeResponsable } from '../../services/textilService'

export default function ResponsableField({
  label = 'Responsable',
  hint = null,
  required = false,
  users = [],
  value,
  onChange,
  idPrefix = 'resp',
  disabled = false,
}) {
  const resp = normalizeResponsable(value)
  const usuarios = useMemo(
    () => [...users].sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es')),
    [users]
  )

  const existeUsuario = resp.tipo === 'usuario' && usuarios.some((u) => String(u.id) === String(resp.usuarioId))

  const cambiarTipo = (tipo) => {
    if (tipo === 'usuario') {
      // Al pasar a usuario se limpia la selección manual (elige del select)
      onChange({ tipo: 'usuario', usuarioId: null, nombre: '' })
    } else {
      onChange({ tipo: 'manual', usuarioId: null, nombre: resp.tipo === 'usuario' ? '' : resp.nombre })
    }
  }

  const seleccionarUsuario = (uid) => {
    const u = usuarios.find((x) => String(x.id) === String(uid))
    if (!u) {
      onChange({ tipo: 'usuario', usuarioId: null, nombre: '' })
      return
    }
    // Guarda el ID REAL del usuario + su nombre
    onChange({ tipo: 'usuario', usuarioId: u.id, nombre: u.nombre })
  }

  const escribirManual = (e) => {
    onChange({ tipo: 'manual', usuarioId: null, nombre: e.target.value })
  }

  return (
    <Field label={label} required={required} hint={hint} htmlFor={`${idPrefix}-tipo`}>
      <div className="resp-field">
        <div className="resp-modes" role="radiogroup" aria-label={`${label}: tipo`}>
          <label className="resp-mode" data-active={resp.tipo === 'usuario'}>
            <input
              id={`${idPrefix}-tipo`}
              type="radio"
              name={`${idPrefix}-modo`}
              value="usuario"
              checked={resp.tipo === 'usuario'}
              onChange={() => cambiarTipo('usuario')}
              disabled={disabled}
            />
            <span>Usuario de la empresa</span>
          </label>
          <label className="resp-mode" data-active={resp.tipo === 'manual'}>
            <input
              type="radio"
              name={`${idPrefix}-modo`}
              value="manual"
              checked={resp.tipo === 'manual'}
              onChange={() => cambiarTipo('manual')}
              disabled={disabled}
            />
            <span>Manual</span>
          </label>
        </div>

        {resp.tipo === 'usuario' ? (
          <>
            <select
              className="select"
              value={resp.usuarioId || ''}
              onChange={(e) => seleccionarUsuario(e.target.value)}
              disabled={disabled}
              aria-label={`${label}: usuario de la empresa`}
            >
              <option value="">-- Seleccione un usuario --</option>
              {usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre}
                  {u.username ? ` (@${u.username})` : ''}
                </option>
              ))}
            </select>
            {resp.usuarioId && !existeUsuario ? (
              <small className="resp-warn">
                El usuario guardado no pertenece a la empresa actual (o está inactivo). Se
                conserva «{resp.nombre}» — puede reasignarlo si lo desea.
              </small>
            ) : null}
            {usuarios.length === 0 ? (
              <small className="resp-warn">
                No hay usuarios activos vinculados a esta empresa; utilice el modo manual.
              </small>
            ) : null}
          </>
        ) : (
          <input
            className="input"
            type="text"
            placeholder="Nombre del responsable (manual)"
            value={resp.nombre}
            onChange={escribirManual}
            disabled={disabled}
            aria-label={`${label}: nombre manual`}
          />
        )}
      </div>
    </Field>
  )
}
