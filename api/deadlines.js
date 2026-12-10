'use strict';
// Vercel serverless function: GET /api/deadlines
// Reads MANAGEBAC_ICAL_URL and ACCESS_KEY from Vercel Environment Variables,
// fetches the ManageBac calendar on the server, parses it with node-ical and
// returns upcoming deadlines, soonest first. The calendar link never reaches the browser.
const crypto = require('crypto');
const ical = require('node-ical');

// An event counts as a deadline if it is all-day, or its title/description contains one of these words.
const DEADLINE = /\b(due|deadline|submit|submission|homework|assignment|task|project|essay|report|draft|coursework|test|exam|quiz|assessment|summative|formative|oral|presentation|criteria|criterion|reflection)(?:s|es)?\b/i;
const CACHE_MS = 60 * 1000;
let cache = { at: 0, data: null };

const val = v => (v && typeof v === 'object' && 'val' in v ? v.val : v) || '';
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const sameKey = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const pad = n => String(n).padStart(2, '0');

function toDeadlines(parsed, now) {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1); // keep yesterday so just-missed work still shows
  const limit = new Date(now.getTime() + 180 * 864e5);
  const out = [];
  for (const ev of Object.values(parsed || {})) {
    if (!ev || ev.type !== 'VEVENT' || !ev.start) continue;
    if (String(ev.status || '').toUpperCase() === 'CANCELLED') continue;
    let start = ev.start;
    if (ev.rrule) { const next = ev.rrule.after(cutoff, true); if (!next) continue; start = next; }
    const allDay = ev.datetype === 'date';
    const title = String(val(ev.summary)).trim();
    const description = String(val(ev.description));
    if (!allDay && !DEADLINE.test(title + ' ' + description)) continue;
    const date = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
    const due = allDay ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59) : start;
    if (due < cutoff || due > limit) continue;
    out.push({ uid: String(ev.uid || title + date), title: title || 'Untitled', description: description.slice(0, 300), location: String(val(ev.location)), allDay, date, due: due.toISOString() });
  }
  return out.sort((a, b) => new Date(a.due) - new Date(b.due)).slice(0, 300);
}

async function loadDeadlines() {
  if (cache.data && Date.now() - cache.at < CACHE_MS) return cache.data;
  const raw = process.env.MANAGEBAC_ICAL_URL;
  if (!raw) throw Object.assign(new Error('MANAGEBAC_ICAL_URL is not set. Add it in Vercel under Settings, Environment Variables, then redeploy.'), { status: 500 });
  const url = raw.trim().replace(/^webcal:/i, 'https:');
  if (!/^https:\/\//i.test(url)) throw Object.assign(new Error('MANAGEBAC_ICAL_URL must start with https:// or webcal://.'), { status: 500 });
  let text;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { Accept: 'text/calendar' } });
    if (!r.ok) throw new Error('ManageBac answered with HTTP ' + r.status + '. The calendar link may have expired. Generate a new one in ManageBac and update the variable.');
    text = await r.text();
  } catch (err) {
    const msg = err.name === 'TimeoutError' ? 'ManageBac did not respond in time.' : (String(err.message).startsWith('ManageBac') ? err.message : 'Could not reach ManageBac from the server.');
    throw Object.assign(new Error(msg), { status: 502 });
  }
  let parsed;
  try { parsed = await ical.async.parseICS(text); }
  catch { throw Object.assign(new Error('ManageBac did not return a valid iCal file.'), { status: 502 }); }
  const data = { fetchedAt: new Date().toISOString(), deadlines: toDeadlines(parsed, new Date()) };
  cache = { at: Date.now(), data };
  return data;
}

module.exports = async function handler(req, res) {
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
  if (req.method !== 'GET') return send(405, { error: 'Use GET.' });
  const key = process.env.ACCESS_KEY;
  if (!key) return send(500, { error: 'ACCESS_KEY is not set. Add it in Vercel under Settings, Environment Variables, then redeploy.' });
  if (!sameKey(req.headers['x-access-key'] || '', key)) { await new Promise(r => setTimeout(r, 600)); return send(401, { error: 'Access key missing or wrong.' }); }
  try { send(200, await loadDeadlines()); }
  catch (e) { console.error('deadlines:', e.message); send(e.status || 500, { error: e.message }); }
};
module.exports.toDeadlines = toDeadlines;
