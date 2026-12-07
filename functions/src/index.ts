import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { beforeUserCreated } from 'firebase-functions/v2/identity';

admin.initializeApp();
const db = admin.firestore();

const STARTER_CREDITS = 100;
const RENDER_COST = 20;

export const initUserCredits = beforeUserCreated(async (event) => {
  const uid = event.data?.uid;
  if (!uid) return;
  await db.collection('users').doc(uid).set(
    {
      email: event.data?.email || '',
      credits: STARTER_CREDITS,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
});

export const generateStoryPlan = onCall(
  { secrets: ['GEMINI_API_KEY'] },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in with Google first.');
    const { prompt, durationSec = 45, cast = ['kip_c', 'leo_c', 'mia'], userAiKey } = req.data as {
      prompt: string;
      durationSec?: number;
      cast?: string[];
      userAiKey?: string;
    };
    const apiKey = userAiKey || process.env.GEMINI_API_KEY;
    if (!apiKey) throw new HttpsError('failed-precondition', 'Missing GEMINI_API_KEY.');

    const sysPrompt = `You are a Town Story Engine director. Return ONLY valid JSON: {"script": "...", "plan": {"cast": {...}, "beats": [...]}}.
Rules:
- Target ~${durationSec}s (${Math.max(4, Math.round(durationSec / 3.5))} beats, 1 sentence per beat).
- Use cast keys from: ${cast.join(', ')}.
- Sets: school_hall, school_front, cafeteria, driveway, park, bedroom, school_hall_night.
- Always set "world_az": true on shots, keep actors >= 4.5 studs apart, and swap expressive faces (sad, cry, shock, blushing, love, laugh) on every action/drop.`;

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${sysPrompt}\n\nPremise: ${prompt}` }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      }
    );
    if (!resp.ok) {
      throw new HttpsError('internal', `Gemini API failed: ${resp.status}`);
    }
    const json = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    return JSON.parse(raw);
  }
);

export const triggerRender = onCall(
  { secrets: ['GITHUB_PAT'] },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in with Google first.');
    const uid = req.auth.uid;
    const { repo, script, planJson, voice, githubToken } = req.data as {
      repo: string;
      script: string;
      planJson: string;
      voice: string;
      githubToken?: string;
    };
    const token = githubToken || process.env.GITHUB_PAT;
    if (!token) throw new HttpsError('failed-precondition', 'Missing GITHUB_PAT.');

    const userRef = db.collection('users').doc(uid);
    const creditsLeft = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const cur = snap.exists ? (snap.data()?.credits ?? 0) : STARTER_CREDITS;
      if (cur < RENDER_COST) {
        throw new HttpsError('resource-exhausted', `Need ${RENDER_COST} credits (you have ${cur}).`);
      }
      const next = cur - RENDER_COST;
      tx.set(userRef, { credits: next }, { merge: true });
      return next;
    });

    const jobRef = userRef.collection('jobs').doc();
    const runUrl = `https://github.com/${repo}/actions`;

    // Dispatch GitHub Actions workflow on the user's render repo
    const ghResp = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/story-45s-render.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ref: 'main',
          inputs: {
            voice,
            script_b64: Buffer.from(script).toString('base64'),
            plan_b64: Buffer.from(planJson).toString('base64'),
          },
        }),
      }
    );
    if (!ghResp.ok) {
      throw new HttpsError('internal', `GitHub dispatch failed (${ghResp.status}).`);
    }

    await jobRef.set({
      title: script.split('\n')[0].slice(0, 48),
      status: 'dispatched',
      runUrl,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return { jobId: jobRef.id, runUrl, creditsLeft };
  }
);
