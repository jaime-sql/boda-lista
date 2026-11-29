/**
 * Rules check for song dedications.
 * Run with:
 *   npx firebase-tools emulators:exec --only firestore --project demo-boda-lista "node tools/rules/song-rules.mjs"
 */
import { deleteApp, initializeApp } from 'firebase/app';
import { addDoc, collection, connectFirestoreEmulator, getFirestore, terminate } from 'firebase/firestore';

const projectId = 'demo-boda-lista';
const app = initializeApp({ apiKey: 'demo', projectId, appId: 'demo-boda-lista' });
const db = getFirestore(app);
const host = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
const [hostname, portText] = host.split(':');
connectFirestoreEmulator(db, hostname, Number(portText || 8080));

function song(over = {}) {
  return {
    household_id: 'FAM-24',
    slot: 1,
    title: 'Vivir mi vida',
    artist: 'Marc Anthony',
    energy: 'dance',
    ambiguous: false,
    raw_text: 'Play Vivir mi vida for my sister Karla',
    ts: '2026-11-29T18:00:00.000Z',
    ...over,
  };
}

let failed = false;

async function allow(name, data) {
  try {
    await addDoc(collection(db, 'songs'), data);
    console.log(`PASS allow ${name}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL allow ${name}`, error.code ?? error.message);
  }
}

async function deny(name, data) {
  try {
    await addDoc(collection(db, 'songs'), data);
    failed = true;
    console.error(`FAIL deny ${name}: write was allowed`);
  } catch (error) {
    if (error.code === 'permission-denied') console.log(`PASS deny ${name}`);
    else {
      failed = true;
      console.error(`FAIL deny ${name}`, error.code ?? '', error.message);
    }
  }
}

await allow('song without dedication', song());
await allow(
  'dedication fields',
  song({ dedicated_to: 'Karla', dedication_message: 'she just got engaged' }),
);
await allow('null dedication fields', song({ dedicated_to: null, dedication_message: null }));
await allow('title at 120', song({ title: 'a'.repeat(120) }));
await allow('message at 280', song({ dedication_message: 'm'.repeat(280) }));

await deny('title too long', song({ title: 'a'.repeat(121) }));
await deny('artist too long', song({ artist: 'a'.repeat(121) }));
await deny('dedicated_to too long', song({ dedicated_to: 'k'.repeat(81) }));
await deny('message too long', song({ dedication_message: 'm'.repeat(281) }));
await deny('empty dedication', song({ dedicated_to: '' }));
await deny('extra field', song({ guest_name: 'Karla' }));

await terminate(db);
await deleteApp(app);
if (failed) process.exit(1);
