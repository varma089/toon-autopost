// Makes a cartoon reel (and its pictures) with the website in ./site, then posts it. Runs on GitHub Actions. No AI service, no fee.
import { chromium } from 'playwright';
import { execFileSync, spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';

const E = process.env, OUT = 'out';
// Two kinds of Instagram key: newer Meta apps (Unified login) give one that starts with EAA and can be set to never expire; older ones last 60 days.
const UNI = /^EAA/.test((E.IG_TOKEN || '').trim()), IG = E.IG_BASE || (UNI ? 'https://graph.facebook.com/v26.0' : 'https://graph.instagram.com'), YT = E.YT_BASE || 'https://www.googleapis.com', GO = E.GO_BASE || 'https://oauth2.googleapis.com';
const cfg = JSON.parse(fs.readFileSync('config.json')), state = JSON.parse(fs.readFileSync('state.json'));
const PAUSE = +(E.PAUSE_MS || 10000), sleep = ms => new Promise(r => setTimeout(r, ms));
const PLAN = { '12 13 * * *': ['reel', 'ig', 'yt'], '47 6 * * 3-5': ['swipe', 'ig'] };
const HAND = { 'post a reel to Instagram': ['reel', 'ig'], 'post a video to YouTube': ['reel', 'yt'], 'post to both': ['reel', 'ig', 'yt'], 'post a swipe post': ['swipe', 'ig'] };
const say = t => console.log(t);
const sh = (c, a, o = {}) => execFileSync(c, a, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', ...o }).trim();

// ----- making -----
const MIME = { '.html': 'text/html', '.json': 'application/json', '.txt': 'text/plain' };
function serve() {
  const srv = http.createServer((q, r) => {
    const f = path.join('site', path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '').replace(/^\/$/, '/index.html'));
    if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    let b = fs.readFileSync(f);
    if (f.endsWith('index.html')) { const s = b.toString(), k = 'start().catch(e=>{'; if (!s.includes(k)) throw Error('The website file has changed and cannot be used here.'); b = s.replace(k, 'window.X=f=>eval(f);' + k); }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(b);
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv)));
}
// The deep, lively voice (voice.py). If it cannot start, the website's own voices are used, so a post is never missed.
async function bigVoice() {
  if (!cfg.voice) return null;
  const p = spawn(E.PYTHON || 'python3', ['voice.py'], { env: { ...E, NARRATOR: cfg.voice.narrator, IG_TOKEN: '', YT_CLIENT_SECRET: '', YT_REFRESH_TOKEN: '' }, stdio: ['pipe', 'pipe', 'inherit'] }), wait = [];
  let dead = null; const die = m => { dead = Error(m); for (const q of wait.splice(0)) q[1](dead); };
  p.on('error', e => die(e.message)); p.on('exit', c => die('the voice stopped, code ' + c)); p.stdin.on('error', () => {});
  const line = () => new Promise((ok, no) => dead ? no(dead) : wait.push([ok, no]));
  readline.createInterface({ input: p.stdout }).on('line', t => { const q = wait.shift(); if (q) try { q[0](JSON.parse(t)); } catch (e) { q[1](e); } });
  const late = setTimeout(() => p.kill(), 20 * 60e3), stop = () => { clearTimeout(late); p.kill(); };
  try { await line(); return { stop, ask: d => { const a = line(); if (!dead) p.stdin.write(JSON.stringify(d) + '\n'); return a; } }; } catch (e) { stop(); say('The deep voice could not start (' + e.message + '), so the website voices are used.'); return null; }
}
async function produce(n, want) {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve(), br = await chromium.launch();
  try {
    const pg = await (await br.newContext({ acceptDownloads: true })).newPage();
    pg.on('pageerror', e => say('page: ' + e.message)); pg.setDefaultTimeout(15 * 60e3);
    await pg.goto(`http://127.0.0.1:${srv.address().port}/`);
    await pg.waitForFunction(() => document.getElementById('load').hidden, null, { timeout: 90e3 });
    const info = await pg.evaluate(async ([n, c]) => {
      window.ARG = [n, c];
      return X(`(async()=>{const[n,c]=window.ARG;stop();cancelAnimationFrame(pv);st.brand=c.brand;st.g=c.genre;st.sound='on';
        if(c.star){st.my=[{n:c.star.name,o:readLook(c.star.look).o}];st.star=0;loadMine()}
        const o=idea(n);let r=plan(o.id,o.u,o.lk);if(r.err)throw Error(r.err);window.R=r;window.O=o;
        const q=partOf(o.id,o.u);return{type:o.id,title:r.title,cap:r.cap,tags:r.tags,part:q&&q.p?[q.p,q.n]:null}})()`);
    }, [n, cfg]);
    const grab = async (js, name) => {
      const d = pg.waitForEvent('download');
      await pg.evaluate(async ([js, name]) => { const b = await X(js), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); }, [js, name]);
      await (await d).saveAs(path.join(OUT, name));
    };
    if (want.reel) {
      const talk = () => pg.evaluate(() => X(`(async()=>{let r=window.R;r=await voiced(r,r.look,r.raw,()=>{});if(VT.fail)throw Error(VT.fail);window.R=r})()`)), big = await bigVoice();
      if (big) try {
        await pg.exposeFunction('bigAsk', d => big.ask(d)); await pg.evaluate(p => { window.ARG = p; return X(`NAR.big=[20,window.ARG];st.nar='big';VT.ready=Promise.resolve();
          VT.w={postMessage(d){const end=(i,x)=>{const q=VT.wait[d.id];delete VT.wait[d.id];q&&q[i](x)};window.bigAsk({text:d.text,sid:d.sid,speed:d.speed}).then(r=>r.err?end(1,Error(r.err)):end(0,{cl:r.cl,a:new Float32Array(Uint8Array.from(atob(r.a),c=>c.charCodeAt(0)).buffer)}),e=>end(1,e))}};0`); }, cfg.voice.pitch || 1);
        await talk(); info.voice = cfg.voice.narrator;
      } catch (e) { say('The deep voice had a problem (' + e.message.split('\n')[0] + '), so the website voices are used.'); await pg.evaluate(() => X(`st.nar='deep';VT.ready=null;VT.w=null;VT.fail='';VT.cache.clear();0`)); } finally { big.stop(); }
      if (!info.voice) await talk();
      info.cover = await pg.evaluate(() => X('window.R.D0-1.1'));  // the title picture, before the spoken ending
      await grab(`(async()=>{let r=window.R;const o=await encode(r,()=>{});if(!o.sound)throw Error('The video has no sound.');return o.blob})()`, 'raw.mp4');
      sh('ffmpeg', ['-v', 'error', '-y', '-i', `${OUT}/raw.mp4`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-maxrate', '5M', '-bufsize', '10M', '-pix_fmt', 'yuv420p', '-g', '60', '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '128k', '-movflags', '+faststart', `${OUT}/reel.mp4`]);
      fs.rmSync(`${OUT}/raw.mp4`);
      info.seconds = +sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `${OUT}/reel.mp4`]);
      if (!sh('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', `${OUT}/reel.mp4`])) throw Error('The video has no sound.');
    }
    const pics = async (fn, base) => {
      const k = await pg.evaluate(f => X(`(async()=>{setR(window.R);window.P=await ${f}(window.R);return window.P.length})()`), fn), L = [];
      for (let i = 0; i < k; i++) { const f = `${base}-${i + 1}.jpg`; await grab(`window.P[${i}]`, f); L.push(f); } return L;
    };
    if (want.swipe) info.swipe = await pics('swipePost', 'swipe');
    if (want.story) info.story = await pics('storyPics', 'story');
    return info;
  } finally { await br.close(); srv.close(); }
}

// ----- a public address for the files, which Instagram reads once -----
function host(files) {
  if (E.MEDIA_BASE) return files.map(f => [`${E.MEDIA_BASE}/${f}`]);
  const dir = fs.mkdtempSync(path.join(E.RUNNER_TEMP || '/tmp', 'media-')), G = (...a) => sh('git', a, { cwd: dir }), me = process.cwd();
  G('init', '-q', '-b', 'media'); who(dir);
  for (const f of files) fs.copyFileSync(path.join(me, OUT, f), path.join(dir, f));
  G('add', '.'); G('commit', '-q', '-m', 'Files for the latest post');
  // fetch the commit into the main checkout, which already has permission to push
  sh('git', ['fetch', '-q', dir, 'media']); const sha = sh('git', ['rev-parse', 'FETCH_HEAD']);
  sh('git', ['push', '-q', '--force', 'origin', `${sha}:refs/heads/media`]); fs.rmSync(dir, { recursive: true, force: true });
  return files.map(f => [`https://raw.githubusercontent.com/${E.GITHUB_REPOSITORY}/${sha}/${f}`, `https://cdn.jsdelivr.net/gh/${E.GITHUB_REPOSITORY}@${sha}/${f}`]);
}
function who(cwd = '.') { sh('git', ['config', 'user.name', 'autopost'], { cwd }); sh('git', ['config', 'user.email', 'autopost@users.noreply.github.com'], { cwd }); }
function remember() {
  state.posts = state.posts.slice(-200); fs.writeFileSync('state.json', JSON.stringify(state, null, 1) + '\n');
  if (E.NO_GIT) return; who(); sh('git', ['add', 'state.json']);
  if (!sh('git', ['status', '--porcelain', 'state.json'])) return;
  sh('git', ['commit', '-q', '-m', 'Remember what was posted']);
  for (let i = 0; ; i++) try { sh('git', ['pull', '-q', '--rebase', '--autostash', 'origin', E.GITHUB_REF_NAME || 'main']); sh('git', ['push', '-q', 'origin', 'HEAD:' + (E.GITHUB_REF_NAME || 'main')]); return; } catch (e) { if (i > 2) throw e; }
}

// ----- Instagram -----
// The sign-in lasts 60 days. It is renewed here and kept in state.json, locked with the first token, which only GitHub's secret store has.
const lock = () => crypto.hkdfSync('sha256', E.IG_TOKEN, 'toon-autopost', 'ig', 32);
const seal = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', Buffer.from(lock()), iv), b = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64'); };
const open = s => { const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(lock()), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };
async function api(method, url, params, name) {
  const u = new URL(url), o = { method, headers: {} };
  if (method == 'GET') for (const k in params) u.searchParams.set(k, params[k]); else o.body = new URLSearchParams(params);
  const r = await fetch(u, o), t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = {}; }
  if (!r.ok || j.error) { const e = Error(`${name}: ${j.error?.error_user_msg || j.error?.message || j.error_description || 'answer ' + r.status}`); e.code = j.error?.code; throw e; } return j;
}
let igT = null;
async function igToken() {
  if (igT) return igT; let t = E.IG_TOKEN.trim(), at = 0; if (UNI) { delete state.ig; return igT = t; }
  if (state.ig) try { t = open(state.ig.key); at = Date.parse(state.ig.renewed); } catch { say('A new Instagram token was added, so the old one is dropped.'); delete state.ig; }
  if (!E.DRY_ACCOUNTS && Date.now() - at > 6 * 864e5) try {
    const j = await api('GET', `${IG}/refresh_access_token`, { grant_type: 'ig_refresh_token', access_token: t }, 'Renewing the Instagram sign-in');
    t = j.access_token; if (E.GITHUB_ACTIONS) console.log('::add-mask::' + t); state.ig = { key: seal(t), renewed: new Date().toISOString() }; say('Instagram sign-in renewed for 60 days.');
  } catch (e) { say(e.message + '. (Normal on the first day: a new token can only be renewed after 24 hours.)'); }
  return igT = t;
}
const igMe = async () => { if (UNI) return igMine(); const j = await api('GET', `${IG}/me`, { fields: 'user_id,username', access_token: await igToken() }, 'Opening your Instagram account'); return { id: j.user_id || j.id, name: j.username }; };
async function igMine() {
  const j = await api('GET', `${IG}/me/assigned_instagram_accounts`, { fields: 'id,username', access_token: await igToken() }, 'Opening your Instagram account'), L = j.data || [];
  const want = String(cfg.instagram.username || '').replace(/^@/, '').toLowerCase(), a = want ? L.find(x => String(x.username).toLowerCase() == want) : L[0];
  if (!L.length) throw Error('Opening your Instagram account: this key has no Instagram account attached. Make the key again and choose your PaisaToons account.');
  if (!a) throw Error(`Opening your Instagram account: this key does not include ${want}.`);
  if (!want && L.length > 1) throw Error('Opening your Instagram account: this key has more than one account (' + L.map(x => x.username).join(', ') + '). Put the right one in config.json as "username".');
  return { id: a.id, name: a.username };
}
async function igReady(id, name) {
  for (let i = 0; i < 60; i++) { const j = await api('GET', `${IG}/${id}`, { fields: 'status_code,status', access_token: await igToken() }, name); if (j.status_code == 'FINISHED') return; if (j.status_code == 'ERROR' || j.status_code == 'EXPIRED') throw Error(`${name}: Instagram could not read the file (${j.status || j.status_code})`); await sleep(PAUSE); }
  throw Error(`${name}: Instagram took too long`);
}
// try each public address in turn
async function igBox(me, urls, key, more, name) { let err; for (const u of urls) try { const j = await api('POST', `${IG}/${me}/media`, { ...more, [key]: u, access_token: await igToken() }, name); await igReady(j.id, name); return j.id; } catch (e) { err = e; say(e.message); } throw err; }
const igPublish = async (me, id, name) => (await api('POST', `${IG}/${me}/media_publish`, { creation_id: id, access_token: await igToken() }, name)).id;
const caption = (i, yt) => `${i.cap}\n\n${yt ? 'Like and subscribe' : 'Like, save and follow' + (cfg.instagram.username ? ' @' + cfg.instagram.username : '')} for a new story every day.\n\n${i.tags}`.slice(0, 2200);

// ----- YouTube -----
async function ytToken() { return (await api('POST', `${GO}/token`, { client_id: E.YT_CLIENT_ID, client_secret: E.YT_CLIENT_SECRET, refresh_token: E.YT_REFRESH_TOKEN, grant_type: 'refresh_token' }, 'Opening your YouTube account')).access_token; }
async function ytPost(i) {
  const t = await ytToken(), f = fs.readFileSync(`${OUT}/reel.mp4`), clean = s => s.replace(/[<>]/g, '');
  const title = clean(i.title + (i.part && !/part \d/i.test(i.title) ? `, part ${i.part[0]} of ${i.part[1]}` : '')).slice(0, 90) + ' #Shorts';
  const r = await fetch(`${YT}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, { method: 'POST', headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(f.length) },
    body: JSON.stringify({ snippet: { title, description: clean(caption(i, true)), tags: i.tags.replace(/#/g, '').split(' ').filter(Boolean).slice(0, 12), categoryId: '1', defaultLanguage: 'en' }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: !!cfg.youtube.madeForKids } }) });
  if (!r.ok) throw Error('YouTube: ' + ((await r.json().catch(() => ({}))).error?.message || r.status));
  const p = await fetch(r.headers.get('location'), { method: 'PUT', headers: { authorization: 'Bearer ' + t, 'content-type': 'video/mp4' }, body: f }), j = await p.json().catch(() => ({}));
  if (!p.ok) throw Error('YouTube: ' + (j.error?.message || p.status)); if (j.status?.privacyStatus && j.status.privacyStatus != 'public') say(`YouTube set this video to ${j.status.privacyStatus}. Change it to Public in YouTube Studio.`); return j.id;
}

// ----- one run -----
async function main() {
  const auto = !!E.SCHEDULE, hasIg = !!E.IG_TOKEN, hasYt = !!(E.YT_REFRESH_TOKEN && E.YT_CLIENT_ID && E.YT_CLIENT_SECRET);
  if (E.WHAT == 'check my accounts') { let bad = 0; for (const [n, on, f] of [['Instagram', hasIg, async () => 'connected as ' + (await igMe()).name], ['YouTube', hasYt, async () => (await ytToken(), 'connected')]]) try { say(`${n}: ${on ? await f() : 'not added yet'}`); } catch (e) { bad = 1; say(`${n}: PROBLEM. ${e.message}`); } remember(); process.exitCode = bad; return; }
  if (auto && !cfg.on) return say('Posting is switched off in config.json.');
  const job = auto ? PLAN[E.SCHEDULE] : HAND[E.WHAT];
  if (auto && !job) throw Error('Unknown time: ' + E.SCHEDULE);
  if (!job) { const i = await produce(state.next, { reel: 1, swipe: 1, story: 1 }); fs.writeFileSync(`${OUT}/caption.txt`, caption(i) + '\n'); return say(`Test only. Made "${i.title}", ${i.seconds.toFixed(0)} seconds, ${i.swipe.length} swipe pictures, ${i.story.length} story pictures, voice: ${i.voice || 'website'}. Nothing was posted.`); }
  const [kind, ...where] = job, day = new Date().toISOString().slice(0, 10), did = p => auto && state.posts.some(x => x.day == day && x.kind == kind && x.to == p && x.by == E.SCHEDULE);
  const to = where.filter(p => (p == 'ig' ? hasIg : hasYt) && !did(p)); for (const p of where) if (!(p == 'ig' ? hasIg : hasYt)) say((p == 'ig' ? 'Instagram' : 'YouTube') + ' is not set up yet, skipped.');
  if (!to.length) { if (!auto) throw Error('Add your account keys first.'); return say('Nothing to post.'); }
  if (to.includes('ig') && E.IS_PRIVATE == 'true') throw Error('This project is Private, so Instagram cannot collect the files. Open Settings, General, Danger Zone, Change visibility, and choose Public.');
  const note = (p, id, n, title) => { state.posts.push({ day, kind, to: p, n, title, id, ...(auto && { by: E.SCHEDULE }) }); remember(); say(`Posted to ${p == 'ig' ? 'Instagram' : 'YouTube'}: ${title}`); };
  if (kind == 'swipe') {
    if (auto && !cfg.instagram.swipe) return say('Swipe posts are switched off.');
    const last = state.posts.filter(x => x.kind == 'reel' && x.to == 'ig').at(-1); if (!last || state.posts.some(x => x.kind == 'swipe' && x.n == last.n)) return say('No new reel to turn into a swipe post.');
    const me = await igMe(), i = await produce(last.n, { swipe: 1 }), urls = host(i.swipe), kids = [];
    for (const u of urls) kids.push(await igBox(me.id, u, 'image_url', { is_carousel_item: 'true' }, 'Swipe picture'));
    const box = (await api('POST', `${IG}/${me.id}/media`, { media_type: 'CAROUSEL', children: kids.join(','), caption: caption(i), access_token: await igToken() }, 'Swipe post')).id; await igReady(box, 'Swipe post');
    return note('ig', await igPublish(me.id, box, 'Swipe post'), last.n, i.title);
  }
  const n = state.next, me = to.includes('ig') ? await igMe().catch(e => (say(e.message), { err: e })) : null, i = await produce(n, { reel: 1, story: to.includes('ig') && cfg.instagram.story }), bad = []; let good = 0;
  const ok = (...a) => { if (!good++) state.next = n + 1; note(...a); };
  if (to.includes('yt')) try { ok('yt', await ytPost(i), n, i.title); } catch (e) { bad.push(e.message); }
  if (to.includes('ig')) try {
    if (me.err) throw me.err; const files = ['reel.mp4', ...(i.story || []).slice(0, 1)], urls = host(files);
    const box = await igBox(me.id, urls[0], 'video_url', { media_type: 'REELS', caption: caption(i), share_to_feed: 'true', thumb_offset: String(Math.round(Math.max(0, i.cover) * 1000)) }, 'Reel'); ok('ig', await igPublish(me.id, box, 'Reel'), n, i.title);
    if (urls[1]) try { const s = await igBox(me.id, urls[1], 'image_url', { media_type: 'STORIES' }, 'Story'); await igPublish(me.id, s, 'Story'); say('Story posted.'); } catch (e) { bad.push(e.message); }
  } catch (e) { bad.push(e.message); }
  remember(); if (bad.length) throw Error(bad.join('\n'));
}
main().catch(e => { try { remember(); } catch {} console.error('\nPROBLEM: ' + e.message); process.exitCode = 1; });
