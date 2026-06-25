const STRINGS = [
  { name:'E2', freq:82.41, senar:6 },
  { name:'A2', freq:110.00, senar:5 },
  { name:'D3', freq:146.83, senar:4 },
  { name:'G3', freq:196.00, senar:3 },
  { name:'B3', freq:246.94, senar:2 },
  { name:'E4', freq:329.63, senar:1 },
];

let audioCtx, analyser, source, mediaStream;
let isRunning = false;
let targetIdx = 2;
const smoothing = [];
const SMOOTH_MAX = 6;

const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

const $note = $('note');
const $freq = $('freq');
const $target = $('target');
const $status = $('status');
const $indicator = $('indicator');
const $guitar = $('guitar');
const $glow = $('glow');
const $dot = $('dot');
const $mic = $('mic');
const $permBtn = $('permBtn');
const $canvas = $('eq');
const ctx = $canvas.getContext('2d');
const $string1 = $('string1');
const $string2 = $('string2');

/* === String Buttons === */
$$('.str-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    targetIdx = parseInt(btn.dataset.idx);
    $$('.str-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const s = STRINGS[targetIdx];
    $target.textContent = `Setel ke ${s.name} (${s.freq} Hz)`;
    $note.textContent = s.name;
    $note.style.color = '#fff';
    $status.textContent = 'Petik senar gitar..';
    $status.style.color = '#666';
    $indicator.style.left = '50%';
    $indicator.style.background = '#fff';
  });
});

/* === Start Audio === */
async function start() {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;
    source = audioCtx.createMediaStreamSource(mediaStream);
    source.connect(analyser);
    isRunning = true;

    $permBtn.style.display = 'none';
    $dot.className = 'dot on';
    $mic.innerHTML = '<span class="dot on"></span>Mikrofon aktif';
    $canvas.classList.add('show');

    requestAnimationFrame(loop);
  } catch(e) {
    $permBtn.style.display = 'block';
    $permBtn.textContent = 'Izinkan Mikrofon';
    $status.textContent = 'Izinkan akses mikrofon';
    $mic.innerHTML = '<span class="dot off"></span>Mikrofon ditolak';
  }
}

$permBtn.addEventListener('click', start);

document.addEventListener('click', () => {
  if (!isRunning && !mediaStream) start();
}, { once: true });

if (window.location.protocol === 'https:' || 
    window.location.hostname === 'localhost' || 
    window.location.hostname === '127.0.0.1') {
  start();
} else {
  $permBtn.style.display = 'block';
  $permBtn.textContent = 'Tap untuk mulai';
}

/* === Pitch Detection (Autocorrelation + Parabolic Interpolation) === */
function detectPitch(buffer) {
  const len = buffer.length;
  const minLag = Math.floor(audioCtx.sampleRate / 500);
  const maxLag = Math.ceil(audioCtx.sampleRate / 60);

  let sum = 0;
  for (let i = 0; i < len; i++) sum += Math.abs(buffer[i]);
  if (sum / len < 5) return 0;

  let bestLag = -1, bestCorr = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0, count = 0;
    for (let i = 0; i < len - lag; i++) {
      corr += buffer[i] * buffer[i + lag];
      count++;
    }
    corr /= count || 1;
    if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
  }

  if (bestLag <= 0 || bestCorr < 0.1) return 0;

  const y0 = getCorrelation(buffer, bestLag - 1, len);
  const y1 = bestCorr;
  const y2 = getCorrelation(buffer, bestLag + 1, len);
  let ref = bestLag;
  const d = y0 + y2 - 2 * y1;
  if (d !== 0) ref = bestLag + (y0 - y2) / (2 * d);

  const freq = audioCtx.sampleRate / ref;
  return (freq >= 60 && freq <= 500) ? freq : 0;
}

function getCorrelation(buffer, lag, len) {
  if (lag < 1 || lag >= len) return 0;
  let corr = 0, count = 0;
  for (let i = 0; i < len - lag; i++) {
    corr += buffer[i] * buffer[i + lag];
    count++;
  }
  return count > 0 ? corr / count : 0;
}

/* === EQ Visualizer === */
function drawEQ(data) {
  ctx.clearRect(0, 0, $canvas.width, $canvas.height);
  const w = $canvas.width, h = $canvas.height, len = data.length, bw = w / len * 2.5;
  for (let i = 0; i < len; i++) {
    const val = data[i] / 128, bh = val * h * 0.9, x = i * bw;
    const grad = ctx.createLinearGradient(x, h, x, h - bh);
    grad.addColorStop(0, '#fb6000');
    grad.addColorStop(1, '#ffd700');
    ctx.fillStyle = grad;
    ctx.fillRect(x, h - bh, Math.max(bw - 0.5, 1), bh);
  }
}

/* === Vibrate SVG Strings === */
let vibrateIdx = 0;
function vibrateStrings() {
  const str = vibrateIdx % 2 ? $string2 : $string1;
  const off = (Math.random() - 0.5) * 4;
  str.setAttribute('stroke-width', '2.5');
  str.setAttribute('opacity', '0.8');
  str.setAttribute('x1', 97 + off);
  str.setAttribute('x2', 97 + off);
  vibrateIdx++;
  setTimeout(() => {
    str.setAttribute('stroke-width', '1');
    str.setAttribute('opacity', '0');
  }, 150);
}

/* === Main Loop === */
let lastAnim = 0, lastVibrate = 0;

function loop() {
  if (!isRunning) return;

  const buf = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(buf);
  const fd = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(fd);
  drawEQ(fd);

  let amp = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > amp) amp = a;
  }
  const ampNorm = Math.min(amp * 5, 1);
  const freq = detectPitch(buf);
  const now = Date.now();

  if (freq > 0 && ampNorm > 0.02) {
    smoothing.push(freq);
    if (smoothing.length > SMOOTH_MAX) smoothing.shift();
    const avg = smoothing.reduce((a, b) => a + b, 0) / smoothing.length;

    $freq.textContent = `${avg.toFixed(1)} Hz`;

    const t = STRINGS[targetIdx];
    const cents = 1200 * Math.log2(avg / t.freq);
    const tune = Math.abs(cents) <= 3;
    $note.textContent = t.name;

    const mw = Math.min(280, window.innerWidth - 80);
    $indicator.style.left = `${20 + Math.max(0, Math.min(1, (cents + 50) / 100)) * (mw - 8)}px`;

    if (tune) {
      $status.textContent = '\u2713 SETEL';
      $status.style.color = '#4CAF50';
      $note.style.color = '#4CAF50';
      $indicator.style.background = '#4CAF50';
    } else if (Math.abs(cents) < 15) {
      $status.textContent = cents < 0 ? '\u25B2 Sedikit kurang' : '\u25BC Sedikit lebih';
      $status.style.color = '#FFD700';
      $note.style.color = '#FFD700';
      $indicator.style.background = '#FFD700';
    } else {
      $status.textContent = cents < 0 ? '\u25B2 Kendorkan' : '\u25BC Kencangkan';
      $status.style.color = '#F44336';
      $note.style.color = '#F44336';
      $indicator.style.background = '#F44336';
    }

    if (now - lastAnim > 150) {
      $guitar.classList.remove('pulse');
      void $guitar.offsetWidth;
      $guitar.classList.add('pulse');
      lastAnim = now;
    }

    if (ampNorm > 0.05) {
      $glow.classList.add('on');
      $glow.classList.remove('pulse');
      void $glow.offsetWidth;
      $glow.classList.add('pulse');
    }

    if (now - lastVibrate > 200) {
      vibrateStrings();
      lastVibrate = now;
    }
  } else {
    $freq.textContent = '0.0 Hz';
    if ($status.textContent !== 'Petik senar gitar..' && !$status.textContent.includes('SETEL')) {
      $status.textContent = 'Petik senar gitar..';
      $status.style.color = '#666';
    }
  }

  requestAnimationFrame(loop);
}

/* === Resize === */
function resizeCanvas() {
  const w = Math.min(760, window.innerWidth - 40);
  $canvas.style.width = w + 'px';
  $canvas.style.height = (w * 36 / 760) + 'px';
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();
