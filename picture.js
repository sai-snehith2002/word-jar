/* Draws a full card as a picture to share: 1080 by 1350, which WhatsApp and
   LinkedIn both show whole. */
(function () {
  'use strict';
  const W = 1080, H = 1350, SIDE = 96;

  function wrap(g, text, width) {
    const lines = [];
    let line = '';
    text.split(' ').forEach(word => {
      const more = line ? line + ' ' + word : word;
      if (line && g.measureText(more).width > width) { lines.push(line); line = word; } else line = more;
    });
    return line ? lines.concat(line) : lines;
  }
  // The biggest size at which the text fits the width and the number of lines.
  function fit(g, text, font, sizes, most) {
    let lines = [], size = 0;
    for (size of sizes) {
      g.font = font(size);
      lines = wrap(g, text, W - 2 * SIDE);
      if (lines.length <= most && lines.every(l => g.measureText(l).width <= W - 2 * SIDE)) return { lines, size };
    }
    if (lines.length > most) {
      lines = lines.slice(0, most);
      lines[most - 1] = lines[most - 1].replace(/\s*\S*$/, '') + '…';
    }
    return { lines, size };
  }
  function write(g, block, font, y, gap) {
    g.font = font(block.size);
    block.lines.forEach(l => { y += block.size * gap; g.fillText(l, SIDE, y); });
    return y;
  }
  const bold = s => `700 ${s}px Andika, Verdana, sans-serif`;
  const text = s => `400 ${s}px Andika, Verdana, sans-serif`;
  const hand = s => `400 ${s}px Kalam, "Comic Sans MS", cursive`;

  // c: { term, phonetic, meaning, sentence, uses, pale, full, deep }
  async function card(c) {
    if (document.fonts) await Promise.all([bold(40), text(40), hand(40)].map(f => document.fonts.load(f, c.term))).catch(() => {});
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    g.fillStyle = c.pale; g.fillRect(0, 0, W, H);
    g.fillStyle = c.full;
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 6) g.lineTo(x, 104 + 18 * Math.sin(x / W * Math.PI * 4));
    g.lineTo(W, H); g.fill();

    g.fillStyle = c.deep;
    let y = write(g, fit(g, c.term, bold, [168, 144, 124, 106, 90, 76, 64, 52, 42], c.term.includes(' ') ? 3 : 1), bold, 170, 1.02);
    if (c.phonetic) { g.font = text(40); y += 66; g.fillText(c.phonetic, SIDE, y); }
    y = write(g, fit(g, c.meaning, text, [56, 50, 44], c.sentence ? 6 : 9), text, y + 34, 1.42);
    if (c.sentence) write(g, fit(g, `“${c.sentence}”`, hand, [66, 58, 50, 44], Math.max(2, Math.floor((H - 210 - y) / 72))), hand, y + 44, 1.34);

    // Foot: the jar, the name, and what it took.
    const by = H - 84;
    g.lineWidth = 7; g.strokeStyle = c.deep;
    g.beginPath(); g.roundRect(SIDE + 4, by - 42, 48, 48, 13); g.stroke();
    g.fillRect(SIDE + 7, by - 18, 42, 21);
    g.beginPath(); g.roundRect(SIDE + 6, by - 62, 44, 13, 5); g.fill();
    g.font = bold(42); g.fillText('Word Jar', SIDE + 76, by);
    g.font = text(36); g.textAlign = 'right';
    g.fillText(`Used ${c.uses} times in real life`, W - SIDE, by);
    // Not toBlob: on the phone it waits four seconds for a quiet moment just after the app opens.
    const bytes = atob(canvas.toDataURL('image/png').split(',')[1]);
    return new Blob([Uint8Array.from(bytes, c => c.charCodeAt(0))], { type: 'image/png' });
  }
  window.Picture = { card };
})();
