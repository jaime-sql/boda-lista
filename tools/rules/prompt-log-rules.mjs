/**
 * Rules check for prompt_logs outcome / error_code.
 * Run with:
 *   npx firebase-tools emulators:exec --only firestore --project demo-boda-lista "node tools/rules/prompt-log-rules.mjs"
 */
import { deleteApp, initializeApp } from 'firebase/app';
import { addDoc, collection, connectFirestoreEmulator, getFirestore, terminate } from 'firebase/firestore';

const projectId = 'demo-boda-lista';
const app = initializeApp({ apiKey: 'demo', projectId, appId: 'demo-boda-lista' });
const db = getFirestore(app);
const host = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
const [hostname, portText] = host.split(':');
connectFirestoreEmulator(db, hostname, Number(portText || 8080));

function base(over) {
  return {
    ts: '2026-11-29T18:00:00.000Z',
    feature: 'guest_question',
    route: 'cloud',
    fallback_reason: 'no_threshold',
    latency_ms: 120,
    input_chars: 40,
    output_chars: 18,
    model: 'gemini-3.5-flash-lite',
    confidence: null,
    session_id: 'session-12345678',
    lang: 'es',
    ...over,
  };
}

let failed = false;

async function allow(name, data) {
  try {
    await addDoc(collection(db, 'prompt_logs'), data);
    console.log(`PASS allow ${name}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL allow ${name}`, error.code ?? error.message);
  }
}

async function deny(name, data) {
  try {
    await addDoc(collection(db, 'prompt_logs'), data);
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

await allow('ok row', base({ outcome: 'ok' }));
await allow('error row', base({ outcome: 'error', output_chars: 0, error_code: '429' }));
await deny('bad outcome', base({ outcome: 'failed' }));
await deny(
  'error message as code',
  base({ outcome: 'error', output_chars: 0, error_code: 'prepayment credits are depleted' }),
);

await terminate(db);
await deleteApp(app);
if (failed) process.exit(1);
