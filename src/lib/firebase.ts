import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  browserLocalPersistence,
  getAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth'
import { firebaseConfig, isFirebaseConfigured } from './env'

let app: FirebaseApp | null = null
let firebaseAuth: Auth | null = null

if (isFirebaseConfigured) {
  app = initializeApp({
    apiKey: firebaseConfig.apiKey,
    authDomain: firebaseConfig.authDomain,
    projectId: firebaseConfig.projectId,
    appId: firebaseConfig.appId,
  })
  firebaseAuth = getAuth(app)
  void setPersistence(firebaseAuth, browserLocalPersistence)
}

export { firebaseAuth }
