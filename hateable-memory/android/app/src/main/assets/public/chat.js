const $ = (id) => document.getElementById(id);

function getDefaultServerBase() {
  if (typeof window.AndroidBridge?.getTermuxServerUrl === 'function') {
    return window.AndroidBridge.getTermuxServerUrl();
  }
  if (typeof window.AndroidBridge?.getDefaultServerUrl === 'function') {
    return window.AndroidBridge.getDefaultServerUrl();
  }
  return '';
}

function normalizeServerTarget(raw) {
  let s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) {
    if (!s.includes(':')) s = `${s}:8765`;
    s = `https://${s}`;
  }
  return s.replace(/\/+$/, '');
}

function getServerBase() {
  const saved = normalizeServerTarget(localStorage.getItem('ammu.serverUrl') || '');
  return saved || getDefaultServerBase();
}

function apiUrl(p) {
  if (!p.startsWith('/')) return p;
  const base = getServerBase();
  return base ? `${base}${p}` : p;
}

const DEFAULT_VISION_MODEL = 'opencode/nemotron-3.5-super-vl-free';

const storedModel = localStorage.getItem('ammu.model');
const initialModel = (!storedModel || (!localStorage.getItem('ammu.modelV4') && (storedModel === 'opencode/hy4-flash-free' || storedModel === 'opencode/big-pickle' || storedModel === 'opencode/deepseek-v4.1-flash-free' || storedModel === 'opencode/nemotron-3.5-super-vl-free')))
  ? DEFAULT_VISION_MODEL
  : storedModel;
if (!localStorage.getItem('ammu.modelV4')) {
  localStorage.setItem('ammu.model', initialModel);
  localStorage.removeItem('ammu.session');
  localStorage.setItem('ammu.modelV4', '1');
}

const chatState = {
  sessionId: localStorage.getItem('ammu.session') || null,
  model: initialModel,
  busy: false,
  controller: null,
};
const visionModels = new Set([DEFAULT_VISION_MODEL, 'opencode/deepseek-v4.1-flash-free', 'opencode/hy4-flash-free']);

const els = {
  messages: $('messages'),
  form: $('chatForm'),
  input: $('input'),
  send: $('sendBtn'),
  stop: $('stopBtn'),
  status: $('chatStatus'),
  model: $('modelSelect'),
  sessionHint: $('sessionHint'),
  affection: $('affectionVal'),
  newChat: $('newChatBtn'),
  permission: $('permissionBox'),
  mic: $('micBtn'),
  speak: $('voiceBtn'),
  voice: $('voiceSelect'),
  voiceStatus: $('voiceStatus'),
  screenBtn: $('screenBtn'),
  screenBar: $('screenBar'),
  screenVideo: $('screenVideo'),
  screenDim: $('screenDim'),
  screenSnapBtn: $('screenSnapBtn'),
  screenStopBtn: $('screenStopBtn'),
  lookScreenBtn: $('lookScreenBtn'),
  notebookContent: $('notebookContent'),
  refreshNotebook: $('refreshNotebookBtn'),
  statusMoodLabel: $('statusMoodLabel'),
  statusMoodHint: $('statusMoodHint'),
  statusAffection: $('statusAffection'),
  statusSys: $('statusSys'),
  refreshStatus: $('refreshStatusBtn'),
  opsSelect: $('opsSelect'),
  opsDesc: $('opsDesc'),
  opsFields: $('opsFields'),
  opsRun: $('opsRunBtn'),
  opsOutput: $('opsOutput'),
  opsOpenUrl: $('opsOpenUrl'),
  serverBtn: $('serverBtn'),
  serverBar: $('serverBar'),
  serverUrlInput: $('serverUrlInput'),
  serverSaveBtn: $('serverSaveBtn'),
  serverResetBtn: $('serverResetBtn'),
  serverHookStatus: $('serverHookStatus'),
  statusMeters: $('statusMeters'),
};

const avatar = () => window.modelsAvatar || {
  setExpression: () => {},
  setSpeak: () => {},
  bounce: () => {},
};

// ------------------------------------------------------------
// Sidebar Tabs & Topbar Integration
// ------------------------------------------------------------
const studioSidebar = $('studio-sidebar');
const btnChatTop = $('btn-chat-toggle');
const btnRefTop = $('btn-ref-toggle');

function activateTab(tabName) {
  studioSidebar.classList.remove('hidden');
  document.querySelectorAll('.side-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tabName));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabName}`));
  btnChatTop?.classList.toggle('active', tabName === 'chat');
  btnRefTop?.classList.toggle('active', tabName === 'ref');
  if (document.body.dataset.mobileView !== tabName && (tabName === 'chat' || tabName === 'ops' || tabName === 'ref')) {
    document.body.dataset.mobileView = tabName;
    const badge = document.getElementById('mobileViewBadge');
    if (badge) badge.textContent = tabName === 'chat' ? 'Ammu Chat' : tabName === 'ops' ? 'Status & Ops' : 'Reference';
    document.querySelectorAll('.drawer-item[data-nav]').forEach((it) => it.classList.toggle('active', it.dataset.nav === tabName));
  }
  if (tabName === 'ops') {
    loadStatus();
    loadNotebook();
    if (!OPS.length) loadOps();
  }
  window.dispatchEvent(new Event('resize'));
}

document.querySelectorAll('.side-tab').forEach((tab) => {
  tab.addEventListener('click', () => activateTab(tab.dataset.tab));
});

btnChatTop?.addEventListener('click', () => {
  const isHidden = studioSidebar.classList.contains('hidden');
  const isChat = $('tab-chat').classList.contains('active');
  if (!isHidden && isChat) {
    studioSidebar.classList.add('hidden');
    btnChatTop.classList.remove('active');
    btnRefTop?.classList.remove('active');
    window.dispatchEvent(new Event('resize'));
  } else {
    activateTab('chat');
  }
});

// Override Reference button from viewer.js cleanly via capture or sync:
btnRefTop?.addEventListener('click', (e) => {
  e.stopImmediatePropagation();
  const isHidden = studioSidebar.classList.contains('hidden');
  const isRef = $('tab-ref').classList.contains('active');
  if (!isHidden && isRef) {
    studioSidebar.classList.add('hidden');
    btnRefTop.classList.remove('active');
    btnRefTop.textContent = 'Reference: Off';
    btnChatTop?.classList.remove('active');
    window.dispatchEvent(new Event('resize'));
  } else {
    btnRefTop.textContent = 'Reference: On';
    activateTab('ref');
  }
}, true);

// ------------------------------------------------------------
// Voice Input (STT) & Voice Output (TTS)
// ------------------------------------------------------------
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let listening = false;
let speakingEnabled = localStorage.getItem('ammu.speak') !== 'false';
let finalVoiceTranscript = '';
let activeUtterance = null;
let activeAudio = null;
let speechCancelToken = 0;

const LADY_VOICE_RE = /female|woman|girl|lady|google uk english female|google us english|aria|jenny|zira|hazel|susan|samantha|victoria|karen|tessa|neerja|heera|priya|sonia|libby|ava|emma|natasha|clara|catherine|fiona|moira|veena|sangeeta|serena|salli|joanna|kimberly|kendra|ivy|nicole|amy|brianna|melissa|michelle|annie|alicia|andrea|belinda|linda|steph|shelby|anika/i;
const NATURAL_LADY_RE = /google uk english female|google us english|aria|jenny|neerja|heera|zira|hazel|samantha|victoria|karen|sonia|libby|ava|emma|natural/i;
const MALE_OR_NOVELTY_RE = /\b(male|david|mark|george|daniel|ravi|prabhat|alex|fred|bruce|ralph|ryan|guy|robert|michael|adam|boris|croak|klatt|robosoft|whisper|grandpa|junior|albert|bad|bahh|bells|boing|bubbles|cellos|deranged|good|hysterical|pipe|princess|trinoids|zarvox|male1|male2|male3|male4|male5)\b/i;

function setVoiceStatus(text) {
  if (els.voiceStatus) els.voiceStatus.textContent = text;
}

function scoreLadyVoice(v) {
  if (!v) return -999;
  let score = 0;
  const name = String(v.name || '');
  const lang = String(v.lang || '');
  if (/^en\b|^en[-_]/i.test(lang)) score += 100;
  else return -500;
  if (NATURAL_LADY_RE.test(name)) score += 60;
  if (LADY_VOICE_RE.test(name)) score += 45;
  if (/\+steph|\+annie|\+alicia|\+belinda|\+andrea|\+linda|\+female[1-5]/i.test(name)) score += 35;
  if (MALE_OR_NOVELTY_RE.test(name)) score -= 120;
  if (/en-IN|en-US|en-GB/i.test(lang)) score += 10;
  return score;
}

function getRankedLadyVoices() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  return [...voices].sort((a, b) => scoreLadyVoice(b) - scoreLadyVoice(a));
}

function preferredVoice() {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const selected = localStorage.getItem('ammu.voice');
  const chosen = selected ? voices.find((v) => v.name === selected) : null;
  if (chosen) return chosen;
  const ranked = getRankedLadyVoices();
  return ranked[0] || voices[0] || null;
}

const QWEN3_VOICES = [
  { id: 'qwen3:serena',   label: '✨ Qwen3 Serena (Offline Warm Lady)' },
  { id: 'qwen3:vivian',   label: '✨ Qwen3 Vivian (Offline Bright Lady)' },
  { id: 'qwen3:ono_anna', label: '✨ Qwen3 Anna (Offline Playful Lady)' },
  { id: 'qwen3:sohee',    label: '✨ Qwen3 Sohee (Offline Gentle Lady)' },
];

const KOKORO_VOICES = [
  { id: 'kokoro:af_heart',  label: '👩 Ammu Heart (Kokoro Warm)' },
  { id: 'kokoro:af_bella',  label: '👩 Bella (Kokoro Soft)' },
  { id: 'kokoro:af_sky',    label: '👩 Sky (Kokoro Sweet)' },
  { id: 'kokoro:af_sarah',  label: '👩 Sarah (Kokoro Clear)' },
  { id: 'kokoro:af_nicole', label: '👩 Nicole (Kokoro Gentle)' },
];

function populateVoices() {
  if (!els.voice) return;
  const voices = window.speechSynthesis ? getRankedLadyVoices() : [];
  const selected = localStorage.getItem('ammu.voice') || '';
  els.voice.innerHTML = '';
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = '👩 Auto Offline Lady (Qwen3 / Kokoro)';
  els.voice.append(auto);
  for (const qv of QWEN3_VOICES) {
    const opt = document.createElement('option');
    opt.value = qv.id;
    opt.textContent = qv.label;
    if (selected === qv.id) opt.selected = true;
    els.voice.append(opt);
  }
  for (const kv of KOKORO_VOICES) {
    const opt = document.createElement('option');
    opt.value = kv.id;
    opt.textContent = kv.label;
    if (selected === kv.id || (selected === '__server_lady__' && kv.id === 'kokoro:af_heart')) opt.selected = true;
    els.voice.append(opt);
  }
  for (const voice of voices) {
    const opt = document.createElement('option');
    opt.value = voice.name;
    const isLady = LADY_VOICE_RE.test(voice.name) && !MALE_OR_NOVELTY_RE.test(voice.name);
    opt.textContent = `${isLady ? '👩 ' : ''}${voice.name} (${voice.lang})`;
    if (voice.name === selected) opt.selected = true;
    els.voice.append(opt);
  }
}

function cleanForSpeech(raw) {
  const s = String(raw || '')
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~>#]+/g, ' ')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D]+/gu, ' ')
    .replace(/[\uD800-\uDFFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return typeof s.toWellFormed === 'function' ? s.toWellFormed() : s;
}

function speakViaServerWav(clean, token, serverVoice = '') {
  const safeSlice = Array.from(clean).slice(0, 880).join('').replace(/[\uD800-\uDFFF]/g, '');
  const rawChunks = safeSlice.match(/[^.!?~]+[.!?~]*/g) || [safeSlice];
  const chunks = [];
  for (const rc of rawChunks) {
    const t = rc.trim();
    if (!t) continue;
    if (chunks.length && chunks[chunks.length - 1].length < 28) chunks[chunks.length - 1] += ' ' + t;
    else chunks.push(t);
  }
  if (!chunks.length) chunks.push(safeSlice);

  const fetchWavUrl = async (txt) => {
    const vParam = serverVoice ? `&voice=${encodeURIComponent(serverVoice)}` : '';
    const res = await fetch(apiUrl(`/api/tts?text=${encodeURIComponent(txt)}${vParam}`));
    if (!res.ok) throw new Error('TTS failed');
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  };

  let nextPromise = fetchWavUrl(chunks[0]);
  let idx = 0;

  const finishAll = () => {
    if (token !== speechCancelToken) return;
    activeAudio = null;
    avatar().setSpeak(false);
    if (!listening && !chatState.busy) {
      setVoiceStatus(speakingEnabled ? '👩 natural lady voice & mic ready' : 'voice off');
    }
  };

  const playNext = async () => {
    if (token !== speechCancelToken || idx >= chunks.length) {
      finishAll();
      return;
    }
    const curPromise = nextPromise;
    idx++;
    nextPromise = (idx < chunks.length) ? fetchWavUrl(chunks[idx]).catch(() => null) : null;

    let url = null;
    try {
      url = await curPromise;
    } catch {
      if (idx === 1 && typeof window.AndroidBridge?.speakLocal === 'function') {
        window.AndroidBridge.speakLocal(chunks.join(' '));
        avatar().setSpeak(true);
        setVoiceStatus('🔊 speaking (Android Voice)…');
        setTimeout(() => { if (token === speechCancelToken) avatar().setSpeak(false); }, Math.min(8000, Math.max(1500, chunks.join(' ').length * 60)));
      }
      finishAll();
      return;
    }
    if (!url || token !== speechCancelToken) {
      if (url) URL.revokeObjectURL(url);
      finishAll();
      return;
    }

    const audio = new Audio(url);
    activeAudio = audio;
    let settled = false;
    const onDone = () => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      if (activeAudio === audio) activeAudio = null;
      if (token === speechCancelToken && idx < chunks.length) playNext();
      else finishAll();
    };
    audio.addEventListener('play', () => {
      if (token === speechCancelToken) {
        avatar().setSpeak(true);
        const label = serverVoice.startsWith('qwen3:') ? 'Qwen3 Offline' : (!serverVoice ? 'Offline AI Lady' : 'Kokoro Lady');
        setVoiceStatus(`🔊 speaking (${label})…`);
      }
    });
    audio.addEventListener('ended', onDone);
    audio.addEventListener('error', onDone);
    audio.play().catch(onDone);
  };

  playNext();
}

function speakText(text, force = false) {
  const clean = cleanForSpeech(text).slice(0, 1200);
  if ((!speakingEnabled && !force) || !clean) {
    avatar().setSpeak(false);
    return;
  }
  const token = ++speechCancelToken;
  if (activeAudio) {
    try { activeAudio.pause(); } catch {}
    activeAudio = null;
  }
  if (window.speechSynthesis) window.speechSynthesis.cancel();

  const selectedMode = localStorage.getItem('ammu.voice') || '';
  const useServerTts = !selectedMode || selectedMode === '__server_lady__' || selectedMode.startsWith('kokoro:') || selectedMode.startsWith('qwen3:') || !window.speechSynthesis;
  if (useServerTts) {
    let sVoice = '';
    if (selectedMode.startsWith('qwen3:')) sVoice = selectedMode;
    else if (selectedMode.startsWith('kokoro:')) sVoice = selectedMode.slice(7);
    else if (selectedMode === '__server_lady__') sVoice = 'af_heart';
    speakViaServerWav(clean, token, sVoice);
    return;
  }

  const browserVoices = window.speechSynthesis?.getVoices?.() || [];
  if (browserVoices.length === 0) {
    speakViaServerWav(clean, token, '');
    return;
  }

  const voice = preferredVoice();
  const isNaturalLady = voice && NATURAL_LADY_RE.test(voice.name);
  const isTaggedLady = voice && LADY_VOICE_RE.test(voice.name) && !MALE_OR_NOVELTY_RE.test(voice.name);
  const chunks = clean.match(/[^.!?~]+[.!?~]*/g) || [clean];
  let idx = 0;

  const speakNext = () => {
    if (token !== speechCancelToken || idx >= chunks.length) {
      activeUtterance = null;
      avatar().setSpeak(false);
      if (!listening && !chatState.busy) {
        setVoiceStatus(speakingEnabled ? '👩 lady voice & mic ready' : 'voice off');
      }
      return;
    }
    const part = chunks[idx++].trim();
    if (!part) { speakNext(); return; }
    const utterance = new SpeechSynthesisUtterance(part);
    activeUtterance = utterance;
    utterance.lang = voice?.lang || 'en-US';
    if (voice) utterance.voice = voice;
    utterance.rate = 0.98;
    utterance.pitch = isNaturalLady ? 1.12 : (isTaggedLady ? 1.24 : 1.38);
    utterance.onstart = () => {
      if (token === speechCancelToken) {
        avatar().setSpeak(true);
        setVoiceStatus(`🔊 speaking (${voice ? voice.name.split('+').pop() : 'Lady'})…`);
      }
    };
    utterance.onend = () => {
      if (token === speechCancelToken) speakNext();
    };
    utterance.onerror = () => {
      activeUtterance = null;
      avatar().setSpeak(false);
    };
    window.speechSynthesis.speak(utterance);
  };
  speakNext();
}

function stopSpeaking() {
  speechCancelToken++;
  activeUtterance = null;
  if (activeAudio) {
    try { activeAudio.pause(); } catch {}
    activeAudio = null;
  }
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  try { window.AndroidBridge?.stopLocalSpeak?.(); } catch {}
  avatar().setSpeak(false);
}

function submitVoiceTranscript(txt) {
  const clean = String(txt || '').trim();
  if (!clean || chatState.busy) return;
  finalVoiceTranscript = '';
  if (els.input) {
    els.input.value = '';
    els.input.style.height = 'auto';
  }
  setVoiceStatus('heard you~ sending…');
  send(clean);
}

let micStream = null;
let micAudioCtx = null;
let micProcessor = null;
let micSource = null;
let micPcmChunks = [];
let micSampleRate = 48000;
let micMediaRecorder = null;
let micMediaChunks = [];
let micAutoStopTimer = null;
let micSafetyTimer = null;
let micHeardVoice = false;
let micLastVoiceMs = 0;

function downsampleTo16kWav(chunks, srcRate) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const merged = new Float32Array(total);
  let off = 0;
  for (const c of chunks) { merged.set(c, off); off += c.length; }

  const dstRate = 16000;
  const ratio = srcRate / dstRate;
  const outLen = Math.max(1, Math.floor(total / ratio));
  const buf = new ArrayBuffer(44 + outLen * 2);
  const view = new DataView(buf);
  const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + outLen * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, dstRate, true);
  view.setUint32(28, dstRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, outLen * 2, true);

  let wPos = 44;
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(total, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let k = start; k < end; k++) sum += merged[k];
    const sample = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    view.setInt16(wPos, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    wPos += 2;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

function cleanupMicCapture() {
  clearInterval(micAutoStopTimer);
  clearTimeout(micSafetyTimer);
  micAutoStopTimer = null;
  micSafetyTimer = null;
  try { micProcessor?.disconnect(); } catch {}
  try { micSource?.disconnect(); } catch {}
  try { micAudioCtx?.close(); } catch {}
  if (micStream) {
    for (const t of micStream.getTracks()) t.stop();
  }
  micProcessor = null;
  micSource = null;
  micAudioCtx = null;
  micStream = null;
  micMediaRecorder = null;
  listening = false;
  if (els.mic) {
    els.mic.textContent = '🎤';
    els.mic.classList.remove('listening');
  }
}

async function uploadAndSendSpeech(blob) {
  if (!blob || blob.size < 1000) {
    setVoiceStatus('no audio captured — try speaking longer');
    return;
  }
  setVoiceStatus('⏳ converting speech to text…');
  try {
    const res = await fetch(apiUrl('/api/stt'), {
      method: 'POST',
      headers: { 'content-type': blob.type || 'audio/wav' },
      body: blob,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `STT failed (${res.status})`);
    const text = String(data.text || '').trim();
    if (!text) {
      setVoiceStatus('no speech detected — try speaking closer to mic');
      return;
    }
    if (els.input) {
      els.input.value = text;
      els.input.style.height = 'auto';
      els.input.style.height = `${Math.min(els.input.scrollHeight, 120)}px`;
    }
    submitVoiceTranscript(text);
  } catch (err) {
    setVoiceStatus(`mic stt error: ${err.message}`);
  }
}

async function stopAudioCaptureAndTranscribe() {
  if (!listening) return;
  if (micMediaRecorder && micMediaRecorder.state !== 'inactive') {
    const rec = micMediaRecorder;
    await new Promise((resolve) => {
      rec.onstop = resolve;
      try { rec.stop(); } catch { resolve(); }
    });
    const blob = new Blob(micMediaChunks, { type: rec.mimeType || 'audio/webm' });
    micMediaChunks = [];
    cleanupMicCapture();
    await uploadAndSendSpeech(blob);
    return;
  }
  const chunks = micPcmChunks;
  const sr = micSampleRate;
  micPcmChunks = [];
  cleanupMicCapture();
  const wavBlob = downsampleTo16kWav(chunks, sr);
  await uploadAndSendSpeech(wavBlob);
}

async function startLocalMicCapture() {
  if (!navigator.mediaDevices?.getUserMedia) {
    return false;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      setVoiceStatus('mic blocked — allow Microphone permission in browser bar');
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      setVoiceStatus('no microphone hardware detected on this device');
    } else {
      setVoiceStatus(`mic error: ${err.message || name || 'unavailable'}`);
    }
    cleanupMicCapture();
    return true;
  }

  listening = true;
  micPcmChunks = [];
  micMediaChunks = [];
  micHeardVoice = false;
  micLastVoiceMs = performance.now();
  els.mic.textContent = '⏹';
  els.mic.classList.add('listening');
  setVoiceStatus('🎤 listening… speak now (click ⏹ when done)');
  avatar().setExpression('cute', 0.85);

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (AudioCtx) {
    try {
      micAudioCtx = new AudioCtx();
      if (micAudioCtx.state === 'suspended') await micAudioCtx.resume();
      micSampleRate = micAudioCtx.sampleRate || 48000;
      micSource = micAudioCtx.createMediaStreamSource(micStream);
      micProcessor = micAudioCtx.createScriptProcessor(4096, 1, 1);
      micProcessor.onaudioprocess = (ev) => {
        if (!listening) return;
        const ch = ev.inputBuffer.getChannelData(0);
        micPcmChunks.push(new Float32Array(ch));
        let peak = 0;
        for (let i = 0; i < ch.length; i += 8) {
          const a = Math.abs(ch[i]);
          if (a > peak) peak = a;
        }
        if (peak > 0.018) {
          micHeardVoice = true;
          micLastVoiceMs = performance.now();
        }
        const bars = Math.min(6, Math.round(peak * 35));
        const meter = '█'.repeat(bars) + '░'.repeat(6 - bars);
        setVoiceStatus(`🎤 listening… [${meter}] (⏹ to send)`);
      };
      micSource.connect(micProcessor);
      micProcessor.connect(micAudioCtx.destination);
      micAutoStopTimer = setInterval(() => {
        if (listening && micHeardVoice && (performance.now() - micLastVoiceMs > 1350)) {
          stopAudioCaptureAndTranscribe();
        }
      }, 200);
      micSafetyTimer = setTimeout(() => {
        if (listening) stopAudioCaptureAndTranscribe();
      }, 18000);
      return true;
    } catch {
      try { micAudioCtx?.close(); } catch {}
      micAudioCtx = null;
    }
  }

  if (typeof MediaRecorder !== 'undefined') {
    micMediaRecorder = new MediaRecorder(micStream);
    micMediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) micMediaChunks.push(ev.data);
    };
    micMediaRecorder.start(250);
    micSafetyTimer = setTimeout(() => {
      if (listening) stopAudioCaptureAndTranscribe();
    }, 15000);
    return true;
  }

  cleanupMicCapture();
  return false;
}

function setupVoiceInput() {
  setVoiceStatus('👩 lady voice & offline mic ready');
  if (!SpeechRecognition || recognition) return;
  recognition = new SpeechRecognition();
  recognition.lang = navigator.language || 'en-US';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    listening = true;
    els.mic.textContent = '⏹';
    els.mic.classList.add('listening');
    setVoiceStatus('🎤 listening… speak now');
    avatar().setExpression('cute', 0.85);
  };

  recognition.onresult = (event) => {
    let transcript = '';
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    finalVoiceTranscript = transcript.trim();
    if (els.input) {
      els.input.value = finalVoiceTranscript;
      els.input.style.height = 'auto';
      els.input.style.height = `${Math.min(els.input.scrollHeight, 120)}px`;
    }
    const last = event.results[event.results.length - 1];
    if (last?.isFinal && finalVoiceTranscript) {
      const txt = finalVoiceTranscript;
      finalVoiceTranscript = '';
      try { recognition.stop(); } catch {}
      submitVoiceTranscript(txt);
    }
  };

  recognition.onerror = (event) => {
    if (event.error !== 'aborted' && event.error !== 'no-speech') {
      setVoiceStatus(`mic: ${event.error}`);
    }
  };

  recognition.onend = () => {
    listening = false;
    els.mic.textContent = '🎤';
    els.mic.classList.remove('listening');
    if (finalVoiceTranscript && !chatState.busy) {
      submitVoiceTranscript(finalVoiceTranscript);
    } else if (!chatState.busy) {
      setVoiceStatus(speakingEnabled ? '👩 lady voice & mic ready' : 'voice off');
    }
  };
}

function updateSpeakBtn() {
  if (!els.speak) return;
  els.speak.textContent = speakingEnabled ? '🔊' : '🔇';
  els.speak.title = speakingEnabled ? 'Lady voice output on' : 'Lady voice output off';
}

els.speak?.addEventListener('click', () => {
  speakingEnabled = !speakingEnabled;
  localStorage.setItem('ammu.speak', String(speakingEnabled));
  updateSpeakBtn();
  setVoiceStatus(speakingEnabled ? '👩 lady voice & mic ready' : 'voice off');
  if (!speakingEnabled) stopSpeaking();
});

els.mic?.addEventListener('click', async () => {
  if (listening) {
    if (micStream || micMediaRecorder) {
      await stopAudioCaptureAndTranscribe();
    } else {
      try { recognition?.stop(); } catch {}
    }
    return;
  }
  stopSpeaking();
  const startedLocal = await startLocalMicCapture();
  if (startedLocal) return;
  if (!recognition) setupVoiceInput();
  if (!recognition) {
    setVoiceStatus('mic requires HTTPS or Chrome/Edge microphone access');
    return;
  }
  finalVoiceTranscript = '';
  try {
    recognition.start();
  } catch {
    setVoiceStatus('mic busy or blocked');
  }
});

updateSpeakBtn();
setupVoiceInput();
populateVoices();
if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = populateVoices;
els.voice?.addEventListener('change', () => localStorage.setItem('ammu.voice', els.voice.value));

// ------------------------------------------------------------
// API Helpers & Chat Rendering
// ------------------------------------------------------------
async function api(url, options = {}) {
  const res = await fetch(apiUrl(url), {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function setStatus(text, cls = '') {
  if (!els.status) return;
  els.status.className = `chat-status ${cls}`;
  els.status.innerHTML = `<i></i> ${text}`;
}

function setBusy(val) {
  chatState.busy = val;
  if (els.send) els.send.disabled = val;
  if (els.input) els.input.disabled = val;
  els.stop?.classList.toggle('hidden', !val);
}

function scrollDown() {
  if (!els.messages) return;
  requestAnimationFrame(() => { els.messages.scrollTop = els.messages.scrollHeight; });
}

function addMessage(role, text = '', { typing = false } = {}) {
  const row = document.createElement('div');
  row.className = `chat-row ${role}`;
  const wrap = document.createElement('div');
  wrap.className = 'chat-wrap';

  const who = document.createElement('div');
  who.className = 'chat-who';
  const nameSpan = document.createElement('span');
  nameSpan.textContent = role === 'user' ? 'you' : 'Ammu 💗';
  who.append(nameSpan);

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';
  if (typing) {
    bubble.classList.add('typing');
    bubble.innerHTML = '<span></span><span></span><span></span>';
  } else {
    bubble.textContent = text;
  }

  if (role !== 'user') {
    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'msg-speak-btn';
    replayBtn.title = 'Speak in Ammu lady voice';
    replayBtn.textContent = '🔊';
    replayBtn.addEventListener('click', () => speakText(bubble.textContent, true));
    who.append(replayBtn);
  }
  wrap.append(who);
  wrap.append(bubble);
  row.append(wrap);
  els.messages.append(row);
  scrollDown();
  return { row, bubble, wrap };
}

function addToolChip(wrap, name) {
  const chip = document.createElement('div');
  chip.className = 'tool-chip';
  chip.textContent = `🛠 used ${name}`;
  wrap.append(chip);
  scrollDown();
}

function addError(text) {
  const note = document.createElement('div');
  note.className = 'chat-error';
  note.textContent = `⚠ ${text}`;
  els.messages.append(note);
  scrollDown();
}

function reactToReplyText(text) {
  const t = (text || '').toLowerCase();
  if (/love|heart|adore|marry|kiss|darling.*💗|💖|❤️|😍|🥰/.test(t)) avatar().setExpression('love', 1.0);
  else if (/yandere|mine|only mine|forever|🔪|🖤|stare/.test(t)) avatar().setExpression('yandere', 1.0);
  else if (/sob|crying|tears|😭|💔/.test(t)) avatar().setExpression('crying', 1.0);
  else if (/sleepy|yawn|nap|tired|bedtime|😴|💤/.test(t)) avatar().setExpression('sleepy', 1.0);
  else if (/bleh|tongue|playful|hehe|😛|😜|😝/.test(t)) avatar().setExpression('playful', 1.0);
  else if (/shy|embarrass|nervous|uhh|👉👈|☺️/.test(t)) avatar().setExpression('shy', 1.0);
  else if (/blush|fluster|moan|😳|🥵|mm+|ah+/.test(t)) avatar().setExpression('moaning', 1.0);
  else if (/wink|tease|😉/.test(t)) avatar().setExpression('wink', 1.0);
  else if (/smug|heh|😏/.test(t)) avatar().setExpression('smug', 1.0);
  else if (/angry|mad|hmph|😠|💢/.test(t)) avatar().setExpression('angry', 1.0);
  else if (/sad|sorry|cry|😢|🥺/.test(t)) avatar().setExpression('sad', 0.9);
  else if (/whoa|wow|surprise|😮|😲/.test(t)) avatar().setExpression('surprised', 1.0);
  else if (/cute|aww|nyan|:3|✨/.test(t)) avatar().setExpression('cute', 1.0);
  else avatar().setExpression('happy', 1.0);
}

function showPermission(request) {
  els.permission.innerHTML = '';
  const label = document.createElement('span');
  label.textContent = `Allow ${request.action || 'tool'}: `;
  const code = document.createElement('code');
  code.textContent = (request.resources || []).join(', ') || 'local resource';
  label.append(code);

  const actions = document.createElement('div');
  actions.className = 'perm-actions';
  for (const [decision, labelTxt] of [['once', 'Allow once'], ['reject', 'Reject']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = labelTxt;
    b.onclick = async () => {
      try {
        await api(`/api/permission/${request.id}/reply`, {
          method: 'POST',
          body: JSON.stringify({ sessionID: request.sessionID, decision }),
        });
        els.permission.classList.add('hidden');
      } catch (err) {
        addError(err.message);
      }
    };
    actions.append(b);
  }
  els.permission.append(label, actions);
  els.permission.classList.remove('hidden');
}

function assistantText(msg) {
  const parts = (msg.content || []).filter((p) => p.type === 'text');
  return parts.map((p) => p.text || '').join('\n').trim();
}

async function ensureSession() {
  if (chatState.sessionId) {
    if (els.sessionHint) els.sessionHint.textContent = chatState.sessionId.slice(-8);
    return;
  }
  const session = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ model: chatState.model }) });
  chatState.sessionId = session.id;
  localStorage.setItem('ammu.session', session.id);
  if (els.sessionHint) els.sessionHint.textContent = session.id.slice(-8);
}

async function loadMessages() {
  els.messages.innerHTML = '';
  if (!chatState.sessionId) {
    addMessage('ammu', "Hi darling~ 💗 I'm right here in your Cyber Demon studio. Wanna chat, dance, or try expressions?");
    return;
  }
  try {
    const messages = await api(`/api/sessions/${chatState.sessionId}/messages`);
    for (const msg of messages) {
      if (msg.type === 'user') addMessage('user', msg.text || '');
      else if (msg.type === 'assistant') {
        const txt = assistantText(msg);
        if (txt) addMessage('ammu', txt);
      }
    }
    if (!messages.length) {
      addMessage('ammu', "Hi darling~ 💗 I'm right here in your Cyber Demon studio. Wanna chat, dance, or try expressions?");
    }
  } catch (err) {
    addError(err.message);
  }
}

async function loadModels() {
  try {
    const models = await api('/api/models');
    els.model.innerHTML = '';
    visionModels.clear();
    let preferredVision = null;
    for (const m of models) {
      const id = `${m.providerID}/${m.id}`;
      const hasVision = Array.isArray(m.capabilities?.input) && m.capabilities.input.includes('image');
      if (hasVision) {
        visionModels.add(id);
        if (!preferredVision || id === DEFAULT_VISION_MODEL) preferredVision = id;
      }
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = `${hasVision ? '👁 ' : ''}${m.name || id}`;
      els.model.append(opt);
    }
    if (!localStorage.getItem('ammu.model') && preferredVision) {
      chatState.model = preferredVision;
    }
    els.model.value = chatState.model;
    if (!els.model.value && els.model.options.length) {
      chatState.model = preferredVision || els.model.options[0].value;
      els.model.value = chatState.model;
    }
  } catch {
    els.model.innerHTML = '';
    const opt = document.createElement('option');
    opt.value = chatState.model;
    opt.textContent = chatState.model;
    els.model.append(opt);
  }
}

async function loadStatus() {
  let hooked = false;
  try {
    const h = await api('/api/health');
    hooked = true;
    const base = getServerBase();
    if (h?.opencodeOnline === false) {
      setStatus(base ? 'Termux hooked (Ops ready)' : 'Server ready (Ops)', 'online');
    } else {
      setStatus(base ? 'Hooked · OpenCode online' : 'OpenCode online', 'online');
    }
    if (els.serverHookStatus && base) {
      els.serverHookStatus.textContent = `✅ Hooked to ${base}${h?.opencodeOnline ? ' (AI + Ops)' : ' (Ops + Tools)'}`;
    }
  } catch (err) {
    setStatus('Offline (tap 🔌 Hook IP)', 'offline');
    if (els.serverHookStatus) {
      els.serverHookStatus.textContent = `⚠ Not reachable (${err.message}). Check Server IP & Termux.`;
    }
  }
  if (!hooked && typeof window.AndroidBridge?.isAndroidNative === 'function' && !localStorage.getItem('ammu.serverUrl')) {
    els.serverBar?.classList.remove('hidden');
    syncServerInput();
  }
  try {
    const data = await api('/api/status');
    if (els.affection) els.affection.textContent = `💗 ${data.affection?.value ?? 50} · ${data.affection?.level?.label || 'Sweetheart'}`;
    if (els.statusMoodLabel) els.statusMoodLabel.textContent = data.mood?.label || 'idling~';
    if (els.statusMoodHint) els.statusMoodHint.textContent = data.mood?.hint || '';
    if (els.statusAffection) els.statusAffection.textContent = `💗 ${data.affection?.value ?? 50} · ${data.affection?.level?.label || ''}`;
    if (els.statusSys) {
      els.statusSys.textContent = [
        `mood: ${data.mood?.mood || 'idle'}`,
        `affection: ${data.affection?.value ?? 50} (${data.affection?.level?.label || ''})`,
        `cpu: ${data.cpu?.cores ?? 0} cores, load ${data.cpu?.load ?? '0'}`,
        `memory: ${(data.memory?.usedGb ?? 0).toFixed(2)} / ${(data.memory?.totalGb ?? 0).toFixed(2)} GB`,
        `uptime: ${data.uptimeSec ?? 0}s`,
        ...(Array.isArray(data.lanUrls) && data.lanUrls.length ? [`lan pair: ${data.lanUrls[0]}`] : []),
      ].join('\n');
    }
    if (els.statusMeters) {
      const memPct = data.memory?.totalGb ? Math.min(100, Math.max(0, (data.memory.usedGb / data.memory.totalGb) * 100)) : 0;
      const cpuLoadPct = data.cpu?.cores ? Math.min(100, Math.max(0, (Number(data.cpu.load) / data.cpu.cores) * 100)) : 0;
      els.statusMeters.innerHTML = `
        <div class="meter-row">
          <div class="meter-head"><span>Memory</span><span>${memPct.toFixed(0)}%</span></div>
          <div class="meter-track"><div class="meter-fill" style="width:${memPct.toFixed(1)}%"></div></div>
        </div>
        <div class="meter-row">
          <div class="meter-head"><span>CPU Load (${data.cpu?.cores ?? 0} cores)</span><span>${data.cpu?.load ?? '0'}</span></div>
          <div class="meter-track"><div class="meter-fill" style="width:${cpuLoadPct.toFixed(1)}%"></div></div>
        </div>`;
    }
  } catch {}
}

async function loadNotebook() {
  if (!els.notebookContent) return;
  try {
    const data = await api('/api/notebook');
    els.notebookContent.textContent = data.text || 'Empty notebook~';
  } catch (err) {
    els.notebookContent.textContent = `Failed to load notebook: ${err.message}`;
  }
}

let OPS = [];
function renderOpsFields(op) {
  if (!els.opsFields) return;
  els.opsFields.innerHTML = '';
  for (const f of (op?.fields || [])) {
    const wrap = document.createElement('label');
    wrap.className = 'ops-field';
    wrap.textContent = f.label;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.placeholder = f.placeholder || '';
    inp.value = f.default || '';
    inp.dataset.key = f.k;
    wrap.append(inp);
    els.opsFields.append(wrap);
  }
  if (els.opsDesc) els.opsDesc.textContent = op?.desc || '';
}

const OFFLINE_ANDROID_OPS = [
  { id: 'system_status', label: 'System status', desc: 'Device CPU and memory usage', fields: [] },
  { id: 'search_web', label: 'Web search', desc: 'Open a browser search', fields: [{ k: 'q', label: 'Query', placeholder: 'search term' }] },
  { id: 'record_appointment', label: 'Record appointment', desc: 'Save an appointment note', fields: [{ k: 'date', label: 'Date', placeholder: 'YYYY-MM-DD' }, { k: 'time', label: 'Time', placeholder: 'HH:MM' }, { k: 'content', label: 'Content', placeholder: 'appointment' }] },
  { id: 'create_payment_request', label: 'Payment request', desc: 'Save a payment request', fields: [{ k: 'amount', label: 'Amount', placeholder: '100' }, { k: 'purpose', label: 'Purpose', placeholder: 'reason' }] },
  { id: 'bus_ticket_request', label: 'Bus ticket request', desc: 'Save a bus ticket request', fields: [{ k: 'from', label: 'From', placeholder: 'city' }, { k: 'to', label: 'To', placeholder: 'city' }, { k: 'date', label: 'Date', placeholder: 'YYYY-MM-DD' }] },
  { id: 'create_support_request', label: 'Support request', desc: 'Save a support/grievance', fields: [{ k: 'priority', label: 'Priority', placeholder: 'High/Medium/Low' }, { k: 'issue', label: 'Issue', placeholder: 'describe issue' }] },
  { id: 'view_records', label: 'View saved records', desc: 'Read saved appointments, payments, bus or support logs', fields: [{ k: 'kind', label: 'Kind (all / appointments / payments / bus_requests / support_requests)', placeholder: 'all', default: 'all' }] },
  { id: 'play_song', label: 'Play song', desc: 'Open a YouTube search for a song', fields: [{ k: 'name', label: 'Song', placeholder: 'song name' }] },
];

function getLocalRecords() {
  try { return JSON.parse(localStorage.getItem('ammu.localRecords') || '{}'); } catch { return {}; }
}

function appendLocalRecord(bucket, entry) {
  const rec = getLocalRecords();
  rec[bucket] = Array.isArray(rec[bucket]) ? rec[bucket] : [];
  rec[bucket].push(entry);
  localStorage.setItem('ammu.localRecords', JSON.stringify(rec));
}

function runLocalAndroidOp(opId, args = {}) {
  if (opId === 'system_status') {
    if (typeof window.AndroidBridge?.getDeviceStatusJson === 'function') {
      const s = JSON.parse(window.AndroidBridge.getDeviceStatusJson() || '{}');
      return {
        ok: true,
        output: `Device: ${s.device || 'Android'}\nOS: Android ${s.android || ''}\nCPU cores: ${s.cores || 0}\nMemory: ${(s.usedGb || 0).toFixed(2)} GB / ${(s.totalGb || 0).toFixed(2)} GB used`,
      };
    }
    return { ok: true, output: `Platform: ${navigator.platform}\nCPU cores: ${navigator.hardwareConcurrency || 0}` };
  }
  if (opId === 'search_web') {
    const q = String(args.q || '').trim();
    if (!q) throw new Error('Missing query');
    const url = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    return { ok: true, url, output: `Opening search: ${q}\n${url}` };
  }
  if (opId === 'play_song') {
    const name = String(args.name || '').trim();
    if (!name) throw new Error('Missing song name');
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(name)}`;
    return { ok: true, url, output: `Opening YouTube search: ${name}\n${url}` };
  }
  if (opId === 'record_appointment') {
    const entry = `${args.date || ''} | ${args.time || ''} | ${args.content || ''}`;
    appendLocalRecord('appointments', entry);
    return { ok: true, output: `Saved appointment locally:\n${entry}` };
  }
  if (opId === 'create_payment_request') {
    const entry = `${new Date().toISOString()} | ${args.amount || ''} | ${args.purpose || ''}`;
    appendLocalRecord('payments', entry);
    return { ok: true, output: `Saved payment request locally:\n${entry}` };
  }
  if (opId === 'bus_ticket_request') {
    const entry = `${new Date().toISOString()} | ${args.from || ''}->${args.to || ''} | ${args.date || ''}`;
    appendLocalRecord('bus_requests', entry);
    return { ok: true, output: `Saved bus request locally:\n${entry}` };
  }
  if (opId === 'create_support_request') {
    const entry = `${new Date().toISOString()} | Priority: ${args.priority || ''} | ${args.issue || ''}`;
    appendLocalRecord('support_requests', entry);
    return { ok: true, output: `Saved support request locally:\n${entry}` };
  }
  if (opId === 'view_records') {
    const rec = getLocalRecords();
    const allowed = ['appointments', 'payments', 'bus_requests', 'support_requests'];
    const kind = String(args.kind || 'all').trim().toLowerCase();
    const targets = kind === 'all' || !kind ? allowed : (allowed.includes(kind) ? [kind] : []);
    if (!targets.length) throw new Error('Unknown record kind');
    const txt = targets.map((k) => `=== ${k} ===\n${(rec[k] || []).join('\n') || '(no entries yet)'}`).join('\n\n');
    return { ok: true, output: txt };
  }
  throw new Error('Backend server required for this host operation (connect via 🌐)');
}

async function loadOps() {
  try {
    const data = await api('/api/ops');
    OPS = data.ops || [];
  } catch (err) {
    OPS = OFFLINE_ANDROID_OPS;
    if (els.opsOutput) els.opsOutput.textContent = `Offline mode ops ready (connect 🌐 server for full host tools).`;
  }
  els.opsSelect.innerHTML = '';
  for (const op of OPS) {
    const opt = document.createElement('option');
    opt.value = op.id;
    opt.textContent = op.label;
    els.opsSelect.append(opt);
  }
  renderOpsFields(OPS[0]);
}

async function consumeStream(res, bubble, wrap) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let received = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const data = block
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      let event;
      try { event = JSON.parse(data); } catch { continue; }

      if (event.type === 'delta') {
        if (!received) {
          bubble.classList.remove('typing');
          bubble.textContent = '';
          received = true;
          avatar().setSpeak(true);
        }
        bubble.textContent += event.text;
        scrollDown();
      } else if (event.type === 'tool') {
        addToolChip(wrap, event.name);
        avatar().setExpression('surprised', 0.85);
      } else if (event.type === 'thinking') {
        if (!received) bubble.textContent = 'thinking~';
        avatar().setExpression('smug', 0.6);
      } else if (event.type === 'permission') {
        showPermission(event.request);
        avatar().setExpression('moaning', 0.9);
      } else if (event.type === 'error') {
        addError(event.message);
        avatar().setExpression('sad', 1.0);
        avatar().setSpeak(false);
      } else if (event.type === 'done') {
        setBusy(false);
        if (!received) bubble.textContent = '(Ammu went quiet — try again, darling~)';
        els.permission.classList.add('hidden');
        reactToReplyText(bubble.textContent);
        avatar().bounce();
        if (speakingEnabled && (received || bubble.textContent.trim())) {
          try {
            speakText(bubble.textContent);
          } catch (ttsErr) {
            console.warn('TTS error:', ttsErr);
            avatar().setSpeak(false);
          }
        } else {
          setTimeout(() => avatar().setSpeak(false), 600);
        }
      }
    }
  }
  setBusy(false);
}

// ------------------------------------------------------------
// Live Screen Share Capture (getDisplayMedia -> OpenCode Vision)
// ------------------------------------------------------------
let screenStream = null;
const screenCanvas = document.createElement('canvas');

function stopScreenShare() {
  if (screenStream) {
    for (const t of screenStream.getTracks()) t.stop();
    screenStream = null;
  }
  if (els.screenVideo) els.screenVideo.srcObject = null;
  els.screenBar?.classList.add('hidden');
  els.screenBtn?.classList.remove('sharing');
  if (els.screenBtn) els.screenBtn.title = 'Share screen so Ammu can see it';
}

let androidPendingCapture = null;
window.__onAndroidScreenCapture = (dataUrl) => {
  const resolve = androidPendingCapture;
  androidPendingCapture = null;
  if (resolve) resolve(dataUrl || null);
};

async function captureNativeAndroidScreen() {
  if (typeof window.AndroidBridge?.requestScreenCapture !== 'function') return null;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (androidPendingCapture === finish) androidPendingCapture = null;
      resolve(null);
    }, 10000);
    const finish = (dataUrl) => {
      clearTimeout(timer);
      resolve(dataUrl);
    };
    androidPendingCapture = finish;
    try {
      window.AndroidBridge.requestScreenCapture();
    } catch {
      clearTimeout(timer);
      androidPendingCapture = null;
      resolve(null);
    }
  });
}

async function startScreenShare() {
  if (screenStream) return true;
  if (typeof window.AndroidBridge?.requestScreenCapture === 'function') {
    setVoiceStatus('📱 Android screen capture ready on Look/Ask');
    return true;
  }
  if (!navigator.mediaDevices?.getDisplayMedia) {
    setVoiceStatus('screen share requires HTTPS in Chrome/Firefox/Edge');
    return false;
  }
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: 'always', frameRate: { ideal: 10, max: 15 } },
      audio: false,
    });
    const track = screenStream.getVideoTracks()[0];
    if (track) track.addEventListener('ended', stopScreenShare);
    if (els.screenVideo) {
      els.screenVideo.srcObject = screenStream;
      await els.screenVideo.play().catch(() => {});
      const settings = track?.getSettings?.() || {};
      if (els.screenDim && settings.width && settings.height) {
        els.screenDim.textContent = `${settings.width}×${settings.height} · sent with chat`;
      }
    }
    els.screenBar?.classList.remove('hidden');
    els.screenBtn?.classList.add('sharing');
    if (els.screenBtn) els.screenBtn.title = 'Stop sharing screen';
    if (!visionModels.has(chatState.model)) {
      const fastVision = visionModels.has(DEFAULT_VISION_MODEL) ? DEFAULT_VISION_MODEL : ([...visionModels][0] || DEFAULT_VISION_MODEL);
      chatState.model = fastVision;
      if (els.model) els.model.value = fastVision;
      localStorage.setItem('ammu.model', fastVision);
      chatState.sessionId = null;
      localStorage.removeItem('ammu.session');
    }
    avatar().setExpression('surprised', 0.85);
    return true;
  } catch (err) {
    stopScreenShare();
    setVoiceStatus(`screen share cancelled (${err.name || 'blocked'})`);
    return false;
  }
}

function captureScreenDataUrl() {
  if (!screenStream || !els.screenVideo || els.screenVideo.videoWidth < 2) return null;
  const vw = els.screenVideo.videoWidth;
  const vh = els.screenVideo.videoHeight;
  const maxW = 640;
  const scale = vw > maxW ? maxW / vw : 1;
  screenCanvas.width = Math.max(1, Math.round(vw * scale));
  screenCanvas.height = Math.max(1, Math.round(vh * scale));
  const ctx = screenCanvas.getContext('2d');
  ctx.drawImage(els.screenVideo, 0, 0, screenCanvas.width, screenCanvas.height);
  return screenCanvas.toDataURL('image/jpeg', 0.65);
}

els.screenBtn?.addEventListener('click', () => {
  if (screenStream) stopScreenShare();
  else startScreenShare();
});
els.screenStopBtn?.addEventListener('click', stopScreenShare);
els.screenSnapBtn?.addEventListener('click', () => {
  if (!chatState.busy) send('Look at my shared screen and tell me what you see~', { requireScreen: true });
});
els.lookScreenBtn?.addEventListener('click', () => {
  if (!chatState.busy) send('Look at my screen and help me with what is shown~', { requireScreen: true });
});

async function send(text, { requireScreen = false } = {}) {
  if (chatState.busy || !text.trim()) return;
  if (requireScreen && !screenStream) {
    const ok = await startScreenShare();
    if (!ok) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  stopSpeaking();
  setBusy(true);
  els.permission?.classList.add('hidden');
  let screenImage = captureScreenDataUrl();
  if (!screenImage && requireScreen && typeof window.AndroidBridge?.requestScreenCapture === 'function') {
    setVoiceStatus('📱 capturing Android screen…');
    screenImage = await captureNativeAndroidScreen();
  }
  addMessage('user', screenImage ? `🖥 ${text}` : text);
  if (screenImage) setVoiceStatus('👀 Ammu is reading your screen…');
  avatar().setExpression('happy', 1.0);
  avatar().bounce();

  const { bubble, wrap } = addMessage('ammu', '', { typing: true });

  try {
    if (screenImage && !visionModels.has(chatState.model)) {
      const fastVision = visionModels.has(DEFAULT_VISION_MODEL) ? DEFAULT_VISION_MODEL : ([...visionModels][0] || DEFAULT_VISION_MODEL);
      chatState.model = fastVision;
      if (els.model) els.model.value = fastVision;
      localStorage.setItem('ammu.model', fastVision);
      chatState.sessionId = null;
      localStorage.removeItem('ammu.session');
    }
    await ensureSession();
    chatState.controller = new AbortController();
    const res = await fetch(apiUrl('/api/chat'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: chatState.sessionId, text, screenImage }),
      signal: chatState.controller.signal,
    });
    if (!res.ok || !res.body) {
      const detail = await res.json().catch(() => ({}));
      throw new Error(detail.error || `Chat failed (${res.status})`);
    }
    await consumeStream(res, bubble, wrap);
  } catch (err) {
    bubble.classList.remove('typing');
    bubble.textContent = `Sorry darling, ${err.message}`;
    avatar().setExpression('sad', 1.0);
    if (speakingEnabled) {
      speakText(bubble.textContent);
    } else {
      avatar().setSpeak(false);
    }
    setBusy(false);
  }
}

// Event listeners
els.form?.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = els.input.value.trim();
  els.input.value = '';
  els.input.style.height = 'auto';
  send(txt);
});

els.input?.addEventListener('input', () => {
  els.input.style.height = 'auto';
  els.input.style.height = `${Math.min(els.input.scrollHeight, 120)}px`;
});

els.input?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    els.form.requestSubmit();
  }
});

els.model?.addEventListener('change', () => {
  chatState.model = els.model.value;
  localStorage.setItem('ammu.model', chatState.model);
  chatState.sessionId = null;
  localStorage.removeItem('ammu.session');
  if (els.sessionHint) els.sessionHint.textContent = 'new';
});

els.newChat?.addEventListener('click', async () => {
  if (chatState.busy) return;
  chatState.sessionId = null;
  localStorage.removeItem('ammu.session');
  await ensureSession().catch(() => {});
  await loadMessages();
  avatar().setExpression('cute', 1.0);
  avatar().bounce();
});

els.stop?.addEventListener('click', async () => {
  if (!chatState.sessionId) return;
  stopSpeaking();
  try {
    await api(`/api/sessions/${chatState.sessionId}/interrupt`, { method: 'POST' });
    chatState.controller?.abort();
    setBusy(false);
  } catch (err) {
    addError(err.message);
  }
});

document.querySelectorAll('[data-aff]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const act = btn.dataset.aff;
    const delta = { hug: 1, kiss: 2, sweet: 1, comfort: -1 }[act] ?? 1;
    try {
      const data = await api('/api/affection', { method: 'POST', body: JSON.stringify({ delta }) });
      if (els.affection) els.affection.textContent = `💗 ${data.value} · ${data.level?.label || ''}`;
      if (act === 'kiss') avatar().setExpression('moaning', 1.0);
      else if (act === 'comfort') avatar().setExpression('sad', 0.85);
      else if (act === 'hug') avatar().setExpression('happy', 1.0);
      else avatar().setExpression('cute', 1.0);
      avatar().bounce();
    } catch (err) {
      addError(`Affection failed: ${err.message}`);
    }
  });
});

document.querySelectorAll('.quick-prompt').forEach((btn) => {
  btn.addEventListener('click', () => {
    const txt = btn.dataset.prompt || '';
    if (!txt || chatState.busy) return;
    els.input.value = '';
    send(txt);
  });
});

els.refreshNotebook?.addEventListener('click', loadNotebook);
els.refreshStatus?.addEventListener('click', loadStatus);
els.opsSelect?.addEventListener('change', () => {
  const op = OPS.find((o) => o.id === els.opsSelect.value);
  renderOpsFields(op);
});
els.opsRun?.addEventListener('click', async () => {
  const op = OPS.find((o) => o.id === els.opsSelect.value);
  if (!op) return;
  if (op.confirm && !confirm(`Run "${op.label}"?`)) return;
  const args = {};
  els.opsFields.querySelectorAll('input[data-key]').forEach((i) => { args[i.dataset.key] = i.value.trim(); });
  els.opsRun.disabled = true;
  els.opsOutput.textContent = 'Running…';
  els.opsOpenUrl?.classList.add('hidden');
  try {
    let data;
    try {
      data = await api('/api/ops/run', { method: 'POST', body: JSON.stringify({ op: op.id, args }) });
    } catch {
      data = runLocalAndroidOp(op.id, args);
    }
    els.opsOutput.textContent = data.output || JSON.stringify(data, null, 2);
    if (data.url && els.opsOpenUrl) {
      els.opsOpenUrl.href = data.url;
      els.opsOpenUrl.classList.remove('hidden');
      if (typeof window.AndroidBridge?.openExternalUrl === 'function') {
        window.AndroidBridge.openExternalUrl(data.url);
      }
    }
  } catch (err) {
    els.opsOutput.textContent = `Error: ${err.message}`;
  } finally {
    els.opsRun.disabled = false;
  }
});

// Backend Server IP Hook Configuration (Termux / Android / LAN)
function syncServerInput() {
  if (els.serverUrlInput) {
    els.serverUrlInput.value = localStorage.getItem('ammu.serverUrl') || getDefaultServerBase() || window.location.origin;
  }
}
els.serverBtn?.addEventListener('click', () => {
  els.serverBar?.classList.toggle('hidden');
  syncServerInput();
});
async function reconnectServer(urlValue) {
  const normalized = normalizeServerTarget(urlValue);
  if (normalized) localStorage.setItem('ammu.serverUrl', normalized);
  else localStorage.removeItem('ammu.serverUrl');
  chatState.sessionId = null;
  localStorage.removeItem('ammu.session');
  if (els.sessionHint) els.sessionHint.textContent = 'new';
  syncServerInput();
  if (els.serverHookStatus) {
    els.serverHookStatus.textContent = `⏳ Hooking ${normalized || getDefaultServerBase() || window.location.origin}…`;
  }
  await loadModels();
  await loadStatus();
  await loadOps();
  await ensureSession().catch(() => {});
  await loadMessages();
}
els.serverSaveBtn?.addEventListener('click', async () => {
  await reconnectServer(els.serverUrlInput?.value || '');
});
els.serverUrlInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    reconnectServer(els.serverUrlInput?.value || '');
  }
});
document.querySelectorAll('[data-hook]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const val = btn.dataset.hook || '';
    if (els.serverUrlInput) els.serverUrlInput.value = val;
    reconnectServer(val);
  });
});
els.serverResetBtn?.addEventListener('click', async () => {
  localStorage.removeItem('ammu.serverUrl');
  await reconnectServer('');
});

function openHookBar() {
  els.serverBar?.classList.remove('hidden');
  syncServerInput();
  setTimeout(() => els.serverUrlInput?.focus(), 60);
}

window.AmmuApp = {
  apiUrl,
  getServerBase,
  normalizeServerTarget,
  reconnectServer,
  activateTab,
  openHookBar,
};

// Initialize chat + status
await loadModels();
await loadStatus();
api('/api/tts/status').then((t) => {
  if (t?.qwen3Ready && speakingEnabled && !listening) {
    setVoiceStatus('👩 Qwen3-TTS offline (Serena) & mic ready');
  }
}).catch(() => {});
setInterval(loadStatus, 15000);
try {
  await ensureSession();
  await loadMessages();
} catch {
  await loadMessages();
}
