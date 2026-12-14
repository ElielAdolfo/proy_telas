# Guía de configuración de Firebase (paso a paso)

## 1. Crear/ubicar el proyecto

1. Entra a [console.firebase.google.com](https://console.firebase.google.com).
2. Usa tu proyecto existente o crea uno nuevo.

## 2. Registrar la app web y obtener la configuración

1. **Configuración del proyecto → Tus apps → (web) → Registrar app**.
2. Copia los valores del objeto `firebaseConfig`:

```js
const firebaseConfig = {
  apiKey: "AIza…",                    // → VITE_FB_API_KEY
  authDomain: "tu-app.firebaseapp.com",// → VITE_FB_AUTH_DOMAIN
  projectId: "tu-app",                // → VITE_FB_PROJECT_ID
  storageBucket: "tu-app.appspot.com",// → VITE_FB_STORAGE_BUCKET
  messagingSenderId: "123456789",     // → VITE_FB_MESSAGING_SENDER_ID
  appId: "1:1234:web:abcd",           // → VITE_FB_APP_ID
};
```

3. Pégalos en `.env` (copia primero `.env.example`).

> Estos valores NO son secretos: identifican la app cliente. La protección real
> son las Security Rules (paso 4).

## 3. Habilitar Authentication (correo/contraseña)

**Authentication → Sign-in method → Correo/contraseña → Habilitar → Guardar.**

## 4. Crear Firestore y publicar las reglas

1. **Firestore Database → Crear base de datos** (modo de producción, región cercana).
2. Pestaña **Reglas**: pega el contenido completo de `firestore.rules` de este
   proyecto y pulsa **Publicar**.
   - Alternativa por CLI: `firebase deploy --only firestore:rules`
3. No se necesitan índices compuestos: el sistema ordena en memoria.

## 5. Descargar la cuenta de servicio (para el script de instalación)

1. **Configuración del proyecto → Cuentas de servicio**.
2. Botón **Generar clave privada** → guarda el JSON como
   `serviceAccountKey.json` junto al proyecto (NO lo subas a git).
3. Úsalo así:

```bash
GOOGLE_APPLICATION_CREDENTIALS=./serviceAccountKey.json \
  npm run seed -- --env help --demo
```

## 6. (Opcional) Proyecto Firebase separado para PROD

Para aislamiento total de producción:

1. Crea un segundo proyecto Firebase.
2. Habilita Auth + Firestore y publica las mismas reglas.
3. Completa las variables `VITE_FB_PROD_*` del `.env`.
4. Instala sus datos iniciales con su propia cuenta de servicio:

```bash
GOOGLE_APPLICATION_CREDENTIALS=./serviceAccountKey-prod.json \
  npm run seed -- --env prod --admin-email admin@tuempresa.com --admin-password "Clave-Segura-2024"
```

Si prefieres **un único proyecto**, deja vacías las variables `VITE_FB_PROD_*`:
HELP y PROD compartirán Auth/Firestore pero sus datos vivirán separados bajo
`environments/help/**` y `environments/prod/**`, protegidos por reglas.

## 7. Dominios autorizados

Si despliegas la web en un dominio propio: **Authentication → Settings →
Dominios autorizados → Añadir dominio** (afecta a los enlaces de recuperación
de contraseña).

## 8. Verificación final (checklist)

- [ ] `.env` completo y `npm run dev` sin la pantalla de "configuración incompleta".
- [ ] Login de `admin` / `123456` funciona en HELP (tras el seed).
- [ ] El usuario demo `consulta` NO ve el menú Administración.
- [ ] Al intentar entrar a PROD con un usuario de HELP: "No tiene autorización…".
- [ ] Botones Nuevo/Editar/Eliminar visibles solo con permiso.
