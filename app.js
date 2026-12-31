const $ = (selector) => document.querySelector(selector);
const menu = $("#menu");
const game = $("#game");
const result = $("#result");
const canvas = $("#gameCanvas");
const context = canvas.getContext("2d");
const palettes = [
  ["#56d36c", "#eb3d72", "#f4cf4b", "#5aa5f5", "#f57d38"],
  ["#0af0b2", "#fa3b96", "#f6ed42", "#43a0ff", "#a94bf4"],
  ["#2896ff", "#edf1f7", "#55dcec", "#7e91c9", "#ffb12d"],
  ["#20d9fb", "#4b76ff", "#f2f2f2", "#ff8131", "#f5252f"],
];
const laneKeys = ["1", "2", "3", "4", "5"];
const hitWindowMs = 150;
const travelTimeMs = 2600;
const settings = {
  offset: Number(localStorage.getItem("r2d2-offset") || 0),
  strum: localStorage.getItem("r2d2-strum") === "true",
  palette: Math.min(3, Math.max(0, Number(localStorage.getItem("r2d2-palette") || 0))),
};

let audioContext;
let audioBuffer;
let audioSource;
let chart = [];
let state = "menu";
let sourcePositionMs = 0;
let sourceStartedAt = 0;
let animationFrame = 0;
let lastFrameAt = 0;
let sustainPoints = 0;
let score = 0;
let combo = 0;
let maxCombo = 0;
let multiplier = 1;
let hits = 0;
let misses = 0;
let keyboardHeld = Array(5).fill(false);
let gamepadHeld = Array(5).fill(false);
let held = Array(5).fill(false);
let justPressed = Array(5).fill(false);
let strumHeld = false;
let strumPressed = false;
let previousGamepadStrum = false;
let hitLabelTimer;

function showScreen(name) {
  menu.hidden = name !== "menu";
  game.hidden = name !== "game";
  result.hidden = name !== "result";
}

function getAudioContext() {
  audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
  return audioContext;
}

function analyzeAudio(buffer) {
  const sampleRate = buffer.sampleRate;
  const channelCount = Math.min(buffer.numberOfChannels, 2);
  const frameSize = Math.max(256, Math.floor(sampleRate * 0.02));
  const frameCount = Math.floor(buffer.length / frameSize);
  const channels = Array.from({ length: channelCount }, (_, index) => buffer.getChannelData(index));
  const energy = new Float32Array(frameCount);

  for (let frame = 0; frame < frameCount; frame++) {
    const offset = frame * frameSize;
    let total = 0;
    for (let sample = 0; sample < frameSize; sample += 4) {
      let value = 0;
      for (let channel = 0; channel < channelCount; channel++) value += channels[channel][offset + sample] || 0;
      total += (value / channelCount) ** 2;
    }
    energy[frame] = total / Math.ceil(frameSize / 4);
  }

  const notes = [];
  let baseline = 0;
  let previousEnergy = 0;
  let lastNoteMs = -300;
  for (let frame = 1; frame < frameCount && notes.length < 500; frame++) {
    const now = energy[frame];
    const timeMs = frame * frameSize / sampleRate * 1000;
    const threshold = Math.max(baseline * 1.32, 0.000002);
    if (timeMs >= 650 && now > threshold && now > previousEnergy * 1.12 && timeMs - lastNoteMs >= 245) {
      notes.push({ time: timeMs, lane: notes.length % 5, duration: 0, hit: false, missed: false });
      lastNoteMs = timeMs;
    }
    baseline = baseline * 0.94 + now * 0.06;
    previousEnergy = now;
  }
  return notes;
}

async function loadFile(file) {
  if (!file) return;
  if (file.size > 100 * 1024 * 1024) {
    $("#songHint").textContent = "Le fichier doit faire moins de 100 Mo";
    return;
  }
  $("#analyzing").hidden = false;
  $("#analysisText").textContent = "Décodage de la musique…";
  $("#startButton").disabled = true;
  audioBuffer = undefined;
  chart = [];
  try {
    const audio = getAudioContext();
    audioBuffer = await audio.decodeAudioData(await file.arrayBuffer());
    $("#analysisText").textContent = "Détection des notes…";
    await new Promise((resolve) => requestAnimationFrame(resolve));
    chart = analyzeAudio(audioBuffer);
    $("#songName").textContent = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
    $("#songHint").textContent = chart.length >= 3
      ? `${chart.length} notes détectées`
      : "Peu de pulsations détectées — essaie une autre musique";
    $("#startButton").disabled = chart.length < 3;
  } catch (error) {
    console.error("Impossible de charger cette musique", error);
    audioBuffer = undefined;
    $("#songName").textContent = "Format audio non pris en charge";
    $("#songHint").textContent = "Choisis un autre fichier audio";
  } finally {
    $("#analyzing").hidden = true;
  }
}

function createDemo() {
  const sampleRate = 44100;
  const notes = [
    { time: 850, lane: 0, frequency: 261.63 },
    { time: 1320, lane: 0, frequency: 261.63 },
    { time: 1780, lane: 1, frequency: 293.66 },
    { time: 2200, lane: 2, frequency: 329.63 },
    { time: 2620, lane: 3, frequency: 293.66 },
    { time: 3080, lane: 2, frequency: 261.63 },
    { time: 3500, lane: 1, frequency: 329.63 },
    { time: 3940, lane: 4, frequency: 293.66 },
    { time: 4380, lane: 2, frequency: 261.63 },
  ];
  const buffer = getAudioContext().createBuffer(1, Math.ceil(sampleRate * 5.3), sampleRate);
  const samples = buffer.getChannelData(0);
  for (const note of notes) {
    const start = Math.floor(note.time * sampleRate / 1000);
    const length = Math.floor(0.24 * sampleRate);
    for (let index = 0; index < length && start + index < samples.length; index++) {
      const envelope = Math.min(1, index / 650, (length - index) / 1100);
      const time = index / sampleRate;
      samples[start + index] += envelope * 0.6 * (
        Math.sin(2 * Math.PI * note.frequency * time) +
        0.28 * Math.sin(4 * Math.PI * note.frequency * time)
      );
    }
  }
  return { buffer, notes: notes.map(({ time, lane }) => ({ time, lane, duration: 0, hit: false, missed: false })) };
}

function loadDemo() {
  const demo = createDemo();
  audioBuffer = demo.buffer;
  chart = demo.notes;
  $("#songName").textContent = "Démo — Au clair de la lune";
  $("#songHint").textContent = `${chart.length} notes · démo intégrée`;
  $("#startButton").disabled = false;
}

function setLaneSource(lane, source, isDown) {
  const wasHeld = held[lane];
  if (source === "keyboard") keyboardHeld[lane] = isDown;
  else gamepadHeld[lane] = isDown;
  held[lane] = keyboardHeld[lane] || gamepadHeld[lane];
  if (!wasHeld && held[lane]) justPressed[lane] = true;
}

function updateGamepad() {
  const pads = navigator.getGamepads?.() || [];
  let strumNow = false;
  for (const pad of pads) {
    if (!pad) continue;
    for (let lane = 0; lane < 5; lane++) {
      setLaneSource(lane, "gamepad", Boolean(pad.buttons[lane]?.pressed));
    }
    strumNow ||= Boolean(pad.buttons[6]?.pressed || pad.buttons[7]?.pressed || pad.buttons[12]?.pressed || pad.buttons[13]?.pressed);
  }
  if (strumNow && !previousGamepadStrum) strumPressed = true;
  previousGamepadStrum = strumNow;
}

function audioElapsedMs() {
  return sourcePositionMs + (audioContext.currentTime - sourceStartedAt) * 1000;
}

function songPositionMs() {
  return audioElapsedMs() - settings.offset;
}

function playFrom(positionMs) {
  const source = audioContext.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(audioContext.destination);
  source.onended = () => {
    if (audioSource === source && state === "playing") finishGame();
  };
  audioSource = source;
  sourcePositionMs = positionMs;
  sourceStartedAt = audioContext.currentTime;
  source.start(0, positionMs / 1000);
}

async function startGame() {
  if (!audioBuffer || chart.length < 3) return;
  const audio = getAudioContext();
  await audio.resume();
  state = "playing";
  score = combo = maxCombo = hits = misses = 0;
  multiplier = 1;
  sustainPoints = 0;
  chart = chart.map((note) => ({ ...note, hit: false, missed: false }));
  keyboardHeld.fill(false);
  gamepadHeld.fill(false);
  held.fill(false);
  justPressed.fill(false);
  strumPressed = false;
  previousGamepadStrum = false;
  showScreen("game");
  $("#pauseButton").textContent = "Ⅱ";
  resizeCanvas();
  playFrom(0);
  lastFrameAt = audio.currentTime;
  updateHud();
  cancelAnimationFrame(animationFrame);
  animationFrame = requestAnimationFrame(gameLoop);
}

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(bounds.width * scale);
  canvas.height = Math.round(bounds.height * scale);
  context.setTransform(scale, 0, 0, scale, 0, 0);
}

function gameLoop() {
  if (state !== "playing") return;
  updateGamepad();
  const now = audioContext.currentTime;
  const deltaMs = Math.min(80, Math.max(0, (now - lastFrameAt) * 1000));
  lastFrameAt = now;
  const songMs = songPositionMs();
  const inputs = justPressed;
  const strummed = strumPressed;
  justPressed = Array(5).fill(false);
  strumPressed = false;

  for (const note of chart) {
    if (note.hit || note.missed) continue;
    if (songMs > note.time + hitWindowMs) {
      note.missed = true;
      misses++;
      combo = 0;
      multiplier = 1;
      showHit("MISS", "#eb3d72");
      continue;
    }
    const inputMatches = settings.strum ? strummed && held[note.lane] : inputs[note.lane];
    if (inputMatches && Math.abs(note.time - songMs) <= hitWindowMs) judgeNote(note, Math.abs(note.time - songMs));
  }

  for (const note of chart) {
    if (note.hit && note.duration > 0 && held[note.lane] && songMs >= note.time && songMs <= note.time + note.duration) {
      sustainPoints += deltaMs * 0.08 * multiplier;
    }
  }
  if (sustainPoints >= 1) {
    const points = Math.floor(sustainPoints);
    score += points;
    sustainPoints -= points;
  }

  drawBoard(songMs);
  updateHud();
  animationFrame = requestAnimationFrame(gameLoop);
}

function judgeNote(note, errorMs) {
  note.hit = true;
  hits++;
  combo++;
  maxCombo = Math.max(maxCombo, combo);
  multiplier = Math.min(4, 1 + Math.floor(combo / 10));
  const tier = errorMs <= 22 ? 3 : errorMs <= 55 ? 2 : errorMs <= 100 ? 1 : 0;
  score += [40, 80, 150, 250][tier] * multiplier;
  showHit(["OK", "GOOD", "GREAT", "PERFECT"][tier], palettes[settings.palette][note.lane]);
}

function showHit(text, color) {
  const label = $("#hitLabel");
  label.textContent = text;
  label.style.color = color;
  label.classList.add("visible");
  clearTimeout(hitLabelTimer);
  hitLabelTimer = setTimeout(() => label.classList.remove("visible"), 180);
}

function drawBoard(songMs) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#090711";
  context.fillRect(0, 0, width, height);
  const laneWidth = Math.min(116, width * 0.16);
  const boardWidth = laneWidth * 5;
  const left = (width - boardWidth) / 2;
  const touchLayout = matchMedia("(max-width: 850px), (pointer: coarse)").matches;
  const hitY = height * (touchLayout ? 0.68 : 0.82);
  const colors = palettes[settings.palette];

  context.fillStyle = "#15111e";
  context.fillRect(left - 12, 0, boardWidth + 24, height);
  for (let lane = 0; lane < 5; lane++) {
    const x = left + lane * laneWidth;
    context.fillStyle = lane % 2 ? "rgba(255,255,255,.018)" : "rgba(255,255,255,.032)";
    context.fillRect(x, 0, laneWidth, height);
    context.strokeStyle = "rgba(255,255,255,.08)";
    context.beginPath();
    context.moveTo(x + laneWidth, 0);
    context.lineTo(x + laneWidth, height);
    context.stroke();
    context.fillStyle = held[lane] ? colors[lane] : "rgba(255,255,255,.09)";
    context.beginPath();
    context.roundRect(x + laneWidth * 0.18, hitY - 25, laneWidth * 0.64, 50, 10);
    context.fill();
  }
  context.strokeStyle = "rgba(255,255,255,.30)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(left, hitY);
  context.lineTo(left + boardWidth, hitY);
  context.stroke();

  for (const note of chart) {
    if (note.hit || note.missed) continue;
    const remaining = note.time - songMs;
    if (remaining < -hitWindowMs || remaining > travelTimeMs) continue;
    const y = hitY - remaining / travelTimeMs * (hitY - 68);
    const lane = note.lane;
    const x = left + lane * laneWidth + laneWidth * 0.15;
    context.shadowBlur = 18;
    context.shadowColor = colors[lane];
    context.fillStyle = colors[lane];
    context.beginPath();
    context.roundRect(x, y - 20, laneWidth * 0.70, 40, 10);
    context.fill();
    context.shadowBlur = 0;
  }
}

function updateHud() {
  $("#score").textContent = score.toLocaleString("fr-FR");
  $("#combo").textContent = `${combo}×`;
  $("#multiplier").textContent = `x${multiplier}`;
}

function finishGame() {
  if (state !== "playing") return;
  state = "result";
  cancelAnimationFrame(animationFrame);
  $("#pauseButton").hidden = true;
  const accuracy = chart.length ? Math.round(hits / chart.length * 100) : 0;
  $("#resultTitle").textContent = accuracy >= 90 ? "Legendary!" : accuracy >= 70 ? "Nice run!" : "Keep going!";
  $("#finalScore").textContent = score.toLocaleString("fr-FR");
  $("#accuracy").textContent = `${accuracy}%`;
  $("#maxCombo").textContent = maxCombo;
  showScreen("result");
}

function togglePause() {
  if (state === "playing") {
    sourcePositionMs = audioElapsedMs();
    state = "paused";
    audioSource.stop();
    $("#pauseButton").textContent = "▶";
    cancelAnimationFrame(animationFrame);
    return;
  }
  if (state === "paused") {
    state = "playing";
    playFrom(sourcePositionMs);
    lastFrameAt = audioContext.currentTime;
    $("#pauseButton").textContent = "Ⅱ";
    animationFrame = requestAnimationFrame(gameLoop);
  }
}

function setupTouchControls() {
  const container = $("#touchControls");
  for (let lane = 0; lane < 5; lane++) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "touch-lane";
    button.dataset.lane = String(lane);
    button.style.setProperty("--lane-color", palettes[settings.palette][lane]);
    button.setAttribute("aria-label", `Frette ${lane + 1}`);
    button.textContent = String(lane + 1);
    container.append(button);
  }
  const strum = document.createElement("button");
  strum.type = "button";
  strum.className = "touch-strum";
  strum.dataset.strum = "true";
  strum.setAttribute("aria-label", "Gratter");
  strum.textContent = "↕";
  container.append(strum);
  container.addEventListener("pointerdown", (event) => {
    const target = event.target.closest("button");
    if (!target || state !== "playing") return;
    event.preventDefault();
    target.setPointerCapture(event.pointerId);
    if (target.dataset.lane !== undefined) setLaneSource(Number(target.dataset.lane), "keyboard", true);
    if (target.dataset.strum) strumPressed = true;
  });
  const release = (event) => {
    const target = event.target.closest("button");
    if (!target) return;
    if (target.dataset.lane !== undefined) setLaneSource(Number(target.dataset.lane), "keyboard", false);
  };
  container.addEventListener("pointerup", release);
  container.addEventListener("pointercancel", release);
}

window.addEventListener("keydown", (event) => {
  if (state !== "playing") return;
  const lane = laneKeys.indexOf(event.key);
  if (lane >= 0) {
    event.preventDefault();
    setLaneSource(lane, "keyboard", true);
  }
  if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
    strumHeld = true;
    strumPressed = true;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    togglePause();
  }
});
window.addEventListener("keyup", (event) => {
  const lane = laneKeys.indexOf(event.key);
  if (lane >= 0) setLaneSource(lane, "keyboard", false);
  if (event.key === "Enter" || event.key === " ") strumHeld = false;
});
window.addEventListener("blur", () => {
  keyboardHeld.fill(false);
  gamepadHeld.fill(false);
  held.fill(false);
  if (state === "playing") togglePause();
});
window.addEventListener("resize", () => {
  if (state === "playing") resizeCanvas();
});

$("#audioFile").addEventListener("change", (event) => loadFile(event.target.files[0]));
const uploadZone = $("#uploadZone");
for (const name of ["dragenter", "dragover"]) {
  uploadZone.addEventListener(name, (event) => {
    event.preventDefault();
    uploadZone.classList.add("dragging");
  });
}
for (const name of ["dragleave", "drop"]) {
  uploadZone.addEventListener(name, (event) => {
    event.preventDefault();
    uploadZone.classList.remove("dragging");
  });
}
uploadZone.addEventListener("drop", (event) => {
  event.preventDefault();
  loadFile(event.dataTransfer.files[0]);
});
$("#demoButton").addEventListener("click", loadDemo);
$("#startButton").addEventListener("click", startGame);
$("#replayButton").addEventListener("click", startGame);
$("#menuButton").addEventListener("click", () => {
  audioSource?.stop();
  state = "menu";
  $("#pauseButton").hidden = true;
  showScreen("menu");
});
$("#pauseButton").addEventListener("click", togglePause);
$("#settingsButton").addEventListener("click", () => {
  $("#offsetInput").value = settings.offset;
  $("#offsetOutput").textContent = `${settings.offset} ms`;
  $("#strumInput").checked = settings.strum;
  $("#paletteInput").value = settings.palette;
  $("#settingsDialog").showModal();
});
$("#offsetInput").addEventListener("input", (event) => {
  settings.offset = Number(event.target.value);
  $("#offsetOutput").textContent = `${settings.offset} ms`;
  localStorage.setItem("r2d2-offset", String(settings.offset));
});
$("#strumInput").addEventListener("change", (event) => {
  settings.strum = event.target.checked;
  localStorage.setItem("r2d2-strum", String(settings.strum));
});
$("#paletteInput").addEventListener("change", (event) => {
  settings.palette = Number(event.target.value);
  localStorage.setItem("r2d2-palette", String(settings.palette));
  for (const button of $("#touchControls").querySelectorAll(".touch-lane")) {
    button.style.setProperty("--lane-color", palettes[settings.palette][Number(button.dataset.lane)]);
  }
});
setupTouchControls();
