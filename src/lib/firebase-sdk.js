import { initializeApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  getDoc,
  updateDoc,
  query,
  where,
  arrayUnion,
  arrayRemove,
  deleteField,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { firebaseConfig, cloudEnabled } from './firebase.js';

let app = null;
export let auth = null;
export let db = null;

if (cloudEnabled) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  try {
    db = initializeFirestore(app, {
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    db = initializeFirestore(app, { ignoreUndefinedProperties: true });
  }
}

export const onAuth = (cb) => onAuthStateChanged(auth, cb);
export const login = (email, pass) => signInWithEmailAndPassword(auth, email, pass);
export const register = (email, pass) => createUserWithEmailAndPassword(auth, email, pass);
export const resetPassword = (email) => sendPasswordResetEmail(auth, email);
export const logout = () => signOut(auth);
export const idToken = async () => (auth?.currentUser ? auth.currentUser.getIdToken() : null);


/* ---------- dati su Firestore ---------- */
const clean = (obj) => JSON.parse(JSON.stringify(obj));
// Dove sta un elemento: i miei in users/{uid}/items, quelli condivisi in groups/{gid}/items.
const itemDoc = (uid, id, group) => (group ? doc(db, 'groups', group, 'items', id) : doc(db, 'users', uid, 'items', id));
const randomCode = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(buf, (b) => abc[b % abc.length]).join('');
};

export const cloudStore = {
  subscribe(uid, cb, onError) {
    const state = {
      items: [],
      areas: [],
      settings: {},
      groups: [],
      groupItems: {},
      groupError: null,
      got: { items: false, areas: false, settings: false, groups: false },
    };
    const groupSubs = {};
    let stopped = false;
    // Elementi di un gruppo. Se Firebase rifiuta la lettura (succede subito dopo aver creato
    // il gruppo, prima che il server l'abbia registrato) riprovo invece di arrendermi.
    const listenGroup = (gid, attempt) => {
      groupSubs[gid] = onSnapshot(
        collection(db, 'groups', gid, 'items'),
        (s2) => {
          state.groupItems[gid] = s2.docs.map((d) => ({ ...d.data(), id: d.id, group: gid }));
          push();
        },
        () => {
          delete groupSubs[gid];
          if (stopped || attempt > 8) return;
          setTimeout(() => {
            if (!stopped && !groupSubs[gid] && state.groups.some((g) => g.id === gid)) listenGroup(gid, attempt + 1);
          }, Math.min(30000, 1500 * 2 ** attempt));
        },
      );
    };
    const push = () =>
      cb({
        items: [...state.items, ...Object.values(state.groupItems).flat()],
        areas: state.areas,
        settings: state.settings,
        groups: state.groups,
        groupError: state.groupError,
        ready: state.got.items && state.got.areas && state.got.settings && state.got.groups,
      });
    const fail = (err) => onError && onError(err);
    const u1 = onSnapshot(
      collection(db, 'users', uid, 'items'),
      (snap) => {
        state.items = snap.docs.map((d) => ({ ...d.data(), id: d.id, group: null }));
        state.got.items = true;
        push();
      },
      fail,
    );
    const u2 = onSnapshot(
      collection(db, 'users', uid, 'areas'),
      (snap) => {
        state.areas = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        state.got.areas = true;
        push();
      },
      fail,
    );
    const u3 = onSnapshot(
      doc(db, 'users', uid, 'meta', 'settings'),
      (snap) => {
        state.settings = snap.data() || {};
        state.got.settings = true;
        push();
      },
      fail,
    );
    // Gruppi di cui faccio parte, e per ognuno i suoi elementi condivisi.
    // Se le regole di Firestore non sono ancora aggiornate i gruppi restano vuoti, il resto funziona.
    let u4 = () => {};
    const listenGroups = (attempt) => {
    u4 = onSnapshot(
      query(collection(db, 'groups'), where('members', 'array-contains', uid)),
      (snap) => {
        state.groups = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        state.groupError = null;
        const ids = new Set(state.groups.map((g) => g.id));
        for (const gid of Object.keys(groupSubs))
          if (!ids.has(gid)) {
            groupSubs[gid]();
            delete groupSubs[gid];
            delete state.groupItems[gid];
          }
        for (const gid of ids) if (!groupSubs[gid]) listenGroup(gid, 0);
        state.got.groups = true;
        push();
      },
      (err) => {
        state.groupError = err?.code || 'error';
        state.got.groups = true;
        push();
        // riprovo: per esempio dopo che hai pubblicato le regole nuove
        if (!stopped && attempt < 8) setTimeout(() => !stopped && listenGroups(attempt + 1), Math.min(60000, 3000 * 2 ** attempt));
      },
    );
    };
    listenGroups(0);
    return () => {
      stopped = true;
      u1();
      u2();
      u3();
      u4();
      Object.values(groupSubs).forEach((f) => f());
    };
  },
  // prevGroup: dove stava prima (se l'elemento passa da mio a condiviso o viceversa lo sposto).
  async saveItem(uid, item, prevGroup) {
    const group = item.group || null;
    const data = clean({ ...item });
    delete data.group;
    await setDoc(itemDoc(uid, item.id, group), data);
    if (prevGroup !== undefined && (prevGroup || null) !== group) await deleteDoc(itemDoc(uid, item.id, prevGroup)).catch(() => {});
  },
  removeItem: (uid, id, group) => deleteDoc(itemDoc(uid, id, group)),
  saveArea: (uid, area) => setDoc(doc(db, 'users', uid, 'areas', area.id), clean(area)),
  removeArea: (uid, id) => deleteDoc(doc(db, 'users', uid, 'areas', id)),
  saveSettings: (uid, patch) => setDoc(doc(db, 'users', uid, 'meta', 'settings'), clean(patch), { merge: true }),
  // Le foto stanno in documenti separati (max ~1 MB ciascuno), cosi' la lista resta leggera.
  savePhoto: (uid, id, data) => setDoc(doc(db, 'users', uid, 'photos', id), { data, at: Date.now() }),
  getPhoto: async (uid, id) => (await getDoc(doc(db, 'users', uid, 'photos', id))).data()?.data || null,
  removePhoto: (uid, id) => deleteDoc(doc(db, 'users', uid, 'photos', id)),

  /* ---------- gruppi ---------- */
  async createGroup(uid, { name, me }) {
    const ref = doc(collection(db, 'groups'));
    await setDoc(ref, { name, owner: uid, members: [uid], memberInfo: { [uid]: me }, rooms: [], createdAt: Date.now() });
    return ref.id;
  },
  saveGroup: (gid, patch) => updateDoc(doc(db, 'groups', gid), clean(patch)),
  setMemberInfo: (gid, uid, info) => updateDoc(doc(db, 'groups', gid), { [`memberInfo.${uid}`]: clean(info) }),
  async createInvite(uid, gid) {
    const code = randomCode();
    await setDoc(doc(db, 'invites', code), { gid, createdBy: uid, createdAt: Date.now() });
    return code;
  },
  async joinGroup(uid, code, me) {
    const c = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const inv = await getDoc(doc(db, 'invites', c));
    if (!inv.exists()) throw new Error('bad-code');
    const gid = inv.data().gid;
    await updateDoc(doc(db, 'groups', gid), { members: arrayUnion(uid), [`memberInfo.${uid}`]: clean(me), joinCode: c });
    return gid;
  },
  leaveGroup: (uid, gid) => updateDoc(doc(db, 'groups', gid), { members: arrayRemove(uid), [`memberInfo.${uid}`]: deleteField() }),
};
