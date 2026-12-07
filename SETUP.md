# Town Story Studio — Setup Guide

## 1. Firebase Project (Google Sign-In + Credits + Cloud Functions)
1. Go to [Firebase Console](https://console.firebase.google.com/) and create a project.
2. Enable **Authentication → Sign-in method → Google**.
3. Create a **Firestore Database** (start in production mode; only Cloud Functions need write access to `users/{uid}`).
4. Register a **Web App** in Firebase Project Settings and copy the 6 config values (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).

## 2. GitHub Repository Variables (for Web App & APK)
In your GitHub repo **Settings → Secrets and variables → Actions → Variables**, add:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

Also enable **Settings → Pages → Source: GitHub Actions** to publish the website globally.

## 3. Deploy Cloud Functions & Secrets
```bash
cd functions
pnpm install
firebase functions:secrets:set GEMINI_API_KEY
firebase functions:secrets:set GITHUB_PAT
firebase deploy --only functions
```

## 4. Build the Android APK
Run the **Build Android APK (Capacitor)** workflow in the **Actions** tab on GitHub, then download `town-story-studio-apk` (`app-debug.apk`).
