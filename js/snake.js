(() => {
  "use strict";
  // Snake game page logic.

  const STORAGE_KEY = "shako-snake-settings-v1";
  const BEST_KEY = "shako-snake-best-v1";
  const defaults = { mode: "classic", speed: "normal", grid: "20", skin: "neon", food: "apple", board: "midnight", appearance: "auto", sound: true };
  let settings = { ...defaults };
  try { settings = { ...defaults, ...JSON.parse(localStorage.getItem(STORAGE_KEY)) }; } catch (_) { /* use defaults */ }

  const canvas = document.getElementById("game-board");
  const ctx = canvas.getContext("2d");
  const boardWrap = document.getElementById("board-wrap");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best-score");
  const modeLabel = document.getElementById("mode-label");
  const screen = document.getElementById("game-screen");
  const screenEyebrow = document.getElementById("screen-eyebrow");
  const screenTitle = document.getElementById("screen-title");
  const screenText = document.getElementById("screen-text");
  const startButton = document.getElementById("start-button");
  const pauseButton = document.getElementById("pause-button");
  const dialog = document.getElementById("settings-dialog");
  const settingsButton = document.getElementById("settings-button");
  const volumeButton = document.getElementById("volume-button");
  const settingInputs = Object.fromEntries(Object.keys(defaults).map((key) => [key, document.getElementById(`setting-${key}`)]));

  const palettes = {
    midnight: { bg: "#222222", grid: "rgba(255,255,255,.055)", border: "rgba(255,255,255,.10)" },
    paper: { bg: "#393939", grid: "rgba(255,255,255,.06)", border: "rgba(255,255,255,.11)" },
    forest: { bg: "#151515", grid: "rgba(0,255,30,.075)", border: "rgba(0,255,30,.13)" },
  };
  const skins = {
    neon: ["#00ff1e", "#fa5b0f", "#ec1839", "#1854b4", "#f021b2"],
    sunset: ["#fa5b0f", "#ec1839", "#f021b2", "#1854b4", "#00ff1e"],
    ocean: ["#1854b4", "#00ff1e", "#f021b2", "#ec1839", "#fa5b0f"],
  };
  const speeds = { slow: 175, normal: 125, fast: 88, ultra: 52 };
  const directionKeys = {
    ArrowUp: { x: 0, y: -1 }, w: { x: 0, y: -1 }, W: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 }, s: { x: 0, y: 1 }, S: { x: 0, y: 1 },
    ArrowLeft: { x: -1, y: 0 }, a: { x: -1, y: 0 }, A: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 }, d: { x: 1, y: 0 }, D: { x: 1, y: 0 },
  };
  let state = "menu";
  let snake = [];
  let previousSnake = [];
  let direction = { x: 1, y: 0 };
  let turnQueue = [];
  let food = null;
  let obstacles = [];
  let score = 0;
  let best = Number(localStorage.getItem(BEST_KEY)) || 0;
  let accumulator = 0;
  let animationFrame = 0;
  let lastFrame = performance.now();
  const boardLayer = document.createElement("canvas");
  const boardLayerCtx = boardLayer.getContext("2d");
  let boardLayerKey = "";
  let boardLayerDirty = true;
  const renderPoints = [];
  let foodPulse = 0;
  let flash = 0;
  let audioContext = null;
  let activeKeySound = null;
  let countdownTimer = 0;
  let hissUntil = 0;
  let nextHissAt = 0;
  let touchStart = null;

  function applyAppearance() {
    const light = settings.appearance === "light" || (settings.appearance === "auto" && matchMedia("(prefers-color-scheme: light)").matches);
    document.body.classList.toggle("light", light);
  }
  function saveSettings() { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); }
  function updateVolumeButton() {
    const muted = !settings.sound;
    volumeButton.classList.toggle("muted", muted);
    volumeButton.setAttribute("aria-pressed", String(!muted));
    volumeButton.setAttribute("aria-label", muted ? "Turn on sound effects" : "Mute sound effects");
  }
  function toggleSound() { settings.sound = !settings.sound; saveSettings(); updateVolumeButton(); }
  function setBest(value) { best = Math.max(best, value); localStorage.setItem(BEST_KEY, String(best)); bestEl.textContent = best; }
  function updateHud() { scoreEl.textContent = score; bestEl.textContent = best; modeLabel.textContent = `${settings.mode[0].toUpperCase()}${settings.mode.slice(1)} mode`; }
  function grid() { return Number(settings.grid); }
  function stepTime() { return settings.mode === "endless" ? speeds[settings.speed] : Math.max(settings.speed === "ultra" ? 36 : 52, speeds[settings.speed] - Math.floor(score / 4) * 4); }
  function isWrapMode() { return settings.mode === "borderless"; }

  function showScreen(eyebrow, title, text, buttonText) {
    screenEyebrow.textContent = eyebrow;
    screenTitle.textContent = title;
    screenText.textContent = text;
    startButton.textContent = buttonText;
    screen.classList.remove("hidden");
  }
  function hideScreen() { screen.classList.add("hidden"); }
  function resetGame() {
    const mid = Math.floor(grid() / 2);
    snake = [{ x: mid, y: mid }, { x: mid - 1, y: mid }, { x: mid - 2, y: mid }];
    previousSnake = snake.map((part) => ({ ...part }));
    direction = { x: 1, y: 0 };
    turnQueue = [];
    score = 0; obstacles = []; foodPulse = 0; flash = 0;
    boardLayerDirty = true;
    hissUntil = 0; nextHissAt = 0;
    spawnFood(); updateHud();
  }
  function startGame(skipCountdown = false) {
    if (state === "countdown") return;
    clearTimeout(countdownTimer);
    resetGame();
    if (skipCountdown) {
      state = "playing"; accumulator = 0; lastFrame = performance.now(); nextHissAt = lastFrame + 8000 + Math.random() * 10000;
      pauseButton.disabled = false; pauseButton.textContent = "Pause"; hideScreen(); sound("start"); return;
    }
    state = "countdown"; pauseButton.disabled = true;
    let count = 3;
    const tick = () => {
      screenEyebrow.textContent = count ? "Get ready" : "";
      screenTitle.textContent = count ? String(count) : "GO!";
      screenText.textContent = count ? "" : "";
      startButton.hidden = true;
      document.getElementById("key-hint").hidden = true;
      screen.classList.remove("hidden"); screen.classList.add("countdown");
      if (count-- > 0) { countdownTimer = window.setTimeout(tick, 1000); return; }
      countdownTimer = window.setTimeout(() => {
        state = "playing"; accumulator = 0; lastFrame = performance.now(); nextHissAt = lastFrame + 8000 + Math.random() * 10000; pauseButton.disabled = false; pauseButton.textContent = "Pause";
        screen.classList.remove("countdown"); hideScreen(); startButton.hidden = false; document.getElementById("key-hint").hidden = false; sound("start");
      }, 550);
    };
    tick();
  }
  function pauseGame() {
    if (state !== "playing") return;
    state = "paused"; pauseButton.textContent = "Resume";
    showScreen("Paused", "Take a breath.", "Your snake is waiting exactly where you left it.", "Resume");
  }
  function resumeGame() {
    if (state !== "paused") return;
    state = "playing"; accumulator = 0; lastFrame = performance.now(); pauseButton.textContent = "Pause"; hideScreen();
  }
  function endGame(reason = "You ran into something") {
    state = "over"; pauseButton.disabled = true; setBest(score); sound("gameover");
    showScreen("Game over", reason, `Final score: ${score}${score === best && score > 0 ? " · New best!" : ""}`, "Play again");
  }
  function cellIsTaken(x, y) { return snake.some((part) => part.x === x && part.y === y) || obstacles.some((part) => part.x === x && part.y === y); }
  function spawnFood() {
    const open = [];
    for (let y = 0; y < grid(); y++) for (let x = 0; x < grid(); x++) if (!cellIsTaken(x, y)) open.push({ x, y });
    if (!open.length) { endGame("You filled the board!"); return; }
    food = open[Math.floor(Math.random() * open.length)]; foodPulse = 0;
  }
  function addChallengeObstacle() {
    const open = [];
    for (let y = 1; y < grid() - 1; y++) for (let x = 1; x < grid() - 1; x++) {
      const distance = Math.abs(x - snake[0].x) + Math.abs(y - snake[0].y);
      if (!cellIsTaken(x, y) && !(food.x === x && food.y === y) && distance > 5) open.push({ x, y });
    }
    if (open.length) { obstacles.push(open[Math.floor(Math.random() * open.length)]); boardLayerDirty = true; }
  }
  function move() {
    previousSnake = snake.map((part) => ({ ...part }));
    const nextDirection = turnQueue.shift() || direction;
    direction = nextDirection;
    let head = { x: snake[0].x + direction.x, y: snake[0].y + direction.y };
    if (isWrapMode()) { head.x = (head.x + grid()) % grid(); head.y = (head.y + grid()) % grid(); }
    else if (head.x < 0 || head.y < 0 || head.x >= grid() || head.y >= grid()) { endGame("The wall got you"); return; }
    const eats = food && head.x === food.x && head.y === food.y;
    const body = eats ? snake : snake.slice(0, -1);
    if (body.some((part) => part.x === head.x && part.y === head.y) || obstacles.some((part) => part.x === head.x && part.y === head.y)) { endGame("You tied yourself in a knot"); return; }
    snake.unshift(head); if (!eats) snake.pop();
    if (eats) { score++; flash = 1; setBest(score); sound("eat"); if (settings.mode === "challenge" && score % 5 === 0) addChallengeObstacle(); spawnFood(); updateHud(); }
  }
  function setDirection(next, instant = false) {
    if (state === "menu" || state === "over") startGame(true);
    if (state === "countdown") return;
    if (state === "paused") return;
    const latestDirection = turnQueue[turnQueue.length - 1] || direction;
    if (
      (next.x === -latestDirection.x && next.y === -latestDirection.y) ||
      (next.x === latestDirection.x && next.y === latestDirection.y) ||
      turnQueue.length === 2
    ) return;
    turnQueue.push(next);
    if (instant && state === "playing") {
      move();
      accumulator = 0;
    }
  }
  function roundedRectPath(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }
  function roundedRect(x, y, width, height, radius) { roundedRectPath(ctx, x, y, width, height, radius); }
  function drawBoardLayer(n, cell, palette) {
    const key = `${settings.board}|${n}`;
    if (!boardLayerDirty && key === boardLayerKey) return;
    boardLayerDirty = false; boardLayerKey = key; boardLayer.width = 600; boardLayer.height = 600;
    boardLayerCtx.fillStyle = palette.bg; boardLayerCtx.fillRect(0, 0, 600, 600);
    boardLayerCtx.strokeStyle = palette.grid; boardLayerCtx.lineWidth = 1; boardLayerCtx.beginPath();
    for (let i = 1; i < n; i++) { const p = i * cell; boardLayerCtx.moveTo(p, 0); boardLayerCtx.lineTo(p, 600); boardLayerCtx.moveTo(0, p); boardLayerCtx.lineTo(600, p); }
    boardLayerCtx.stroke();
    boardLayerCtx.fillStyle = "rgba(255,255,255,.19)";
    obstacles.forEach((item) => { roundedRectPath(boardLayerCtx, item.x * cell + cell * .22, item.y * cell + cell * .22, cell * .56, cell * .56, cell * .14); boardLayerCtx.fill(); });
  }
  function render(now) {
    const delta = Math.min(now - lastFrame, 250); lastFrame = now;
    if (state === "playing") {
      accumulator += delta;
      let updates = 0;
      while (accumulator >= stepTime() && updates < 5 && state === "playing") {
        const interval = stepTime();
        move();
        accumulator -= interval;
        updates++;
      }
      if (updates === 5) accumulator = 0;
    }
    foodPulse = Math.min(1, foodPulse + delta / 250); flash = Math.max(0, flash - delta / 260);
    const size = 600; const n = grid(); const cell = size / n; const palette = palettes[settings.board];
    drawBoardLayer(n, cell, palette);
    ctx.clearRect(0, 0, size, size); ctx.drawImage(boardLayer, 0, 0);
    if (flash) { ctx.fillStyle = `rgba(255,255,255,${flash * .08})`; ctx.fillRect(0, 0, size, size); }
    drawFood(cell);
    // Every legal move uses the same fixed-timestep interpolation. A turn changes only
    // its target cell; no rotation, transition, or turn-specific redraw is involved.
    const progress = state === "playing" ? Math.min(1, accumulator / stepTime()) : 1;
    if (state === "playing" && now >= nextHissAt) { hissUntil = now + 280; nextHissAt = now + 8000 + Math.random() * 10000; }
    const colors = skins[settings.skin];
    renderPoints.length = snake.length;
    for (let index = 0; index < snake.length; index++) {
      const part = snake[index];
      const prior = previousSnake[index] || previousSnake[previousSnake.length - 1] || part;
      const point = renderPoints[index] || (renderPoints[index] = { x: 0, y: 0 });
      point.x = (prior.x + (part.x - prior.x) * progress) * cell + cell / 2;
      point.y = (prior.y + (part.y - prior.y) * progress) * cell + cell / 2;
    }
    // A broad, rounded under-stroke keeps every segment seamlessly connected.
    ctx.beginPath();
    for (let index = 0; index < renderPoints.length; index++) { const point = renderPoints[index]; index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y); }
    ctx.strokeStyle = colors[0]; ctx.lineWidth = cell * .68; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke();
    for (let index = 1; index < renderPoints.length; index++) {
      const point = renderPoints[index];
      const size = cell * (.31 - Math.min(index, 9) * .006);
      const shade = colors[index % colors.length];
      ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(point.x, point.y, size, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.16)"; ctx.beginPath(); ctx.arc(point.x - size * .25, point.y - size * .3, size * .34, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = colors[(index + 2) % colors.length]; ctx.globalAlpha = .42; ctx.lineWidth = Math.max(1, cell * .026); ctx.beginPath(); ctx.arc(point.x, point.y + size * .1, size * .56, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); ctx.globalAlpha = 1;
    }
    const head = renderPoints[0];
    ctx.fillStyle = colors[3]; roundedRect(head.x - cell * .40, head.y - cell * .37, cell * .80, cell * .74, cell * .31); ctx.fill();
    ctx.fillStyle = colors[0]; roundedRect(head.x - cell * .36, head.y - cell * .33, cell * .72, cell * .66, cell * .27); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.24)"; roundedRect(head.x - cell * .20, head.y - cell * .22, cell * .28, cell * .14, cell * .07); ctx.fill();
    drawEyes(head.x - cell / 2, head.y - cell / 2, cell, now < hissUntil);
    animationFrame = requestAnimationFrame(render);
  }
  function drawEyes(x, y, cell, hissing) {
    const cx = x + cell / 2, cy = y + cell / 2;
    const forwardX = direction.x * cell * .16, forwardY = direction.y * cell * .16;
    const sideX = direction.y * cell * .16, sideY = -direction.x * cell * .16;
    [1, -1].forEach((sign) => {
      const eyeX = cx + forwardX + sideX * sign, eyeY = cy + forwardY + sideY * sign;
      ctx.fillStyle = "#fffdf4"; ctx.beginPath(); ctx.arc(eyeX, eyeY, cell * .145, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#20351f"; ctx.beginPath(); ctx.arc(eyeX + direction.x * cell * .035, eyeY + direction.y * cell * .035, cell * .07, 0, Math.PI * 2); ctx.fill();
    });
    // Small nostrils and a short tongue give the head character without adding motion effects.
    ctx.fillStyle = "rgba(30,65,28,.48)";
    [1, -1].forEach((sign) => { ctx.beginPath(); ctx.arc(cx + forwardX * 1.8 + sideX * sign * .08, cy + forwardY * 1.8 + sideY * sign * .08, cell * .032, 0, Math.PI * 2); ctx.fill(); });
    ctx.strokeStyle = "#d85a63"; ctx.lineWidth = Math.max(1.5, cell * .035); ctx.lineCap = "round";
    const tongueLength = hissing ? 3.15 : 2.33;
    ctx.beginPath(); ctx.moveTo(cx + forwardX * 2.05, cy + forwardY * 2.05); ctx.lineTo(cx + forwardX * tongueLength, cy + forwardY * tongueLength); ctx.stroke();
    if (hissing) {
      const tipX = cx + forwardX * tongueLength, tipY = cy + forwardY * tongueLength;
      ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(tipX + sideX * .38 - forwardX * .12, tipY + sideY * .38 - forwardY * .12); ctx.moveTo(tipX, tipY); ctx.lineTo(tipX - sideX * .38 - forwardX * .12, tipY - sideY * .38 - forwardY * .12); ctx.stroke();
    }
  }
  function drawFood(cell) {
    if (!food) return;
    const x = food.x * cell + cell / 2, y = food.y * cell + cell / 2;
    const scale = .86 + foodPulse * .08;
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    if (settings.food === "star") { ctx.fillStyle = "#ffd45d"; ctx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? cell * .16 : cell * .34; const a = -Math.PI / 2 + i * Math.PI / 5; i ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else { ctx.fillStyle = settings.food === "berry" ? "#bf70ff" : "#ff5f62"; ctx.beginPath(); ctx.arc(0, cell * .03, cell * .28, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; ctx.fillStyle = "#71d77e"; ctx.beginPath(); ctx.ellipse(cell * .12, -cell * .22, cell * .12, cell * .06, -.55, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore(); ctx.shadowBlur = 0;
  }
  function resizeCanvas() { const scale = Math.min(2, window.devicePixelRatio || 1); canvas.width = 600 * scale; canvas.height = 600 * scale; ctx.setTransform(scale, 0, 0, scale, 0, 0); }
  function sound(kind) {
    if (!settings.sound) return;
    try { audioContext ||= new (window.AudioContext || window.webkitAudioContext)(); const osc = audioContext.createOscillator(); const gain = audioContext.createGain(); osc.type = "sine"; osc.frequency.value = kind === "eat" ? 680 : kind === "gameover" ? 130 : 360; gain.gain.setValueAtTime(.06, audioContext.currentTime); gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + (kind === "gameover" ? .28 : .1)); osc.connect(gain).connect(audioContext.destination); osc.start(); osc.stop(audioContext.currentTime + (kind === "gameover" ? .28 : .1)); } catch (_) { /* sound is optional */ }
  }
  function directionSound(key) {
    if (!settings.sound) return;
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === "suspended") audioContext.resume();
      activeKeySound?.stop();
      const tones = { ArrowUp: 510, ArrowRight: 560, ArrowDown: 450, ArrowLeft: 400 };
      const osc = audioContext.createOscillator(), gain = audioContext.createGain(), now = audioContext.currentTime;
      osc.type = "sine"; osc.frequency.setValueAtTime(tones[key], now); gain.gain.setValueAtTime(.035, now); gain.gain.exponentialRampToValueAtTime(.001, now + .055);
      osc.connect(gain).connect(audioContext.destination); activeKeySound = osc; osc.start(now); osc.stop(now + .06);
      osc.onended = () => { if (activeKeySound === osc) activeKeySound = null; };
    } catch (_) { /* sound is optional */ }
  }
  function openSettings() { if (state === "countdown") return; Object.entries(settings).forEach(([key, value]) => { settingInputs[key].type === "checkbox" ? settingInputs[key].checked = value : settingInputs[key].value = value; }); dialog.hidden = false; }
  function closeSettings() { dialog.hidden = true; settingsButton.focus(); }
  function saveSettingsFromForm() { clearTimeout(countdownTimer); Object.keys(settings).forEach((key) => { settings[key] = settingInputs[key].type === "checkbox" ? settingInputs[key].checked : settingInputs[key].value; }); saveSettings(); updateVolumeButton(); applyAppearance(); closeSettings(); state = "menu"; pauseButton.disabled = true; resetGame(); showScreen("Settings saved", "Ready to slither?", "Start a new game with your updated setup.", "Play"); }

  document.addEventListener("keydown", (event) => {
    const active = document.activeElement; if (active && ["INPUT", "SELECT"].includes(active.tagName)) return;
    if (event.key.toLowerCase() === "m") { event.preventDefault(); toggleSound(); return; }
    if (directionKeys[event.key]) { event.preventDefault(); if (event.key.startsWith("Arrow")) directionSound(event.key); setDirection(directionKeys[event.key]); }
    if (event.code === "Space") { event.preventDefault(); state === "playing" ? pauseGame() : state === "paused" ? resumeGame() : undefined; }
    if (event.key === "Enter" && !dialog.hidden) return;
    if (event.key === "Enter" && state !== "playing") { event.preventDefault(); state === "paused" ? resumeGame() : startGame(true); }
    if (event.key === "Escape" && !dialog.hidden) closeSettings();
  });
  startButton.addEventListener("pointerdown", (event) => event.stopPropagation());
  startButton.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); state === "paused" ? resumeGame() : startGame(); });
  pauseButton.addEventListener("click", () => state === "playing" ? pauseGame() : resumeGame());
  document.querySelectorAll("[data-direction]").forEach((button) => button.addEventListener("click", () => { const dirs = { up:{x:0,y:-1}, down:{x:0,y:1}, left:{x:-1,y:0}, right:{x:1,y:0} }; setDirection(dirs[button.dataset.direction], true); }));
  boardWrap.addEventListener("pointerdown", (event) => { touchStart = { x:event.clientX, y:event.clientY }; boardWrap.setPointerCapture?.(event.pointerId); });
  boardWrap.addEventListener("pointerup", (event) => { if (!touchStart) return; const dx = event.clientX - touchStart.x, dy = event.clientY - touchStart.y; touchStart = null; if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return; setDirection(Math.abs(dx) > Math.abs(dy) ? {x:Math.sign(dx),y:0} : {x:0,y:Math.sign(dy)}); });
  settingsButton.addEventListener("click", openSettings);
  volumeButton.addEventListener("click", toggleSound);
  document.querySelectorAll(".close-dialog").forEach((button) => button.addEventListener("click", closeSettings));
  document.getElementById("save-settings").addEventListener("click", saveSettingsFromForm);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) closeSettings(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pauseGame(); });

  applyAppearance(); updateVolumeButton(); updateHud(); resizeCanvas(); resetGame(); window.addEventListener("resize", resizeCanvas); requestAnimationFrame(render);
})();
