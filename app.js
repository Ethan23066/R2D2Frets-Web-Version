const $ = (selector) => document.querySelector(selector);
const menu = $("#menu");
const game = $("#game");
const result = $("#result");
const canvas = $("#gameCanvas");
const context = canvas.getContext("2d");
const palettes = [
  ["#26d94f", "#e62f37", "#f4d322", "#2678ed", "#f0782b"],
  ["#18f2b0", "#f92e92", "#f6eb28", "#328fff", "#ae42f5"],
  ["#258cf2", "#edf1f7", "#27cde0", "#798ecb", "#ffb128"],
  ["#18d9f5", "#4074f5", "#f4f4f4", "#ff7b32", "#f12734"],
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
let pointerHeld = Array(5).fill(false);
let held = Array(5).fill(false);
let justPressed = Array(5).fill(false);
let strumPressed = false;
let previousGamepadStrum = false;
let hitLabelTimer;
const activePointers = new Map();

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
  else if (source === "gamepad") gamepadHeld[lane] = isDown;
  else pointerHeld[lane] = isDown;
  held[lane] = keyboardHeld[lane] || gamepadHeld[lane] || pointerHeld[lane];
  const control = document.querySelector(`#touchControls [data-lane="${lane}"]`);
  control?.setAttribute("aria-pressed", String(held[lane]));
  if (!wasHeld && held[lane]) justPressed[lane] = true;
}

function updateGamepad() {
  const pads = Array.from(navigator.getGamepads?.() || []).filter(Boolean);
  const padLanes = Array(5).fill(false);
  let strumNow = false;
  for (const pad of pads) {
    for (let lane = 0; lane < 5; lane++) padLanes[lane] ||= Boolean(pad.buttons[lane]?.pressed);
    strumNow ||= Boolean(pad.buttons[6]?.pressed || pad.buttons[7]?.pressed || pad.buttons[12]?.pressed || pad.buttons[13]?.pressed);
  }
  for (let lane = 0; lane < 5; lane++) setLaneSource(lane, "gamepad", padLanes[lane]);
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
  pointerHeld.fill(false);
  held.fill(false);
  justPressed.fill(false);
  activePointers.clear();
  strumPressed = false;
  previousGamepadStrum = false;
  showScreen("game");
  $("#pauseButton").hidden = false;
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
      showHit("MISS", "#e62f37");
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

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function deckWidthAt(y, horizon, hitY, width) {
  const progress = clamp((y - horizon) / (hitY - horizon), 0, 1);
  return width * (0.32 + progress * 0.56);
}

function traceDeckPath(centerX, horizon, hitY, width) {
  const top = deckWidthAt(horizon, horizon, hitY, width);
  const bottom = deckWidthAt(hitY, horizon, hitY, width);
  context.beginPath();
  context.moveTo(centerX - top / 2, horizon);
  context.lineTo(centerX + top / 2, horizon);
  context.lineTo(centerX + bottom / 2, hitY);
  context.lineTo(centerX - bottom / 2, hitY);
  context.closePath();
}

function drawBoard(songMs) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const now = audioContext.currentTime;
  context.clearRect(0, 0, width, height);
  const background = context.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, "#111720");
  background.addColorStop(0.5, "#080b11");
  background.addColorStop(1, "#050609");
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);

  const touchLayout = matchMedia("(max-width: 850px), (any-pointer: coarse)").matches;
  const centerX = width * 0.5;
  const horizon = height * 0.12;
  const hitY = height * (touchLayout ? 0.65 : 0.80);
  const colors = palettes[settings.palette];

  const ambient = context.createRadialGradient(centerX, horizon, 0, centerX, horizon, width * 0.62);
  ambient.addColorStop(0, "rgba(52,126,180,.14)");
  ambient.addColorStop(1, "rgba(4,7,12,0)");
  context.fillStyle = ambient;
  context.fillRect(0, 0, width, height);

  for (let bar = 0; bar < 26; bar++) {
    const barWidth = width / 26;
    const wave = 0.25 + 0.75 * Math.abs(Math.sin(now * 3.2 + bar * 0.55) * Math.cos(now * 1.9 - bar * 0.3));
    const barHeight = (18 + wave * 52) * (touchLayout ? 0.55 : 1);
    const color = colors[bar % 5];
    context.fillStyle = `${color}22`;
    context.fillRect(bar * barWidth + 2, height - barHeight, Math.max(1, barWidth - 4), barHeight);
  }

  context.save();
  context.shadowColor = "rgba(0,0,0,.65)";
  context.shadowBlur = 28;
  context.fillStyle = "#090c12";
  traceDeckPath(centerX, horizon, hitY, width);
  context.fill();
  context.restore();

  const deckFill = context.createLinearGradient(0, horizon, 0, hitY);
  deckFill.addColorStop(0, "#111722");
  deckFill.addColorStop(1, "#1a1d24");
  context.fillStyle = deckFill;
  traceDeckPath(centerX, horizon, hitY, width);
  context.fill();

  const upperWidth = deckWidthAt(horizon, horizon, hitY, width);
  const lowerWidth = deckWidthAt(hitY, horizon, hitY, width);
  context.strokeStyle = "rgba(220,225,235,.42)";
  context.lineWidth = touchLayout ? 2 : 3;
  context.beginPath();
  context.moveTo(centerX - upperWidth / 2, horizon);
  context.lineTo(centerX - lowerWidth / 2, hitY + 2);
  context.moveTo(centerX + upperWidth / 2, horizon);
  context.lineTo(centerX + lowerWidth / 2, hitY + 2);
  context.stroke();

  for (let lane = 0; lane <= 5; lane++) {
    const fraction = lane / 5 - 0.5;
    context.strokeStyle = lane === 0 || lane === 5 ? "rgba(204,210,220,.24)" : "rgba(190,198,212,.23)";
    context.lineWidth = lane === 0 || lane === 5 ? 2 : 1;
    context.beginPath();
    context.moveTo(centerX + fraction * upperWidth, horizon);
    context.lineTo(centerX + fraction * lowerWidth, hitY);
    context.stroke();
  }

  const gridPhase = ((songMs % 720) + 720) % 720 / 720;
  for (let index = 0; index < 13; index++) {
    const progress = (index + gridPhase) / 13;
    if (progress > 1) continue;
    const y = horizon + progress * (hitY - horizon);
    const halfWidth = deckWidthAt(y, horizon, hitY, width) / 2;
    context.strokeStyle = progress > 0.94 ? "rgba(245,198,48,.65)" : "rgba(183,195,211,.18)";
    context.lineWidth = progress > 0.94 ? 2 : 1;
    context.beginPath();
    context.moveTo(centerX - halfWidth, y);
    context.lineTo(centerX + halfWidth, y);
    context.stroke();
  }

  for (const note of chart) {
    if (note.hit || note.missed) continue;
    const remaining = note.time - songMs;
    if (remaining < -hitWindowMs || remaining > travelTimeMs) continue;
    const progress = clamp(1 - remaining / travelTimeMs, 0, 1);
    const y = horizon + progress * (hitY - horizon);
    const laneWidth = deckWidthAt(y, horizon, hitY, width) / 5;
    const laneCenter = centerX + ((note.lane + 0.5) / 5 - 0.5) * deckWidthAt(y, horizon, hitY, width);
    const gemWidth = laneWidth * 0.72;
    const gemHeight = 17 + progress * 18;
    const color = colors[note.lane];

    context.save();
    context.shadowColor = color;
    context.shadowBlur = 18 * (0.65 + progress * 0.35);
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(laneCenter - gemWidth / 2, y - gemHeight / 2, gemWidth, gemHeight, 7);
    context.fill();
    context.shadowBlur = 0;
    context.fillStyle = "rgba(255,255,255,.82)";
    context.fillRect(laneCenter - gemWidth * 0.32, y - gemHeight * 0.35, gemWidth * 0.64, Math.max(2, gemHeight * 0.12));
    context.restore();
  }

  for (let lane = 0; lane < 5; lane++) {
    const laneWidth = lowerWidth / 5;
    const laneCenter = centerX + ((lane + 0.5) / 5 - 0.5) * lowerWidth;
    const padWidth = laneWidth * 0.72;
    const padHeight = touchLayout ? 24 : 34;
    context.save();
    context.shadowColor = colors[lane];
    context.shadowBlur = held[lane] ? 22 : 8;
    context.fillStyle = colors[lane];
    context.globalAlpha = held[lane] ? 1 : 0.62;
    context.beginPath();
    context.roundRect(laneCenter - padWidth / 2, hitY - padHeight / 2, padWidth, padHeight, 8);
    context.fill();
    context.globalAlpha = 1;
    context.fillStyle = "rgba(255,255,255,.84)";
    context.fillRect(laneCenter - padWidth * 0.34, hitY - padHeight * 0.30, padWidth * 0.68, 2);
    context.restore();
  }

  context.strokeStyle = "rgba(255,255,255,.9)";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(centerX - lowerWidth / 2, hitY);
  context.lineTo(centerX + lowerWidth / 2, hitY);
  context.stroke();

  const progress = clamp(songMs / Math.max(1, audioBuffer.duration * 1000), 0, 1);
  context.fillStyle = "rgba(185,196,211,.22)";
  context.fillRect(0, 4, width, 3);
  context.fillStyle = "#35c8f2";
  context.fillRect(0, 4, width * progress, 3);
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
    button.setAttribute("aria-pressed", "false");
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

  const releasePointer = (pointerId) => {
    if (!activePointers.has(pointerId)) return;
    const lane = activePointers.get(pointerId);
    activePointers.delete(pointerId);
    if (lane === "strum") {
      strum.setAttribute("aria-pressed", String(Array.from(activePointers.values()).includes("strum")));
      return;
    }
    const laneStillPressed = Array.from(activePointers.values()).includes(lane);
    setLaneSource(lane, "pointer", laneStillPressed);
  };

  container.addEventListener("pointerdown", (event) => {
    const target = event.target.closest("button");
    if (!target || state !== "playing" || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    if (target.dataset.lane !== undefined) {
      const lane = Number(target.dataset.lane);
      activePointers.set(event.pointerId, lane);
      setLaneSource(lane, "pointer", true);
    }
    if (target.dataset.strum) {
      activePointers.set(event.pointerId, "strum");
      target.setAttribute("aria-pressed", "true");
      strumPressed = true;
    }
  });

  window.addEventListener("pointerup", (event) => releasePointer(event.pointerId));
  window.addEventListener("pointercancel", (event) => releasePointer(event.pointerId));

  if (!("PointerEvent" in window)) {
    container.addEventListener("touchstart", (event) => {
      if (state !== "playing") return;
      event.preventDefault();
      for (const touch of event.changedTouches) {
        const target = document.elementFromPoint(touch.clientX, touch.clientY)?.closest("button");
        if (target?.dataset.lane !== undefined) {
          const lane = Number(target.dataset.lane);
          const touchId = `touch-${touch.identifier}`;
          activePointers.set(touchId, lane);
          setLaneSource(lane, "pointer", true);
        }
        if (target?.dataset.strum) {
          activePointers.set(`touch-${touch.identifier}`, "strum");
          target.setAttribute("aria-pressed", "true");
          strumPressed = true;
        }
      }
    }, { passive: false });

    const releaseTouch = (event) => {
      for (const touch of event.changedTouches) releasePointer(`touch-${touch.identifier}`);
    };
    window.addEventListener("touchend", releaseTouch);
    window.addEventListener("touchcancel", releaseTouch);
  }
}

window.addEventListener("keydown", (event) => {
  if (state !== "playing") return;
  const lane = laneKeys.indexOf(event.key);
  if (lane >= 0) {
    event.preventDefault();
    setLaneSource(lane, "keyboard", true);
  }
  if ((event.key === "Enter" || event.key === " ") && !event.repeat) strumPressed = true;
  if (event.key === "Escape") {
    event.preventDefault();
    togglePause();
  }
});
window.addEventListener("keyup", (event) => {
  const lane = laneKeys.indexOf(event.key);
  if (lane >= 0) setLaneSource(lane, "keyboard", false);
});
window.addEventListener("blur", () => {
  keyboardHeld.fill(false);
  gamepadHeld.fill(false);
  pointerHeld.fill(false);
  held.fill(false);
  activePointers.clear();
  for (const button of $("#touchControls").querySelectorAll("button")) button.setAttribute("aria-pressed", "false");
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
