#!/usr/bin/env node
// ============================================================================
// CLONAR ENTORNO PROD → HELP CON USUARIOS AISLADOS (_h / _H) Y CONTRASEÑA 123456
// ============================================================================
// Clona todas las colecciones de `environments/prod` hacia `environments/help`
// SIN tocar las cuentas ni contraseñas reales de PROD:
//   - A cada correo en HELP le agrega `_h` antes del `@` (ej. juan@dominio.com -> juan_h@dominio.com)
//   - Al fullName le agrega ` _H` (ej. Juan Perez -> Juan Perez _H)
//   - Crea una cuenta nueva en Firebase Auth con ese correo `_h` y contraseña `123456`
//   - Actualiza el nuevo UID en `users`, `usernames`, `memberships`, `assignments`,
//     `userCompanies`, `userBranches`, `userWarehouses`, `userRoles`, `locationPermissions`
//     y `tempGrants` dentro de `environments/help` para que todo siga vinculado.
//
// USO:
//   node scripts/clonar-prod-a-help.mjs            # Simulación (dry-run)
//   node scripts/clonar-prod-a-help.mjs --execute  # Ejecución real
// ============================================================================

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { initializeApp, cert } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'

const args = process.argv.slice(2)
const sourceEnv = args.includes('--source') ? args[args.indexOf('--source') + 1] : 'prod'
const targetEnv = args.includes('--target') ? args[args.indexOf('--target') + 1] : 'help'
const newPassword = args.includes('--password') ? args[args.indexOf('--password') + 1] : '123456'
const EXECUTE = args.includes('--execute')

if (targetEnv === 'prod') {
  console.error('ERROR: El entorno destino no puede ser "prod" por seguridad.')
  process.exit(1)
}

if (String(newPassword).length < 6) {
  console.error('ERROR: Firebase Auth exige al menos 6 caracteres para la contraseña.')
  process.exit(1)
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const keyPath = path.join(__dirname, '..', 'serviceAccountKey.json')

if (!fs.existsSync(keyPath)) {
  console.error('ERROR: No se encontró serviceAccountKey.json en la raíz del proyecto.')
  process.exit(1)
}

const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'))
const app = initializeApp({ credential: cert(serviceAccount) })
const db = getFirestore(app)
const auth = getAuth(app)

let docsLeidos = 0
let docsEscritos = 0
let docsBorrados = 0

function transformarEmailHelp(email) {
  const clean = String(email || '').trim().toLowerCase()
  const atIdx = clean.indexOf('@')
  if (atIdx === -1) return `${clean}_h`
  const local = clean.slice(0, atIdx)
  const domain = clean.slice(atIdx)
  if (local.endsWith('_h')) return clean
  return `${local}_h${domain}`
}

function transformarNombreHelp(fullName, fallback = '') {
  const base = String(fullName || fallback || '').trim()
  if (!base) return '_H'
  if (base.endsWith('_H')) return base
  return `${base} _H`
}

function reemplazarUidsEnObjeto(val, uidMap) {
  if (typeof val === 'string') {
    return uidMap.has(val) ? uidMap.get(val) : val
  }
  if (Array.isArray(val)) {
    return val.map((item) => reemplazarUidsEnObjeto(item, uidMap))
  }
  if (val && typeof val === 'object') {
    // Respetar Timestamps, GeoPoints, DocumentReferences u objetos especiales de Firestore
    if (typeof val.toDate === 'function' || val._latitude !== undefined || val.path !== undefined) {
      return val
    }
    const out = {}
    for (const [k, v] of Object.entries(val)) {
      out[k] = reemplazarUidsEnObjeto(v, uidMap)
    }
    return out
  }
  return val
}

async function deleteCollectionRecursive(colRef) {
  const snap = await colRef.get()
  if (snap.empty) return

  let batch = db.batch()
  let ops = 0

  for (const docSnap of snap.docs) {
    const subcols = await docSnap.ref.listCollections()
    for (const sub of subcols) {
      await deleteCollectionRecursive(sub)
    }

    if (EXECUTE) {
      batch.delete(docSnap.ref)
      ops++
      docsBorrados++
      if (ops >= 400) {
        await batch.commit()
        batch = db.batch()
        ops = 0
      }
    } else {
      docsBorrados++
    }
  }

  if (EXECUTE && ops > 0) {
    await batch.commit()
  }
}

async function copyCollectionRecursive(srcColRef, dstColRef, uidMap, emailMap) {
  const snap = await srcColRef.get()
  if (snap.empty) return

  let batch = db.batch()
  let ops = 0
  const colName = srcColRef.id

  for (const docSnap of snap.docs) {
    docsLeidos++
    let data = reemplazarUidsEnObjeto(docSnap.data(), uidMap)
    let targetDocId = uidMap.has(docSnap.id) ? uidMap.get(docSnap.id) : docSnap.id

    // Ajustar campos específicos según la colección
    if (colName === 'users') {
      const oldUid = docSnap.data().uid || docSnap.id
      const newUid = uidMap.get(oldUid) || targetDocId
      const newEmail = emailMap.get(oldUid) || transformarEmailHelp(data.email)
      data = {
        ...data,
        uid: newUid,
        email: newEmail,
        fullName: transformarNombreHelp(data.fullName, data.username),
      }
      targetDocId = newUid
    } else if (colName === 'usernames') {
      const oldUid = docSnap.data().uid
      const newUid = uidMap.get(oldUid) || data.uid
      const newEmail = emailMap.get(oldUid) || transformarEmailHelp(data.email)
      data = {
        ...data,
        uid: newUid,
        email: newEmail,
      }
    } else if (data && typeof data === 'object' && typeof data.email === 'string' && data.email.includes('@')) {
      const oldUid = docSnap.data().uid || docSnap.data().userId
      if (oldUid && emailMap.has(oldUid)) {
        data = { ...data, email: emailMap.get(oldUid) }
      }
    }

    const dstDocRef = dstColRef.doc(targetDocId)

    if (EXECUTE) {
      batch.set(dstDocRef, data)
      ops++
      docsEscritos++
      if (ops >= 400) {
        await batch.commit()
        batch = db.batch()
        ops = 0
      }
    } else {
      docsEscritos++
    }

    const subcols = await docSnap.ref.listCollections()
    for (const sub of subcols) {
      await copyCollectionRecursive(sub, dstDocRef.collection(sub.id), uidMap, emailMap)
    }
  }

  if (EXECUTE && ops > 0) {
    await batch.commit()
  }
}

async function main() {
  console.log('======================================================================')
  console.log(` Proyecto Firebase : ${serviceAccount.project_id}`)
  console.log(` Origen (intacto)  : environments/${sourceEnv}`)
  console.log(` Destino           : environments/${targetEnv}`)
  console.log(` Sufijo correo     : _h (antes de @)`)
  console.log(` Sufijo nombre     : _H`)
  console.log(` Contraseña HELP   : ${newPassword}`)
  console.log(` Modo              : ${EXECUTE ? 'EJECUCIÓN REAL' : 'SIMULACIÓN (dry-run)'}`)
  console.log('======================================================================')

  const srcRoot = db.doc(`environments/${sourceEnv}`)
  const dstRoot = db.doc(`environments/${targetEnv}`)

  const srcSnap = await srcRoot.get()
  const srcSubcols = await srcRoot.listCollections()

  if (!srcSnap.exists && srcSubcols.length === 0) {
    throw new Error(`No existen datos en environments/${sourceEnv}.`)
  }

  // 1. Preparar / crear cuentas independientes en Firebase Auth para HELP (con _h)
  console.log(`\n[1/3] Preparando cuentas independientes en Firebase Auth (sin tocar PROD)...`)
  const usersSnap = await srcRoot.collection('users').get()
  const uidMap = new Map()   // oldUid -> newHelpUid
  const emailMap = new Map() // oldUid -> newHelpEmail

  let authCreados = 0
  let authActualizados = 0
  let authErrores = 0

  for (const uDoc of usersSnap.docs) {
    const u = uDoc.data()
    if (u.deleted) continue
    const oldUid = u.uid || uDoc.id
    const helpEmail = transformarEmailHelp(u.email)
    const helpName = transformarNombreHelp(u.fullName, u.username)
    emailMap.set(oldUid, helpEmail)

    if (!EXECUTE) {
      const fakeNewUid = `help_${oldUid}`
      uidMap.set(oldUid, fakeNewUid)
      console.log(`      [dry-run] ${u.username || oldUid}:`)
      console.log(`                Correo : ${u.email} -> ${helpEmail}`)
      console.log(`                Nombre : ${u.fullName || ''} -> ${helpName}`)
      authCreados++
      continue
    }

    try {
      // Si ya existía el usuario _h de una clonación anterior, solo actualizamos su clave y nombre
      const existing = await auth.getUserByEmail(helpEmail)
      await auth.updateUser(existing.uid, {
        password: newPassword,
        displayName: helpName,
        disabled: u.enabled === false,
      })
      uidMap.set(oldUid, existing.uid)
      authActualizados++
      console.log(`      [ACTUALIZADO] ${helpEmail} (${helpName})`)
    } catch (err) {
      if (err?.code === 'auth/user-not-found') {
        try {
          const createdUser = await auth.createUser({
            email: helpEmail,
            password: newPassword,
            displayName: helpName,
            disabled: u.enabled === false,
          })
          uidMap.set(oldUid, createdUser.uid)
          authCreados++
          console.log(`      [CREADO] ${helpEmail} (${helpName})`)
        } catch (createErr) {
          authErrores++
          console.error(`      [ERROR] No se pudo crear ${helpEmail}: ${createErr.message}`)
        }
      } else {
        authErrores++
        console.error(`      [ERROR] Error consultando ${helpEmail}: ${err.message}`)
      }
    }
  }

  // 2. Limpiar entorno destino para que sea un espejo limpio de PROD
  console.log(`\n[2/3] Limpiando datos previos en environments/${targetEnv}...`)
  const dstSubcols = await dstRoot.listCollections()
  for (const sub of dstSubcols) {
    await deleteCollectionRecursive(sub)
  }
  console.log(`      Documentos previos ${EXECUTE ? 'eliminados' : 'a eliminar'}: ${docsBorrados}`)

  // 3. Copiar todas las colecciones reemplazando UIDs, correos (_h) y nombres (_H)
  console.log(`\n[3/3] Copiando colecciones desde environments/${sourceEnv} → environments/${targetEnv}...`)
  if (EXECUTE) {
    await dstRoot.set({
      ...(srcSnap.exists ? srcSnap.data() : {}),
      name: targetEnv.toUpperCase(),
      clonedFrom: sourceEnv,
      clonedAt: FieldValue.serverTimestamp(),
    })
  }

  for (const col of srcSubcols) {
    const antes = docsEscritos
    await copyCollectionRecursive(col, dstRoot.collection(col.id), uidMap, emailMap)
    console.log(`      • ${col.id}: ${docsEscritos - antes} documentos`)
  }
  console.log(`      Total documentos ${EXECUTE ? 'copiados' : 'a copiar'}: ${docsEscritos}`)

  console.log('\n======================================================================')
  console.log(' RESUMEN')
  console.log('======================================================================')
  console.log(`PROD intacto        : Sí (contraseñas y correos originales sin cambios)`)
  console.log(`Documentos leídos   : ${docsLeidos}`)
  console.log(`Documentos copiados : ${docsEscritos}`)
  console.log(`Auth HELP creados   : ${authCreados}`)
  console.log(`Auth HELP actualiz. : ${authActualizados}`)
  if (authErrores > 0) console.log(`Auth errores        : ${authErrores}`)

  if (!EXECUTE) {
    console.log('\nMODO SIMULACIÓN: No se aplicaron cambios reales.')
    console.log('Ejecuta con --execute para realizar la copia:')
    console.log(`  node scripts/clonar-prod-a-help.mjs --execute`)
  }

  await app.delete()
}

main().catch(async (err) => {
  console.error('\n[ERROR FATAL]', err.message || err)
  try { await app.delete() } catch {}
  process.exit(1)
})