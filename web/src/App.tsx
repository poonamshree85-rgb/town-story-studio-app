import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth';
import { doc, getDoc, increment, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider, isFirebaseConfigured } from './firebase';

type Tab = 'home' | 'explore' | 'create' | 'docs' | 'you';

interface ChatMsg {
  role: 'user' | 'ai';
  text: string;
}

interface ChatSession {
  id: string;
  title: string;
  messages: ChatMsg[];
  storySummary: string;
  storyLines?: string[];
  planInternal: string;
  cast: string[];
  customIds?: string;
  vibe?: string;
  step: number; // 1..5 pinpoint current step
  editingVideoTitle?: string;
}

const EMOTIONS = [
  { id: 'shock', label: '😱 Shock' },
  { id: 'laugh', label: '😂 Laugh' },
  { id: 'love', label: '😍 Love' },
  { id: 'blushing', label: '😳 Blushing' },
  { id: 'furious', label: '😡 Furious' },
];

const AI_PRESETS: Record<string, { label: string; url: string; model: string }> = {
  github: {
    label: 'GitHub Models (Free)',
    url: 'https://models.inference.ai.azure.com/chat/completions',
    model: 'gpt-4o-mini',
  },
  openai: {
    label: 'OpenAI API',
    url: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
  },
  groq: {
    label: 'Groq (Fast Free)',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'llama-3.3-70b-versatile',
  },
  gemini: {
    label: 'Google Gemini API',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: 'gemini-3.5-flash-lite',
  },
  openrouter: {
    label: 'OpenRouter API',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'google/gemini-2.0-flash-001',
  },
  custom: {
    label: 'Custom API Endpoint',
    url: '',
    model: 'gpt-4o-mini',
  },
};

interface WorkflowRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url?: string;
  display_title?: string;
}

interface ReleaseMedia {
  tag_name: string;
  name: string;
  mp4Url?: string;
  imageUrl?: string;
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
  const [aiProvider, setAiProvider] = useState(
    () => localStorage.getItem('ts_ai_provider') || (import.meta.env.VITE_GEMINI_API_KEY ? 'gemini' : 'github')
  );
  const [aiUrl, setAiUrl] = useState(
    () => localStorage.getItem('ts_ai_url') || (import.meta.env.VITE_GEMINI_API_KEY ? AI_PRESETS.gemini.url : AI_PRESETS.github.url)
  );
  const [aiKey, setAiKey] = useState(
    () => localStorage.getItem('ts_ai_key') || import.meta.env.VITE_GEMINI_API_KEY || ''
  );
  const [aiModel, setAiModel] = useState(
    () => localStorage.getItem('ts_ai_model') || (import.meta.env.VITE_GEMINI_API_KEY ? 'gemini-3.5-flash-lite' : AI_PRESETS.github.model)
  );
  const [showConnectorBox, setShowConnectorBox] = useState(false);
  const [connectorStatus, setConnectorStatus] = useState('');
  const [ownerPass, setOwnerPass] = useState(() => localStorage.getItem('ts_owner_pass') || '');
  const isOwner = ownerPass.trim() === 'Apoorv';
  const [user, setUser] = useState<User | null>(null);
  const [freeLeft, setFreeLeft] = useState<number>(() => {
    const saved = localStorage.getItem('ts_free_left');
    return saved !== null ? Math.max(0, Number(saved)) : 10;
  });

  useEffect(() => {
    localStorage.setItem('ts_ai_provider', aiProvider);
    localStorage.setItem('ts_ai_url', aiUrl);
    localStorage.setItem('ts_ai_model', aiModel);
    if (aiKey) localStorage.setItem('ts_ai_key', aiKey);
    else localStorage.removeItem('ts_ai_key');
  }, [aiProvider, aiUrl, aiKey, aiModel]);

  useEffect(() => {
    localStorage.setItem('ts_owner_pass', ownerPass);
  }, [ownerPass]);

  useEffect(() => {
    localStorage.setItem('ts_free_left', String(freeLeft));
  }, [freeLeft]);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u && db) {
        try {
          const ref = doc(db, 'users', u.uid);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const left = snap.data().freeVideosLeft;
            if (typeof left === 'number') setFreeLeft(Math.max(0, left));
          } else {
            await setDoc(ref, { email: u.email || '', freeVideosLeft: 10 });
            setFreeLeft(10);
          }
        } catch {
          /* fallback to localStorage count */
        }
      }
    });
  }, []);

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
  const [releases, setReleases] = useState<Record<string, ReleaseMedia>>({});
  const [liveJobSummary, setLiveJobSummary] = useState('');
  const [showScriptPreview, setShowScriptPreview] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('ts_dark_mode') === '1');

  useEffect(() => {
    localStorage.setItem('ts_dark_mode', darkMode ? '1' : '0');
    document.body.classList.toggle('dark-mode', darkMode);
  }, [darkMode]);

  const active = sessions.find((s) => s.id === activeId) || sessions[0];

  const toBase64Utf8 = (str: string) => btoa(unescape(encodeURIComponent(str)));

  const parseCustomCast = (rawText: string) => {
    const matches = (rawText || '').match(/\b\d{6,15}\b/g) || [];
    const uniq = Array.from(new Set(matches));
    return uniq.map((id, idx) => ({ name: `custom_${idx + 1}`, asset_id: Number(id) }));
  };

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
      const [runsRes, relRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${githubRepo}/actions/runs?per_page=8`, { headers }),
        fetch(`https://api.github.com/repos/${githubRepo}/releases?per_page=12`, { headers }),
      ]);
      const runsData = await runsRes.json();
      const wfRuns: WorkflowRun[] = runsData.workflow_runs || [];
      setRuns(wfRuns);

      if (relRes.ok) {
        const relList = await relRes.json();
        const map: Record<string, ReleaseMedia> = {};
        if (Array.isArray(relList)) {
          for (const rel of relList) {
            const assets = Array.isArray(rel.assets) ? rel.assets : [];
            const mp4 = assets.find((a: { name: string }) => a.name.endsWith('.mp4'));
            const img = assets.find((a: { name: string }) => /\.(png|jpg|jpeg)$/i.test(a.name));
            map[rel.tag_name] = {
              tag_name: rel.tag_name,
              name: rel.name || rel.tag_name,
              mp4Url: mp4?.browser_download_url,
              imageUrl: img?.browser_download_url,
            };
          }
        }
        setReleases(map);
      }

      const activeRun = wfRuns.find((r) => r.status === 'in_progress' || r.status === 'queued');
      if (activeRun) {
        try {
          const jobsRes = await fetch(`https://api.github.com/repos/${githubRepo}/actions/runs/${activeRun.id}/jobs?per_page=30`, { headers });
          if (jobsRes.ok) {
            const jobsData = await jobsRes.json();
            const jobs = jobsData.jobs || [];
            const doneCount = jobs.filter((j: { status: string }) => j.status === 'completed').length;
            const runningJob = jobs.find((j: { status: string }) => j.status === 'in_progress');
            setLiveJobSummary(
              `⚡ Rendering "${activeRun.name}": ${doneCount}/${jobs.length} jobs done` +
              (runningJob ? ` · Running: ${runningJob.name}` : ' · Starting...')
            );
            const pctStep = doneCount === 0 ? 2 : doneCount < jobs.length ? 4 : 5;
            updateActive({ step: pctStep });
          }
        } catch {
          setLiveJobSummary(`⚡ "${activeRun.name}" is ${activeRun.status}...`);
        }
      } else {
        setLiveJobSummary('');
      }
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    verifyGitHub();
    loadRuns();
  }, []);

  useEffect(() => {
    const hasActive = runs.some((r) => r.status === 'in_progress' || r.status === 'queued');
    if (!hasActive) return;
    const t = setInterval(loadRuns, 6000);
    return () => clearInterval(t);
  }, [runs, githubRepo, githubToken]);

  const startNewChat = (idea = '') => {
    const s = newSession(idea);
    setSessions((prev) => [s, ...prev]);
    setActiveId(s.id);
    setTab('create');
    setShowHistory(false);
  };

  const remixVideo = (videoTitle: string) => {
    const s = newSession(`Remix "${videoTitle}" with a wild new plot twist and funnier faces!`);
    s.title = `Remix: ${videoTitle.slice(0, 22)}`;
    setSessions((prev) => [s, ...prev]);
    setActiveId(s.id);
    setTab('create');
    setShowHistory(false);
  };

  const openVideoEditChat = (videoTitle: string) => {
    const existing = sessions.find((s) => s.editingVideoTitle === videoTitle);
    if (existing) {
      setActiveId(existing.id);
      setTab('create');
      return;
    }
    const s: ChatSession = {
      id: `${Date.now()}`,
      title: `Edit: ${videoTitle.slice(0, 26)}`,
      editingVideoTitle: videoTitle,
      storySummary: `Upgrading "${videoTitle}"`,
      planInternal: '',
      cast: ['kip_c', 'mia', 'leo_c'],
      step: 2,
      messages: [
        {
          role: 'ai',
          text: `🎬 You're now editing "${videoTitle}"! Tell me what to upgrade to make it 100% cooler (add characters, swap funny faces, add plot twists, rain/lightning, or faster camera), then tap Re-Render!`,
        },
      ],
    };
    setSessions((prev) => [s, ...prev]);
    setActiveId(s.id);
    setTab('create');
    setShowHistory(false);
  };

  const testAiConnector = async () => {
    const token = aiKey || (aiProvider === 'github' ? githubToken : '');
    if (!aiUrl || !token) {
      setConnectorStatus('Paste your API Key (or connect GitHub for free) first.');
      return;
    }
    setConnectorStatus('Testing connection...');
    try {
      const r = await fetch(aiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: aiModel || 'gpt-4o-mini',
          messages: [{ role: 'user', content: 'Say "Connected!" in one word.' }],
          max_tokens: 10,
        }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setConnectorStatus(`✅ Connected to ${AI_PRESETS[aiProvider]?.label || 'Custom API'} (${aiModel})!`);
    } catch {
      setConnectorStatus('❌ Could not reach that API. Check your URL, model name, or key.');
    }
  };

  const toggleCast = (id: string) => {
    const next = active.cast.includes(id)
      ? active.cast.filter((x) => x !== id)
      : [...active.cast, id];
    updateActive({ cast: next });
  };

  const generateStoryWithAI = async (msgs: ChatMsg[], latestUserText: string, customIdsStr: string) => {
    const activeApiKey = aiKey || (aiProvider === 'github' ? githubToken : '');
    if (!activeApiKey || !aiUrl) return null;

    const customCast = parseCustomCast(`${customIdsStr} ${latestUserText}`);
    const roleMap: Record<string, string> = {};
    if (active.cast.includes('kip_c')) roleMap.kip = 'kip_c';
    if (active.cast.includes('leo_c')) roleMap.leo = 'leo_c';
    if (active.cast.includes('mia')) roleMap.maya = 'mia';
    if (active.cast.includes('milo_c')) roleMap.milo = 'milo_c';
    if (active.cast.includes('dad_c')) roleMap.dad = 'dad_c';
    if (active.cast.includes('mom_c')) roleMap.mom = 'mom_c';
    if (active.cast.includes('mayor_c')) roleMap.mayor = 'mayor_c';
    if (active.cast.includes('police_c')) roleMap.police = 'police_c';
    customCast.forEach((c) => { roleMap[c.name] = c.name; });
    if (Object.keys(roleMap).length === 0) {
      roleMap.kip = 'kip_c';
      roleMap.maya = 'mia';
    }

    const sysPrompt = `You are a real Roblox Story Director writing BOTH a friendly chat reply AND a valid 3D animation blueprint.
Return ONLY valid JSON with these exact keys:
{
  "chat_reply": "Friendly plain-English reply explaining the story & emotions you wrote (NO JSON or code in chat_reply!).",
  "story_lines": ["Line 1 narration...", "Line 2...", "Line 3...", "Line 4...", "Line 5...", "Line 6..."],
  "plan": {
    "cast": ${JSON.stringify(roleMap)},
    "beats": [
      {
        "text": "Exact line 1 narration",
        "set": "school_front",
        "place": {"kip": [-9.5, 0.4, -70], "maya": [3.5, 0.4, 10]},
        "do": [
          {"who": "kip", "do": "run", "to": [-3.0, 0.4], "at": "w0"},
          {"who": "kip", "do": "face", "face": "shock", "at": "w3"},
          {"who": "maya", "do": "wave", "at": "w2"},
          {"who": "maya", "do": "face", "face": "laugh", "at": "w4"}
        ],
        "shots": [
          {"at": "w0", "on": "kip", "size": "medium", "height": "chest", "az": -15, "world_az": true, "follow": true}
        ]
      }
    ]
  }
}
Rules for plan:
- Write 6 to 8 punchy beats (or update the existing story if editing "${active.editingVideoTitle || ''}").
- Valid sets ONLY: school_front, school_hall, cafeteria, park, driveway.
- Valid faces ONLY (from user's Roblox faces2 pack): neutral, sad, cry, happy, laugh, grin, joy, shock, scream, worried, nervous, smug, angry, furious, dizzy, blushing, love. Never keep characters stuck on neutral; swap expressive faces!
- Space actors at least 5 studs apart in place [x, y, yaw] (e.g. [-3.5,0,-10] and [3.5,0,10]).
- Beat 1 MUST have fast motion at "w0" (run, sink, or pop).
- Always set "world_az": true on any shots.`;

    const resp = await fetch(aiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${activeApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: aiModel || 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content:
              sysPrompt +
              (active.planInternal
                ? `\n\nPrevious story plan to update if requested:\n${active.planInternal.slice(0, 3500)}`
                : ''),
          },
          ...msgs.map((m) => ({
            role: m.role === 'ai' ? 'assistant' : 'user',
            content: m.text,
          })),
        ],
      }),
    });
    if (!resp.ok) throw new Error(`AI HTTP ${resp.status}`);
    const d = await resp.json();
    const rawContent = d.choices?.[0]?.message?.content || '';
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawContent);
    const lines: string[] = Array.isArray(parsed.story_lines)
      ? parsed.story_lines
      : (parsed.plan?.beats || []).map((b: { text?: string }) => b.text || '').filter(Boolean);
    return {
      reply: parsed.chat_reply || `Wrote a ${lines.length}-scene story! Check the Written Story below and tap Render!`,
      storyLines: lines,
      planJson: parsed.plan ? JSON.stringify(parsed.plan) : '',
    };
  };

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text) return;
    if (!overrideText) setChatInput('');
    const nextMsgs: ChatMsg[] = [...active.messages, { role: 'user', text }];
    updateActive({
      title: active.title === 'New Story Chat' ? text.slice(0, 32) : active.title,
      messages: nextMsgs,
      step: 1,
    });
    setBusy('chat');

    const activeApiKey = aiKey || (aiProvider === 'github' ? githubToken : '');
    if (!activeApiKey) {
      updateActive({
        messages: [
          ...nextMsgs,
          {
            role: 'ai',
            text: '⚠️ No AI key connected yet! Paste your free GitHub Key in Settings (or any AI key under 🔌 Connector) so the real AI model can talk with you and write the full story & scenes.',
          },
        ],
        storySummary: text,
      });
      setBusy('');
      return;
    }

    try {
      const res = await generateStoryWithAI(nextMsgs, text, active.customIds || '');
      if (res && res.planJson) {
        updateActive({
          messages: [...nextMsgs, { role: 'ai', text: res.reply }],
          storyLines: res.storyLines,
          planInternal: res.planJson,
          storySummary: text,
          step: 2,
        });
      } else {
        throw new Error('Empty AI plan');
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Connection failed';
      updateActive({
        messages: [
          ...nextMsgs,
          {
            role: 'ai',
            text: `❌ AI model could not respond (${msg}). Check your key/model in 🔌 Connector or Settings and try again.`,
          },
        ],
        storySummary: text,
      });
    } finally {
      setBusy('');
    }
  };

  const signInGoogle = async () => {
    if (!auth || !googleProvider) {
      setStatusMsg('Google sign-in is not configured yet. Owners can enter the Owner Passcode below.');
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
      setStatusMsg('Signed in with Google! You have 10 free videos ready.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          /* fall through */
        }
      }
      if (code === 'auth/operation-not-allowed') {
        setStatusMsg('Turn on Google in Firebase Console → Authentication → Sign-in method. Your 10 free videos already work without waiting!');
      } else {
        setStatusMsg(`Google sign-in error (${code || 'blocked'}). Your 10 free videos already work right away!`);
      }
    }
  };

  const signOutUser = async () => {
    if (!auth) return;
    await signOut(auth);
    setStatusMsg('Signed out.');
  };

  const triggerRender = async (workflowFile: string, isBeta: boolean) => {
    if (!isOwner && freeLeft <= 0) {
      setTab('you');
      setStatusMsg('Your 10 free videos are used! Enter the Owner Passcode (Apoorv) in Settings to continue.');
      return;
    }
    if (!githubToken) {
      setTab('you');
      setStatusMsg('First connect your GitHub key in Settings so GitHub Actions can start rendering.');
      return;
    }

    setBusy(workflowFile);
    setStatusMsg(isBeta ? 'Preparing Beta 1-Picture still on GitHub Actions...' : 'Sending your AI story script to GitHub Actions...');
    updateActive({ step: 2 });

    try {
      const customCast = parseCustomCast(`${active.customIds || ''} ${active.storySummary}`);
      const customCastJson = customCast.length ? JSON.stringify(customCast) : '';

      let inputs: Record<string, string> = {};
      if (isBeta) {
        inputs = {
          story_prompt: active.storySummary || active.title || 'Boy & Girl Preview',
          char_left: customCast[0]?.name || active.cast[0] || 'kip_c',
          char_right: customCast[1]?.name || active.cast[1] || 'mia',
          face_left: 'shock',
          face_right: 'love',
          set_name: 'school_front',
          custom_cast_json: customCastJson,
        };
      } else {
        let planJsonStr = active.planInternal;
        const activeApiKey = aiKey || (aiProvider === 'github' ? githubToken : '');
        if (!planJsonStr && activeApiKey) {
          setStatusMsg('Asking AI to write scenes & faces before rendering...');
          try {
            const generated = await generateStoryWithAI(active.messages, active.storySummary || active.title, active.customIds || '');
            if (generated?.planJson) {
              planJsonStr = generated.planJson;
              updateActive({
                storyLines: generated.storyLines,
                planInternal: planJsonStr,
                messages: [...active.messages, { role: 'ai', text: generated.reply }],
              });
            }
          } catch {
            /* runner prepare_dynamic_story.py builds a clean 4-beat story from story_prompt */
          }
        }
        inputs = {
          story_title: active.title || 'Town Story Video',
          story_prompt: active.storySummary || active.messages[active.messages.length - 1]?.text || 'In this town story',
          plan_json_b64: planJsonStr ? toBase64Utf8(planJsonStr) : '',
          custom_cast_json: customCastJson,
        };
      }

      const r = await fetch(
        `https://api.github.com/repos/${githubRepo}/actions/workflows/${workflowFile}/dispatches`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${githubToken}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ref: 'main', inputs }),
        }
      );
      if (!r.ok) {
        const errBody = await r.text().catch(() => '');
        throw new Error(`HTTP ${r.status} ${errBody.slice(0, 120)}`);
      }
      if (!isOwner) {
        setFreeLeft((prev) => Math.max(0, prev - 1));
        if (user && db) {
          updateDoc(doc(db, 'users', user.uid), { freeVideosLeft: increment(-1) }).catch(() => {});
        }
      }
      updateActive({ step: 3 });
      setStatusMsg(
        isBeta
          ? '🚀 Real GitHub Actions still render started! Watching live progress below (~45-90s).'
          : '🚀 Real GitHub Actions video render started! All scenes & faces2 emotions are rendering in parallel—watch live status below or in Gallery!'
      );
      setTimeout(() => {
        loadRuns();
      }, 2500);
    } catch (e: unknown) {
      const m = e instanceof Error ? e.message : 'Dispatch error';
      setStatusMsg(`Could not start GitHub Actions render (${m}). Check your GitHub key has "repo" + "workflow" permissions.`);
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="topbar">
        <div className="brand">⚡ TOWN STORY<sup>AI</sup></div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            type="button"
            className="pill"
            style={{ cursor: 'pointer', padding: '5px 9px' }}
            onClick={() => setDarkMode((d) => !d)}
            title="Toggle Neon Dark Mode"
          >
            {darkMode ? '☀️' : '🌙'}
          </button>
          <div className="pill">
            {isOwner
              ? '👑 Owner · Unlimited'
              : user
                ? `${user.displayName?.split(' ')[0] || 'Member'} · ${freeLeft} free left`
                : `${freeLeft} Free Videos`}
          </div>
        </div>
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 6 }}>
            <h3 style={{ margin: 0 }}>{active.editingVideoTitle ? '🎬 Video Edit Chat' : 'Story Chat'}</h3>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button className="pill" style={{ cursor: 'pointer', background: showConnectorBox ? '#c6ff00' : '#fff' }} onClick={() => setShowConnectorBox((v) => !v)}>
                🔌 {AI_PRESETS[aiProvider]?.label.split(' ')[0] || 'API'}
              </button>
              <button className="pill" style={{ cursor: 'pointer', background: '#fff' }} onClick={() => setShowHistory((v) => !v)}>
                📜 History ({sessions.length})
              </button>
              <button className="pill" style={{ cursor: 'pointer', background: '#c6ff00' }} onClick={() => startNewChat('')}>
                + Brand New Video
              </button>
            </div>
          </div>

          {showConnectorBox && (
            <div className="guide-box" style={{ marginBottom: 12 }}>
              <strong>Connect Your Own AI / API Connector</strong>
              <label style={{ marginTop: 8 }}>Choose Provider</label>
              <select
                value={aiProvider}
                onChange={(e) => {
                  const p = e.target.value;
                  setAiProvider(p);
                  if (AI_PRESETS[p]?.url) setAiUrl(AI_PRESETS[p].url);
                  if (AI_PRESETS[p]?.model) setAiModel(AI_PRESETS[p].model);
                }}
                style={{ width: '100%', padding: 10, borderRadius: 10, border: '2px solid #111', marginBottom: 8, fontWeight: 700 }}
              >
                {Object.entries(AI_PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
              <label>API Endpoint URL</label>
              <input value={aiUrl} onChange={(e) => setAiUrl(e.target.value)} placeholder="https://api.openai.com/v1/chat/completions" />
              <label>Model Name</label>
              <input value={aiModel} onChange={(e) => setAiModel(e.target.value)} placeholder="gpt-4o-mini / gemini-2.0-flash" />
              <label>Your API Key {aiProvider === 'github' ? '(uses GitHub Key if blank)' : ''}</label>
              <input type="password" value={aiKey} onChange={(e) => setAiKey(e.target.value)} placeholder="Paste your API key here..." />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button className="pill" style={{ cursor: 'pointer', background: '#c6ff00' }} onClick={testAiConnector}>Test Connector</button>
                {connectorStatus && <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>{connectorStatus}</span>}
              </div>
            </div>
          )}

          {active.editingVideoTitle && (
            <div className="guide-box" style={{ marginBottom: 10, background: '#efe8ff' }}>
              <strong>Editing Video: {active.editingVideoTitle}</strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {[
                  '🔥 Add a crazy plot twist at the end',
                  '😂 Swap faces to shocked + laughing emotions',
                  '⚡ Make camera zoom faster with action poses',
                  '🌧️ Add dramatic rain & lighting',
                ].map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    className="pill"
                    style={{ cursor: 'pointer', background: '#fff', fontSize: '0.78rem' }}
                    onClick={() => sendMessage(idea)}
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>
          )}

          {showHistory && (
            <div style={{ marginBottom: 12 }}>
              <label>Your Saved Chats</label>
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className={`history-item ${s.id === active.id ? 'active' : ''}`}
                  onClick={() => { setActiveId(s.id); setShowHistory(false); }}
                >
                  <span>{s.editingVideoTitle ? `🎬 ${s.title}` : s.title}</span>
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
                placeholder={active.editingVideoTitle ? 'Describe how to make this video 100% cooler...' : 'Chat normally: tell your story or add characters...'}
              />
              <button className="pill" style={{ cursor: 'pointer', padding: '0 14px' }} onClick={() => sendMessage()} disabled={Boolean(busy)}>
                {busy === 'chat' ? '...' : 'Send'}
              </button>
            </div>
          </div>

          {active.storyLines && active.storyLines.length > 0 && (
            <div className="guide-box" style={{ marginBottom: 12, background: '#f0ffe4' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>📝 AI Written Story ({active.storyLines.length} scenes)</strong>
                <button
                  type="button"
                  className="pill"
                  style={{ cursor: 'pointer', fontSize: '0.74rem' }}
                  onClick={() => setShowScriptPreview((v) => !v)}
                >
                  {showScriptPreview ? 'Hide Script' : 'Read Story'}
                </button>
              </div>
              {showScriptPreview && (
                <ol style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: '0.84rem' }}>
                  {active.storyLines.map((line, i) => (
                    <li key={i} style={{ marginBottom: 4 }}>{line}</li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {/* Characters */}
          <label>Pick Characters</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {CHARACTERS.map((c) => (
              <button
                type="button"
                key={c.id}
                className="pill"
                style={{ cursor: 'pointer', background: active.cast.includes(c.id) ? '#c6ff00' : '#fff', color: '#111' }}
                onClick={() => toggleCast(c.id)}
              >
                {active.cast.includes(c.id) ? `✓ ${c.label}` : `+ ${c.label}`}
              </button>
            ))}
          </div>

          <label>Scene Emotion Vibe</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {EMOTIONS.map((em) => (
              <button
                type="button"
                key={em.id}
                className="pill"
                style={{ cursor: 'pointer', background: (active.vibe || 'shock') === em.id ? '#8e52ff' : '#fff', color: (active.vibe || 'shock') === em.id ? '#fff' : '#111' }}
                onClick={() => updateActive({ vibe: em.id })}
              >
                {em.label}
              </button>
            ))}
          </div>

          <div className="guide-box" style={{ marginBottom: 10, padding: '8px 10px' }}>
            <strong>🔥 Viral Hook Meter: </strong>
            <span style={{ fontSize: '0.84rem' }}>
              {(active.storyLines && active.storyLines.length >= 4) || active.storySummary.length > 25
                ? '⚡ Fast 1-Second Hook Ready!'
                : '💡 Tip: Add a crazy twist in line 1 to stop the scroll!'}
            </span>
          </div>

          <label>Add Custom Roblox Character IDs (optional — built via ROBLOX_API_KEY)</label>
          <input
            value={active.customIds || ''}
            onChange={(e) => updateActive({ customIds: e.target.value })}
            placeholder="e.g. 140471849933649"
          />

          {/* Pin-point Step Progress */}
          <label>Where You Are Right Now (Pin-Point Steps)</label>
          {liveJobSummary && (
            <div className="guide-box" style={{ marginBottom: 8, background: '#efe8ff', fontWeight: 700 }}>
              {liveJobSummary}
            </div>
          )}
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
            {busy === 'story-45s-render.yml' ? 'Starting Video...' : active.editingVideoTitle ? '🎬 Re-Render Improved Video (Free)' : '🎬 Create Full Story Video (Free)'}
          </button>
          {statusMsg && <div className="msg">{statusMsg}</div>}
        </div>
      )}

      {tab === 'explore' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Preview Gallery & Edit Videos</h3>
          {liveJobSummary && (
            <div className="guide-box" style={{ marginBottom: 12, background: '#efe8ff', fontWeight: 700 }}>
              {liveJobSummary}
            </div>
          )}
          <div style={{ border: '2px solid #111', borderRadius: 14, padding: 10, background: '#fafaf4', marginBottom: 14 }}>
            <img src="./frames/contact_sheet.jpg" alt="Story Contact Sheet" style={{ width: '100%', borderRadius: 10, border: '2px solid #111', marginBottom: 8 }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: '0.9rem' }}>In This Town (Sample Video)</strong>
              <button className="pill" style={{ cursor: 'pointer', background: '#c6ff00' }} onClick={() => openVideoEditChat('In This Town (Sample Video)')}>
                ✨ Edit in Chat
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong>Every Generated Video & Render</strong>
            <button className="pill" style={{ cursor: 'pointer' }} onClick={loadRuns}>Refresh</button>
          </div>
          {runs.length === 0 && (
            <p style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
              Your rendered videos will appear here. Tap "Edit in Chat" on any video to upgrade it!
            </p>
          )}
          {runs.map((r) => {
            const rel = releases[`run-${r.id}`];
            return (
              <div key={r.id} style={{ padding: '12px 0', borderBottom: '1px solid #ddd', fontSize: '0.84rem' }}>
                {rel?.mp4Url && (
                  <video
                    controls
                    playsInline
                    poster={rel.imageUrl}
                    src={rel.mp4Url}
                    style={{ width: '100%', borderRadius: 12, border: '2px solid #111', marginBottom: 8, background: '#000' }}
                  />
                )}
                {!rel?.mp4Url && rel?.imageUrl && (
                  <img
                    src={rel.imageUrl}
                    alt={r.name}
                    style={{ width: '100%', borderRadius: 12, border: '2px solid #111', marginBottom: 8 }}
                  />
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div><b>{rel?.name || r.display_title || r.name}</b></div>
                    <div style={{ color: 'var(--muted)', fontSize: '0.78rem' }}>
                      {r.status === 'completed' ? `✅ ${r.conclusion || 'done'}` : `⏳ ${r.status}`}
                      {r.html_url && (
                        <>
                          {' · '}
                          <a href={r.html_url} target="_blank" rel="noreferrer" style={{ color: '#5c2ee6', fontWeight: 700 }}>
                            View Actions Log
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {rel?.mp4Url && (
                      <a
                        href={rel.mp4Url}
                        download
                        className="pill"
                        style={{ textDecoration: 'none', background: '#fff', color: '#111' }}
                      >
                        ⬇️ Save
                      </a>
                    )}
                    <button
                      className="pill"
                      style={{ cursor: 'pointer', background: '#fff', color: '#111' }}
                      onClick={() => remixVideo(rel?.name || `${r.name} #${r.id}`)}
                    >
                      🔁 Remix
                    </button>
                    <button
                      className="pill"
                      style={{ cursor: 'pointer', background: '#c6ff00', color: '#111', whiteSpace: 'nowrap' }}
                      onClick={() => openVideoEditChat(rel?.name || `${r.name} #${r.id}`)}
                    >
                      ✨ Edit in Chat
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'docs' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>How Town Story AI Works</h3>
          <div className="guide-box" style={{ marginBottom: 10 }}>
            <strong>1. Chat Normally & Plan Your Story</strong>
            <p style={{ margin: '6px 0 0', fontSize: '0.86rem' }}>
              Type any story idea or changes (like adding a boy, girl, new clothes, or funny reactions) in the <b>Create</b> chat. Every chat is saved automatically in your <b>History</b> list.
            </p>
          </div>
          <div className="guide-box" style={{ marginBottom: 10 }}>
            <strong>2. Watch the 5 Live Steps</strong>
            <ol style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.86rem' }}>
              <li><b>Write Story</b> — AI plans the scenes and dialogue.</li>
              <li><b>Load Characters</b> — Fetches your Roblox outfits and custom faces.</li>
              <li><b>Add Voices</b> — Creates free character voices and captions.</li>
              <li><b>Render 3D Video</b> — Renders 3D characters with changing facial emotions.</li>
              <li><b>Ready to Watch</b> — Download your finished picture or video in <b>Gallery</b>.</li>
            </ol>
          </div>
          <div className="guide-box" style={{ marginBottom: 10 }}>
            <strong>3. Beta Still vs Full Video</strong>
            <p style={{ margin: '6px 0 0', fontSize: '0.86rem' }}>
              Tap <b>Beta Test (1 Picture)</b> to quickly preview characters, outfits, and faces in ~45 seconds. When it looks great, tap <b>Make Full Video</b>.
            </p>
          </div>
          <div className="guide-box">
            <strong>4. Free Account & Owner Access</strong>
            <p style={{ margin: '6px 0 0', fontSize: '0.86rem' }}>
              Everyone gets <b>10 free videos</b> after signing in with Google in <b>Settings</b>. Owners can enter the <b>Owner Passcode</b> in Settings for unlimited free renders.
            </p>
          </div>
        </div>
      )}

      {tab === 'you' && (
        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Account & Settings</h3>

          <div className="guide-box" style={{ marginBottom: 12 }}>
            {isOwner ? (
              <>
                <strong>👑 Owner Mode Active</strong>
                <p style={{ margin: '6px 0 0', fontSize: '0.86rem' }}>
                  Welcome back, Apoorv! Unlimited free videos and previews are unlocked.
                </p>
              </>
            ) : (
              <>
                <strong>🎁 Free Videos: {freeLeft} / 10 remaining</strong>
                <p style={{ margin: '6px 0 8px', fontSize: '0.86rem' }}>
                  {user
                    ? `Signed in as ${user.displayName || user.email}`
                    : 'Sign in with Google to save and use your 10 free videos.'}
                </p>
                {user ? (
                  <button className="pill" onClick={signOutUser}>Sign Out</button>
                ) : (
                  <button className="cta" onClick={signInGoogle}>Sign in with Google (10 Free Videos)</button>
                )}
              </>
            )}
          </div>

          <label>Owner Passcode</label>
          <input
            type="password"
            value={ownerPass}
            onChange={(e) => setOwnerPass(e.target.value)}
            placeholder="Enter owner passcode..."
          />

          <div className="guide-box" style={{ marginTop: 12 }}>
            <strong>Easy 3-Step GitHub Connection (takes 1 minute):</strong>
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
        <button className={`nav-item ${tab === 'docs' ? 'active' : ''}`} onClick={() => setTab('docs')}>📖<span>DOCS</span></button>
        <button className={`nav-item ${tab === 'you' ? 'active' : ''}`} onClick={() => setTab('you')}>⚙️<span>SETTINGS</span></button>
      </nav>
    </>
  );
}
