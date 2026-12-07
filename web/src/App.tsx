import { useEffect, useState } from 'react';

type Tab = 'home' | 'explore' | 'create' | 'win' | 'you';

interface ChatMsg {
  role: 'user' | 'ai';
  text: string;
}

interface ChatSession {
  id: string;
  title: string;
  messages: ChatMsg[];
  storySummary: string;
  planInternal: string;
  cast: string[];
  step: number; // 1..5 pinpoint current step
}

interface WorkflowRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
}

const CHARACTERS = [
  { id: 'kip_c', label: 'Kip (Main Boy)' },
  { id: 'leo_c', label: 'Leo (Best Friend)' },
  { id: 'mia', label: 'Maya (Sister / Crush)' },
  { id: 'milo_c', label: 'Milo' },
  { id: 'dad_c', label: 'Dad' },
  { id: 'mom_c', label: 'Mom' },
  { id: 'mayor_c', label: 'Mayor' },
  { id: 'police_c', label: 'Police' },
];

const PIPELINE_STEPS = [
  { num: 1, label: 'Write & edit your story in chat' },
  { num: 2, label: 'Connect to GitHub & copy story engine' },
  { num: 3, label: 'Load your Roblox characters & expressive faces' },
  { num: 4, label: 'Check every camera angle & frame' },
  { num: 5, label: 'Render your final video' },
];

function newSession(initialPrompt = ''): ChatSession {
  return {
    id: String(Date.now()),
    title: initialPrompt ? initialPrompt.slice(0, 32) : 'New Story Chat',
    messages: [
      {
        role: 'ai',
        text: initialPrompt
          ? `Great idea! "${initialPrompt}" — Tell me which characters you want or any changes, then tap Test 1 Picture or Create Full Video.`
          : 'Hi! Tell me your "In this town..." story idea, and we will build it together step by step—100% free.',
      },
    ],
    storySummary: initialPrompt,
    planInternal: '',
    cast: ['kip_c', 'leo_c', 'mia'],
    step: 1,
  };
}

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [githubRepo, setGithubRepo] = useState(
    () => localStorage.getItem('ts_repo') || 'poonamshree85-rgb/town-story-blender-render'
  );
  const [githubToken, setGithubToken] = useState(() => localStorage.getItem('ts_gh_token') || '');
  const [robloxKey, setRobloxKey] = useState(() => localStorage.getItem('ts_rbx_key') || '');
  const [ghUser, setGhUser] = useState('');

  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    try {
      const saved = localStorage.getItem('ts_chats');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch {
      /* ignore */
    }
    return [newSession('In this town, whenever you get embarrassed, you sink into the floor.')];
  });
  const [activeId, setActiveId] = useState<string>(() => sessions[0].id);
  const [showHistory, setShowHistory] = useState(false);

  const [chatInput, setChatInput] = useState('');
  const [busy, setBusy] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [runs, setRuns] = useState<WorkflowRun[]>([]);

  const active = sessions.find((s) => s.id === activeId) || sessions[0];

  useEffect(() => {
    localStorage.setItem('ts_chats', JSON.stringify(sessions));
  }, [sessions]);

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

  const updateActive = (patch: Partial<ChatSession>) => {
    setSessions((prev) => prev.map((s) => (s.id === active.id ? { ...s, ...patch } : s)));
  };

  const verifyGitHub = async (tok = githubToken) => {
    if (!tok) { setGhUser(''); return; }
    try {
      const r = await fetch('https://api.github.com/user', {
        headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const u = await r.json();
      setGhUser(u.login || '');
      setStatusMsg(`Connected! Signed in as @${u.login}`);
    } catch {
      setGhUser('');
      setStatusMsg('Could not connect. Please check your GitHub key.');
    }
  };

  const loadRuns = async () => {
    if (!githubRepo) return;
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
    if (githubToken) headers.Authorization = `Bearer ${githubToken}`;
    try {
      const r = await fetch(`https://api.github.com/repos/${githubRepo}/actions/runs?per_page=6`, { headers });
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

  const startNewChat = (idea = '') => {
    const s = newSession(idea);
    setSessions((prev) => [s, ...prev]);
    setActiveId(s.id);
    setTab('create');
    setShowHistory(false);
  };

  const toggleCast = (id: string) => {
    const next = active.cast.includes(id)
      ? active.cast.filter((x) => x !== id)
      : [...active.cast, id];
    updateActive({ cast: next });
  };

  const sendMessage = async () => {
    const text = chatInput.trim();
    if (!text) return;
    setChatInput('');
    const nextMsgs: ChatMsg[] = [...active.messages, { role: 'user', text }];
    updateActive({
      title: active.title === 'New Story Chat' ? text.slice(0, 32) : active.title,
      messages: nextMsgs,
      step: 1,
    });
    setBusy('chat');

    try {
      if (githubToken) {
        try {
          const resp = await fetch('https://models.inference.ai.azure.com/chat/completions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${githubToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: 'gpt-4o-mini',
              messages: [
                {
                  role: 'system',
                  content: `You are a friendly Roblox story assistant. Speak in simple, clear, everyday English with NO code or technical words. Help the user write or update their short story with characters (${active.cast.join(', ')}). Keep replies short (2-4 sentences).`,
                },
                ...nextMsgs.map((m) => ({
                  role: m.role === 'ai' ? 'assistant' : 'user',
                  content: m.text,
                })),
              ],
            }),
          });
          if (resp.ok) {
            const d = await resp.json();
            const reply = d.choices?.[0]?.message?.content || 'Got it! Your story is updated and ready to render.';
            updateActive({
              messages: [...nextMsgs, { role: 'ai', text: reply }],
              storySummary: text,
              step: 2,
            });
            setBusy('');
            return;
          }
        } catch {
          /* fall back to friendly offline reply */
        }
      }

      // Simple natural fallback
      const reply = `Got it! I updated your story with "${text}" using ${active.cast.length} characters. Tap "Test 1 Picture" to preview, or "Create Full Video" whenever you're ready!`;
      updateActive({
        messages: [...nextMsgs, { role: 'ai', text: reply }],
        storySummary: text,
        step: 2,
      });
    } finally {
      setBusy('');
    }
  };

  const triggerRender = async (workflowFile: string, isBeta: boolean) => {
    if (!githubToken) {
      setTab('you');
      setStatusMsg('First connect your GitHub account using the 3 easy steps below.');
      return;
    }
    setBusy(workflowFile);
    setStatusMsg('');
    updateActive({ step: 2 });
    try {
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
      updateActive({ step: 4 });
      setStatusMsg(
        isBeta
          ? 'Beta Test started! Creating 1 preview picture (~45 seconds). Check the Gallery tab!'
          : 'Full video render started! All scenes are rendering now (~4 minutes). Check the Gallery tab!'
      );
      setTimeout(() => {
        updateActive({ step: 5 });
        loadRuns();
      }, 3000);
    } catch {
      setStatusMsg('Could not start render. Check your GitHub connection in the Connect tab.');
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="topbar">
        <div className="brand">⚡ TOWN STORY<sup>AI</sup></div>
        <div className="pill">{ghUser ? `Connected: @${ghUser}` : '100% Free'}</div>
      </div>

      {tab === 'home' && (
        <div className="hero">
          <h1 className="headline">
            <span className="hl-lime">ROBLOX STORY</span> INTO A<br />VIDEO.
          </h1>
          <div className="cards-fan">
            <div className="vcard left">
              <img src="./frames/card_left.jpg" alt="Cafeteria scene" />
              <div className="cap">Cafeteria Sink</div>
            </div>
            <div className="vcard center">
              <img src="./frames/card_center.png" alt="Roblox Blender render" />
              <div className="cap">In This Town Everybody Sinks Near Their Crush...</div>
            </div>
            <div className="vcard right">
              <img src="./frames/card_right.jpg" alt="Sidewalk scene" />
              <div className="cap">Sidewalk Pop</div>
            </div>
          </div>
          <button className="cta" onClick={() => setTab('create')}>Make my story</button>
          <div className="sub">100% Free — Unlimited stories with your GitHub.</div>
          <div className="sec-lbl">OR START FROM ONE</div>
          <div className="tiles">
            <div className="tile" onClick={() => startNewChat('In this town, whenever you get embarrassed, you sink straight into the floor.')}>
              <span>🏙️</span>In this town
            </div>
            <div className="tile" onClick={() => startNewChat('In this town, if your heart beats over 100, you glow bright pink near your crush.')}>
              <span>😳</span>My crush
            </div>
            <div className="tile" onClick={() => startNewChat('In this town, your bank balance floats over your head.')}>
              <span>💰</span>Poor to rich
            </div>
            <div className="tile" onClick={() => startNewChat('')}>
              <span>💡</span>My own idea
            </div>
          </div>
        </div>
      )}

      {tab === 'create' && (
        <div className="panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ margin: 0 }}>Story Chat</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="pill" style={{ cursor: 'pointer', background: '#fff' }} onClick={() => setShowHistory((v) => !v)}>
                📜 History ({sessions.length})
              </button>
              <button className="pill" style={{ cursor: 'pointer' }} onClick={() => startNewChat('')}>
                + New Chat
              </button>
            </div>
          </div>

          {showHistory && (
            <div style={{ marginBottom: 12 }}>
              <label>Your Saved Chats</label>
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className={`history-item ${s.id === active.id ? 'active' : ''}`}
                  onClick={() => { setActiveId(s.id); setShowHistory(false); }}
                >
                  <span>{s.title}</span>
                  <span>Step {s.step}/5</span>
                </div>
              ))}
            </div>
          )}

          {/* ChatGPT-style conversation */}
          <div className="chat-wrap">
            <div className="chat-scroll">
              {active.messages.map((m, idx) => (
                <div key={idx} className={`bubble ${m.role}`}>{m.text}</div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                style={{ marginBottom: 0, background: '#fff' }}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
                placeholder="Chat normally: tell your story or add characters..."
              />
              <button className="pill" style={{ cursor: 'pointer', padding: '0 14px' }} onClick={sendMessage} disabled={Boolean(busy)}>
                {busy === 'chat' ? '...' : 'Send'}
              </button>
            </div>
          </div>

          {/* Characters */}
          <label>Pick Characters</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {CHARACTERS.map((c) => (
              <button
                type="button"
                key={c.id}
                className="pill"
                style={{ cursor: 'pointer', background: active.cast.includes(c.id) ? '#c6ff00' : '#fff' }}
                onClick={() => toggleCast(c.id)}
              >
                {active.cast.includes(c.id) ? `✓ ${c.label}` : `+ ${c.label}`}
              </button>
            ))}
          </div>

          {/* Pin-point Step Progress */}
          <label>Where You Are Right Now (Pin-Point Steps)</label>
          <div style={{ marginBottom: 12 }}>
            {PIPELINE_STEPS.map((st) => {
              const cls = active.step > st.num ? 'step done' : active.step === st.num ? 'step active' : 'step';
              const tag = active.step > st.num ? '✅ Done' : active.step === st.num ? '👉 Current Step' : 'Waiting';
              return (
                <div key={st.num} className={cls}>
                  <span>Step {st.num}: {st.label}</span>
                  <span>{tag}</span>
                </div>
              );
            })}
          </div>

          <button
            className="cta sec"
            style={{ marginBottom: 8 }}
            onClick={() => triggerRender('render-blender.yml', true)}
            disabled={Boolean(busy)}
          >
            {busy === 'render-blender.yml' ? 'Starting Test...' : '🧪 Beta Test: Create 1 Picture First (~45s)'}
          </button>
          <button
            className="cta"
            onClick={() => triggerRender('story-45s-render.yml', false)}
            disabled={Boolean(busy)}
          >
            {busy === 'story-45s-render.yml' ? 'Starting Video...' : '🎬 Create Full Story Video (Free)'}
          </button>
          {statusMsg && <div className="msg">{statusMsg}</div>}
        </div>
      )}

      {tab === 'explore' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Preview Gallery & Renders</h3>
          <img src="./frames/contact_sheet.jpg" alt="Story Contact Sheet" style={{ width: '100%', borderRadius: 12, border: '2px solid #111', marginBottom: 12 }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong>Your Video History</strong>
            <button className="pill" style={{ cursor: 'pointer' }} onClick={loadRuns}>Refresh</button>
          </div>
          {runs.map((r) => (
            <div key={r.id} style={{ padding: '8px 0', borderBottom: '1px solid #ddd', fontSize: '0.84rem', display: 'flex', justifyContent: 'space-between' }}>
              <span><b>{r.name}</b></span>
              <span>{r.status} {r.conclusion ? `(${r.conclusion})` : ''}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'win' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>100% Free Forever</h3>
          <p style={{ fontWeight: 800, fontSize: '1.05rem' }}>✨ Unlimited Free Stories</p>
          <p style={{ fontSize: '0.88rem', color: 'var(--muted)' }}>
            No coins or paid plans needed. Everything runs on your own connected GitHub account and free voices.
          </p>
        </div>
      )}

      {tab === 'you' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Easy 3-Step Connection Guide</h3>
          <div className="guide-box">
            <strong>How to connect your GitHub (takes 1 minute):</strong>
            <ol>
              <li>Open <b>GitHub → Settings → Developer settings → Personal access tokens</b>.</li>
              <li>Create a token with <b>repo</b> and <b>workflow</b> checked, then copy it.</li>
              <li>Paste it below and tap <b>Save & Connect</b>.</li>
            </ol>
          </div>
          <label>Your GitHub Render Project</label>
          <input value={githubRepo} onChange={(e) => setGithubRepo(e.target.value)} />
          <label>Your GitHub Key</label>
          <input type="password" value={githubToken} onChange={(e) => setGithubToken(e.target.value)} placeholder="Paste your GitHub key here..." />
          <label>Your Roblox Key (Optional — for your custom characters)</label>
          <input type="password" value={robloxKey} onChange={(e) => setRobloxKey(e.target.value)} placeholder="Paste Roblox key (optional)" />
          <button className="cta" onClick={() => verifyGitHub()}>Save & Connect</button>
          {statusMsg && <div className="msg">{statusMsg}</div>}
        </div>
      )}

      <nav className="bnav">
        <button className={`nav-item ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>🏠<span>HOME</span></button>
        <button className={`nav-item ${tab === 'explore' ? 'active' : ''}`} onClick={() => setTab('explore')}>🧭<span>GALLERY</span></button>
        <button className={`nav-item ${tab === 'create' ? 'active' : ''}`} onClick={() => setTab('create')}><div className="plus-btn">+</div><span>CREATE</span></button>
        <button className={`nav-item ${tab === 'win' ? 'active' : ''}`} onClick={() => setTab('win')}>✨<span>FREE</span></button>
        <button className={`nav-item ${tab === 'you' ? 'active' : ''}`} onClick={() => setTab('you')}>🔗<span>CONNECT</span></button>
      </nav>
    </>
  );
}
