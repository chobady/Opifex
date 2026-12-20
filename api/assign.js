// Notifica push quando assegni un elemento condiviso a un membro del gruppo (app Android).
// POST { gid, itemId, title } con il token di login di chi assegna.
// Legge il gruppo con il token di chi chiama (le regole di Firestore controllano che sia un membro);
// per inviare la notifica serve FIREBASE_SERVICE_ACCOUNT su Vercel.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { parseFirebaseConfig } from '../shared/parseConfig.js';
import { COMMITTED_FIREBASE_CONFIG } from '../shared/firebase.committed.js';
import { sendPush, decFields } from './_lib/fs.js';

const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

const TEXT = {
  it: { assigned: (who) => `${who} ti ha assegnato`, added: (who, g) => `${who} ha aggiunto in ${g}`, someone: 'Qualcuno' },
  en: { assigned: (who) => `${who} assigned you`, added: (who, g) => `${who} added to ${g}`, someone: 'Someone' },
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST' });
  try {
    const cfg = parseFirebaseConfig(COMMITTED_FIREBASE_CONFIG) || parseFirebaseConfig(process.env.VITE_FIREBASE_CONFIG);
    const header = req.headers.authorization || '';
    const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!cfg || !idToken) return res.status(401).json({ error: 'login' });
    const { payload } = await jwtVerify(idToken, JWKS, { issuer: `https://securetoken.google.com/${cfg.projectId}`, audience: cfg.projectId });
    const me = payload.user_id || payload.sub;

    const body = typeof req.body === 'object' && req.body ? req.body : JSON.parse(req.body || '{}');
    const gid = String(body.gid || '').replace(/[^A-Za-z0-9_-]/g, '');
    const itemId = String(body.itemId || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!gid || !itemId) return res.status(400).json({ error: 'dati' });

    const base = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/groups/${gid}`;
    const auth = { authorization: `Bearer ${idToken}` };
    const [gRes, iRes] = await Promise.all([fetch(base, { headers: auth }), fetch(`${base}/items/${itemId}`, { headers: auth })]);
    if (!gRes.ok || !iRes.ok) return res.status(403).json({ error: 'gruppo' });
    const group = decFields((await gRes.json()).fields);
    const item = decFields((await iRes.json()).fields);
    // Assegnato a qualcuno: avviso solo lui. Per chiunque: avviso tutti gli altri membri.
    const members = group.members || [];
    const targets = item.assignee ? [item.assignee] : members;
    let sent = 0;
    let devices = 0;
    for (const target of targets) {
      if (target === me || !members.includes(target)) continue;
      const info = group.memberInfo?.[target] || {};
      const lang = info.lang === 'en' ? 'en' : 'it';
      const who = group.memberInfo?.[me]?.name || TEXT[lang].someone;
      const title = item.assignee ? TEXT[lang].assigned(who) : TEXT[lang].added(who, group.name || 'Famiglia');
      const tokens = (Array.isArray(info.push) ? info.push : []).filter(Boolean).slice(0, 5);
      devices += tokens.length;
      for (const t of tokens) if (await sendPush(t, { title, body: String(item.title || '').slice(0, 140), data: { itemId, gid } })) sent += 1;
    }
    return res.status(200).json({ sent, devices });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'errore' });
  }
}
