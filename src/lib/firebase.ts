import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Use environment variable if available to avoid hardcoded keys in the config file
const config = {
  ...firebaseConfig,
  apiKey: import.meta.env.VITE_GOOGLE_API_KEY || firebaseConfig.apiKey
};

const app = initializeApp(config);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth();
