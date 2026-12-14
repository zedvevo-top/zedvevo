# ZedVevo Awards – Firebase & Automatic YouTube Backend Deployment Guide

This guide covers configuring and deploying the ZedVevo Firebase backend (Authentication, Firestore, Storage, App Check, Cloud Functions 2nd Gen, Hosting) and the official YouTube Data API v3 automatic publishing integration.

## 1. Prerequisites

- Firebase CLI (`npm install -g firebase-tools`)
- Node.js `>= 20`
- A Google Cloud / Firebase project (Blaze pay-as-you-go plan required for Cloud Functions 2nd Gen, Secret Manager, and outbound YouTube Data API calls)
- YouTube channel owned/managed by an authorized ZedVevo administrator

## 2. Google Cloud & YouTube Data API v3 Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select your Firebase project.
2. Enable these APIs:
   - **YouTube Data API v3** (`youtube.googleapis.com`)
   - **Secret Manager API** (`secretmanager.googleapis.com`)
3. Configure **Google Auth Platform / OAuth Consent Screen**:
   - App name: `ZedVevo Awards`
   - Authorized domains: `zedvevo.xyz`, `run.app` (and your Firebase Hosting domain)
   - Scopes (minimum required):
     - `https://www.googleapis.com/auth/youtube.upload`
     - `https://www.googleapis.com/auth/youtube.readonly`
     - `https://www.googleapis.com/auth/youtube.force-ssl`
4. Create an **OAuth 2.0 Client ID** (Application type: **Web application**) and add ALL of the following **Authorized redirect URIs**:
   - `https://ais-dev-lbfgznwrzftzi64hstll52-536044185848.europe-west2.run.app/auth/callback`
   - `https://ais-pre-lbfgznwrzftzi64hstll52-536044185848.europe-west2.run.app/auth/callback`
   - `https://zedvevo.xyz/auth/callback` (if hosting on custom domain)
   - `https://<region>-<project-id>.cloudfunctions.net/youtubeOAuthCallback` (if invoking Cloud Function directly)

## 3. Server Secrets & Environment Variables

Set these server-side secrets in AI Studio (`Settings -> Secrets`) or your hosting environment (never put secrets in `VITE_*` variables):

| Variable | Description |
| --- | --- |
| `YOUTUBE_CLIENT_ID` | Google Cloud OAuth 2.0 Client ID |
| `YOUTUBE_CLIENT_SECRET` | Google Cloud OAuth 2.0 Client Secret |
| `YOUTUBE_TOKEN_ENCRYPTION_KEY` | Optional 32+ character key for AES-256-GCM encryption of the local OAuth token vault |
| `FIREBASE_PROJECT_ID` | Optional override for Firebase Admin token verification |
| `ADMIN_EMAILS` | Comma-separated administrator emails (`topkuchalo@gmail.com,songiezkuchalo@gmail.com`) |

Optional client-side configuration (for deploying to a new standalone Firebase project + App Check):

| Variable | Description |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | Firebase Web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase Auth domain (`<project-id>.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID` | Firebase Project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase Storage bucket (`<project-id>.firebasestorage.app`) |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase Messaging Sender ID |
| `VITE_FIREBASE_APP_ID` | Firebase Web App ID |
| `VITE_FIREBASE_DATABASE_ID` | Firestore database ID (`(default)` or named DB) |
| `VITE_FIREBASE_APPCHECK_SITE_KEY` | Google reCAPTCHA v3 site key for Firebase App Check |

## 4. Firebase Backend Deployment (Firestore, Storage, 2nd Gen Functions, Hosting)

```bash
# 1. Authenticate and target your Firebase project
firebase login
firebase use --add

# 2. Configure Cloud Functions secrets in Google Secret Manager
firebase functions:secrets:set YOUTUBE_CLIENT_ID
firebase functions:secrets:set YOUTUBE_CLIENT_SECRET

# 3. Install & compile Cloud Functions (2nd Gen)
npm --prefix functions install
npm --prefix functions run build

# 4. Build the ZedVevo web frontend
npm run build

# 5. Deploy Firestore rules/indexes, Storage rules, Functions, and Hosting
firebase deploy --only firestore,storage,functions,hosting
```

## 5. Connecting the Official YouTube Channel & Verifying Uploads

1. Sign in to ZedVevo as an authorized administrator (`topkuchalo@gmail.com` or `songiezkuchalo@gmail.com`).
2. Open **Admin Panel -> YouTube Studio** (`/admin/youtube`).
3. Click **Connect YouTube Account** and approve the OAuth consent prompt using the official ZedVevo channel Google account.
4. Confirm the connected channel name, channel ID, and `connected` status badge appear.
5. Select a test video, title, description, category, thumbnail, and set visibility to **Private** (recommended for first verification), then click **Publish to YouTube**.
6. Verify upload progress reaches 100%, a YouTube video ID/URL is returned, and metadata edits/library sync work properly.
