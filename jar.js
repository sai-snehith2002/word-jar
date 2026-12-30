/* The jar: every full card is a ball that drops in and settles.
   Measures are in the units of the jar drawing, 340 wide and 360 high. */
(function (root) {
  'use strict';
  const LEFT = 26, RIGHT = 314, FLOOR = 340, CORNER = 62;   // inside of the glass
  const MID = 170, NECK = 84, NECK_END = 34, SHOULDER = 96;  // narrow at the top
  const GRAVITY = 0.5;

  // Big balls while there are few, smaller ones so that they always fit.
  const radius = n => Math.max(7, Math.min(30, Math.sqrt(52000 / (Math.max(1, n) * Math.PI))));

  function keepInside(b) {
    if (b.y < NECK_END) {
      if (b.y > 0) b.x = Math.max(MID - NECK + b.r, Math.min(MID + NECK - b.r, b.x));
      return;
    }
    // Judged by the upper part of the ball, which is what would poke through the slope.
    const up = Math.max(0, Math.min(1, (b.y - b.r * 0.75 - NECK_END) / (SHOULDER - NECK_END)));
    const open = NECK + (MID - LEFT - NECK) * up;
    b.x = Math.max(MID - open + b.r, Math.min(MID + open - b.r, b.x));
    b.y = Math.min(FLOOR - b.r, b.y);
    const cx = b.x < LEFT + CORNER ? LEFT + CORNER : b.x > RIGHT - CORNER ? RIGHT - CORNER : 0;
    if (cx && b.y > FLOOR - CORNER) {
      const dx = b.x - cx, dy = b.y - (FLOOR - CORNER), d = Math.hypot(dx, dy), max = CORNER - b.r;
      if (d > max && d > 0) { b.x = cx + dx / d * max; b.y = FLOOR - CORNER + dy / d * max; }
    }
  }
  // Small balls are light, so a deep pile is not crushed.
  const weight = b => GRAVITY * Math.max(0.45, b.r / 30);

  // One sixtieth of a second. Returns how far the liveliest ball moved.
  function step(balls) {
    balls.forEach(b => {
      const vx = (b.x - b.px) * 0.97, vy = Math.min(16, (b.y - b.py) * 0.985);
      b.px = b.x; b.py = b.y;
      b.x += vx; b.y += vy + weight(b);
    });
    for (let round = 0; round < 12; round++) {
      for (let i = 0; i < balls.length; i++) {
        for (let j = i + 1; j < balls.length; j++) {
          const a = balls[i], b = balls[j], dx = b.x - a.x, dy = b.y - a.y, min = a.r + b.r;
          if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
          const d = Math.hypot(dx, dy) || 0.01;
          if (d >= min) continue;
          const push = (min - d) / 2 / d;
          a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
        }
      }
      balls.forEach(keepInside);
    }
    let most = 0;
    balls.forEach(b => {
      let m = Math.hypot(b.x - b.px, b.y - b.py);
      if (m < weight(b) * 0.7) { b.px = b.x; b.py = b.y; m = 0; }   // held up by others: at rest
      most = Math.max(most, m);
    });
    return most;
  }
  // Above the jar, three abreast, so a crowd pours in quickly.
  function above(b, i) {
    b.x = b.px = MID + (i % 3 - 1) * Math.min(48, b.r * 2.1) + (i * 7 % 5 - 2);
    b.y = b.py = -b.r * 1.5 - Math.floor(i / 3) * b.r * 2.3;
  }
  function settle(balls) { for (let i = 0, still = 0; i < 900 && still < 12; i++) still = step(balls) < 0.3 ? still + 1 : 0; }

  const places = new Map();   // where each ball lay the last time it was seen
  let running = 0;
  // words: [{ id, term, hue, faded }]. drop: ids that should fall in from above.
  function mount(box, words, drop, still) {
    cancelAnimationFrame(running);
    const layer = box.querySelector('.balls'), r = radius(words.length);
    layer.style.setProperty('--k', box.clientWidth / 340);
    const balls = words.map(w => {
      const at = !drop.has(w.id) && places.get(w.id);
      return Object.assign({ id: w.id, r, falls: !at }, at ? { x: at.x, y: at.y, px: at.x, py: at.y } : {});
    });
    balls.filter(b => b.falls).forEach(above);
    layer.innerHTML = '';
    balls.forEach((b, i) => {
      const a = b.el = document.createElement('a');
      a.className = `ball h${words[i].hue}${words[i].faded ? ' faded' : ''}`;
      a.href = `#/word/${b.id}`;
      a.title = words[i].term;
      a.setAttribute('aria-label', words[i].term);
      a.draggable = false;
      a.textContent = Array.from(words[i].term)[0].toUpperCase();
      a.style.cssText = `width:${2 * r}px;height:${2 * r}px;font-size:${r * 0.95}px`;
      layer.append(a);
    });
    const draw = () => balls.forEach(b => {
      b.el.style.transform = `translate(${(b.x - b.r).toFixed(1)}px,${(b.y - b.r).toFixed(1)}px) rotate(${Math.max(-24, Math.min(24, (b.x - MID) / 4)).toFixed(0)}deg)`;
      places.set(b.id, { x: b.x, y: b.y });
    });
    function run() {
      cancelAnimationFrame(running);
      let last = performance.now(), owed = 0, quiet = 0, steps = 0;
      const frame = now => {
        if (!layer.isConnected) return;
        owed = Math.min(owed + now - last, 60); last = now;
        for (; owed >= 1000 / 60; owed -= 1000 / 60) { steps++; quiet = step(balls) < 0.3 ? quiet + 1 : 0; }
        draw();
        if (quiet < 12 && steps < 900) running = requestAnimationFrame(frame);
      };
      running = requestAnimationFrame(frame);
    }
    if (still || document.hidden) { settle(balls); draw(); } else { draw(); run(); }
    // Tapping the glass gives the jar a shake.
    box.onclick = e => {
      if (still || e.target.closest('.ball')) return;
      balls.forEach(b => { b.px = b.x - (Math.random() - 0.5) * 11; b.py = b.y + 4 + Math.random() * 7; });
      run();
    };
  }

  const api = { mount, radius, step, settle, above, LEFT, RIGHT, FLOOR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Jar = api;
})(this);
