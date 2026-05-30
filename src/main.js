import './style.css';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

// --- APP & SCREEN STATE ---
let activeScreen = 'screen-menu'; // screen-menu, screen-setup, screen-game
let selectedGame = 'puzzle'; // puzzle, target, racer
let playMode = 'single'; // single, versus
let player1Name = 'Pemain 1';
let player2Name = 'Pemain 2';
let currentPlayerTurn = 1; // 1 or 2
let playerTimes = { p1: null, p2: null }; // Stores time (Puzzle) or score (Target/Racer)

// --- GAMEPLAY STATE ---
let gameState = 'initializing'; // initializing, pre-capture, countdown, gameplay, victory, transitioning
let activeGridSize = 3; // 3x3 default for puzzle
let countdownVal = 3;
let countdownTimer = null;

// Timer variables
let gameStartTime = 0;
let timerInterval = null;
let elapsedTime = 0;

// Camera stream and MediaPipe variables
let stream = null;
let handLandmarker = null;
let lastVideoTime = -1;
let lastInferenceTime = 0; // Hand tracking throttle marker
let detectionResults = null;

// Canvas setup
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');
const webcamElement = document.getElementById('webcam');

// Offscreen canvas for capturing frozen snapshot (Puzzle only)
const offscreenCanvas = document.createElement('canvas');
const offscreenCtx = offscreenCanvas.getContext('2d');

// Size specifications
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 480;
canvas.width = CANVAS_WIDTH;
canvas.height = CANVAS_HEIGHT;

// Center target grid specs (Puzzle only)
const BOARD_SIZE = 360;
const BOARD_X = (CANVAS_WIDTH - BOARD_SIZE) / 2; // 140
const BOARD_Y = (CANVAS_HEIGHT - BOARD_SIZE) / 2; // 60
const horizonY = 180; // Horizon for AeroRacer (pseudo-3D)

// Puzzle variables
let puzzlePieces = [];
let draggingPiece = null;
let dragOffsetX = 0;
let dragOffsetY = 0;
let highestZ = 1;

// Particles snap effects & crash effects
let particles = [];
let floatingTexts = [];

// Distance-Invariant Pinch Ratio
const PINCH_RATIO_THRESHOLD = 0.35;

// --- AEROTARGET STATE ---
let targets = [];
let targetScore = 0;
let targetCombo = 0;
let targetShotsFired = 0;
let targetShotsHit = 0;
let laserBeam = null; // { fromX, fromY, toX, toY, opacity, color }
let screenShake = 0;
let thumbTriggerPressed = false; // Edge trigger latch
let lastTargetSpawnTime = 0;

// --- AERORACER STATE ---
let racerScore = 0;
let racerDistance = 0;
let carX = CANVAS_WIDTH / 2;
let carTargetX = CANVAS_WIDTH / 2;
let carSpeed = 0;
const maxSpeed = 150;
let roadOffset = 0;
let obstacles = [];
let racerHealth = 100;
let steerAngle = 0;
let lastObstacleSpawnTime = 0;
let obstacleSpawnInterval = 1500; // ms
let fistBrakeActive = false;
let isTwoHandsTracked = false;

// DOM Elements
const screenMenu = document.getElementById('screen-menu');
const screenSetup = document.getElementById('screen-setup');
const screenGame = document.getElementById('screen-game');

const btnSelectPuzzle = document.getElementById('btn-select-puzzle');
const btnSelectTarget = document.getElementById('btn-select-target');
const btnSelectRacer = document.getElementById('btn-select-racer');
const btnBackMenu = document.getElementById('btn-back-menu');
const btnStartGame = document.getElementById('btn-start-game');
const btnExitGame = document.getElementById('btn-exit-game');

const modeButtons = document.querySelectorAll('.mode-btn');
const playerNamesGroup = document.getElementById('player-names-group');
const inputP1Name = document.getElementById('player1-name');
const inputP2Name = document.getElementById('player2-name');
const setupGridSize = document.getElementById('setup-grid-size');

const cameraStatusBadge = document.getElementById('camera-status');
const trackingStatusBadge = document.getElementById('tracking-status');
const btnCapture = document.getElementById('btn-capture');
const btnRestart = document.getElementById('btn-restart');
const timerDisplay = document.getElementById('game-timer');
const currentPlayerDisplay = document.getElementById('current-player-display');

const countdownOverlay = document.getElementById('countdown-overlay');
const countdownNumberEl = document.querySelector('.countdown-number');
const victoryOverlay = document.getElementById('victory-overlay');
const btnRestartOverlay = document.getElementById('btn-restart-overlay');
const btnHomeOverlay = document.getElementById('btn-home-overlay');

const transitionOverlay = document.getElementById('transition-overlay');
const transitionTitle = document.getElementById('transition-title');
const transitionDesc = document.getElementById('transition-desc');
const btnStartNextTurn = document.getElementById('btn-start-next-turn');

const victoryTitle = document.getElementById('victory-title');
const victoryDesc = document.getElementById('victory-desc');
const leaderboardBox = document.getElementById('leaderboard-box');
const leaderRowP1 = document.getElementById('leader-row-p1');
const leaderRowP2 = document.getElementById('leader-row-p2');

const step1 = document.getElementById('step-1');
const step2 = document.getElementById('step-2');
const step3 = document.getElementById('step-3');

// --- SCREEN NAVIGATION CONTROLLER ---
function showScreen(screenId) {
  screenMenu.classList.add('screen-hidden');
  screenSetup.classList.add('screen-hidden');
  screenGame.classList.add('screen-hidden');

  document.getElementById(screenId).classList.remove('screen-hidden');
  activeScreen = screenId;
}

// --- CUSTOMIZE SETUP SCREEN DYNAMICALLY ---
function customizeSetupScreen() {
  const setupTitle = document.querySelector('#screen-setup h1');
  const setupDesc = document.querySelector('#screen-setup .description');
  const gridGroup = document.getElementById('setup-grid-group');
  
  if (selectedGame === 'puzzle') {
    setupTitle.innerHTML = 'Aero<span class="gradient-text">Puzzle Setup</span>';
    setupDesc.innerText = 'Pilih mode bermain dan tingkat kesulitan puzzle Anda sebelum mengaktifkan kamera.';
    gridGroup.classList.remove('hidden-element');
  } else if (selectedGame === 'target') {
    setupTitle.innerHTML = 'Aero<span class="gradient-text">Target Setup</span>';
    setupDesc.innerText = 'Tembak target terbang secepat mungkin dalam waktu 60 detik menggunakan gestur Pistol Virtual.';
    gridGroup.classList.add('hidden-element');
  } else if (selectedGame === 'racer') {
    setupTitle.innerHTML = 'Aero<span class="gradient-text">Racer Setup</span>';
    setupDesc.innerText = 'Kemudikan mobil retro-futuristik menggunakan kedua tangan untuk memutar Setir Virtual. Hindari rintangan!';
    gridGroup.classList.add('hidden-element');
  }
}

// --- CUSTOMIZE GAME HUD & GUIDE DYNAMICALLY ---
function customizeGameScreen() {
  const gameTitle = document.querySelector('#screen-game h1');
  if (selectedGame === 'puzzle') {
    gameTitle.innerHTML = 'Aero<span class="gradient-text">Puzzle</span>';
    step1.querySelector('.step-text').innerText = 'Posisikan diri Anda, AI melacak gerakan tangan Anda';
    step2.querySelector('.step-text').innerText = 'Klik Ambil Foto (bisa menggunakan tombol atau gestur)';
    step3.querySelector('.step-text').innerText = 'Jepit (pinch) potongan gambar dan susun secepat mungkin!';
    btnCapture.classList.remove('hidden-element');
    btnRestart.classList.remove('hidden-element');
  } else if (selectedGame === 'target') {
    gameTitle.innerHTML = 'Aero<span class="gradient-text">Target</span>';
    step1.querySelector('.step-text').innerText = 'Posisikan tangan Anda seperti memegang pistol virtual';
    step2.querySelector('.step-text').innerText = 'Arahkan jari telunjuk Anda ke target terbang';
    step3.querySelector('.step-text').innerText = 'Tekuk jempol Anda ke bawah untuk menembak drone neon!';
    btnCapture.classList.add('hidden-element');
    btnRestart.classList.add('hidden-element');
  } else if (selectedGame === 'racer') {
    gameTitle.innerHTML = 'Aero<span class="gradient-text">Racer</span>';
    step1.querySelector('.step-text').innerText = 'Gunakan kedua tangan seolah memegang setir virtual';
    step2.querySelector('.step-text').innerText = 'Miringkan setir untuk membelokkan mobil balap';
    step3.querySelector('.step-text').innerText = 'Kepalkan kedua tangan untuk rem, buka tangan untuk gas!';
    btnCapture.classList.add('hidden-element');
    btnRestart.classList.add('hidden-element');
  }

  // Customize Sidebar Tutorial
  const gestureDemo = document.querySelector('.gesture-demo');
  if (selectedGame === 'puzzle') {
    gestureDemo.innerHTML = `
      <h3>Kontrol Jarak Jauh Dinamis:</h3>
      <p class="gesture-sub">Akurasi AI otomatis beradaptasi dengan jarak Anda dari kamera menggunakan rasio proporsi tangan.</p>
      <div class="gesture-visual" style="margin-top: 10px;">
        <div class="pinch-anim">
          <div class="finger thumb"></div>
          <div class="finger index"></div>
          <div class="pinch-dot"></div>
        </div>
        <div class="gesture-desc">
          <strong>Pinch-to-Drag:</strong>
          <span>Kunci ujung jempol dan telunjuk bersamaan untuk mencapit potongan, geser tangan untuk memindahkan kepingan.</span>
        </div>
      </div>
    `;
  } else if (selectedGame === 'target') {
    gestureDemo.innerHTML = `
      <h3>Pistol Laser Virtual:</h3>
      <p class="gesture-sub">Arahkan dengan telunjuk dan gerakkan jempol Anda ke pangkal telunjuk untuk menembak target.</p>
      <div class="gesture-visual" style="margin-top: 10px;">
        <div class="pinch-anim">
          <div class="finger thumb" style="animation: trigger-shoot 1.5s infinite ease-in-out;"></div>
          <div class="finger index" style="top: 8px; right: 24px; animation: none;"></div>
          <div class="pinch-dot" style="left: 60%; top: 60%;"></div>
        </div>
        <div class="gesture-desc">
          <strong>Aim & Shoot:</strong>
          <span>Arahkan kursor bidik dengan jari telunjuk. Tekuk jempol ke bawah dengan cepat untuk menembak drone neon.</span>
        </div>
      </div>
    `;
    if (!document.getElementById('shoot-keyframes')) {
      const style = document.createElement('style');
      style.id = 'shoot-keyframes';
      style.innerHTML = `
        @keyframes trigger-shoot {
          0%, 100% { transform: translate(0, 0); }
          50% { transform: translate(12px, -8px); }
        }
      `;
      document.head.appendChild(style);
    }
  } else if (selectedGame === 'racer') {
    gestureDemo.innerHTML = `
      <h3>Setir Virtual (2 Tangan):</h3>
      <p class="gesture-sub">Pegang setir virtual di udara. Miringkan sudut kedua tangan untuk berbelok.</p>
      <div class="gesture-visual" style="margin-top: 10px;">
        <div style="width:50px; height:50px; position:relative; border-radius:50%; border:2px dashed var(--color-secondary); display:flex; align-items:center; justify-content:center; animation: steer-rotate 3s infinite ease-in-out;">
          <div style="width:10px; height:10px; background:var(--color-primary); border-radius:50%; position:absolute; left:2px;"></div>
          <div style="width:10px; height:10px; background:var(--color-primary); border-radius:50%; position:absolute; right:2px;"></div>
          <span style="font-size:1.25rem;">🏎️</span>
        </div>
        <div class="gesture-desc">
          <strong>Steer & Brake:</strong>
          <span>Miringkan tangan kiri/kanan untuk berbelok. Kepalkan kedua tangan untuk REM darurat!</span>
        </div>
      </div>
    `;
    if (!document.getElementById('steer-keyframes')) {
      const style = document.createElement('style');
      style.id = 'steer-keyframes';
      style.innerHTML = `
        @keyframes steer-rotate {
          0%, 100% { transform: rotate(0deg); }
          25% { transform: rotate(-35deg); }
          75% { transform: rotate(35deg); }
        }
      `;
      document.head.appendChild(style);
    }
  }
}

// --- SETUP MODE EVENT LISTENERS ---
btnSelectPuzzle.addEventListener('click', () => {
  selectedGame = 'puzzle';
  customizeSetupScreen();
  showScreen('screen-setup');
});

btnSelectTarget.addEventListener('click', () => {
  selectedGame = 'target';
  customizeSetupScreen();
  showScreen('screen-setup');
});

btnSelectRacer.addEventListener('click', () => {
  selectedGame = 'racer';
  customizeSetupScreen();
  showScreen('screen-setup');
});

btnBackMenu.addEventListener('click', () => {
  showScreen('screen-menu');
});

modeButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    modeButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    
    playMode = btn.getAttribute('data-mode');
    if (playMode === 'versus') {
      playerNamesGroup.classList.remove('hidden-element');
    } else {
      playerNamesGroup.classList.add('hidden-element');
    }
  });
});

btnStartGame.addEventListener('click', async () => {
  // Read setup data
  player1Name = inputP1Name.value.trim() || 'Pemain 1';
  player2Name = inputP2Name.value.trim() || 'Pemain 2';
  activeGridSize = parseInt(setupGridSize.value, 10);
  
  // Initialize Turn-based variables
  currentPlayerTurn = 1;
  playerTimes = { p1: null, p2: null };

  // Set Active Player display
  currentPlayerDisplay.innerText = playMode === 'versus' ? player1Name : 'Solo Player';

  // Customize Screen UI elements
  customizeGameScreen();

  // Transition to gameplay
  showScreen('screen-game');

  // Activate Camera & AI
  gameState = 'initializing';
  cameraStatusBadge.className = 'status-badge status-loading';
  cameraStatusBadge.querySelector('.text').innerText = 'Kamera...';
  trackingStatusBadge.className = 'status-badge status-loading';
  trackingStatusBadge.querySelector('.text').innerText = 'AI...';
  
  timerDisplay.innerText = '00:00.0';
  victoryOverlay.classList.add('overlay-hidden');
  transitionOverlay.classList.add('overlay-hidden');

  await startWebcam();
  await initMediaPipe();
});

btnExitGame.addEventListener('click', () => {
  stopWebcam();
  stopTimer();
  showScreen('screen-setup');
});

btnHomeOverlay.addEventListener('click', () => {
  stopWebcam();
  stopTimer();
  showScreen('screen-menu');
});

// --- STEP NAVIGATION UI ---
function setStep(stepNum) {
  step1.classList.toggle('active', stepNum >= 1);
  step2.classList.toggle('active', stepNum >= 2);
  step3.classList.toggle('active', stepNum >= 3);
}

// --- INITIALIZE WEBCAM & MEDIAPIPE ---
async function startWebcam() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: CANVAS_WIDTH,
        height: CANVAS_HEIGHT,
        facingMode: 'user'
      },
      audio: false
    });
    
    webcamElement.srcObject = stream;
    webcamElement.onloadedmetadata = () => {
      cameraStatusBadge.className = 'status-badge status-active';
      cameraStatusBadge.querySelector('.text').innerText = 'Kamera Aktif';
      checkSystemReadiness();
    };
  } catch (error) {
    console.error("Gagal mengakses Kamera:", error);
    cameraStatusBadge.className = 'status-badge status-error';
    cameraStatusBadge.querySelector('.text').innerText = 'Error Kamera';
  }
}

function stopWebcam() {
  if (stream) {
    stream.getTracks().forEach(track => track.stop());
    stream = null;
    webcamElement.srcObject = null;
  }
}

async function initMediaPipe() {
  if (handLandmarker) {
    trackingStatusBadge.className = 'status-badge status-active';
    trackingStatusBadge.querySelector('.text').innerText = 'AI Aktif';
    checkSystemReadiness();
    return;
  }

  try {
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/wasm"
    );
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
        delegate: "GPU"
      },
      runningMode: "VIDEO",
      numHands: 2 // Configured for dual hands steering
    });

    trackingStatusBadge.className = 'status-badge status-active';
    trackingStatusBadge.querySelector('.text').innerText = 'AI Aktif';
    checkSystemReadiness();
  } catch (error) {
    console.error("Gagal memuat MediaPipe Hand Landmarker:", error);
    trackingStatusBadge.className = 'status-badge status-error';
    trackingStatusBadge.querySelector('.text').innerText = 'AI Error';
  }
}

function checkSystemReadiness() {
  const isCameraReady = cameraStatusBadge.classList.contains('status-active');
  const isTrackerReady = trackingStatusBadge.classList.contains('status-active');

  if (isCameraReady && isTrackerReady) {
    if (selectedGame === 'puzzle') {
      gameState = 'pre-capture';
      btnCapture.disabled = false;
      setStep(2);
    } else {
      // Direct countdown trigger for shooter & racer
      startDirectGameCountdown();
    }
  }
}

// --- TIMER CONTROLLER ---
function startTimer() {
  gameStartTime = performance.now();
  timerInterval = setInterval(updateTimerDisplay, 100);
}

function stopTimer() {
  clearInterval(timerInterval);
}

function updateTimerDisplay() {
  elapsedTime = performance.now() - gameStartTime;
  
  if (selectedGame === 'puzzle') {
    timerDisplay.innerText = formatTime(elapsedTime);
  } else {
    // Count down from 60 seconds
    const remaining = Math.max(0, 60000 - elapsedTime);
    timerDisplay.innerText = formatTime(remaining);
    
    if (remaining === 0 && gameState === 'gameplay') {
      gameState = 'victory';
      stopTimer();
      
      if (selectedGame === 'target') {
        if (currentPlayerTurn === 1) playerTimes.p1 = targetScore;
        else playerTimes.p2 = targetScore;
      } else if (selectedGame === 'racer') {
        if (currentPlayerTurn === 1) playerTimes.p1 = Math.floor(racerDistance);
        else playerTimes.p2 = Math.floor(racerDistance);
      }
      
      setTimeout(() => {
        if (playMode === 'versus' && currentPlayerTurn === 1) {
          showTransitionToPlayer2();
        } else {
          showGameResult();
        }
      }, 1000);
    }
  }
}

function formatTime(ms) {
  const totalSeconds = ms / 1000;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const tenths = Math.floor((totalSeconds % 1) * 10);
  
  const minStr = String(minutes).padStart(2, '0');
  const secStr = String(seconds).padStart(2, '0');
  
  return `${minStr}:${secStr}.${tenths}`;
}

// --- COUNTDOWN TRIGGER FOR ARCADE GAMES ---
function startDirectGameCountdown() {
  gameState = 'countdown';
  countdownVal = 3;
  countdownNumberEl.innerText = countdownVal;
  countdownOverlay.classList.remove('overlay-hidden');
  setStep(1);
  
  if (countdownTimer) clearInterval(countdownTimer);
  
  countdownTimer = setInterval(() => {
    countdownVal--;
    if (countdownVal > 0) {
      countdownNumberEl.innerText = countdownVal;
    } else {
      clearInterval(countdownTimer);
      countdownOverlay.classList.add('overlay-hidden');
      initAndStartGameplay();
    }
  }, 1000);
}

function initAndStartGameplay() {
  gameState = 'gameplay';
  elapsedTime = 0;
  timerDisplay.innerText = formatTime(60000);
  setStep(3);
  
  if (selectedGame === 'target') {
    targets = [];
    targetScore = 0;
    targetCombo = 0;
    targetShotsFired = 0;
    targetShotsHit = 0;
    laserBeam = null;
    screenShake = 0;
    thumbTriggerPressed = false;
    floatingTexts = [];
    particles = [];
    lastTargetSpawnTime = performance.now();
    spawnTarget();
  } else if (selectedGame === 'racer') {
    racerScore = 0;
    racerDistance = 0;
    carX = CANVAS_WIDTH / 2;
    carTargetX = CANVAS_WIDTH / 2;
    carSpeed = 0;
    roadOffset = 0;
    obstacles = [];
    racerHealth = 100;
    steerAngle = 0;
    lastObstacleSpawnTime = performance.now();
    obstacleSpawnInterval = 1500;
    fistBrakeActive = false;
    isTwoHandsTracked = false;
    floatingTexts = [];
    particles = [];
  }
  
  startTimer();
}

// --- SNAPSHOT & PUZZLE SLICING (Puzzle Only) ---
function triggerCaptureCountdown() {
  if (gameState !== 'pre-capture') return;
  
  gameState = 'countdown';
  btnCapture.disabled = true;
  
  countdownVal = 3;
  countdownNumberEl.innerText = countdownVal;
  countdownOverlay.classList.remove('overlay-hidden');
  
  countdownTimer = setInterval(() => {
    countdownVal--;
    if (countdownVal > 0) {
      countdownNumberEl.innerText = countdownVal;
    } else {
      clearInterval(countdownTimer);
      countdownOverlay.classList.add('overlay-hidden');
      captureSnapshot();
    }
  }, 1000);
}

function captureSnapshot() {
  offscreenCanvas.width = CANVAS_WIDTH;
  offscreenCanvas.height = CANVAS_HEIGHT;
  
  offscreenCtx.save();
  offscreenCtx.translate(CANVAS_WIDTH, 0);
  offscreenCtx.scale(-1, 1);
  offscreenCtx.drawImage(webcamElement, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  offscreenCtx.restore();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  setTimeout(() => {
    generatePuzzlePieces();
    gameState = 'gameplay';
    btnRestart.disabled = false;
    setStep(3);
    startTimer();
  }, 150);
}

function generatePuzzlePieces() {
  const size = activeGridSize;
  const pieceSize = BOARD_SIZE / size;
  puzzlePieces = [];
  highestZ = 1;
  draggingPiece = null;

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const correctX = BOARD_X + col * pieceSize;
      const correctY = BOARD_Y + row * pieceSize;

      const sx = BOARD_X + col * pieceSize;
      const sy = BOARD_Y + row * pieceSize;

      let currentX, currentY;
      const margin = 20;
      const zone = Math.floor(Math.random() * 4);
      
      if (zone === 0) { // Left strip
        currentX = margin + Math.random() * (BOARD_X - pieceSize - margin * 2);
        currentY = margin + Math.random() * (CANVAS_HEIGHT - pieceSize - margin * 2);
      } else if (zone === 1) { // Right strip
        currentX = (BOARD_X + BOARD_SIZE + margin) + Math.random() * (CANVAS_WIDTH - (BOARD_X + BOARD_SIZE) - pieceSize - margin * 2);
        currentY = margin + Math.random() * (CANVAS_HEIGHT - pieceSize - margin * 2);
      } else { // Top or bottom margins
        currentX = margin + Math.random() * (CANVAS_WIDTH - pieceSize - margin * 2);
        currentY = Math.random() > 0.5 
          ? margin + Math.random() * (BOARD_Y - pieceSize - margin * 2)
          : (BOARD_Y + BOARD_SIZE + margin) + Math.random() * (CANVAS_HEIGHT - (BOARD_Y + BOARD_SIZE) - pieceSize - margin * 2);
      }

      currentX = Math.max(margin, Math.min(CANVAS_WIDTH - pieceSize - margin, currentX));
      currentY = Math.max(margin, Math.min(CANVAS_HEIGHT - pieceSize - margin, currentY));

      puzzlePieces.push({
        id: row * size + col,
        correctGridX: col,
        correctGridY: row,
        correctX: correctX,
        correctY: correctY,
        currentX: currentX,
        currentY: currentY,
        width: pieceSize,
        height: pieceSize,
        srcX: sx,
        srcY: sy,
        isDragging: false,
        isSnapped: false,
        zIndex: 1
      });
    }
  }
}

// --- PARTICLE EMITTER SYSTEMS ---
function createSnapParticles(x, y) {
  const px = x || CANVAS_WIDTH / 2;
  const py = y || CANVAS_HEIGHT / 2;
  const colors = ['#06b6d4', '#9333ea', '#10b981', '#ffffff'];
  for (let i = 0; i < 20; i++) {
    particles.push({
      x: px,
      y: py,
      vx: (Math.random() - 0.5) * 6,
      vy: (Math.random() - 0.5) * 6,
      radius: Math.random() * 4 + 2,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
      decay: Math.random() * 0.03 + 0.01
    });
  }
}

function createCrashParticles(x, y) {
  const px = x || CANVAS_WIDTH / 2;
  const py = y || CANVAS_HEIGHT / 2;
  const colors = ['#ef4444', '#f43f5e', '#f97316', '#ffffff'];
  for (let i = 0; i < 25; i++) {
    particles.push({
      x: px,
      y: py,
      vx: (Math.random() - 0.5) * 8,
      vy: (Math.random() - 0.5) * 8,
      radius: Math.random() * 5 + 2,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
      decay: Math.random() * 0.04 + 0.02
    });
  }
}

function updateAndDrawParticles() {
  // Cap active particles to prevent GC spikes and rendering lag
  if (particles.length > 100) {
    particles.splice(0, particles.length - 100);
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    if (!p) continue; // Safety filter
    p.x += p.vx;
    p.y += p.vy;
    p.alpha -= p.decay;
    
    // Safety boundary cleanup (Filter NaN values to prevent DOMException crashes inside ctx.arc)
    if (p.alpha <= 0 || isNaN(p.x) || isNaN(p.y)) {
      particles.splice(i, 1);
      continue;
    }

    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// --- FLOATING TEXTS SYSTEM ---
function createFloatingText(x, y, text, color) {
  const px = x || CANVAS_WIDTH / 2;
  const py = y || CANVAS_HEIGHT / 2;
  floatingTexts.push({
    x: px,
    y: py,
    text: text,
    color: color,
    opacity: 1.0,
    vy: -1.5,
    decay: 0.02
  });
}

function updateAndDrawFloatingTexts() {
  // Cap active texts
  if (floatingTexts.length > 6) {
    floatingTexts.shift();
  }

  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    const ft = floatingTexts[i];
    if (!ft) continue; // Safety filter
    ft.y += ft.vy;
    ft.opacity -= ft.decay;
    
    // Filter expired / NaN floating texts
    if (ft.opacity <= 0 || isNaN(ft.x) || isNaN(ft.y)) {
      floatingTexts.splice(i, 1);
      continue;
    }
    
    ctx.save();
    ctx.globalAlpha = ft.opacity;
    ctx.font = 'bold 16px "Space Grotesk", sans-serif';
    ctx.fillStyle = ft.color;
    ctx.textAlign = 'center';
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }
}

// --- SPHERE TARGET MANAGEMENT (AeroTarget Only) ---
function spawnTarget() {
  const margin = 60;
  const tx = margin + Math.random() * (CANVAS_WIDTH - margin * 2);
  const ty = margin + Math.random() * (CANVAS_HEIGHT - margin * 2 - 60);
  const lifeTime = 2000 + Math.random() * 1500; // 2s to 3.5s
  
  targets.push({
    x: tx,
    y: ty,
    radius: 0,
    maxRadius: 28 + Math.random() * 12,
    spawnTime: performance.now(),
    lifeTime: lifeTime,
    pulse: Math.random() * Math.PI,
    isHit: false
  });
}

// --- OBSTACLE MANAGEMENT (AeroRacer Only) ---
function spawnRacerObstacle() {
  const laneX = -40 + Math.random() * 80; // Lane coordinate bounds
  const isCoin = Math.random() > 0.4; // 60% Coins, 40% Barriers
  
  obstacles.push({
    laneX: laneX,
    z: 0.01,
    type: isCoin ? 'coin' : 'barrier',
    isCollected: false,
    pulse: Math.random() * Math.PI
  });
}

// Helper to calculate isFist gesture
function isFist(landmarks) {
  if (!landmarks) return false;
  const wrist = landmarks[0];
  const indexBase = landmarks[5];
  const handScale = Math.sqrt((wrist.x - indexBase.x)**2 + (wrist.y - indexBase.y)**2);
  
  let totalDist = 0;
  const tips = [8, 12, 16, 20];
  tips.forEach(idx => {
    const tip = landmarks[idx];
    totalDist += Math.sqrt((wrist.x - tip.x)**2 + (wrist.y - tip.y)**2);
  });
  const avgRatio = (totalDist / 4) / (handScale || 1.0);
  return avgRatio < 1.35; // Closed fist threshold
}

// --- GAMESTATE MACHINE ROUTER ---
function runLoop() {
  try {
    // Feed webcam into MediaPipe handlandmarker
    if (activeScreen === 'screen-game' && webcamElement.readyState >= 2) {
      const now = performance.now();
      // Limit handlandmarker inference to every 45ms (~22 FPS) to give 60fps rendering breathing room!
      if (now - lastInferenceTime > 45 && webcamElement.currentTime !== lastVideoTime && handLandmarker) {
        detectionResults = handLandmarker.detectForVideo(webcamElement, now);
        lastVideoTime = webcamElement.currentTime;
        lastInferenceTime = now;
      }
    }

    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    if (activeScreen === 'screen-game') {
      // Screen shake recoil implementation
      ctx.save();
      if (screenShake > 0) {
        const shakeX = (Math.random() - 0.5) * screenShake;
        const shakeY = (Math.random() - 0.5) * screenShake;
        ctx.translate(shakeX, shakeY);
        screenShake *= 0.82;
        if (screenShake < 0.5) screenShake = 0;
      }

      // Mirror and draw background webcam
      ctx.save();
      ctx.translate(CANVAS_WIDTH, 0);
      ctx.scale(-1, 1);
      
      let camAlpha = 0.25;
      if (selectedGame === 'puzzle') {
        camAlpha = (gameState === 'pre-capture' || gameState === 'countdown') ? 1.0 : 0.25;
      } else if (selectedGame === 'target') {
        camAlpha = 0.35; // AR Laser vibe
      } else if (selectedGame === 'racer') {
        camAlpha = 0.15; // Synthwave vibe
      }
      
      ctx.globalAlpha = camAlpha;
      ctx.drawImage(webcamElement, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.globalAlpha = 1.0;
      ctx.restore();

      // Route active game execution
      if (selectedGame === 'puzzle') {
        updateAndDrawPuzzle();
      } else if (selectedGame === 'target') {
        updateAndDrawTarget();
      } else if (selectedGame === 'racer') {
        updateAndDrawRacer();
      }
      
      ctx.restore(); // Restores screen shake
    }
  } catch (error) {
    // CRITICAL SAFENET DIAGNOSTICS: Draw the runtime error directly on canvas instead of freezing silently!
    console.error("Critical Game Loop Error Caught:", error);
    ctx.save();
    ctx.fillStyle = 'rgba(8, 6, 16, 0.95)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    
    // Glowing red indicator
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 16px "Space Grotesk", sans-serif';
    ctx.fillText('⚠️ CRITICAL STACK ENGINE ERROR ⚠️', 40, 60);
    
    ctx.fillStyle = '#f8fafc';
    ctx.font = '13px monospace';
    ctx.fillText(error.message || String(error), 40, 100);
    
    if (error.stack) {
      const lines = error.stack.split('\n').slice(0, 5);
      lines.forEach((line, idx) => {
        ctx.fillText(line.trim(), 40, 140 + idx * 22);
      });
    }
    ctx.restore();
  }

  requestAnimationFrame(runLoop);
}

// ==========================================
// 🧩 GAME 1: AEROPUZZLE LOGIC & RENDER
// ==========================================
function updateAndDrawPuzzle() {
  let handPointer = null;
  let isPinching = false;

  if (detectionResults && detectionResults.landmarks && detectionResults.landmarks.length > 0) {
    const landmarks = detectionResults.landmarks[0];
    
    const thumb = landmarks[4];
    const index = landmarks[8];
    const indexBase = landmarks[5];
    const wrist = landmarks[0];

    const thumbX = (1 - thumb.x) * CANVAS_WIDTH;
    const thumbY = thumb.y * CANVAS_HEIGHT;
    const indexX = (1 - index.x) * CANVAS_WIDTH;
    const indexY = index.y * CANVAS_HEIGHT;

    handPointer = {
      x: (thumbX + indexX) / 2,
      y: (thumbY + indexY) / 2
    };

    // Calculate pinch distance ratio
    const pinchDist = Math.sqrt((index.x - thumb.x) ** 2 + (index.y - thumb.y) ** 2);
    const handScale = Math.sqrt((indexBase.x - wrist.x) ** 2 + (indexBase.y - wrist.y) ** 2);
    const pinchRatio = pinchDist / (handScale || 1.0);
    isPinching = pinchRatio < PINCH_RATIO_THRESHOLD;

    if (gameState === 'gameplay') {
      if (isPinching) {
        if (!draggingPiece) {
          const availablePieces = puzzlePieces
            .filter(p => !p.isSnapped)
            .sort((a, b) => b.zIndex - a.zIndex);

          for (const piece of availablePieces) {
            if (
              handPointer.x >= piece.currentX &&
              handPointer.x <= piece.currentX + piece.width &&
              handPointer.y >= piece.currentY &&
              handPointer.y <= piece.currentY + piece.height
            ) {
              draggingPiece = piece;
              draggingPiece.isDragging = true;
              highestZ++;
              draggingPiece.zIndex = highestZ;
              dragOffsetX = handPointer.x - piece.currentX;
              dragOffsetY = handPointer.y - piece.currentY;
              break;
            }
          }
        } else {
          draggingPiece.currentX = handPointer.x - dragOffsetX;
          draggingPiece.currentY = handPointer.y - dragOffsetY;

          draggingPiece.currentX = Math.max(0, Math.min(CANVAS_WIDTH - draggingPiece.width, draggingPiece.currentX));
          draggingPiece.currentY = Math.max(0, Math.min(CANVAS_HEIGHT - draggingPiece.height, draggingPiece.currentY));
        }
      } else {
        if (draggingPiece) {
          draggingPiece.isDragging = false;
          
          const distToCorrect = Math.sqrt(
            (draggingPiece.currentX - draggingPiece.correctX) ** 2 +
            (draggingPiece.currentY - draggingPiece.correctY) ** 2
          );

          if (distToCorrect < 30) {
            draggingPiece.currentX = draggingPiece.correctX;
            draggingPiece.currentY = draggingPiece.correctY;
            draggingPiece.isSnapped = true;
            createSnapParticles(
              draggingPiece.correctX + draggingPiece.width / 2,
              draggingPiece.correctY + draggingPiece.height / 2
            );
            checkWinCondition();
          }
          draggingPiece = null;
        }
      }
    }

    drawSkeleton(landmarks, 'rgba(147, 51, 234, 0.6)');
    
    // Performance optimized neon pointer (Multi-pass instead of shadowBlur)
    ctx.save();
    ctx.fillStyle = isPinching ? 'rgba(16, 185, 129, 0.3)' : 'rgba(6, 182, 212, 0.3)';
    ctx.beginPath();
    ctx.arc(handPointer.x, handPointer.y, isPinching ? 18 : 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isPinching ? '#10b981' : '#06b6d4';
    ctx.beginPath();
    ctx.arc(handPointer.x, handPointer.y, isPinching ? 10 : 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    if (draggingPiece) {
      draggingPiece.isDragging = false;
      draggingPiece = null;
    }
  }

  if (gameState === 'gameplay' || gameState === 'victory') {
    drawTargetBoardGrid();
    const sortedPieces = [...puzzlePieces].sort((a, b) => a.zIndex - b.zIndex);
    sortedPieces.forEach(drawPuzzlePiece);
  }

  updateAndDrawParticles();
}

// ==========================================
// 🎯 GAME 2: AEROTARGET LOGIC & RENDER
// ==========================================
function updateAndDrawTarget() {
  const now = performance.now();

  // Spawning mechanic
  if (gameState === 'gameplay') {
    if (targets.length < 2 && now - lastTargetSpawnTime > 1100) {
      spawnTarget();
      lastTargetSpawnTime = now;
    }
  }

  // Update target scale and lifetime
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    if (!t) continue; // Safety filter
    const age = now - t.spawnTime;
    
    if (t.isHit) {
      targets.splice(i, 1);
      continue;
    }
    
    if (age > t.lifeTime) {
      // Target expired
      targets.splice(i, 1);
      if (gameState === 'gameplay') {
        targetCombo = 0; // Combo breaks on expired target
        createFloatingText(t.x, t.y, 'EXPIRED!', '#ef4444');
      }
      continue;
    }
    
    // Scale radius gracefully based on life cycle
    if (age < 300) {
      t.radius = (age / 300) * t.maxRadius;
    } else {
      const remainingLife = t.lifeTime - age;
      t.radius = Math.max(0, (remainingLife / (t.lifeTime - 300)) * t.maxRadius);
    }
  }

  // Draw active targets with neon styling (Multi-pass Glowing lines)
  targets.forEach(t => {
    if (!t) return; // Safety filter
    t.pulse += 0.05;
    const pulseRadius = t.radius * (0.95 + Math.sin(t.pulse) * 0.05);

    ctx.save();
    // 1. Neon glowing auric ring
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.22)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(t.x, t.y, pulseRadius, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Solid vector ring
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(t.x, t.y, pulseRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Inner Target core
    ctx.fillStyle = 'rgba(6, 182, 212, 0.15)';
    ctx.beginPath();
    ctx.arc(t.x, t.y, pulseRadius * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Aiming guides
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(t.x - pulseRadius - 4, t.y); ctx.lineTo(t.x + pulseRadius + 4, t.y);
    ctx.moveTo(t.x, t.y - pulseRadius - 4); ctx.lineTo(t.x, t.y + pulseRadius + 4);
    ctx.stroke();
    ctx.restore();
  });

  // Track AI Pistol Gesture
  let aimingFound = false;
  if (detectionResults && detectionResults.landmarks && detectionResults.landmarks.length > 0) {
    const landmarks = detectionResults.landmarks[0];
    
    const wrist = landmarks[0];
    const thumb = landmarks[4];
    const indexBase = landmarks[5];
    const indexTip = landmarks[8];

    // Screen mapped coordinate for aiming
    const cursorX = (1 - indexTip.x) * CANVAS_WIDTH;
    const cursorY = indexTip.y * CANVAS_HEIGHT;
    const indexBaseX = (1 - indexBase.x) * CANVAS_WIDTH;
    const indexBaseY = indexBase.y * CANVAS_HEIGHT;

    aimingFound = true;

    // Pistol trigger calculation (distance-invariant)
    const triggerDist = Math.sqrt((thumb.x - indexBase.x)**2 + (thumb.y - indexBase.y)**2);
    const handScale = Math.sqrt((indexBase.x - wrist.x)**2 + (indexBase.y - wrist.y)**2);
    const triggerRatio = triggerDist / (handScale || 1.0);

    if (triggerRatio < 0.28) {
      if (!thumbTriggerPressed) {
        thumbTriggerPressed = true;
        fireTargetLaser(cursorX, cursorY, indexBaseX, indexBaseY);
      }
    } else if (triggerRatio > 0.38) {
      thumbTriggerPressed = false; // Reset trigger on release
    }

    drawSkeleton(landmarks, 'rgba(6, 182, 212, 0.5)');

    // Draw Crosshair on index tip (Multi-pass Glowing lines)
    ctx.save();
    const activeColor = thumbTriggerPressed ? '#ef4444' : '#10b981';
    const activeGlow = thumbTriggerPressed ? 'rgba(239, 68, 68, 0.28)' : 'rgba(16, 185, 129, 0.28)';

    // Outer glow ring
    ctx.strokeStyle = activeGlow;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cursorX, cursorY, thumbTriggerPressed ? 18 : 12, 0, Math.PI * 2);
    ctx.stroke();

    // Solid core ring
    ctx.strokeStyle = activeColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cursorX, cursorY, thumbTriggerPressed ? 18 : 12, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cursorX, cursorY, 2, 0, Math.PI * 2);
    ctx.fillStyle = activeColor;
    ctx.fill();

    // Reticle hair lines
    ctx.beginPath();
    ctx.moveTo(cursorX - 20, cursorY); ctx.lineTo(cursorX - 8, cursorY);
    ctx.moveTo(cursorX + 8, cursorY);  ctx.lineTo(cursorX + 20, cursorY);
    ctx.moveTo(cursorX, cursorY - 20); ctx.lineTo(cursorX, cursorY - 8);
    ctx.moveTo(cursorX, cursorY + 8);  ctx.lineTo(cursorX, cursorY + 20);
    ctx.stroke();
    ctx.restore();
  }

  // Draw Laser beams visual path (Multi-pass glowing paths)
  if (laserBeam) {
    // Sanity boundary check on NaN values before drawing
    if (isNaN(laserBeam.fromX) || isNaN(laserBeam.fromY) || isNaN(laserBeam.toX) || isNaN(laserBeam.toY)) {
      laserBeam = null;
    } else {
      ctx.save();
      const beamGlow = laserBeam.color === '#ef4444' ? 'rgba(239, 68, 68, 0.3)' : (laserBeam.color === '#10b981' ? 'rgba(16, 185, 129, 0.3)' : 'rgba(6, 182, 212, 0.3)');
      
      // 1. Thick Glow beam
      ctx.strokeStyle = beamGlow;
      ctx.lineWidth = 20 * laserBeam.opacity;
      ctx.beginPath();
      ctx.moveTo(laserBeam.fromX, laserBeam.fromY);
      ctx.lineTo(laserBeam.toX, laserBeam.toY);
      ctx.stroke();

      // 2. Medium Neon beam
      ctx.strokeStyle = laserBeam.color;
      ctx.lineWidth = 7 * laserBeam.opacity;
      ctx.stroke();

      // 3. White Core beam
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * laserBeam.opacity;
      ctx.stroke();
      ctx.restore();

      laserBeam.opacity -= 0.14;
      if (laserBeam.opacity <= 0) laserBeam = null;
    }
  }

  // Update particles and floating scores
  updateAndDrawParticles();
  updateAndDrawFloatingTexts();

  // Score HUD (Optimized plain texts)
  ctx.save();
  ctx.font = 'bold 20px "Space Grotesk", sans-serif';
  ctx.fillStyle = '#06b6d4';
  ctx.fillText(`SCORE: ${targetScore}`, 20, 35);

  if (targetCombo > 1) {
    ctx.font = 'bold 16px "Space Grotesk", sans-serif';
    ctx.fillStyle = '#eab308';
    ctx.fillText(`COMBO x${targetCombo}`, 20, 60);
  }
  ctx.restore();

  // Hand Not Detected Warning Overlay
  if (gameState === 'gameplay' && !aimingFound) {
    ctx.save();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
    ctx.fillRect(40, CANVAS_HEIGHT / 2 - 25, CANVAS_WIDTH - 80, 50);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(40, CANVAS_HEIGHT / 2 - 25, CANVAS_WIDTH - 80, 50);
    
    ctx.font = 'bold 14px "Space Grotesk", sans-serif';
    ctx.fillStyle = '#ef4444';
    ctx.textAlign = 'center';
    ctx.fillText('🔫 POSISIKAN SATU TANGAN DI DEPAN KAMERA (PISTOL GESTUR) 🔫', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 5);
    ctx.restore();
  }
}

// Shooting trigger action
function fireTargetLaser(cx, cy, ix, iy) {
  if (gameState !== 'gameplay') return;
  targetShotsFired++;

  laserBeam = {
    fromX: ix,
    fromY: iy,
    toX: cx,
    toY: cy,
    opacity: 1.0,
    color: '#06b6d4'
  };

  screenShake = 10;
  let hitAny = false;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t) continue; // Safety filter
    const dist = Math.sqrt((cx - t.x)**2 + (cy - t.y)**2);
    if (dist < t.radius) {
      t.isHit = true;
      targetShotsHit++;
      targetCombo++;
      
      const pts = 100 * targetCombo;
      targetScore += pts;
      laserBeam.color = '#10b981'; // Green glow on hit
      
      createSnapParticles(t.x, t.y);
      createFloatingText(t.x, t.y, `+${pts} (x${targetCombo})`, '#10b981');
      screenShake = 15;
      hitAny = true;
      break;
    }
  }

  if (!hitAny) {
    targetCombo = 0; // Combo breaks on miss
    laserBeam.color = '#ef4444'; // Red beam on miss
    createFloatingText(cx, cy, 'MISS!', '#ef4444');
  }
}

// ==========================================
// 🚗 GAME 3: AERORACER LOGIC & RENDER
// ==========================================
function updateAndDrawRacer() {
  const now = performance.now();

  // Spawning obstacles and coins
  if (gameState === 'gameplay') {
    if (now - lastObstacleSpawnTime > obstacleSpawnInterval) {
      spawnRacerObstacle();
      lastObstacleSpawnTime = now;
      obstacleSpawnInterval = Math.max(700, 1600 - elapsedTime * 0.01);
    }
  }

  // Update physics speed & distance
  if (gameState === 'gameplay') {
    if (fistBrakeActive) {
      carSpeed = Math.max(10, carSpeed - 4.5); // Decelerating
    } else if (isTwoHandsTracked) {
      carSpeed = Math.min(maxSpeed, carSpeed + 1.8); // Auto-acceleration
    } else {
      carSpeed = Math.max(15, carSpeed - 2.5); // Slow decay when 1 hand lost
    }

    racerDistance += carSpeed * 0.055;
    racerScore = Math.floor(racerDistance * 10);
    roadOffset = (roadOffset + carSpeed * 0.28) % 100;
  }

  // --- DRAW SYNTHWAVE DESIGN ENVIRONMENT ---
  // Giant retro sun (Classic synthwave gradient)
  const sunX = CANVAS_WIDTH / 2;
  const sunY = horizonY;
  const sunR = 75;

  ctx.save();
  const sunGrad = ctx.createLinearGradient(sunX, sunY - sunR, sunX, sunY);
  sunGrad.addColorStop(0, '#f43f5e'); // Neon Rose
  sunGrad.addColorStop(0.5, '#d946ef'); // Pink Glow
  sunGrad.addColorStop(1, '#eab308'); // Retro Amber
  
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR, Math.PI, 0);
  ctx.fill();

  // Sun classic synthwave horizontal lines cuts
  ctx.fillStyle = '#080610';
  for (let i = 1; i <= 6; i++) {
    const cutY = sunY - i * 10;
    const cutH = i * 1.6;
    ctx.fillRect(sunX - sunR - 10, cutY, (sunR + 10) * 2, cutH);
  }
  ctx.restore();

  // Synthwave Wireframe Mountains (Multi-pass glow)
  ctx.save();
  // 1. Purple glowing base
  ctx.strokeStyle = 'rgba(147, 51, 234, 0.25)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(0, horizonY); ctx.lineTo(80, horizonY - 45); ctx.lineTo(160, horizonY - 20); ctx.lineTo(240, horizonY - 65); ctx.lineTo(320, horizonY);
  ctx.moveTo(320, horizonY); ctx.lineTo(400, horizonY - 55); ctx.lineTo(480, horizonY - 25); ctx.lineTo(560, horizonY - 50); ctx.lineTo(CANVAS_WIDTH, horizonY);
  ctx.stroke();

  // 2. Solid vector lines
  ctx.strokeStyle = '#9333ea';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, horizonY); ctx.lineTo(80, horizonY - 45); ctx.lineTo(160, horizonY - 20); ctx.lineTo(240, horizonY - 65); ctx.lineTo(320, horizonY);
  ctx.moveTo(320, horizonY); ctx.lineTo(400, horizonY - 55); ctx.lineTo(480, horizonY - 25); ctx.lineTo(560, horizonY - 50); ctx.lineTo(CANVAS_WIDTH, horizonY);
  ctx.stroke();
  ctx.restore();

  // 3D Projection Road surface
  const horizonWidth = 25;
  const horizonLeft = sunX - horizonWidth / 2;
  const horizonRight = sunX + horizonWidth / 2;
  const bottomLeft = BOARD_X;
  const bottomRight = BOARD_X + BOARD_SIZE;

  ctx.save();
  ctx.fillStyle = '#0b071e';
  ctx.beginPath();
  ctx.moveTo(horizonLeft, horizonY);
  ctx.lineTo(horizonRight, horizonY);
  ctx.lineTo(bottomRight, CANVAS_HEIGHT);
  ctx.lineTo(bottomLeft, CANVAS_HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Road neon borders (Hot Pink - Multi-pass glow)
  ctx.save();
  ctx.strokeStyle = 'rgba(244, 63, 94, 0.3)';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(horizonLeft, horizonY); ctx.lineTo(bottomLeft, CANVAS_HEIGHT);
  ctx.moveTo(horizonRight, horizonY); ctx.lineTo(bottomRight, CANVAS_HEIGHT);
  ctx.stroke();

  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(horizonLeft, horizonY); ctx.lineTo(bottomLeft, CANVAS_HEIGHT);
  ctx.moveTo(horizonRight, horizonY); ctx.lineTo(bottomRight, CANVAS_HEIGHT);
  ctx.stroke();
  ctx.restore();

  // 3D Perspective Road Grid horizontal lines (Rendered clean without CPU shadows)
  ctx.save();
  ctx.strokeStyle = 'rgba(6, 182, 212, 0.45)'; // Cyber cyan grid lines
  ctx.lineWidth = 2;

  for (let i = 0; i < 9; i++) {
    const z = ((i * 0.11 + roadOffset * 0.01) % 1.0);
    const perspectiveZ = Math.pow(z, 2.3); // Curve for 3D depth illusion
    const lineY = horizonY + perspectiveZ * (CANVAS_HEIGHT - horizonY);

    const w = horizonWidth + perspectiveZ * (BOARD_SIZE - horizonWidth);
    const lx = sunX - w / 2;
    const rx = sunX + w / 2;

    ctx.beginPath();
    ctx.moveTo(lx, lineY);
    ctx.lineTo(rx, lineY);
    ctx.stroke();
  }

  // Lane dividers (3 Lanes)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sunX - horizonWidth / 6, horizonY);
  ctx.lineTo(bottomLeft + BOARD_SIZE / 3, CANVAS_HEIGHT);
  ctx.moveTo(sunX + horizonWidth / 6, horizonY);
  ctx.lineTo(bottomLeft + 2 * BOARD_SIZE / 3, CANVAS_HEIGHT);
  ctx.stroke();
  ctx.restore();

  // --- AI STEERING WHEEL AND HANDS DETECTIONS ---
  isTwoHandsTracked = false;
  fistBrakeActive = false;

  if (detectionResults && detectionResults.landmarks && detectionResults.landmarks.length >= 2) {
    isTwoHandsTracked = true;
    const hand1 = detectionResults.landmarks[0];
    const hand2 = detectionResults.landmarks[1];

    const h1x = (1 - hand1[9].x) * CANVAS_WIDTH;
    const h1y = hand1[9].y * CANVAS_HEIGHT;
    const h2x = (1 - hand2[9].x) * CANVAS_WIDTH;
    const h2y = hand2[9].y * CANVAS_HEIGHT;

    // Separate left and right hand centers by X coord
    let leftHandX, leftHandY, rightHandX, rightHandY;
    let leftHandLM, rightHandLM;

    if (h1x < h2x) {
      leftHandX = h1x; leftHandY = h1y; leftHandLM = hand1;
      rightHandX = h2x; rightHandY = h2y; rightHandLM = hand2;
    } else {
      leftHandX = h2x; leftHandY = h2y; leftHandLM = hand2;
      rightHandX = h1x; rightHandY = h1y; rightHandLM = hand1;
    }

    // Steering wheel tilt angle in radians
    const dx = rightHandX - leftHandX;
    const dy = rightHandY - leftHandY;
    steerAngle = Math.atan2(dy, dx);

    // Limit maximum steering angle to 45 deg (0.78 rad)
    steerAngle = Math.max(-0.78, Math.min(0.78, steerAngle));

    if (gameState === 'gameplay') {
      // Adjust car positioning based on tilt angle and speed
      carTargetX += Math.sin(steerAngle) * (carSpeed * 0.12);
      carTargetX = Math.max(BOARD_X + 25, Math.min(BOARD_X + BOARD_SIZE - 25, carTargetX));
      carX += (carTargetX - carX) * 0.22; // Smooth damping
    }

    // Check closed fists braking gesture on both hands
    const leftFist = isFist(leftHandLM);
    const rightFist = isFist(rightHandLM);
    fistBrakeActive = leftFist && rightFist;

    // Draw skeletal meshes on both hands
    drawSkeleton(leftHandLM, 'rgba(147, 51, 234, 0.45)');
    drawSkeleton(rightHandLM, 'rgba(6, 182, 212, 0.45)');

    // Render holographic steering wheel dashboard (Multi-pass glow)
    ctx.save();
    const steerColor = fistBrakeActive ? '#ef4444' : '#06b6d4';
    const steerGlow = fistBrakeActive ? 'rgba(239, 68, 68, 0.3)' : 'rgba(6, 182, 212, 0.3)';

    // Outer Glow Connector beam line
    ctx.strokeStyle = steerGlow;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(leftHandX, leftHandY);
    ctx.lineTo(rightHandX, rightHandY);
    ctx.stroke();

    // Solid core Connector line
    ctx.strokeStyle = steerColor;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Left Grip Circle
    ctx.beginPath();
    ctx.arc(leftHandX, leftHandY, leftFist ? 14 : 10, 0, Math.PI * 2);
    ctx.fillStyle = leftFist ? 'rgba(239, 68, 68, 0.3)' : 'rgba(6, 182, 212, 0.2)';
    ctx.fill();
    ctx.stroke();

    // Right Grip Circle
    ctx.beginPath();
    ctx.arc(rightHandX, rightHandY, rightFist ? 14 : 10, 0, Math.PI * 2);
    ctx.fillStyle = rightFist ? 'rgba(239, 68, 68, 0.3)' : 'rgba(6, 182, 212, 0.2)';
    ctx.fill();
    ctx.stroke();

    // Middle speedometer glowing hub
    const midX = (leftHandX + rightHandX) / 2;
    const midY = (leftHandY + rightHandY) / 2;
    ctx.beginPath();
    ctx.arc(midX, midY, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#110d24';
    ctx.fill();
    ctx.stroke();
    
    ctx.font = 'bold 9px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(fistBrakeActive ? 'BRAKE' : 'STEER', midX, midY + 3);
    ctx.restore();
  } else if (detectionResults && detectionResults.landmarks && detectionResults.landmarks.length === 1) {
    // Only 1 hand tracked
    const hand = detectionResults.landmarks[0];
    drawSkeleton(hand, 'rgba(245, 158, 11, 0.45)');
    
    // Decay car steering back to center slowly
    carTargetX += (CANVAS_WIDTH / 2 - carTargetX) * 0.04;
    carX += (carTargetX - carX) * 0.1;
  } else {
    // No hands tracked
    carTargetX += (CANVAS_WIDTH / 2 - carTargetX) * 0.04;
    carX += (carTargetX - carX) * 0.1;
  }

  // --- OBSTACLES AND COINS UPDATE & DRAW ---
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const obs = obstacles[i];
    if (!obs) continue; // Safety filter
    
    // Move closer relative to speed
    obs.z += (carSpeed * 0.0001) + 0.009;

    const scale = obs.z;
    const y = horizonY + scale * (CANVAS_HEIGHT - horizonY - 40);
    const size = scale * 40;
    const x = sunX + obs.laneX * scale * (BOARD_SIZE / 100);

    if (obs.z >= 1.0) {
      if (gameState === 'gameplay' && !obs.isCollected) {
        const carDist = Math.abs(x - carX);
        if (carDist < 45) { // Collision bounds check
          if (obs.type === 'coin') {
            obs.isCollected = true;
            racerDistance += 20; // 20m bonus distance
            racerScore += 200;
            createSnapParticles(x, y);
            createFloatingText(x, y - 20, `+200 pts`, '#eab308');
          } else {
            obs.isCollected = true;
            racerHealth -= 20;
            carSpeed = Math.max(12, carSpeed * 0.35); // Big speed brake impact
            screenShake = 15;
            
            createCrashParticles(x, y);
            createFloatingText(x, y - 20, `CRASH! -20 Integrity`, '#ef4444');
            
            // Health boundary death trigger
            if (racerHealth <= 0) {
              racerHealth = 0;
              gameState = 'victory';
              stopTimer();
              
              if (currentPlayerTurn === 1) playerTimes.p1 = Math.floor(racerDistance);
              else playerTimes.p2 = Math.floor(racerDistance);
              
              setTimeout(() => {
                if (playMode === 'versus' && currentPlayerTurn === 1) {
                  showTransitionToPlayer2();
                } else {
                  showGameResult();
                }
              }, 1000);
            }
          }
        }
      }

      obstacles.splice(i, 1);
      continue;
    }

    // Render projected items (Multi-pass glow)
    if (obs.type === 'coin') {
      obs.pulse += 0.12;
      const coinSpinWidth = size * (0.5 + Math.abs(Math.sin(obs.pulse)) * 0.5);

      ctx.save();
      // Outer glow ellipse
      ctx.fillStyle = 'rgba(234, 179, 8, 0.22)';
      ctx.beginPath();
      ctx.ellipse(x, y, (coinSpinWidth + 8 * scale) / 2, (size + 8 * scale) / 2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Solid yellow core
      ctx.fillStyle = '#eab308';
      ctx.beginPath();
      ctx.ellipse(x, y, coinSpinWidth / 2, size / 2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2 * scale;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      const h = size * 0.58;
      
      // Outer glowing outline
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.3)';
      ctx.lineWidth = 6 * scale;
      ctx.strokeRect(x - size / 2, y - h, size, h);

      // Core red barrier box
      ctx.fillStyle = 'rgba(239, 68, 68, 0.8)';
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2 * scale;
      ctx.fillRect(x - size / 2, y - h, size, h);
      ctx.strokeRect(x - size / 2, y - h, size, h);

      // Top highlighted strip
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - size / 2 + 2, y - h + 2, size - 4, 3 * scale);
      ctx.restore();
    }
  }

  // --- DRAW SPORTS CYBER CAR ---
  const carY = CANVAS_HEIGHT - 65;
  ctx.save();
  ctx.translate(carX, carY);
  ctx.rotate(steerAngle * 0.35); // Rotates slightly when turning

  // Tail spoilers
  ctx.fillStyle = '#f43f5e';
  ctx.fillRect(-26, -22, 6, 8);
  ctx.fillRect(20, -22, 6, 8);
  ctx.fillStyle = '#ec4899';
  ctx.fillRect(-28, -25, 56, 3); // Wing blade

  // Rear Wheels
  ctx.fillStyle = '#080610';
  ctx.fillRect(-25, -8, 6, 12);
  ctx.fillRect(19, -8, 6, 12);
  ctx.fillRect(-25, 10, 6, 12);
  ctx.fillRect(19, 10, 6, 12);

  // Futuristic Chassis Body (Multi-pass glow)
  ctx.save();
  ctx.strokeStyle = 'rgba(6, 182, 212, 0.35)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(-20, 16); ctx.lineTo(-20, 0); ctx.lineTo(-13, -15); ctx.lineTo(13, -15); ctx.lineTo(20, 0); ctx.lineTo(20, 16);
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = '#110d24';
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-20, 16); ctx.lineTo(-20, 0); ctx.lineTo(-13, -15); ctx.lineTo(13, -15); ctx.lineTo(20, 0); ctx.lineTo(20, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Glass windshield
  ctx.fillStyle = 'rgba(6, 182, 212, 0.45)';
  ctx.beginPath();
  ctx.moveTo(-11, -3);
  ctx.lineTo(-7, -11);
  ctx.lineTo(7, -11);
  ctx.lineTo(11, -3);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Taillights (Multi-pass glow)
  ctx.fillStyle = 'rgba(239, 68, 68, 0.4)';
  ctx.fillRect(-18, 10, 12, 7);
  ctx.fillRect(6, 10, 12, 7);

  ctx.fillStyle = fistBrakeActive ? '#ff0000' : '#ef4444';
  ctx.fillRect(-16, 12, 8, 3);
  ctx.fillRect(8, 12, 8, 3);
  ctx.restore();

  // Update particles and texts
  updateAndDrawParticles();
  updateAndDrawFloatingTexts();

  // --- DRAW HUD ---
  // Health integrity bar (Left)
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(20, 20, 150, 12);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.strokeRect(20, 20, 150, 12);

  const hpGrad = ctx.createLinearGradient(20, 0, 170, 0);
  hpGrad.addColorStop(0, '#ef4444');
  hpGrad.addColorStop(0.5, '#f59e0b');
  hpGrad.addColorStop(1, '#10b981');
  ctx.fillStyle = hpGrad;
  ctx.fillRect(20, 20, (racerHealth / 100) * 150, 12);

  ctx.font = 'bold 11px "Space Grotesk", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`CAR INTEGRITY: ${racerHealth}%`, 20, 48);
  ctx.restore();

  // Speed and Score info (Right)
  ctx.save();
  ctx.font = 'bold 18px "Space Grotesk", sans-serif';
  ctx.fillStyle = '#06b6d4';
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.floor(carSpeed * 2.2)} KM/H`, CANVAS_WIDTH - 20, 35);

  ctx.font = 'bold 13px "Space Grotesk", sans-serif';
  ctx.fillStyle = '#eab308';
  ctx.fillText(`DISTANCE: ${Math.floor(racerDistance)} m`, CANVAS_WIDTH - 20, 58);

  ctx.font = 'bold 11px "Space Grotesk", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`SCORE: ${racerScore}`, CANVAS_WIDTH - 20, 78);
  ctx.restore();

  // Two Hands Not Detected Warning Overlay
  if (gameState === 'gameplay' && !isTwoHandsTracked) {
    ctx.save();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
    ctx.fillRect(40, CANVAS_HEIGHT / 2 - 25, CANVAS_WIDTH - 80, 50);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(40, CANVAS_HEIGHT / 2 - 25, CANVAS_WIDTH - 80, 50);
    
    ctx.font = 'bold 14px "Space Grotesk", sans-serif';
    ctx.fillStyle = '#ef4444';
    ctx.textAlign = 'center';
    ctx.fillText('🏎️ GUNAKAN DUA TANGAN SEBAGAI SETIR VIRTUAL (PEGANG SEJAJAR) 🏎️', CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 5);
    ctx.restore();
  }
}

// ==========================================
// 🎨 RENDER HELPERS (Puzzle Only)
// ==========================================
function drawTargetBoardGrid() {
  ctx.save();
  ctx.fillStyle = 'rgba(18, 14, 38, 0.5)';
  ctx.fillRect(BOARD_X, BOARD_Y, BOARD_SIZE, BOARD_SIZE);

  ctx.globalAlpha = 0.15;
  ctx.drawImage(
    offscreenCanvas,
    BOARD_X, BOARD_Y, BOARD_SIZE, BOARD_SIZE,
    BOARD_X, BOARD_Y, BOARD_SIZE, BOARD_SIZE
  );
  ctx.globalAlpha = 1.0;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 2;
  ctx.strokeRect(BOARD_X, BOARD_Y, BOARD_SIZE, BOARD_SIZE);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  const step = BOARD_SIZE / activeGridSize;
  for (let i = 1; i < activeGridSize; i++) {
    ctx.beginPath();
    ctx.moveTo(BOARD_X + i * step, BOARD_Y);
    ctx.lineTo(BOARD_X + i * step, BOARD_Y + BOARD_SIZE);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(BOARD_X, BOARD_Y + i * step);
    ctx.lineTo(BOARD_X + BOARD_SIZE, BOARD_Y + i * step);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPuzzlePiece(piece) {
  ctx.save();
  
  if (piece.isDragging) {
    // Standard shadow works fine here for singular dragged card
    ctx.shadowColor = 'rgba(147, 51, 234, 0.5)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
  } else if (!piece.isSnapped) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
  }

  ctx.drawImage(
    offscreenCanvas,
    piece.srcX, piece.srcY, piece.width, piece.height,
    piece.currentX, piece.currentY, piece.width, piece.height
  );

  if (piece.isSnapped) {
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.4)';
    ctx.lineWidth = 1.5;
  } else if (piece.isDragging) {
    ctx.strokeStyle = '#9333ea';
    ctx.lineWidth = 2;
  } else {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
  }
  ctx.strokeRect(piece.currentX, piece.currentY, piece.width, piece.height);
  ctx.restore();
}

function drawSkeleton(landmarks, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;

  const connections = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [0, 9], [9, 10], [10, 11], [11, 12],
    [0, 13], [13, 14], [14, 15], [15, 16],
    [0, 17], [17, 18], [18, 19], [19, 20],
    [5, 9], [9, 13], [13, 17]
  ];

  connections.forEach(([i1, i2]) => {
    const pt1 = landmarks[i1];
    const pt2 = landmarks[i2];
    ctx.beginPath();
    ctx.moveTo((1 - pt1.x) * CANVAS_WIDTH, pt1.y * CANVAS_HEIGHT);
    ctx.lineTo((1 - pt2.x) * CANVAS_WIDTH, pt2.y * CANVAS_HEIGHT);
    ctx.stroke();
  });

  landmarks.forEach((lm) => {
    const x = (1 - lm.x) * CANVAS_WIDTH;
    const y = lm.y * CANVAS_HEIGHT;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  });

  ctx.restore();
}

// --- WIN CONDITION & TURN MANAGEMENT FLOW ---
function checkWinCondition() {
  const allSnapped = puzzlePieces.every(p => p.isSnapped);
  if (allSnapped) {
    stopTimer();
    
    if (currentPlayerTurn === 1) {
      playerTimes.p1 = elapsedTime;
    } else {
      playerTimes.p2 = elapsedTime;
    }

    if (playMode === 'versus' && currentPlayerTurn === 1) {
      setTimeout(() => {
        showTransitionToPlayer2();
      }, 1000);
    } else {
      setTimeout(() => {
        showGameResult();
      }, 1000);
    }
  }
}

function showTransitionToPlayer2() {
  transitionTitle.innerText = `Giliran ${player2Name}`;
  
  let scoreDesc = '';
  if (selectedGame === 'puzzle') {
    scoreDesc = `menyelesaikan puzzle dalam waktu <strong>${formatTime(playerTimes.p1)}</strong>`;
  } else if (selectedGame === 'target') {
    scoreDesc = `mencapai skor <strong>${playerTimes.p1} Poin</strong>`;
  } else if (selectedGame === 'racer') {
    scoreDesc = `menempuh jarak sejauh <strong>${playerTimes.p1} Meter</strong>`;
  }

  transitionDesc.innerHTML = `<strong>${player1Name}</strong> ${scoreDesc}.<br><br>Sekarang giliran <strong>${player2Name}</strong> untuk bersiap di depan kamera.`;
  transitionOverlay.classList.remove('overlay-hidden');
  
  gameState = 'transitioning';
}

// Start Player 2's turn
btnStartNextTurn.addEventListener('click', () => {
  currentPlayerTurn = 2;
  currentPlayerDisplay.innerText = player2Name;
  
  transitionOverlay.classList.add('overlay-hidden');
  timerDisplay.innerText = selectedGame === 'puzzle' ? '00:00.0' : '01:00.0';
  
  if (selectedGame === 'puzzle') {
    gameState = 'pre-capture';
    puzzlePieces = [];
    draggingPiece = null;
    btnCapture.disabled = false;
    btnRestart.disabled = true;
    setStep(2);
  } else {
    startDirectGameCountdown();
  }
});

function showGameResult() {
  victoryOverlay.classList.remove('overlay-hidden');
  
  for (let i = 0; i < 3; i++) {
    setTimeout(() => {
      createSnapParticles(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
    }, i * 200);
  }

  if (playMode === 'single') {
    victoryTitle.innerText = 'Luar Biasa!';
    
    let statsDesc = '';
    if (selectedGame === 'puzzle') {
      statsDesc = `Anda berhasil menyelesaikan puzzle dalam waktu <span class="gradient-text" style="font-weight:800;">${formatTime(playerTimes.p1)}</span>!`;
    } else if (selectedGame === 'target') {
      statsDesc = `Anda berhasil mengumpulkan skor total sebesar <span class="gradient-text" style="font-weight:800;">${playerTimes.p1} Poin</span>!<br>Akurasi Tembakan: ${targetShotsFired > 0 ? Math.round((targetShotsHit / targetShotsFired) * 100) : 0}%`;
    } else if (selectedGame === 'racer') {
      statsDesc = `Anda berhasil mengemudi sejauh <span class="gradient-text" style="font-weight:800;">${playerTimes.p1} Meter</span>!<br>Skor Akhir: <span class="gradient-text" style="font-weight:800;">${racerScore} Poin</span>`;
    }
    
    victoryDesc.innerHTML = statsDesc;
    leaderboardBox.classList.add('hidden-element');
  } else {
    victoryTitle.innerText = 'Pertandingan Selesai!';
    
    // Determine winner
    let winnerText = '';
    let p1Win = false;
    let p2Win = false;
    let difference = 0;
    
    if (selectedGame === 'puzzle') {
      p1Win = playerTimes.p1 < playerTimes.p2;
      p2Win = playerTimes.p2 < playerTimes.p1;
      difference = Math.abs(playerTimes.p1 - playerTimes.p2);
    } else {
      p1Win = playerTimes.p1 > playerTimes.p2;
      p2Win = playerTimes.p2 > playerTimes.p1;
      difference = Math.abs(playerTimes.p1 - playerTimes.p2);
    }
    
    let diffStr = '';
    if (selectedGame === 'puzzle') {
      diffStr = `selisih waktu <strong>${formatTime(difference)}</strong>`;
    } else if (selectedGame === 'target') {
      diffStr = `selisih skor <strong>${difference} Poin</strong>`;
    } else if (selectedGame === 'racer') {
      diffStr = `selisih jarak <strong>${difference} Meter</strong>`;
    }
    
    if (p1Win) {
      winnerText = `👑 <strong>${player1Name}</strong> menang dengan ${diffStr}!`;
    } else if (p2Win) {
      winnerText = `👑 <strong>${player2Name}</strong> menang dengan ${diffStr}!`;
    } else {
      winnerText = `🤝 Hasil Seri! Nilai pertandingan sama persis!`;
    }
    
    victoryDesc.innerHTML = winnerText;
    leaderboardBox.classList.remove('hidden-element');

    // Populate Leaderboard rows (sorted by best time / score)
    const p1Row = leaderRowP1;
    const p2Row = leaderRowP2;

    p1Row.querySelector('.player-name').innerText = player1Name;
    p1Row.querySelector('.player-time').innerText = selectedGame === 'puzzle' ? formatTime(playerTimes.p1) : (selectedGame === 'target' ? `${playerTimes.p1} pts` : `${playerTimes.p1} m`);
    
    p2Row.querySelector('.player-name').innerText = player2Name;
    p2Row.querySelector('.player-time').innerText = selectedGame === 'puzzle' ? formatTime(playerTimes.p2) : (selectedGame === 'target' ? `${playerTimes.p2} pts` : `${playerTimes.p2} m`);

    if (p1Win) {
      p1Row.className = 'leader-row winner';
      p1Row.querySelector('.player-rank').innerText = '🏆 1st';
      p2Row.className = 'leader-row';
      p2Row.querySelector('.player-rank').innerText = '2nd';
      
      p1Row.parentNode.appendChild(p1Row);
      p1Row.parentNode.appendChild(p2Row);
    } else if (p2Win) {
      p2Row.className = 'leader-row winner';
      p2Row.querySelector('.player-rank').innerText = '🏆 1st';
      p1Row.className = 'leader-row';
      p1Row.querySelector('.player-rank').innerText = '2nd';
      
      p2Row.parentNode.appendChild(p2Row);
      p2Row.parentNode.appendChild(p1Row);
    } else {
      p1Row.className = 'leader-row';
      p1Row.querySelector('.player-rank').innerText = '1st';
      p2Row.className = 'leader-row';
      p2Row.querySelector('.player-rank').innerText = '1st';
    }
  }
}

// --- BASIC RESET AND GOTO CONTROLLERS ---
function restartGame() {
  if (playMode === 'versus') {
    currentPlayerTurn = 1;
    playerTimes = { p1: null, p2: null };
    currentPlayerDisplay.innerText = player1Name;
  }
  
  victoryOverlay.classList.add('overlay-hidden');
  transitionOverlay.classList.add('overlay-hidden');
  
  if (selectedGame === 'puzzle') {
    gameState = 'pre-capture';
    puzzlePieces = [];
    draggingPiece = null;
    btnCapture.disabled = false;
    btnRestart.disabled = true;
    timerDisplay.innerText = '00:00.0';
    setStep(2);
  } else {
    startDirectGameCountdown();
  }
}

btnCapture.addEventListener('click', triggerCaptureCountdown);
btnRestart.addEventListener('click', restartGame);
btnRestartOverlay.addEventListener('click', restartGame);

// --- START APP MAIN LOOP ---
showScreen('screen-menu');
requestAnimationFrame(runLoop);
