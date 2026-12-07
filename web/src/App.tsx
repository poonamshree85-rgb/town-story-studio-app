import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Clapperboard, Coins, Github, KeyRound, LogIn, LogOut, Sparkles, Video } from 'lucide-react';
import { auth, db, functions, googleProvider, isFirebaseConfigured } from './firebase';

interface RenderJob {
  id: string;
  title: string;
  status: string;
  runUrl?: string;
  videoUrl?: string;
  createdAt?: { seconds: number };
}

const CAST_OPTIONS = ['kip_c', 'leo_c', 'mia', 'milo_c', 'dad_c', 'mom_c', 'mayor_c', 'police_c'];

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [credits, setCredits] = useState<number>(0);
  const [jobs, setJobs] = useState<RenderJob[]>([]);

  const [githubRepo, setGithubRepo] = useState('poonamshree85-rgb/town-story-blender-render');
  const [githubPat, setGithubPat] = useState('');
  const [aiKey, setAiKey] = useState('');
  const [showKeys, setShowKeys] = useState(false);

  const [prompt, setPrompt] = useState('In this town, whenever you get embarrassed, you sink straight into the floor.');
  const [duration, setDuration] = useState('45');
  const [voice, setVoice] = useState('en-US-AndrewNeural');
  const [selectedCast, setSelectedCast] = useState<string[]>(['kip_c', 'leo_c', 'mia', 'milo_c']);

  const [scriptTxt, setScriptTxt] = useState('');
  const [planJson, setPlanJson] = useState('');
  const [busy, setBusy] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (!auth || !db) return;
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (!u || !db) return;
      const userRef = doc(db, 'users', u.uid);
      onSnapshot(userRef, (snap) => {
        if (snap.exists()) {
          setCredits(snap.data().credits ?? 0);
        }
      });
      const jobsQ = query(collection(db, 'users', u.uid, 'jobs'), orderBy('createdAt', 'desc'));
      onSnapshot(jobsQ, (snap) => {
        setJobs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RenderJob, 'id'>) })));
      });
    });
    return () => unsubAuth();
  }, []);

  const handleGoogleLogin = async () => {
    if (!auth || !googleProvider) return;
    await signInWithPopup(auth, googleProvider);
  };

  const handleLogout = async () => {
    if (!auth) return;
    await signOut(auth);
  };

  const toggleCast = (id: string) => {
    setSelectedCast((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleGenerate = async () => {
    setBusy('generate');
    setStatusMsg('');
    try {
      if (functions && user) {
        const fn = httpsCallable<
          { prompt: string; durationSec: number; cast: string[]; userAiKey?: string },
          { script: string; plan: unknown }
        >(functions, 'generateStoryPlan');
        const res = await fn({
          prompt,
          durationSec: Number(duration),
          cast: selectedCast,
          userAiKey: aiKey || undefined,
        });
        setScriptTxt(res.data.script);
        setPlanJson(JSON.stringify(res.data.plan, null, 2));
        setStatusMsg('Story script and plan.json generated!');
      } else {
        // Local preview fallback when Firebase env vars are not configured yet
        const demoScript = `${prompt}\nMy best friend Leo couldn't stop laughing in front of Maya.\nEverything changed when Milo sprinted out of control outside school.`;
        const demoPlan = {
          cast: Object.fromEntries(selectedCast.map((c) => [c.replace('_c', ''), c])),
          beats: [
            {
              text: prompt,
              set: 'school_hall',
              place: { kip: [-6.5, 0, -70], leo: [0, 0, 0], maya: [4.5, 0, 15] },
              do: [
                { who: 'kip', do: 'run', to: [-4.5, 0], at: 'w0' },
                { who: 'kip', do: 'face', face: 'blushing', at: 'w6' },
                { who: 'kip', do: 'sink', to: 1.8, slam: true, at: 'w8' },
              ],
              shots: [{ at: 'w0', on: ['kip', 'leo', 'maya'], size: 'group', az: 0, world_az: true }],
              life: [0, 1],
            },
          ],
        };
        setScriptTxt(demoScript);
        setPlanJson(JSON.stringify(demoPlan, null, 2));
        setStatusMsg('Preview generated (connect Firebase to enable Cloud AI & Credits).');
      }
    } catch (err) {
      setStatusMsg(`Error: ${(err as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const handleRender = async () => {
    if (!functions || !user) {
      setStatusMsg('Sign in with Google (with Firebase configured) to deduct credits and trigger GitHub Actions.');
      return;
    }
    setBusy('render');
    setStatusMsg('');
    try {
      const fn = httpsCallable<
        { repo: string; script: string; planJson: string; voice: string; githubToken?: string },
        { jobId: string; runUrl: string; creditsLeft: number }
      >(functions, 'triggerRender');
      const res = await fn({
        repo: githubRepo,
        script: scriptTxt,
        planJson,
        voice,
        githubToken: githubPat || undefined,
      });
      setCredits(res.data.creditsLeft);
      setStatusMsg(`Render started on GitHub Actions! Credits left: ${res.data.creditsLeft}`);
    } catch (err) {
      setStatusMsg(`Render error: ${(err as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="container">
      <header className="topbar">
        <div className="brand">
          <Clapperboard size={22} color="#5b8cff" />
          <span>Town Story Studio</span>
        </div>
        <div className="row">
          <span className="badge">
            <Coins size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            {user ? `${credits} Credits` : 'Demo Mode'}
          </span>
          <button className="secondary" onClick={() => setShowKeys((v) => !v)}>
            <KeyRound size={16} /> Keys & GitHub
          </button>
          {isFirebaseConfigured &&
            (user ? (
              <button className="secondary" onClick={handleLogout}>
                <LogOut size={16} /> {user.displayName?.split(' ')[0] || 'Sign out'}
              </button>
            ) : (
              <button onClick={handleGoogleLogin}>
                <LogIn size={16} /> Sign in with Google
              </button>
            ))}
        </div>
      </header>

      {!isFirebaseConfigured && (
        <div className="banner">
          Firebase environment variables are not set yet. Add <code>VITE_FIREBASE_*</code> in <code>.env</code> or GitHub
          Repository Variables to enable Google Sign-In, Firestore Credits, and Cloud Functions.
        </div>
      )}

      {showKeys && (
        <section className="card">
          <h2>
            <Github size={18} /> GitHub & Auth Keys
          </h2>
          <div className="grid">
            <div>
              <label>GitHub Render Repo (owner/name)</label>
              <input value={githubRepo} onChange={(e) => setGithubRepo(e.target.value)} />
            </div>
            <div>
              <label>Personal GitHub Token (optional override)</label>
              <input
                type="password"
                placeholder="ghp_... (leave blank to use server secret)"
                value={githubPat}
                onChange={(e) => setGithubPat(e.target.value)}
              />
            </div>
            <div>
              <label>Personal Gemini / AI Key (optional override)</label>
              <input
                type="password"
                placeholder="AIza... (leave blank to use server secret)"
                value={aiKey}
                onChange={(e) => setAiKey(e.target.value)}
              />
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <h2>
          <Sparkles size={18} /> 1. Story Idea & Cast
        </h2>
        <div style={{ marginBottom: 12 }}>
          <label>Story Premise</label>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </div>
        <div className="grid" style={{ marginBottom: 12 }}>
          <div>
            <label>Duration</label>
            <select value={duration} onChange={(e) => setDuration(e.target.value)}>
              <option value="18">~18 seconds (7 beats · 10 credits)</option>
              <option value="30">~30 seconds (10 beats · 15 credits)</option>
              <option value="45">~45 seconds (13 beats · 20 credits)</option>
            </select>
          </div>
          <div>
            <label>Narrator Voice (edge-tts)</label>
            <select value={voice} onChange={(e) => setVoice(e.target.value)}>
              <option value="en-US-AndrewNeural">en-US-AndrewNeural (Young Man)</option>
              <option value="en-US-EricNeural">en-US-EricNeural (Bright)</option>
              <option value="en-US-AvaNeural">en-US-AvaNeural (Young Woman)</option>
            </select>
          </div>
        </div>
        <div style={{ marginBottom: 14 }}>
          <label>Cast (from your Roblox assets & faces2.zip)</label>
          <div className="chips">
            {CAST_OPTIONS.map((c) => (
              <button
                type="button"
                key={c}
                className={`chip ${selectedCast.includes(c) ? 'active' : ''}`}
                onClick={() => toggleCast(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <button className="pink" onClick={handleGenerate} disabled={Boolean(busy)}>
            <Sparkles size={16} /> {busy === 'generate' ? 'Generating...' : 'Generate Script & Stage'}
          </button>
          <button onClick={handleRender} disabled={Boolean(busy) || !planJson}>
            <Video size={16} /> {busy === 'render' ? 'Dispatching...' : 'Render on GitHub Actions'}
          </button>
        </div>
        {statusMsg && <p style={{ color: '#9ec1ff', marginBottom: 0 }}>{statusMsg}</p>}
      </section>

      {(scriptTxt || planJson) && (
        <section className="card">
          <h2>2. Generated Script & Blender Plan</h2>
          {scriptTxt && <pre>{scriptTxt}</pre>}
          {planJson && <pre>{planJson}</pre>}
        </section>
      )}

      <section className="card">
        <h2>3. Render Jobs</h2>
        {jobs.length === 0 ? (
          <p style={{ color: 'var(--muted)', margin: 0 }}>No render jobs yet.</p>
        ) : (
          jobs.map((j) => (
            <div key={j.id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0' }}>
              <span>
                <strong>{j.title}</strong> — {j.status}
              </span>
              {j.runUrl && (
                <a href={j.runUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>
                  View on GitHub
                </a>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
