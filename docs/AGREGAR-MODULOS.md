# Guía: agregar un módulo nuevo al sistema

Agregar un módulo (por ejemplo **Clientes**) requiere **3 pasos** y cero cambios en el
sistema de permisos o de navegación: todo se administra desde la base de datos.

## Paso 1 — Crea la carpeta del módulo

```
src/modules/clientes/
├── screens/
│   └── ClientesScreen.jsx
└── services/            (opcional, si el módulo tiene lógica propia)
```

Puedes copiar `src/modules/organization/screens/GenericModuleScreen.jsx` como plantilla:
incluye el encabezado, el chequeo de permisos y la lista de funcionalidades del rol.

Plantilla mínima:

```jsx
import { PageHeader } from '../../../shared/components/PageHeader'
import { useAuth } from '../../../shared/contexts/AuthContext'
import { useCurrentSubmenu } from '../../../shared/hooks/useCurrentSubmenu'

export default function ClientesScreen() {
  const submenu = useCurrentSubmenu()      // datos del submenú (nombre, icono…)
  const { can, envId } = useAuth()         // permisos del rol activo

  return (
    <div>
      <PageHeader icon={submenu?.icon} title={submenu?.name} description={submenu?.description}
        actions={can('clientes', 'create') ? <button className="btn btn-primary">+ Nuevo</button> : null}
      />
      {/* … tabla, formularios, etc. … */}
    </div>
  )
}
```

Helpers útiles:

| Necesito | Uso |
|---|---|
| ¿Puede crear/editar/eliminar? | `can('clientes', 'create')` / `'edit'` / `'delete'` / `'toggle_status'` |
| CRUD con eliminación lógica | `listAll`, `createDoc`, `updateDocById`, `setEnabled`, `logicalDelete` de `shared/services/firestoreService` |
| Confirmar una acción | `useConfirm()` (ver README §5.4) |
| Notificar resultado | `useToast().success('…')` |

## Paso 2 — Registra la pantalla

En `src/modules/_registry.js`:

```js
const registry = {
  // … módulos existentes …
  clientes: lazy(() => import('./clientes/screens/ClientesScreen')),
}
```

## Paso 3 — Crea el submenú desde el sistema (sin tocar código)

Como **Superadministrador**:

1. **Administración → Submenús → + Nuevo submenú**
   - Menú principal: el que corresponda (o créalo en *Menús*).
   - Nombre: `Clientes`
   - Identificador (key): `clientes` ← **debe coincidir con el registry**
   - Ruta: `/ventas/clientes` (o la que prefieras)
   - Icono, orden y estado.
2. En el mismo modal, en **Funcionalidades del submenú**, agrega las acciones
   (Ver/listar, Nuevo, Editar, Habilitar/Deshabilitar, Eliminar, o códigos propios
   como `approve`).
3. **Administración → Permisos**: marca las funcionalidades para cada rol.
4. Los usuarios verán el módulo al volver a iniciar sesión.

> **Importante (req. 3.3):** las funcionalidades deben corresponder a operaciones
> REALES implementadas por tu pantalla. Crear la funcionalidad `approve` en la base
> de datos no genera la operación automáticamente: tu módulo debe implementarla y
> protegerla con `can('clientes', 'approve')`.

## ¿Y los datos del módulo?

Crea tus colecciones bajo el entorno para mantener el aislamiento:

```
environments/{envId}/clientes/{clienteId}
```

Con el servicio genérico:

```js
import { listAll, createDoc } from '../../../shared/services/firestoreService'

const clientes = await listAll(envId, 'clientes')          // environments/{env}/clientes
await createDoc(envId, 'clientes', null, { nombre: '…' })  // alta con createdAt/updatedAt
```

Si la colección debe escribirse solo por roles específicos, extiende
`firestore.rules` siguiendo el patrón de las colecciones existentes (por ejemplo,
imita el bloque `match /{collection}/{docId}` restringiendo los nombres permitidos).
