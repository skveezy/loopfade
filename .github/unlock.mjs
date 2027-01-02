// Looks for donations that carry a LoopFade code and unlocks LoopFade Pro for those codes. GitHub runs it every ten minutes, see workflows/unlock.yml.
// Nothing about the people who donate is written down or printed: no names, no amounts, no messages. What it leaves in unlock/ is a small locked box that only the right code can open.
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const API = process.env.DONATIONS || 'https://streamlabs.com/api/v2.0/donations', token = (process.env.STREAMLABS_TOKEN || '').trim(), key = Buffer.from((process.env.PRO_KEY || '').trim(), 'base64');
const sha = s => createHash('sha256').update(s).digest(), AB = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const none = [!token && 'STREAMLABS_TOKEN', !key.length && 'PRO_KEY'].filter(Boolean); if (none.length) { console.log('Not set up yet, missing in the secrets: ' + none.join(' and ')); process.exit(0); }
// a mark of the right key, so that a badly pasted one is seen at once; the key itself cannot be made from it
if (sha(Buffer.concat([Buffer.from('loopfade key '), key])).toString('hex').slice(0, 16) !== (process.env.KEY_MARK || 'ca55cd2ee933bec4')) { console.log('PRO_KEY is not the right key: paste the whole text into the secret again'); process.exit(0); }

// the codes in one message; the last sign of a code is made from the others, so an ordinary word is never taken for a code
const codes = text => [...String(text || '').toUpperCase().matchAll(/LF((?:[\s\-\u2010-\u2015]*[0-9A-Z]){16})/g)].map(m => m[1].replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')).filter(c => AB[sha('loopfade check ' + c.slice(0, 15))[0] % 32] === c[15]);

let down = '', why = '';
async function page(before) {
  for (let k = 0; ; k++) {
    let r; try { r = await fetch(`${API}?limit=100${before ? '&before=' + before : ''}`, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, signal: AbortSignal.timeout(20000) }); } catch { r = { status: 0 }; }
    if (r.status === 200) return (await r.json()).data || []; if (r.status === 401 || r.status === 403) { const t = await r.text(); let m = 'a web page, not an answer'; try { const j = JSON.parse(t); m = String(j.message || j.error_description || j.error || 'no reason given').slice(0, 120); } catch {} why = `${r.status}, ${m}`; return null; } if (k === 2) { down = r.status || 'no connection'; return []; } await new Promise(f => setTimeout(f, 5000));
  }
}

mkdirSync('unlock', { recursive: true }); const was = existsSync('unlock/state.json') ? JSON.parse(readFileSync('unlock/state.json', 'utf8')) : {}; let list = [], ok = true, last;
for (let k = 0; k < 5; k++) { const d = await page(last); if (!d) { ok = false; break; } list.push(...d); if (d.length < 100) break; last = d[d.length - 1].donation_id; }
for (const c of new Set(list.flatMap(d => codes(d.message)))) {
  const file = `unlock/${sha('loopfade id ' + c).toString('hex').slice(0, 32)}.json`; if (existsSync(file)) continue;
  const iv = randomBytes(12), q = createCipheriv('aes-256-gcm', sha('loopfade box ' + c), iv), box = Buffer.concat([q.update(key), q.final(), q.getAuthTag()]); writeFileSync(file, JSON.stringify({ iv: iv.toString('base64'), box: box.toString('base64') }) + '\n');
}
// one change a month keeps the timer alive: GitHub stops timers in places where nothing happens for 60 days
const now = { ok, month: new Date().toISOString().slice(0, 7) }; if (was.ok !== now.ok || was.month !== now.month) writeFileSync('unlock/state.json', JSON.stringify(now) + '\n');
console.log(ok ? down ? `Streamlabs did not answer (${down}), the next run tries again` : 'Done' : `Streamlabs does not accept the token (${why}). Make a new one and put it into the secret STREAMLABS_TOKEN`); if (!ok && was.ok !== false) process.exitCode = 1;  // fails once, so one mail comes and not one every ten minutes
