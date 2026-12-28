const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const playerHpEl = document.getElementById("playerHp");
const enemyHpEl = document.getElementById("enemyHp");
const playerLabelEl = document.getElementById("playerLabel");
const statusEl = document.getElementById("roundStatus");
const startBtn = document.getElementById("startBtn");
const modeMenuBtn = document.getElementById("modeMenuBtn");
const muteBtn = document.getElementById("muteBtn");

const startOverlay = document.getElementById("startOverlay");
const touchControls = document.getElementById("touchControls");
const camPreview = document.getElementById("camPreview");
const webcamEl = document.getElementById("webcam");
const camGestureText = document.getElementById("camGestureText");
const camStatusEl = document.getElementById("camStatus");

const GROUND_Y = 365;
const keys = {};
let active = false;
let controlMode = null; // "keyboard" | "mobile" | "handcam"

let handCamera = null;
let handDetector = null;
let camStream = null;
let camAttackCooldown = 0;

const player = {
  x: 240,
  y: GROUND_Y,
  w: 110,
  h: 140,
  speed: 5,
  hp: 100,
  facing: 1,
  spriteFacing: 1, // lion.png faces right by default
  blocking: false,
  attackTimer: 0,
  attackType: null,
  sprite: null
};

const enemy = {
  x: 680,
  y: GROUND_Y,
  w: 110,
  h: 140,
  speed: 3.2,
  hp: 100,
  facing: -1,
  spriteFacing: -1, // flipped so enemy.png faces toward the lion
  blocking: false,
  attackTimer: 0,
  attackType: null,
  aiCooldown: 30,
  sprite: null
};

// Removes white/near-white background connected to outer edges
function removeOuterWhiteBg(img, threshold = 215) {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0);

  const imageData = g.getImageData(0, 0, c.width, c.height);
  const px = imageData.data;
  const w = c.width;
  const h = c.height;
  const visited = new Uint8Array(w * h);
  const queue = [];

  const isNearWhite = (idx) =>
    px[idx] >= threshold && px[idx + 1] >= threshold && px[idx + 2] >= threshold;

  const pushIfWhite = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const pos = y * w + x;
    if (visited[pos]) return;
    visited[pos] = 1;
    if (isNearWhite(pos * 4)) {
      queue.push(pos);
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfWhite(x, 0);
    pushIfWhite(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushIfWhite(0, y);
    pushIfWhite(w - 1, y);
  }

  while (queue.length > 0) {
    const pos = queue.shift();
    px[pos * 4 + 3] = 0;
    const x = pos % w;
    const y = (pos - x) / w;
    pushIfWhite(x + 1, y);
    pushIfWhite(x - 1, y);
    pushIfWhite(x, y + 1);
    pushIfWhite(x, y - 1);
  }

  g.putImageData(imageData, 0, 0);
  return c;
}

function loadCleanedSprite(src, onReady) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      onReady(removeOuterWhiteBg(img, 215));
    } catch {
      onReady(img);
    }
  };
  img.onerror = () => {
    console.warn("Could not load sprite:", src);
  };
  img.src = src;
}

loadCleanedSprite("assets/lion.png", (clean) => {
  player.sprite = clean;
});

loadCleanedSprite("assets/enemy.png", (clean) => {
  enemy.sprite = clean;
});

function clearKeys() {
  keys["KeyA"] = false;
  keys["KeyD"] = false;
  keys["KeyS"] = false;
}

function stopHandCam() {
  if (handCamera && typeof handCamera.stop === "function") {
    try { handCamera.stop(); } catch {}
  }
  handCamera = null;
  if (camStream) {
    camStream.getTracks().forEach((t) => t.stop());
    camStream = null;
  }
  camPreview.classList.add("hidden");
  clearKeys();
}

async function startHandCam() {
  camStatusEl.textContent = "Starting camera...";
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    camStatusEl.textContent = "Camera not supported on this browser.";
    return false;
  }
  if (typeof Hands === "undefined" || typeof Camera === "undefined") {
    camStatusEl.textContent = "Hand tracking library failed to load. Check internet connection.";
    return false;
  }

  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
    webcamEl.srcObject = camStream;
    await webcamEl.play();

    handDetector = new Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });
    handDetector.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.65,
      minTrackingConfidence: 0.65
    });

    handDetector.onResults((results) => {
      if (controlMode !== "handcam") return;

      if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
        clearKeys();
        camGestureText.textContent = "Show hand in camera";
        return;
      }

      const lm = results.multiHandLandmarks[0];
      // Mirrored x coordinate (user moves hand left -> lion moves left)
      const wristX = 1 - lm[0].x;
      keys["KeyA"] = wristX < 0.38;
      keys["KeyD"] = wristX > 0.62;

      // Count extended fingers (index, middle, ring, pinky)
      const indexUp = lm[8].y < lm[6].y;
      const middleUp = lm[12].y < lm[10].y;
      const ringUp = lm[16].y < lm[14].y;
      const pinkyUp = lm[20].y < lm[18].y;
      const extended = [indexUp, middleUp, ringUp, pinkyUp].filter(Boolean).length;

      keys["KeyS"] = extended >= 4;

      if (extended === 0 && camAttackCooldown === 0) {
        triggerAttack(player, enemy, "punch");
        camAttackCooldown = 18;
        camGestureText.textContent = "👊 PUNCH";
      } else if (indexUp && middleUp && !ringUp && !pinkyUp && camAttackCooldown === 0) {
        triggerAttack(player, enemy, "kick");
        camAttackCooldown = 20;
        camGestureText.textContent = "🦵 KICK";
      } else if (extended >= 4) {
        camGestureText.textContent = "🛡 BLOCK";
      } else if (keys["KeyA"]) {
        camGestureText.textContent = "◀ LEFT";
      } else if (keys["KeyD"]) {
        camGestureText.textContent = "RIGHT ▶";
      } else {
        camGestureText.textContent = "READY";
      }
    });

    handCamera = new Camera(webcamEl, {
      onFrame: async () => {
        if (controlMode === "handcam" && handDetector) {
          await handDetector.send({ image: webcamEl });
        }
      },
      width: 320,
      height: 240
    });
    handCamera.start();

    camPreview.classList.remove("hidden");
    camStatusEl.textContent = "";
    return true;
  } catch (err) {
    camStatusEl.textContent = "Camera permission denied or unavailable.";
    stopHandCam();
    return false;
  }
}

async function selectMode(mode) {
  sound.unlock();
  stopHandCam();
  controlMode = mode;

  if (mode === "mobile") {
    touchControls.classList.remove("hidden");
    playerLabelEl.textContent = "Lion (Mobile Touch)";
  } else {
    touchControls.classList.add("hidden");
  }

  if (mode === "keyboard") {
    playerLabelEl.textContent = "Lion (A/D Move, S Block, L Punch, K Kick)";
  }

  if (mode === "handcam") {
    playerLabelEl.textContent = "Lion (Hand Cam)";
    const ok = await startHandCam();
    if (!ok) {
      controlMode = null;
      return;
    }
  }

  startOverlay.classList.add("hidden");
  resetMatch();
}

function resetMatch() {
  player.x = 240;
  player.hp = 100;
  player.facing = 1;
  player.attackTimer = 0;
  player.attackType = null;

  enemy.x = 680;
  enemy.hp = 100;
  enemy.facing = -1;
  enemy.attackTimer = 0;
  enemy.attackType = null;
  enemy.aiCooldown = 30;

  active = true;
  statusEl.textContent = "FIGHT!";
  updateHud();
}

function updateHud() {
  playerHpEl.style.width = `${Math.max(0, player.hp)}%`;
  enemyHpEl.style.width = `${Math.max(0, enemy.hp)}%`;
}

function triggerAttack(attacker, defender, type) {
  if (!active || attacker.attackTimer > 0) return;
  attacker.attackType = type;
  attacker.attackTimer = 14;

  if (type === "punch") sound.punch();
  if (type === "kick") sound.kick();

  const reach = type === "kick" ? 115 : 90;
  const dmg = type === "kick" ? 12 : 8;
  const dist = Math.abs(defender.x - attacker.x);
  const inFront = (defender.x - attacker.x) * attacker.facing >= -15;

  if (dist <= reach && inFront) {
    if (defender.blocking) {
      defender.hp -= Math.ceil(dmg * 0.25);
      sound.block();
    } else {
      defender.hp -= dmg;
      defender.x += attacker.facing * 18;
      sound.hit();
    }
    updateHud();
    checkKo();
  }
}

function checkKo() {
  if (enemy.hp <= 0) {
    enemy.hp = 0;
    active = false;
    statusEl.textContent = "LION WINS!";
  } else if (player.hp <= 0) {
    player.hp = 0;
    active = false;
    statusEl.textContent = "ENEMY WINS!";
  }
}

function update() {
  if (camAttackCooldown > 0) camAttackCooldown--;
  if (!active) return;

  player.blocking = Boolean(keys["KeyS"]);
  if (keys["KeyA"]) {
    player.x -= player.speed;
    player.facing = -1;
  }
  if (keys["KeyD"]) {
    player.x += player.speed;
    player.facing = 1;
  }
  player.x = Math.max(70, Math.min(canvas.width - 70, player.x));

  if (player.attackTimer > 0) player.attackTimer--;
  if (enemy.attackTimer > 0) enemy.attackTimer--;

  // Simple AI spacing & attacks
  const dx = player.x - enemy.x;
  enemy.facing = dx >= 0 ? 1 : -1;
  const absDist = Math.abs(dx);

  if (absDist > 85) {
    enemy.x += enemy.facing * enemy.speed;
    enemy.blocking = false;
  } else if (absDist < 55) {
    enemy.x -= enemy.facing * (enemy.speed * 0.7);
  }

  enemy.x = Math.max(70, Math.min(canvas.width - 70, enemy.x));

  if (enemy.aiCooldown > 0) {
    enemy.aiCooldown--;
  } else if (absDist <= 105) {
    const roll = Math.random();
    if (roll < 0.45) {
      triggerAttack(enemy, player, "punch");
    } else if (roll < 0.75) {
      triggerAttack(enemy, player, "kick");
    } else {
      enemy.blocking = true;
    }
    enemy.aiCooldown = 36;
  }
}

function drawFighter(f, fallbackColor) {
  // Ground shadow
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.ellipse(f.x, f.y + 4, 42, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.scale(f.facing * f.spriteFacing, 1);

  if (f.sprite) {
    ctx.drawImage(f.sprite, -f.w / 2, -f.h, f.w, f.h);
  } else {
    ctx.fillStyle = fallbackColor;
    ctx.fillRect(-30, -110, 60, 110);
  }

  if (f.blocking) {
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.strokeRect(-f.w / 2 - 4, -f.h + 10, f.w + 8, f.h - 10);
  }

  if (f.attackTimer > 0) {
    ctx.fillStyle =
      f.attackType === "kick"
        ? "rgba(251, 191, 36, 0.45)"
        : "rgba(248, 113, 113, 0.45)";
    const reach = f.attackType === "kick" ? 95 : 70;
    ctx.fillRect(15, -80, reach, 24);
  }

  ctx.restore();
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Stage line
  ctx.strokeStyle = "#eab308";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  ctx.lineTo(canvas.width, GROUND_Y);
  ctx.stroke();

  drawFighter(player, "#f59e0b");
  drawFighter(enemy, "#2563eb");
}

function loop() {
  update();
  render();
  requestAnimationFrame(loop);
}

// Start overlay mode buttons
document.querySelectorAll("#startOverlay button[data-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    selectMode(btn.dataset.mode);
  });
});

// Change Mode button
modeMenuBtn.addEventListener("click", () => {
  active = false;
  stopHandCam();
  touchControls.classList.add("hidden");
  statusEl.textContent = "READY";
  startOverlay.classList.remove("hidden");
});

// Keyboard events
window.addEventListener("keydown", (e) => {
  sound.unlock();
  if (controlMode !== "keyboard") return;
  keys[e.code] = true;
  if (e.code === "KeyL") triggerAttack(player, enemy, "punch");
  if (e.code === "KeyK") triggerAttack(player, enemy, "kick");
});

window.addEventListener("keyup", (e) => {
  keys[e.code] = false;
});

// Mobile touch button events
document.querySelectorAll("#touchControls button[data-key]").forEach((btn) => {
  const code = btn.dataset.key;

  const press = (e) => {
    e.preventDefault();
    sound.unlock();
    keys[code] = true;
    if (code === "KeyL") triggerAttack(player, enemy, "punch");
    if (code === "KeyK") triggerAttack(player, enemy, "kick");
  };

  const release = (e) => {
    e.preventDefault();
    keys[code] = false;
  };

  btn.addEventListener("pointerdown", press);
  btn.addEventListener("pointerup", release);
  btn.addEventListener("pointercancel", release);
  btn.addEventListener("pointerleave", release);
});

startBtn.addEventListener("click", () => {
  sound.unlock();
  if (!controlMode) {
    startOverlay.classList.remove("hidden");
    return;
  }
  resetMatch();
});

muteBtn.addEventListener("click", () => {
  sound.unlock();
  const isMuted = sound.toggleMute();
  muteBtn.textContent = isMuted ? "Mute: On" : "Mute: Off";
});

loop();
