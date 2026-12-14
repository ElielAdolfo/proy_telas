# Sistema Modular de Gestión — React + Vite + Firebase

Sistema base **100% modular** con autenticación, entornos separados (HELP/PROD), navegación
dinámica administrada desde la base de datos, roles, permisos por funcionalidad y
confirmaciones globales. Diseño responsive para escritorio, portátiles, tablets y Android.

> **Probado localmente** de extremo a extremo con Firebase Emulator Suite (Auth + Firestore),
> incluyendo login por usuario/correo, registro, recuperación de contraseña, cambio de entorno,
> CRUD de menús/submenús/roles/usuarios, edición de permisos y vistas móviles.

---

## 1. Contenido

| Requerimiento | Estado |
|---|---|
| Login con usuario **o** correo + mostrar/ocultar contraseña | ✔ |
| Selector de entorno HELP / PROD (arriba a la izquierda del login) | ✔ |
| Separación total de datos por entorno (`environments/help` vs `environments/prod`) | ✔ |
| Registro de usuarios (rol inicial: Consulta) | ✔ |
| Recuperación de contraseña por correo | ✔ |
| Navegación dinámica: menús, submenús y funcionalidades desde Firestore | ✔ |
| Administración de Menús, Submenús (+ funcionalidades), Roles, Permisos, Usuarios | ✔ |
| Permisos por funcionalidad (ver/nuevo/editar/habilitar/eliminar/…) aplicados en UI y reglas | ✔ |
| Sistema global de confirmaciones reutilizable (`useConfirm`) | ✔ |
| Eliminación lógica en todos los registros | ✔ |
| Configuración inicial automática e idempotente | ✔ |
| Seguridad: Firestore Rules con aislamiento por entorno | ✔ |
| Responsive (drawer en móvil, safe areas) | ✔ |
| Usuarios demo HELP (contraseña `123456`) | ✔ |

---

## 2. Estructura del proyecto

```
├── index.html
├── package.json
├── vite.config.js
├── .env.example              ← copiar a .env y completar
├── firebase.json             ← config de emuladores + reglas
├── firestore.rules           ← REGLAS DE SEGURIDAD (implementar en Firebase)
├── firestore.indexes.json
├── scripts/
│   └── seed.mjs              ← instalador de datos iniciales (Admin SDK)
├── docs/
│   ├── FIREBASE-SETUP.md     ← guía paso a paso de Firebase
│   └── AGREGAR-MODULOS.md    ← guía para agregar módulos nuevos
└── src/
    ├── main.jsx              ← punto de entrada (providers)
    ├── App.jsx               ← rutas públicas/protegidas + enrutador dinámico
    ├── config/
    │   ├── environments.js   ← REGISTRO DE ENTORNOS (HELP, PROD, futuros)
    │   └── firebase.js       ← init Firebase por entorno + emuladores
    ├── styles/               ← sistema de diseño (CSS puro, sin dependencias)
    ├── seeding/
    │   ├── initialData.js    ← datos iniciales (roles, menús, permisos, demos)
    │   └── seedService.js    ← auto-configuración idempotente
    ├── shared/
    │   ├── components/       ← Icon, Modal, Dropdown, Common (Switch, Badge…),
    │   │   └── layout/       ← MainLayout, Sidebar (nav dinámica), Header
    │   ├── contexts/         ← Environment, Auth (permisos), Confirm, Toast
    │   ├── hooks/            ← useCurrentSubmenu
    │   ├── services/         ← authService, firestoreService (CRUD genérico)
    │   └── utils/            ← errores en español, validadores, formatos
    └── modules/              ← ★ MÓDULOS DE NEGOCIO ★
        ├── _registry.js      ← registro de pantallas por `key`
        ├── auth/             ← login, registro, recuperación
        ├── dashboard/        ← panel de control
        ├── administration/   ← menús, submenús, roles, permisos, usuarios
        └── organization/     ← empresas, sucursales, almacenes (plantilla)
```

**Principio modular:** cada módulo vive en `src/modules/<modulo>/` y se conecta mediante su
`key` en `_registry.js`. Agregar un módulo nuevo **no toca** el sistema de permisos ni la
navegación (ver `docs/AGREGAR-MODULOS.md`).

---

## 3. Instalación rápida

### 3.1 Instalar dependencias

```bash
npm install        # o: bun install / yarn
```

> Requiere Node 18+. Dependencias de ejecución: `react`, `react-dom`, `react-router-dom`,
> `firebase`. Dev: `vite`, `@vitejs/plugin-react`, `firebase-admin` (solo para el script
> de instalación).

### 3.2 Configurar Firebase

1. Copia `.env.example` → `.env` y completa los valores de tu proyecto Firebase
   (Configuración del proyecto → Tus apps → Web).
2. Opcionalmente define un proyecto Firebase **exclusivo para PROD**
   (`VITE_FB_PROD_*`). Si lo dejas vacío, PROD comparte el proyecto principal y la
   separación se garantiza por rutas + reglas de seguridad.
3. En Firebase Console → Authentication → Sign-in method, habilita
   **Correo/contraseña**.
4. Implementa las reglas: pega el contenido de `firestore.rules` en
   Firebase Console → Firestore Database → Reglas (o `firebase deploy --only firestore:rules`).

### 3.3 Instalar los datos iniciales

```bash
# HELP (crea 6 usuarios demo con contraseña 123456)
GOOGLE_APPLICATION_CREDENTIALS=./serviceAccountKey.json \
  npm run seed -- --env help --demo

# PROD (crea SOLO el superadministrador con contraseña segura)
GOOGLE_APPLICATION_CREDENTIALS=./serviceAccountKey.json \
  npm run seed -- --env prod --admin-email admin@tuempresa.com --admin-password "Clave-Segura-2024"
```

`serviceAccountKey.json` se descarga en Firebase Console → Configuración del proyecto →
Cuentas de servicio → Generar clave privada. **Nunca lo subas al repositorio ni al frontend.**

El script es **idempotente**: puede ejecutarse varias veces sin duplicar ni sobrescribir.

### 3.4 Ejecutar

```bash
npm run dev      # http://localhost:5173
```

---

## 4. Usuarios de demostración (entorno HELP)

| Usuario | Correo | Contraseña | Rol |
|---|---|---|---|
| `admin` | admin@demo.com | `123456` | Superadministrador |
| `gerente` | gerente@demo.com | `123456` | Administrador |
| `sucursal` | sucursal@demo.com | `123456` | Responsable de sucursal |
| `almacen` | almacen@demo.com | `123456` | Responsable de almacén |
| `vendedor` | vendedor@demo.com | `123456` | Vendedor |
| `consulta` | consulta@demo.com | `123456` | Consulta (solo lectura) |

> La contraseña `123456` existe **solo** en las cuentas demo de HELP (requerimiento 6.1).
> PROD exige una contraseña segura definida en la instalación (requerimiento 6.2).

---

## 5. ¿Cómo funciona todo?

### 5.1 Entornos (HELP / PROD / futuros)

Toda la data vive bajo documentos raíz:

```
environments/help/...   ← usuarios, menús, roles, permisos, etc. de HELP
environments/prod/...   ← usuarios, menús, roles, permisos, etc. de PROD
```

- El selector del login cambia el entorno (`src/config/environments.js`).
- Un usuario de HELP **no puede** ver datos de PROD ni viceversa (reglas).
- Para crear un entorno nuevo (ej. `qa`): agrega la entrada en
  `src/config/environments.js` y ejecuta `npm run seed -- --env qa`.

### 5.2 Login (usuario o correo)

Firebase Auth solo acepta correo. Para permitir **nombre de usuario**, el registro crea
`environments/{env}/usernames/{usuario}` → `{ uid, email }`. Al iniciar sesión con
usuario, el sistema lo resuelve a correo y luego autentica. Verificación completa:
credenciales → perfil en el entorno → habilitado → rol → permisos → navegación.

### 5.3 Navegación y permisos dinámicos

- **Menú** = agrupador (ej. Administración).
- **Submenú** = pantalla del sistema (ej. Usuarios) con `key` que conecta con
  `_registry.js` y `path` (ruta).
- **Funcionalidad** = acción dentro del submenú (`view`, `create`, `edit`,
  `toggle_status`, `delete`, o cualquier otra que definas).
- **Permisos**: `environments/{env}/permissions/{roleId}` guarda la lista de
  `featureIds` habilitadas para el rol.

En la interfaz: `const { can } = useAuth()` → `can('users', 'create')` oculta/muestra
botones. Las rutas sin permiso muestran "Acceso no autorizado". Las reglas de Firestore
respaldan todo en el backend.

### 5.4 Confirmaciones globales (useConfirm)

```jsx
const confirm = useConfirm()

const ok = await confirm({
  title: 'Confirmar eliminación',
  message: '¿Está seguro…? Esta operación realizará una eliminación lógica…',
  type: 'danger',             // danger | warning | info | success
  confirmText: 'Eliminar',
  cancelText: 'Cancelar',
})
if (!ok) return
// … ejecutar operación con indicador de carga …
```

### 5.5 Eliminación lógica

`logicalDelete()` marca `deleted: true, enabled: false`. Las consultas normales filtran
`deleted`; el historial se conserva (requerimiento 8.1 y 5.8).

---

## 6. Desarrollo con emuladores (sin tocar tu proyecto real)

```bash
npm i -g firebase-tools
firebase emulators:start      # usa el firebase.json incluido (Auth 9099, Firestore 8080)
```

En `.env.local`:

```
VITE_USE_EMULATORS=true
```

Instala los datos en el emulador:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  npm run seed -- --env help --demo
```

---

## 7. Scripts

| Comando | Descripción |
|---|---|
| `npm run dev` | Servidor de desarrollo Vite |
| `npm run build` | Build de producción (`dist/`) |
| `npm run preview` | Previsualiza el build |
| `npm run seed -- --env help --demo` | Instala datos iniciales de HELP |

---

## 8. Notas de seguridad

- Las claves `VITE_FB_*` son de configuración pública del cliente (no son secretos).
  La seguridad real está en las **Firestore Rules** y en la validación del backend.
- `serviceAccountKey.json` (Admin SDK) **jamás** va en el frontend ni en el repo.
- Auto-registro forzado a rol `CONSULT` por reglas: nadie se auto-asigna permisos.
- Cambios de rol/estado solo por Superadministrador del entorno.
- El `get` público de `usernames` es necesario para el login por usuario; expone
  únicamente la relación usuario→correo (documentado a conciencia).

---

## 9. Siguientes pasos (roadmap sugerido)

1. Módulo Empresas/Sucursales/Almacenes (las pantallas plantilla ya están conectadas).
2. Sistema de invitaciones por empresa (el submenú puede crearse ya desde la UI).
3. Cloud Functions para operaciones sensibles (auditoría, reportes).
4. App Android (React Native) consumiendo la **misma** lógica: los servicios de
   `src/shared/services` y `src/seeding/initialData.js` son JS puro y reutilizables;
   solo se reemplaza la capa de UI.

---

## 10. Problemas frecuentes

| Síntoma | Solución |
|---|---|
| "Configuración de Firebase incompleta" | Completa `.env` y reinicia `npm run dev` |
| "No tiene autorización para ingresar al entorno" | El usuario no existe en ese entorno: ejecuta el seed del entorno o regístrate en él |
| `permission-denied` al escribir menús/roles | Debes ser Superadministrador del entorno (reglas) |
| El login por usuario no funciona | Ese entorno necesita su seed (`usernames` del entorno) |
| Cambios de permisos no se reflejan | Los permisos se aplican al volver a iniciar sesión |

Ver también: `docs/FIREBASE-SETUP.md` y `docs/AGREGAR-MODULOS.md`.



para crear el admin de prod

node scripts/seed.mjs --env prod --admin-email admin@tuempresa.com --admin-password "TuClaveSegura"