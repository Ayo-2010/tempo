const SETTINGS_KEY = 'tempo:settings:v1';
const MIN_BPM = 40;
const MAX_BPM = 240;
const CIRCUMFERENCE = 2 * Math.PI * 132;

const bpmValue = document.getElementById('bpmValue');
const bpmRange = document.getElementById('bpmRange');
const bpmUp = document.getElementById('bpmUp');
const bpmDown = document.getElementById('bpmDown');
const tempoName = document.getElementById('tempoName');
const dialProgress = document.getElementById('dialProgress');
const dialTicks = document.getElementById('dialTicks');
const startBtn = document.getElementById('startBtn');
const startLabel = document.getElementById('startLabel');
const tapBtn = document.getElementById('tapBtn');
const accentBtn = document.getElementById('accentBtn');
const beatDots = document.getElementById('beatDots');
const barCount = document.getElementById('barCount');
const beatCount = document.getElementById('beatCount');
const meter = document.getElementById('meter');
const meterReadout = document.getElementById('meterReadout');
const subdivision = document.getElementById('subdivision');
const sound = document.getElementById('sound');
const volume = document.getElementById('volume');
const volumeLabel = document.getElementById('volumeValue');
const audioStatus = document.getElementById('audioStatus');
const audioLabel = document.getElementById('audioLabel');
const trainerForm = document.getElementById('trainerForm');
const startBpmInput = document.getElementById('startBpm');
const targetBpmInput = document.getElementById('targetBpm');
const stepInput = document.getElementById('step');
const everyInput = document.getElementById('every');
const durationInput = document.getElementById('duration');
const trainerError = document.getElementById('trainerError');
const sessionBtn = document.getElementById('sessionBtn');
const sessionState = document.getElementById('sessionState');
const sessionTime = document.getElementById('sessionTime');
const sessionFill = document.getElementById('sessionFill');
const sessionBpm = document.getElementById('sessionBpm');
const sessionTarget = document.getElementById('sessionTarget');
const sessionBars = document.getElementById('sessionBars');
const sessionMessage = document.getElementById('sessionMessage');
const presetButtons = document.querySelectorAll('[data-preset]');

const settings = loadSettings();
let bpm = settings.bpm;
let beats = settings.beats;
let subdivisionValue = settings.subdivision;
let accent = settings.accent;
let soundValue = settings.sound;
let volumeValue = settings.volume;

let audioCtx = null;
let masterGain = null;
let isPlaying = false;
let schedulerId = null;
let animationId = null;
let nextNoteTime = 0;
let beatIndex = 0;
let barNumber = 1;
let visualQueue = [];
let dots = [];
let tapTimes = [];
let tapResetTimer = null;

let trainer = {
  active: false,
  start: 80,
  target: 120,
  step: 4,
  every: 4,
  duration: 180,
  bars: 0,
  startedAt: 0,
  reached: false
};
let sessionTimer = null;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function loadSettings() {
  const fallback = { bpm: 120, meter: '4/4', beats: 4, subdivision: 1, accent: true, sound: 'wood', volume: 70 };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const meterValue = typeof parsed.meter === 'string' && /^\d+\/\d+$/.test(parsed.meter) ? parsed.meter : '4/4';
    return {
      bpm: clamp(Number(parsed.bpm) || 120, MIN_BPM, MAX_BPM),
      meter: meterValue,
      beats: Number(meterValue.split('/')[0]) || 4,
      subdivision: [1, 2, 4].includes(Number(parsed.subdivision)) ? Number(parsed.subdivision) : 1,
      accent: parsed.accent !== false,
      sound: ['wood', 'beep', 'rim'].includes(parsed.sound) ? parsed.sound : 'wood',
      volume: clamp(Number(parsed.volume) || 70, 0, 100)
    };
  } catch (error) {
    return fallback;
  }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      bpm,
      meter: meter.value,
      subdivision: subdivisionValue,
      accent,
      sound: soundValue,
      volume: volumeValue
    }));
  } catch (error) {
    return;
  }
}

function buildTicks() {
  const namespace = 'http://www.w3.org/2000/svg';
  for (let index = 0; index < 60; index += 1) {
    const line = document.createElementNS(namespace, 'line');
    const angle = index * 6;
    const major = index % 5 === 0;
    line.setAttribute('x1', '160');
    line.setAttribute('y1', '10');
    line.setAttribute('x2', '160');
    line.setAttribute('y2', major ? '28' : '21');
    line.setAttribute('transform', `rotate(${angle} 160 160)`);
    line.setAttribute('class', `dial-tick${major ? ' major' : ''}`);
    dialTicks.appendChild(line);
  }
}

function tempoLabel(value) {
  if (value < 60) return 'Largo';
  if (value < 76) return 'Adagio';
  if (value < 108) return 'Andante';
  if (value < 120) return 'Moderato';
  if (value < 168) return 'Allegro';
  if (value < 200) return 'Vivace';
  return 'Presto';
}

function updateDial() {
  bpmValue.textContent = String(bpm);
  bpmRange.value = String(bpm);
  tempoName.textContent = tempoLabel(bpm);
  const ratio = (bpm - MIN_BPM) / (MAX_BPM - MIN_BPM);
  dialProgress.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - ratio));
}

function setBpm(value, persist = true) {
  bpm = clamp(Math.round(Number(value) || MIN_BPM), MIN_BPM, MAX_BPM);
  updateDial();
  if (persist) saveSettings();
}

function buildDots() {
  beatDots.innerHTML = Array.from({ length: beats }, (_, index) => {
    const accentClass = accent && index === 0 ? ' accent-beat' : '';
    return `<span class="beat-dot${accentClass}" aria-label="Beat ${index + 1}"></span>`;
  }).join('');
  dots = [...beatDots.querySelectorAll('.beat-dot')];
}

function updateMeterReadout() {
  meterReadout.textContent = meter.value.replace('/', ' / ');
}

function resetVisuals() {
  dots.forEach((dot) => dot.classList.remove('is-active'));
  barCount.textContent = 'Bar 1';
  beatCount.textContent = 'Beat 1';
}

function updateTransport() {
  startBtn.classList.toggle('is-playing', isPlaying);
  startLabel.textContent = isPlaying ? 'Stop' : 'Start';
  audioStatus.classList.toggle('is-live', isPlaying);
  audioLabel.textContent = isPlaying ? 'Click running' : audioCtx ? 'Audio ready' : 'Audio idle';
}

async function ensureAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    trainerError.textContent = 'Web Audio is not supported in this browser.';
    return false;
  }
  if (!audioCtx) {
    audioCtx = new AudioContextClass();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = (volumeValue / 100) * 0.55;
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    try {
      await audioCtx.resume();
    } catch (error) {
      return false;
    }
  }
  return true;
}

function playClick(time, isAccent) {
  if (!audioCtx || !masterGain) return;
  const configs = {
    wood: { type: 'triangle', high: 1160, low: 760, duration: 0.055 },
    beep: { type: 'sine', high: 1560, low: 1040, duration: 0.05 },
    rim: { type: 'square', high: 1980, low: 1420, duration: 0.028 }
  };
  const config = configs[soundValue] || configs.wood;
  const oscillator = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  oscillator.type = config.type;
  oscillator.frequency.setValueAtTime(isAccent ? config.high : config.low, time);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(isAccent ? 1 : 0.55, time + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + config.duration);
  oscillator.connect(gain);
  gain.connect(masterGain);
  oscillator.start(time);
  oscillator.stop(time + config.duration + 0.02);
}

function schedule() {
  if (!audioCtx || !isPlaying) return;
  while (nextNoteTime < audioCtx.currentTime + 0.12) {
    playClick(nextNoteTime, accent && beatIndex === 0);
    visualQueue.push({ time: nextNoteTime, index: beatIndex, bar: barNumber });
    nextNoteTime += (60 / bpm) / subdivisionValue;
    beatIndex += 1;
    if (beatIndex >= beats * subdivisionValue) {
      beatIndex = 0;
      barNumber += 1;
      handleBar();
    }
  }
}

function visualLoop() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  while (visualQueue.length && visualQueue[0].time <= now) {
    const event = visualQueue.shift();
    showBeat(event.index, event.bar);
  }
  if (isPlaying) animationId = requestAnimationFrame(visualLoop);
}

function showBeat(index, bar) {
  const beat = Math.floor(index / subdivisionValue);
  dots.forEach((dot, dotIndex) => dot.classList.toggle('is-active', dotIndex === beat));
  barCount.textContent = `Bar ${bar}`;
  beatCount.textContent = `Beat ${beat + 1}`;
}

async function startMetronome() {
  if (isPlaying) return;
  const ready = await ensureAudio();
  if (!ready) return;
  isPlaying = true;
  beatIndex = 0;
  barNumber = 1;
  visualQueue = [];
  nextNoteTime = audioCtx.currentTime + 0.08;
  window.clearInterval(schedulerId);
  schedulerId = window.setInterval(schedule, 25);
  schedule();
  window.cancelAnimationFrame(animationId);
  visualLoop();
  updateTransport();
}

function stopMetronome() {
  isPlaying = false;
  window.clearInterval(schedulerId);
  schedulerId = null;
  window.cancelAnimationFrame(animationId);
  animationId = null;
  visualQueue = [];
  resetVisuals();
  updateTransport();
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function syncSessionPreview() {
  if (trainer.active) return;
  const start = clamp(Number(startBpmInput.value) || MIN_BPM, MIN_BPM, MAX_BPM);
  const target = clamp(Number(targetBpmInput.value) || MIN_BPM, MIN_BPM, MAX_BPM);
  const minutes = Number(durationInput.value) || 3;
  sessionBpm.textContent = String(start);
  sessionTarget.textContent = String(target);
  sessionBars.textContent = '0';
  sessionTime.textContent = `0:00 / ${formatTime(minutes * 60)}`;
  sessionFill.style.width = '0%';
  sessionState.textContent = 'Ready';
  sessionState.className = 'session-state';
  sessionMessage.textContent = 'Choose a preset or set your own target.';
  sessionBtn.textContent = 'Start session';
}

function updateSession() {
  if (!trainer.active) return;
  const elapsed = Math.min(trainer.duration, (performance.now() - trainer.startedAt) / 1000);
  const ratio = trainer.duration > 0 ? elapsed / trainer.duration : 0;
  sessionTime.textContent = `${formatTime(elapsed)} / ${formatTime(trainer.duration)}`;
  sessionFill.style.width = `${ratio * 100}%`;
  sessionBpm.textContent = String(bpm);
  sessionTarget.textContent = String(trainer.target);
  sessionBars.textContent = String(trainer.bars);
  if (elapsed >= trainer.duration) {
    finishSession(`Session complete at ${bpm} BPM. ${trainer.bars} bars played.`, true);
  }
}

function handleBar() {
  if (!trainer.active) return;
  trainer.bars += 1;
  sessionBars.textContent = String(trainer.bars);
  if (!trainer.reached && bpm < trainer.target && trainer.bars % trainer.every === 0) {
    setBpm(Math.min(trainer.target, bpm + trainer.step));
    sessionBpm.textContent = String(bpm);
    if (bpm >= trainer.target) {
      trainer.reached = true;
      sessionState.textContent = 'Target reached';
      sessionMessage.textContent = `Target reached at ${bpm} BPM. Hold it for the rest of the session.`;
    } else {
      sessionMessage.textContent = `Stepped up to ${bpm} BPM after ${trainer.bars} bars.`;
    }
  }
}

function finishSession(message, completed = false) {
  if (!trainer.active) return;
  trainer.active = false;
  window.clearInterval(sessionTimer);
  sessionTimer = null;
  stopMetronome();
  sessionState.textContent = 'Done';
  sessionState.className = 'session-state is-done';
  sessionMessage.textContent = message;
  sessionBtn.textContent = 'Start session';
  if (completed) sessionFill.style.width = '100%';
}

async function startSession(event) {
  if (event) event.preventDefault();
  if (trainer.active) {
    finishSession(`Session ended at ${bpm} BPM after ${trainer.bars} bars.`);
    return;
  }
  const rawStart = Number(startBpmInput.value);
  const rawTarget = Number(targetBpmInput.value);
  if (!Number.isFinite(rawStart) || !Number.isFinite(rawTarget)) {
    trainerError.textContent = 'Enter a start and target tempo.';
    return;
  }
  const start = clamp(rawStart, MIN_BPM, MAX_BPM);
  const target = clamp(rawTarget, MIN_BPM, MAX_BPM);
  const step = Number(stepInput.value) || 4;
  const every = Number(everyInput.value) || 4;
  const minutes = Number(durationInput.value) || 3;

  if (start > target) {
    trainerError.textContent = 'The target must be at or above the start tempo.';
    return;
  }
  trainerError.textContent = '';
  trainer = {
    active: true,
    start,
    target,
    step,
    every,
    duration: minutes * 60,
    bars: 0,
    startedAt: performance.now(),
    reached: start >= target
  };

  setBpm(start);
  sessionState.textContent = trainer.reached ? 'Target reached' : 'Live';
  sessionState.className = 'session-state is-live';
  sessionMessage.textContent = trainer.reached
    ? `Target already at ${target} BPM. Hold it for ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
    : `Started at ${start} BPM. Target ${target} BPM.`;
  sessionBpm.textContent = String(start);
  sessionTarget.textContent = String(target);
  sessionBars.textContent = '0';
  sessionTime.textContent = `0:00 / ${formatTime(minutes * 60)}`;
  sessionFill.style.width = '0%';
  sessionBtn.textContent = 'End session';

  if (isPlaying) stopMetronome();
  await startMetronome();
  window.clearInterval(sessionTimer);
  sessionTimer = window.setInterval(updateSession, 250);
  updateSession();
}

function applyPreset(name) {
  const programs = {
    warmup: { start: 60, target: 90, step: 2, every: 4, duration: 5 },
    scale: { start: 80, target: 120, step: 4, every: 4, duration: 3 },
    burst: { start: 120, target: 160, step: 8, every: 2, duration: 3 }
  };
  const program = programs[name];
  if (!program) return;
  startBpmInput.value = String(program.start);
  targetBpmInput.value = String(program.target);
  stepInput.value = String(program.step);
  everyInput.value = String(program.every);
  durationInput.value = String(program.duration);
  presetButtons.forEach((button) => button.classList.toggle('is-active', button.dataset.preset === name));
  syncSessionPreview();
}

function applyVolume() {
  volumeValue = clamp(Number(volume.value), 0, 100);
  volumeLabel.textContent = `${volumeValue}%`;
  if (masterGain && audioCtx) {
    masterGain.gain.setTargetAtTime((volumeValue / 100) * 0.55, audioCtx.currentTime, 0.01);
  }
}

bpmRange.addEventListener('input', () => setBpm(bpmRange.value));
bpmUp.addEventListener('click', () => setBpm(bpm + 1));
bpmDown.addEventListener('click', () => setBpm(bpm - 1));

meter.addEventListener('change', () => {
  beats = Number(meter.value.split('/')[0]) || 4;
  updateMeterReadout();
  buildDots();
  if (isPlaying && audioCtx) {
    beatIndex = 0;
    barNumber = 1;
    visualQueue = [];
    resetVisuals();
    nextNoteTime = audioCtx.currentTime + 0.08;
  }
  saveSettings();
});

subdivision.addEventListener('click', (event) => {
  const button = event.target.closest('[data-sub]');
  if (!button) return;
  subdivisionValue = Number(button.dataset.sub);
  subdivision.querySelectorAll('button').forEach((item) => item.classList.toggle('is-active', item === button));
  if (isPlaying && audioCtx) {
    beatIndex = 0;
    barNumber = 1;
    visualQueue = [];
    resetVisuals();
    nextNoteTime = audioCtx.currentTime + 0.08;
  }
  saveSettings();
});

accentBtn.addEventListener('click', () => {
  accent = !accent;
  accentBtn.setAttribute('aria-pressed', String(accent));
  buildDots();
  saveSettings();
});

sound.addEventListener('change', () => {
  soundValue = sound.value;
  saveSettings();
});

volume.addEventListener('input', () => {
  applyVolume();
  saveSettings();
});

tapBtn.addEventListener('click', () => {
  const now = performance.now();
  if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 2000) tapTimes = [];
  tapTimes.push(now);
  if (tapTimes.length > 5) tapTimes.shift();
  tapBtn.classList.add('is-tapped');
  window.clearTimeout(tapResetTimer);
  tapResetTimer = window.setTimeout(() => tapBtn.classList.remove('is-tapped'), 180);
  if (tapTimes.length >= 2) {
    const intervals = [];
    for (let index = 1; index < tapTimes.length; index += 1) {
      intervals.push(tapTimes[index] - tapTimes[index - 1]);
    }
    const average = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
    if (average > 0) setBpm(60000 / average);
  }
});

startBtn.addEventListener('click', () => {
  if (isPlaying) {
    if (trainer.active) {
      finishSession(`Session ended at ${bpm} BPM after ${trainer.bars} bars.`);
    } else {
      stopMetronome();
    }
    return;
  }
  startMetronome();
});

trainerForm.addEventListener('submit', startSession);

startBpmInput.addEventListener('input', () => {
  presetButtons.forEach((button) => button.classList.remove('is-active'));
  syncSessionPreview();
});

targetBpmInput.addEventListener('input', () => {
  presetButtons.forEach((button) => button.classList.remove('is-active'));
  syncSessionPreview();
});

durationInput.addEventListener('change', syncSessionPreview);

presetButtons.forEach((button) => {
  button.addEventListener('click', () => applyPreset(button.dataset.preset));
});

document.addEventListener('keydown', (event) => {
  if (event.repeat) return;
  const tag = document.activeElement.tagName;
  if (['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA'].includes(tag)) return;
  if (event.code === 'Space') {
    event.preventDefault();
    startBtn.click();
  }
  if (event.key.toLowerCase() === 't') {
    tapBtn.click();
  }
});

window.addEventListener('beforeunload', () => {
  window.clearInterval(schedulerId);
  window.clearInterval(sessionTimer);
  if (audioCtx) audioCtx.close();
});

buildTicks();
meter.value = settings.meter;
beats = Number(meter.value.split('/')[0]) || 4;
updateMeterReadout();
setBpm(settings.bpm, false);
subdivisionValue = settings.subdivision;
subdivision.querySelectorAll('button').forEach((button) => {
  button.classList.toggle('is-active', Number(button.dataset.sub) === subdivisionValue);
});
accent = settings.accent;
accentBtn.setAttribute('aria-pressed', String(accent));
soundValue = settings.sound;
sound.value = soundValue;
volumeValue = settings.volume;
volume.value = String(volumeValue);
applyVolume();
buildDots();
syncSessionPreview();
updateTransport();
