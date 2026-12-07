import { useEffect, useState } from 'react';
import { GithubAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth, githubProvider } from './firebase';

type Tab = 'home' | 'explore' | 'create' | 'win' | 'you';

interface WorkflowRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
}

interface ChatMsg {
  role: 'user' | 'ai';
  text: string;
}

const CAST_LIST = ['kip_c', 'leo_c', 'mia', 'milo_c', 'dad_c', 'mom_c', 'mayor_c', 'police_c'];

const DEFAULT_ASSETS = `town: 14823232878
kip_c: 140471849933649
leo_c: 9897396789
milo_c: 4904844800
dad_c: 2128423326
mayor_c: 5933044292
police_c: 75973767`;

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [githubRepo, setGithubRepo] = useState(
    () => localStorage.getItem('ts_repo') || 'poonamshree85-rgb/town-story-blender-render'
  );
  const [githubToken, setGithubToken] = useState(() => localStorage.getItem('ts_gh_token') || '');
  const [robloxKey, setRobloxKey] = useState(() => localStorage.getItem('ts_rbx_key') || '');
  const [robloxAssets, setRobloxAssets] = useState(DEFAULT_ASSETS);
  const [ghUser, setGhUser] = useState('');

  const [prompt, setPrompt] = useState('In this town, whenever you get embarrassed, you sink straight into the floor.');
  const [duration, setDuration] = useState('45');
  const [selectedCast, setSelectedCast] = useState<string[]>(['kip_c', 'leo_c', 'mia']);
  const [scriptTxt, setScriptTxt] = useState('');
  const [planJson, setPlanJson] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatLog, setChatLog] = useState<ChatMsg[]>([]);

  const [pipelineStep, setPipelineStep] = useState(0);
  const [busy, setBusy] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [runs, setRuns] = useState<WorkflowRun[]>([]);

  useEffect(() => {
    localStorage.setItem('ts_repo', githubRepo);
  }, [githubRepo]);

  useEffect(() => {
    if (githubToken) localStorage.setItem('ts_gh_token', githubToken);
    else localStorage.removeItem('ts_gh_token');
  }, [githubToken]);

  useEffect(() => {
    if (robloxKey) localStorage.setItem('ts_rbx_key', robloxKey);
    else localStorage.removeItem('ts_rbx_key');
  }, [robloxKey]);

  const verifyGitHub = async (tok = githubToken) => {
    if (!tok) { setGhUser(''); return; }
    try {
      const r = await fetch('https://api.github.com/user', {
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const u = await r.json();
      setGhUser(u.login || '');
      setStatusMsg(`Connected to GitHub as @${u.login}`);
    } catch (e) {
      setGhUser('');
      setStatusMsg(`GitHub auth failed: ${(e as Error).message}`);
    }
  };

  const loadRuns = async () => {
    if (!githubRepo) return;
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
    if (githubToken) headers.Authorization = `Bearer ${githubToken}`;
    try {
      const r = await fetch(`https://api.github.com/repos/${githubRepo}/actions/runs?per_page=8`, { headers });
      const d = await r.json();
      setRuns(d.workflow_runs || []);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    verifyGitHub();
    loadRuns();
  }, []);

  const toggleCast = (id: string) => {
    setSelectedCast((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleGitHubOAuth = async () => {
    if (!auth || !githubProvider) {
      setTab('you');
      setStatusMsg('Paste your GitHub Token (repo + workflow scope) below to connect.');
      return;
    }
    const res = await signInWithPopup(auth, githubProvider);
    const cred = GithubAuthProvider.credentialFromResult(res);
    if (cred?.accessToken) {
      setGithubToken(cred.accessToken);
      await verifyGitHub(cred.accessToken);
    }
  };

  const callGitHubModels = async (messages: Array<{ role: string; content: string }>) => {
    const resp = await fetch('https://models.inference.ai.azure.com/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${githubToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini', response_format: { type: 'json_object' }, messages }),
    });
    if (!resp.ok) throw new Error(`GitHub Models HTTP ${resp.status}`);
    const data = await resp.json();
    return JSON.parse(data.choices[0].message.content);
  };

  const handleGenerateWithAI = async () => {
    setBusy('ai');
    setStatusMsg('');
    setPipelineStep(1);
    try {
      if (githubToken) {
        try {
          const sys = `You are a Town Story Engine director. Return ONLY JSON {"script": "...", "plan": {"cast": {...}, "beats": [...]}}.
Target ${duration}s. Use selected cast: ${selectedCast.join(', ')}.
Sets: school_hall, school_front, cafeteria, driveway, park.
Rules: world_az: true on every shot, actors >= 4.5 studs apart, expressive faces (sad, cry, shock, blushing, love, laugh) on every drop/action.`;
          const parsed = await callGitHubModels([
            { role: 'system', content: sys },
            { role: 'user', content: `Story premise: ${prompt}` },
          ]);
          setScriptTxt(parsed.script || prompt);
          setPlanJson(JSON.stringify(parsed.plan, null, 2));
          setChatLog([{ role: 'ai', text: 'Generated script & plan.json! Tell me if you want to add characters or change any scene.' }]);
          setStatusMsg('AI generated script.txt & plan.json via GitHub Models!');
          setBusy('');
          return;
        } catch {
          /* fall through to recipe fallback */
        }
      }
      const castMap = Object.fromEntries(selectedCast.map((c) => [c.replace('_c', ''), c]));
      const fallbackScript = `${prompt}\nMy best friend Leo yelled a secret across the hallway just to watch me drop.\nMaya laughed and helped me back up.`;
      const fallbackPlan = {
        cast: castMap,
        beats: [
          {
            text: prompt,
            set: 'school_hall',
            place: { kip: [-9.0, 0, -70], leo: [0, 0, 0], maya: [4.5, 0, 15] },
            do: [
              { who: 'kip', do: 'run', to: [-4.5, 0], at: 'w0' },
              { who: 'kip', do: 'face', face: 'sad', at: 'w6' },
              { who: 'kip', do: 'sink', to: 1.8, slam: true, at: 'w8' },
              { who: 'leo', do: 'point', xy: [-4.5, 0], at: 'w8' },
            ],
            shots: [{ at: 'w0', on: ['kip', 'leo', 'maya'], size: 'group', az: 0, world_az: true }],
            life: [0, 1],
          },
        ],
      };
      setScriptTxt(fallbackScript);
      setPlanJson(JSON.stringify(fallbackPlan, null, 2));
      setChatLog([{ role: 'ai', text: 'Created starter script & plan! Chat here to add characters (e.g. "add mayor_c") or edit beats.' }]);
      setStatusMsg('Generated script & plan.json using Town Story recipe.');
    } finally {
      setBusy('');
    }
  };

  const handleChatEdit = async () => {
    const msg = chatInput.trim();
    if (!msg || !planJson) return;
    setChatInput('');
    setChatLog((prev) => [...prev, { role: 'user', text: msg }]);
    setBusy('chat');
    try {
      if (githubToken) {
        try {
          const sys = `Edit the given Town Story script and plan.json according to the user's request. Available characters: ${CAST_LIST.join(', ')}. Keep world_az: true, >=4.5 stud spacing, and expressive faces (sad, cry, shock, blushing, love, laugh). Return ONLY JSON {"reply": "...", "script": "...", "plan": {...}}.`;
          const res = await callGitHubModels([
            { role: 'system', content: sys },
            { role: 'user', content: `Current script:\n${scriptTxt}\n\nCurrent plan:\n${planJson}\n\nUser edit: ${msg}` },
          ]);
          if (res.script) setScriptTxt(res.script);
          if (res.plan) setPlanJson(JSON.stringify(res.plan, null, 2));
          setChatLog((prev) => [...prev, { role: 'ai', text: res.reply || 'Updated script & plan.json!' }]);
          setBusy('');
          return;
        } catch {
          /* local edit fallback */
        }
      }
      // Local character-add / edit fallback
      const parsed = JSON.parse(planJson);
      const added: string[] = [];
      CAST_LIST.forEach((c) => {
        const short = c.replace('_c', '');
        if (msg.toLowerCase().includes(c) || msg.toLowerCase().includes(short)) {
          if (!parsed.cast[short]) {
            parsed.cast[short] = c;
            if (parsed.beats?.[0]?.place) {
              parsed.beats[0].place[short] = [6.5 + Object.keys(parsed.beats[0].place).length * 2, 0, 15];
            }
            added.push(c);
          }
        }
      });
      setPlanJson(JSON.stringify(parsed, null, 2));
      const reply = added.length
        ? `Added ${added.join(', ')} to cast & beat 0!`
        : 'Updated plan! (Connect a GitHub Token in YOU for full AI natural-language edits.)';
      setChatLog((prev) => [...prev, { role: 'ai', text: reply }]);
    } catch (e) {
      setChatLog((prev) => [...prev, { role: 'ai', text: `Edit error: ${(e as Error).message}` }]);
    } finally {
      setBusy('');
    }
  };

  const dispatchWorkflow = async (workflowFile: string, label: string) => {
    if (!githubToken) {
      setTab('you');
      setStatusMsg('Connect your GitHub Token & Roblox API Key in the YOU tab first.');
      return;
    }
    setBusy(workflowFile);
    setStatusMsg('');
    try {
      JSON.parse(planJson);
      setPipelineStep(2);
      const r = await fetch(
        `https://api.github.com/repos/${githubRepo}/actions/workflows/${workflowFile}/dispatches`,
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
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setPipelineStep(5);
      setStatusMsg(`${label} started on GitHub Actions! Check EXPLORE tab for live status.`);
      setTimeout(loadRuns, 3000);
    } catch (e) {
      setStatusMsg(`Dispatch failed: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="topbar">
        <div className="brand">⚡ TOWN STORY<sup>AI</sup></div>
        <div className="pill">{ghUser ? `@${ghUser}` : 'Connect GitHub'}</div>
      </div>

      {tab === 'home' && (
        <div className="hero">
          <h1 className="headline">
            <span className="hl-lime">ROBLOX STORY</span> INTO A<br />VIDEO.
          </h1>
          <div className="cards-fan">
            <div className="vcard left">
              <img src="./frames/card_left.jpg" alt="Cafeteria sink scene" />
              <div className="cap">Cafeteria Sink</div>
            </div>
            <div className="vcard center">
              <img src="./frames/card_center.png" alt="Roblox Blender render" />
              <div className="cap">In This Town Everybody Sinks Near Their Crush...</div>
            </div>
            <div className="vcard right">
              <img src="./frames/card_right.jpg" alt="Sidewalk rocket pop" />
              <div className="cap">Sidewalk Pop</div>
            </div>
          </div>
          <button className="cta" onClick={() => setTab('create')}>Make my story</button>
          <div className="sub">Your first story is free.</div>
          <div className="sec-lbl">OR START FROM ONE</div>
          <div className="tiles">
            <div className="tile" onClick={() => { setPrompt('In this town, whenever you get embarrassed, you sink straight into the floor.'); setTab('create'); }}>
              <span>🏙️</span>In this town
            </div>
            <div className="tile" onClick={() => { setPrompt('In this town, if your heart beats over 100, you glow bright pink near your crush.'); setTab('create'); }}>
              <span>😳</span>My crush
            </div>
            <div className="tile" onClick={() => { setPrompt('In this town, your bank balance floats over your head.'); setTab('create'); }}>
              <span>💰</span>Poor to rich
            </div>
            <div className="tile" onClick={() => { setPrompt(''); setTab('create'); }}>
              <span>💡</span>My own idea
            </div>
          </div>
        </div>
      )}

      {tab === 'create' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>AI Story + Beta Still + Blender Render</h3>
          <label>1. Your Story Idea</label>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Type your story idea..." />
          <label>Duration</label>
          <select value={duration} onChange={(e) => setDuration(e.target.value)}>
            <option value="18">18 seconds (7 beats)</option>
            <option value="45">45 seconds (13 beats)</option>
          </select>

          <label>Characters (tap to add/remove)</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {CAST_LIST.map((c) => (
              <button
                type="button"
                key={c}
                className="pill"
                style={{ cursor: 'pointer', background: selectedCast.includes(c) ? '#c6ff00' : '#fff' }}
                onClick={() => toggleCast(c)}
              >
                {selectedCast.includes(c) ? `✓ ${c}` : `+ ${c}`}
              </button>
            ))}
          </div>

          <button className="cta" style={{ marginBottom: 10 }} onClick={handleGenerateWithAI} disabled={Boolean(busy)}>
            {busy === 'ai' ? 'AI Writing Script & Plan...' : '1. Generate Script & Plan with AI'}
          </button>

          {scriptTxt && (
            <>
              <label>Generated script.txt</label>
              <textarea value={scriptTxt} onChange={(e) => setScriptTxt(e.target.value)} />
              <label>Generated plan.json (with faces2.zip & world_az)</label>
              <textarea style={{ fontFamily: 'monospace', fontSize: '0.78rem', minHeight: 110 }} value={planJson} onChange={(e) => setPlanJson(e.target.value)} />

              <div style={{ border: '2px solid #111', borderRadius: 12, padding: 10, background: '#f4f5ec', marginBottom: 12 }}>
                <strong style={{ fontSize: '0.84rem', display: 'block', marginBottom: 6 }}>💬 Normal AI Chat — Edit Video / Add Characters</strong>
                {chatLog.map((m, idx) => (
                  <div key={idx} style={{ fontSize: '0.8rem', marginBottom: 4 }}>
                    <b>{m.role === 'user' ? 'You:' : 'AI:'}</b> {m.text}
                  </div>
                ))}
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <input
                    style={{ marginBottom: 0, background: '#fff' }}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder='e.g. "add mayor_c and make kip sad"'
                  />
                  <button className="pill" style={{ cursor: 'pointer', whiteSpace: 'nowrap' }} onClick={handleChatEdit} disabled={Boolean(busy)}>
                    {busy === 'chat' ? '...' : 'Send'}
                  </button>
                </div>
              </div>

              <button
                className="cta sec"
                style={{ marginBottom: 8 }}
                onClick={() => dispatchWorkflow('render-blender.yml', 'BETA Single Still Render')}
                disabled={Boolean(busy)}
              >
                {busy === 'render-blender.yml' ? 'Starting Still...' : '🧪 BETA TEST: Render 1 Still Only (~45s)'}
              </button>

              <button
                className="cta"
                onClick={() => dispatchWorkflow('story-45s-render.yml', 'Full Parallel Video Render')}
                disabled={Boolean(busy)}
              >
                {busy === 'story-45s-render.yml' ? 'Dispatching...' : '2. Render Full Video on GitHub Actions'}
              </button>
            </>
          )}

          <div style={{ marginTop: 12 }}>
            <div className={`step ${pipelineStep >= 1 ? 'done' : ''}`}>1. AI writes script.txt & plan.json</div>
            <div className={`step ${pipelineStep >= 2 ? 'done' : ''}`}>2. GitHub Actions clones CocajolaOffical/town-story-engine</div>
            <div className={`step ${pipelineStep >= 3 ? 'done' : ''}`}>3. Fetch Roblox assets (ROBLOX_API_KEY) + faces2.zip</div>
            <div className={`step ${pipelineStep >= 4 ? 'done' : ''}`}>4. Frame check + Contact sheet</div>
            <div className={`step ${pipelineStep >= 5 ? 'done' : ''}`}>5. Blender EEVEE render → Still / out.mp4</div>
          </div>
          {statusMsg && <div className="msg" style={{ display: 'block' }}>{statusMsg}</div>}
        </div>
      )}

      {tab === 'explore' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Code-Generated Frames (Our Recipe)</h3>
          <img src="./frames/contact_sheet.jpg" alt="Blender Contact Sheet" style={{ width: '100%', borderRadius: 12, border: '2px solid #111', marginBottom: 12 }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong>GitHub Actions Runs</strong>
            <button className="pill" style={{ cursor: 'pointer' }} onClick={loadRuns}>Refresh</button>
          </div>
          {runs.map((r) => (
            <div key={r.id} style={{ padding: '6px 0', borderBottom: '1px solid #ddd', fontSize: '0.84rem', display: 'flex', justifyContent: 'space-between' }}>
              <span><b>{r.name}</b></span>
              <span>{r.status} {r.conclusion ? `(${r.conclusion})` : ''}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'win' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Credits & Free Usage</h3>
          <p style={{ fontWeight: 700 }}>Starter balance: 100 Credits</p>
          <p style={{ fontSize: '0.86rem', color: 'var(--muted)' }}>
            Renders run on your connected GitHub Actions runner (`{githubRepo}`) using cached Blender + your Roblox Store assets.
          </p>
        </div>
      )}

      {tab === 'you' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Connect GitHub & Roblox API</h3>
          <button className="cta sec" style={{ marginBottom: 12 }} onClick={handleGitHubOAuth}>
            Sign in with GitHub OAuth
          </button>
          <label>GitHub Render Repo (owner/repo)</label>
          <input value={githubRepo} onChange={(e) => setGithubRepo(e.target.value)} />
          <label>GitHub Token (repo + workflow scope)</label>
          <input type="password" value={githubToken} onChange={(e) => setGithubToken(e.target.value)} placeholder="ghp_... or gho_..." />
          <label>Roblox Open Cloud API Key (legacy-asset:manage)</label>
          <input type="password" value={robloxKey} onChange={(e) => setRobloxKey(e.target.value)} placeholder="Stored on device (secret on GitHub)" />
          <label>Roblox Asset IDs</label>
          <textarea value={robloxAssets} onChange={(e) => setRobloxAssets(e.target.value)} />
          <button className="cta" onClick={() => verifyGitHub()}>Verify & Save Connections</button>
          {statusMsg && <div className="msg" style={{ display: 'block' }}>{statusMsg}</div>}
        </div>
      )}

      <nav className="bnav">
        <button className={`nav-item ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>🏠<span>HOME</span></button>
        <button className={`nav-item ${tab === 'explore' ? 'active' : ''}`} onClick={() => setTab('explore')}>🧭<span>EXPLORE</span></button>
        <button className={`nav-item ${tab === 'create' ? 'active' : ''}`} onClick={() => setTab('create')}><div className="plus-btn">+</div><span>CREATE</span></button>
        <button className={`nav-item ${tab === 'win' ? 'active' : ''}`} onClick={() => setTab('win')}>🏆<span>WIN</span></button>
        <button className={`nav-item ${tab === 'you' ? 'active' : ''}`} onClick={() => setTab('you')}>👤<span>YOU</span></button>
      </nav>
    </>
  );
}
