import { useEffect, useState } from 'react';
import { GithubAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Clapperboard, ExternalLink, Github, KeyRound, LogOut, RefreshCw, Sparkles, Video } from 'lucide-react';
import { auth, githubProvider, googleProvider, isFirebaseConfigured } from './firebase';

interface WorkflowRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
}

const DEFAULT_SCRIPT = `In this town, whenever you get embarrassed, you sink straight into the floor.
My best friend Leo yelled a secret across the hallway just to watch me drop.
Then Maya smiled, and one real smile pulled me all the way back up.`;

const DEFAULT_PLAN = {
  cast: { kip: 'kip_c', leo: 'leo_c', maya: 'mia' },
  beats: [
    {
      text: 'In this town, whenever you get embarrassed, you sink straight into the floor.',
      set: 'school_hall',
      place: { kip: [-8, 0, -70], leo: [0, 0, 0], maya: [4.5, 0, 15] },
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

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [githubRepo, setGithubRepo] = useState(
    () => localStorage.getItem('ts_repo') || 'poonamshree85-rgb/town-story-blender-render'
  );
  const [githubToken, setGithubToken] = useState(() => localStorage.getItem('ts_gh_token') || '');
  const [ghUser, setGhUser] = useState<string>('');
  const [showAuth, setShowAuth] = useState(false);

  const [projectName, setProjectName] = useState('custom_story');
  const [scriptTxt, setScriptTxt] = useState(DEFAULT_SCRIPT);
  const [planJson, setPlanJson] = useState(JSON.stringify(DEFAULT_PLAN, null, 2));

  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [busy, setBusy] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    localStorage.setItem('ts_repo', githubRepo);
  }, [githubRepo]);

  useEffect(() => {
    if (githubToken) localStorage.setItem('ts_gh_token', githubToken);
    else localStorage.removeItem('ts_gh_token');
  }, [githubToken]);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (u) => setUser(u));
  }, []);

  useEffect(() => {
    if (!githubToken) {
      setGhUser('');
      return;
    }
    fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${githubToken}`, Accept: 'application/vnd.github+json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setGhUser(d?.login || ''))
      .catch(() => setGhUser(''));
  }, [githubToken]);

  const handleGitHubOAuth = async () => {
    if (!auth || !githubProvider) {
      setShowAuth(true);
      setStatusMsg('Firebase GitHub OAuth not configured yet—enter a GitHub Token below to connect directly.');
      return;
    }
    const res = await signInWithPopup(auth, githubProvider);
    const cred = GithubAuthProvider.credentialFromResult(res);
    if (cred?.accessToken) {
      setGithubToken(cred.accessToken);
      setStatusMsg('Connected with GitHub OAuth!');
    }
  };

  const handleGoogleLogin = async () => {
    if (!auth || !googleProvider) return;
    await signInWithPopup(auth, googleProvider);
  };

  const handleLogout = async () => {
    if (auth) await signOut(auth);
  };

  const fetchRuns = async () => {
    if (!githubRepo) return;
    setBusy('runs');
    try {
      const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
      if (githubToken) headers.Authorization = `Bearer ${githubToken}`;
      const r = await fetch(`https://api.github.com/repos/${githubRepo}/actions/runs?per_page=8`, { headers });
      const data = await r.json();
      setRuns(data.workflow_runs || []);
    } catch (e) {
      setStatusMsg(`Failed to load runs: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    fetchRuns();
  }, [githubRepo, githubToken]);

  const upsertFile = async (path: string, content: string, message: string) => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    };
    const getResp = await fetch(`https://api.github.com/repos/${githubRepo}/contents/${path}`, { headers });
    const existing = getResp.ok ? await getResp.json() : null;
    const body = {
      message,
      content: btoa(unescape(encodeURIComponent(content))),
      ...(existing?.sha ? { sha: existing.sha } : {}),
    };
    const putResp = await fetch(`https://api.github.com/repos/${githubRepo}/contents/${path}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });
    if (!putResp.ok) {
      const err = await putResp.text();
      throw new Error(`GitHub upload failed (${putResp.status}): ${err}`);
    }
  };

  const handleRenderOnGitHub = async () => {
    if (!githubToken) {
      setShowAuth(true);
      setStatusMsg('Connect your GitHub account/token first to trigger renders.');
      return;
    }
    setBusy('render');
    setStatusMsg('');
    try {
      JSON.parse(planJson); // validate JSON
      await upsertFile(
        `projects/${projectName}/script.txt`,
        scriptTxt,
        `Update ${projectName} script from Town Story Studio`
      );
      await upsertFile(
        `projects/${projectName}/plan.json`,
        planJson,
        `Update ${projectName} plan from Town Story Studio`
      );
      const dispResp = await fetch(
        `https://api.github.com/repos/${githubRepo}/actions/workflows/story-45s-render.yml/dispatches`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${githubToken}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ref: 'main' }),
        }
      );
      if (!dispResp.ok) {
        throw new Error(`Workflow dispatch failed (${dispResp.status})`);
      }
      setStatusMsg('Pushed script + plan.json and started GitHub Actions Blender render!');
      setTimeout(fetchRuns, 3000);
    } catch (e) {
      setStatusMsg(`Error: ${(e as Error).message}`);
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
            <Github size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            {ghUser ? `@${ghUser}` : 'Not Connected'}
          </span>
          <button className="secondary" onClick={() => setShowAuth((v) => !v)}>
            <KeyRound size={16} /> Connect GitHub
          </button>
          {isFirebaseConfigured &&
            (user ? (
              <button className="secondary" onClick={handleLogout}>
                <LogOut size={16} /> Sign out
              </button>
            ) : (
              <button onClick={handleGoogleLogin}>Google Sign-In</button>
            ))}
        </div>
      </header>

      {showAuth && (
        <section className="card">
          <h2>
            <Github size={18} /> GitHub Connection (OAuth / Token)
          </h2>
          <div className="row" style={{ marginBottom: 12 }}>
            <button onClick={handleGitHubOAuth}>
              <Github size={16} /> Sign in with GitHub OAuth
            </button>
          </div>
          <div className="grid">
            <div>
              <label>GitHub Render Repository (owner/repo)</label>
              <input value={githubRepo} onChange={(e) => setGithubRepo(e.target.value)} />
            </div>
            <div>
              <label>GitHub Token (repo + workflow scope, stored on device)</label>
              <input
                type="password"
                placeholder="ghp_... or gho_..."
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
              />
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <h2>
          <Sparkles size={18} /> 1. Story Script & Blender Plan
        </h2>
        <div style={{ marginBottom: 12 }}>
          <label>Project Folder Name</label>
          <input value={projectName} onChange={(e) => setProjectName(e.target.value)} />
        </div>
        <div style={{ marginBottom: 12 }}>
          <label>script.txt (paste from AntiGem or edit directly)</label>
          <textarea value={scriptTxt} onChange={(e) => setScriptTxt(e.target.value)} />
        </div>
        <div style={{ marginBottom: 14 }}>
          <label>plan.json (Blender staging)</label>
          <textarea style={{ minHeight: 170, fontFamily: 'monospace', fontSize: '0.82rem' }} value={planJson} onChange={(e) => setPlanJson(e.target.value)} />
        </div>
        <div className="row">
          <button className="pink" onClick={handleRenderOnGitHub} disabled={Boolean(busy)}>
            <Video size={16} /> {busy === 'render' ? 'Starting Render...' : 'Push & Render on GitHub Actions'}
          </button>
        </div>
        {statusMsg && <p style={{ color: '#9ec1ff', marginBottom: 0 }}>{statusMsg}</p>}
      </section>

      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>2. GitHub Actions Renders ({githubRepo})</h2>
          <button className="secondary" onClick={fetchRuns} disabled={busy === 'runs'}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
        {runs.length === 0 ? (
          <p style={{ color: 'var(--muted)', margin: 0 }}>No workflow runs found yet.</p>
        ) : (
          runs.map((r) => (
            <div key={r.id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <span>
                <strong>{r.name}</strong> — {r.status} {r.conclusion ? `(${r.conclusion})` : ''}
              </span>
              <a href={r.html_url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                Open <ExternalLink size={14} />
              </a>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
