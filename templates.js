// Nova Studio - project templates
const web = {
  'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My Nova App</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>Hello Nova</h1>
    <p class="sub">Edit index.html - the preview updates as you type.</p>
    <div class="card">
      <span>Taps</span>
      <strong id="count">0</strong>
    </div>
    <button id="btn">Tap</button>
  </main>
  <script src="script.js"></script>
</body>
</html>
`,
  'style.css': `* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, sans-serif;
  background: #10131f;
  color: #f2f4fb;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
}
main { width: 100%; max-width: 420px; display: flex; flex-direction: column; gap: 16px; }
h1 { margin: 0; font-size: 28px; }
.sub { margin: 0; color: #a3a9be; }
.card { padding: 20px; border-radius: 22px; background: #8ea8ff; color: #0d0f1a; display: flex; flex-direction: column; }
.card strong { font-size: 56px; line-height: 1.1; }
button { height: 50px; border: none; border-radius: 16px; background: #f2f4fb; font-size: 17px; font-weight: 700; cursor: pointer; }
button:active { transform: scale(.97); }
`,
  'script.js': `let n = 0;
document.getElementById('btn').addEventListener('click', () => {
  n++;
  document.getElementById('count').textContent = n;
});
`
};

const landing = {
  'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>My Landing Page</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header>
    <b>Brand</b>
    <nav><a href="#features">Features</a><a href="#contact">Contact</a></nav>
  </header>
  <section class="hero">
    <h1>Make something amazing</h1>
    <p>A short sentence that says what you do and why it matters.</p>
    <a class="cta" href="#contact">Get started</a>
  </section>
  <section id="features" class="grid">
    <div><h3>Fast</h3><p>Write what makes this great.</p></div>
    <div><h3>Simple</h3><p>Write what makes this great.</p></div>
    <div><h3>Beautiful</h3><p>Write what makes this great.</p></div>
  </section>
  <footer id="contact">Made with Nova Studio</footer>
</body>
</html>
`,
  'style.css': `* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, sans-serif; background: #0e1020; color: #eef0f8; }
header { display: flex; justify-content: space-between; align-items: center; padding: 20px 6vw; }
nav { display: flex; gap: 20px; }
a { color: #8ea8ff; text-decoration: none; }
.hero { padding: 12vh 6vw; max-width: 900px; }
.hero h1 { font-size: clamp(36px, 7vw, 72px); margin: 0 0 16px; letter-spacing: -0.03em; }
.hero p { font-size: 20px; color: #a3a9be; max-width: 560px; }
.cta { display: inline-block; margin-top: 20px; padding: 14px 28px; border-radius: 14px; background: #8ea8ff; color: #0d0f1a; font-weight: 700; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; padding: 0 6vw 10vh; }
.grid div { padding: 24px; border-radius: 20px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); }
footer { padding: 40px 6vw; color: #a3a9be; border-top: 1px solid rgba(255,255,255,0.1); }
`
};

const game = {
  'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Catch the Star</title>
  <style>
    body { margin: 0; background: #0b0d18; color: #fff; font-family: system-ui, sans-serif; overflow: hidden; touch-action: none; }
    canvas { display: block; }
    #hud { position: fixed; top: max(56px, env(safe-area-inset-top)); left: 0; right: 0; text-align: center; font-size: 20px; font-weight: 700; pointer-events: none; }
  </style>
</head>
<body>
  <div id="hud">Score: 0</div>
  <canvas id="c"></canvas>
  <script src="game.js"></script>
</body>
</html>
`,
  'game.js': `// Catch the falling stars with the paddle (mouse, finger or arrow keys)
const c = document.getElementById('c');
const ctx = c.getContext('2d');
const hud = document.getElementById('hud');
let W, H, score = 0, lives = 3;
const paddle = { x: 0, w: 110, h: 14 };
let stars = [];
const keys = {};

function resize() { W = c.width = innerWidth; H = c.height = innerHeight; paddle.x = W / 2; }
addEventListener('resize', resize); resize();
addEventListener('pointermove', (e) => (paddle.x = e.clientX));
addEventListener('keydown', (e) => (keys[e.key] = true));
addEventListener('keyup', (e) => (keys[e.key] = false));

function spawn() { stars.push({ x: Math.random() * (W - 40) + 20, y: -20, v: 2 + Math.random() * 2 + score / 20 }); }
setInterval(spawn, 900);

function star(x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2, rr = i % 2 ? r / 2.4 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.fill();
}

function loop() {
  if (keys.ArrowLeft) paddle.x -= 9;
  if (keys.ArrowRight) paddle.x += 9;
  ctx.fillStyle = '#0b0d18'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ffcf5c';
  for (const s of stars) {
    s.y += s.v; star(s.x, s.y, 14);
    const py = H - 40;
    if (s.y > py - 10 && s.y < py + 10 && Math.abs(s.x - paddle.x) < paddle.w / 2) { s.hit = true; score++; }
    else if (s.y > H) { s.hit = true; lives--; }
  }
  stars = stars.filter((s) => !s.hit);
  ctx.fillStyle = '#8ea8ff';
  ctx.beginPath(); ctx.roundRect(paddle.x - paddle.w / 2, H - 40, paddle.w, paddle.h, 7); ctx.fill();
  hud.textContent = 'Score: ' + score + '   ' + '♥'.repeat(Math.max(lives, 0));
  if (lives <= 0) { hud.textContent = 'Game over! Score: ' + score + ' - tap to play again'; addEventListener('pointerdown', () => location.reload(), { once: true }); return; }
  requestAnimationFrame(loop);
}
loop();
`
};

const visual = {
  'nova.design.json': JSON.stringify({
    version: 2, title: 'My App', bg: '#10131f', color: '#f2f4fb', accent: '#8ea8ff', font: 'system-ui',
    screens: [{ id: 'home', name: 'Home', items: [
      { id: 'i1', type: 'heading', text: 'Hello! 👋', size: 30, align: 'left', color: '' },
      { id: 'i2', type: 'text', text: 'Drag blocks from the left onto the phone. Click a block to change it.', size: 16, align: 'left', color: '#a3a9be' },
      { id: 'i3', type: 'counter', label: 'Taps', value: 0, bg: '', color: '#0d0f1a' },
      { id: 'i4', type: 'button', text: 'Tap me', action: 'counter', value: '', bg: '', color: '#0d0f1a', radius: 16 },
      { id: 'i5', type: 'button', text: 'About →', action: 'screen', target: 'about', value: '', bg: 'rgba(255,255,255,0.1)', color: '#f2f4fb', radius: 16 }
    ] }, { id: 'about', name: 'About', items: [
      { id: 'a1', type: 'heading', text: 'About', size: 30, align: 'left', color: '' },
      { id: 'a2', type: 'text', text: 'This is a second screen. Buttons can open screens and go back.', size: 16, align: 'left', color: '#a3a9be' },
      { id: 'a3', type: 'button', text: '← Back', action: 'back', value: '', target: '', bg: 'rgba(255,255,255,0.1)', color: '#f2f4fb', radius: 16 }
    ] }]
  }, null, 2)
};

const empty = { 'README.md': '# My project\n\nCreated with Nova Studio.\n' };

module.exports = { web, landing, game, visual, empty };
