// Copies the web app from the folder above into www/, which Capacitor packs into the app.
const fs = require('node:fs'), path = require('node:path');
const from = path.join(__dirname, '..'), to = path.join(__dirname, 'www');
fs.rmSync(to, { recursive: true, force: true });
for (const f of ['index.html', 'styles.css', 'core.js', 'jar.js', 'picture.js', 'phone.js', 'app.js', 'manifest.webmanifest', 'fonts', 'icons']) {
  fs.cpSync(path.join(from, f), path.join(to, f), { recursive: true });
}
