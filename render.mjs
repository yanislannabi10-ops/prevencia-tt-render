// Usage: node render.mjs <story.json> <out.mp4> [--fps 30] [--max-seconds 60]
// Renders a storyboard JSON into a 1080x1920 MP4 with a deterministic canvas engine.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdtemp, copyFile, writeFile, rm, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const [storyPath, outPath] = args;
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : def; };
const FPS = opt('--fps', 30);
const MAX_SECONDS = opt('--max-seconds', 60);
if (!storyPath || !outPath) { console.error('usage: node render.mjs story.json out.mp4'); process.exit(2); }

const POSES = ['idle', 'point', 'shrug', 'celebrate', 'think'];
const BGS = ['sky', 'dawn', 'mint', 'dusk', 'night'];
function checkStory(s) {
  const err = [];
  if (!s || !Array.isArray(s.scenes)) throw new Error('scenes manquant');
  if (s.scenes.length < 3 || s.scenes.length > 14) err.push('nombre de scenes hors 3-14');
  let total = 0;
  for (const [i, sc] of s.scenes.entries()) {
    if (typeof sc.caption !== 'string' || !sc.caption.trim() || sc.caption.length > 140) err.push(`scene ${i}: caption invalide`);
    if (/https?:|www\./i.test(sc.caption || '')) err.push(`scene ${i}: lien interdit`);
    if (!(sc.dur >= 2 && sc.dur <= 9)) err.push(`scene ${i}: dur hors 2-9`);
    if (!POSES.includes(sc.pose)) err.push(`scene ${i}: pose inconnue`);
    if (!BGS.includes(sc.bg)) err.push(`scene ${i}: fond inconnu`);
    total += Number(sc.dur) || 0;
  }
  if (total > MAX_SECONDS) err.push(`duree ${total}s > ${MAX_SECONDS}s`);
  if (err.length) throw new Error(err.join(' ; '));
}

const story = JSON.parse(await readFile(storyPath, 'utf8'));
checkStory(story);

const dir = await mkdtemp(join(tmpdir(), 'ttr-'));
await copyFile(join(here, 'index.html'), join(dir, 'index.html'));
await copyFile(join(here, 'Inter-ExtraBold.otf'), join(dir, 'Inter-ExtraBold.otf'));
await writeFile(join(dir, 'story.json'), JSON.stringify(story));
const files = { '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'], '/Inter-ExtraBold.otf': ['Inter-ExtraBold.otf', 'font/otf'], '/story.json': ['story.json', 'application/json'] };
const server = createServer(async (req, res) => {
  const hit = files[(req.url || '/').split('?')[0]];
  if (!hit) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': hit[1] }).end(await readFile(join(dir, hit[0])));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--font-render-hinting=none'] });
const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
// the page may only talk to the local server: no outside network at all
await ctx.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
const page = await ctx.newPage();
await page.goto(origin + '/');
await page.waitForFunction(() => window.ready === true || window.error, null, { timeout: 30000 });
const pageError = await page.evaluate(() => window.error || null);
if (pageError) throw new Error('page: ' + pageError);
const duration = await page.evaluate(() => window.DURATION);
const frames = Math.ceil(duration * FPS);
// optional voice-over: <story>.mp3 next to the story file (checked by ffmpeg, never executed)
const voicePath = storyPath.replace(/\.json$/i, '.mp3');
const hasVoice = await access(voicePath).then(() => true, () => false);
const audioIn = hasVoice ? ['-i', voicePath] : ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'];
const audioFx = hasVoice ? ['-af', 'apad', '-t', String(duration)] : ['-shortest'];

const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
  ...audioIn,
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS),
  '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', ...audioFx, '-movflags', '+faststart', outPath], { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise((res, rej) => { ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg code ' + c)))); });

for (let n = 0; n < frames; n++) {
  const b64 = await page.evaluate((t) => { window.seek(t); return document.getElementById('c').toDataURL('image/png').slice(22); }, n / FPS);
  if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
}
ff.stdin.end();
await done;
await browser.close(); server.close(); await rm(dir, { recursive: true, force: true });
console.log(`ok ${frames} frames, ${duration.toFixed(1)}s -> ${outPath}`);
