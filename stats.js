// 이용 현황 기록 (이름·개인정보 없음): 방문 기기 수, 날짜별 방문, 많이 누른 공고.
import { firebaseConfig as C } from './firebase-config.js';
const DOC = `projects/${C.projectId}/databases/(default)/documents`;
const URL_ = `https://firestore.googleapis.com/v1/${DOC}:commit?key=${C.apiKey}`;
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};
function device() {
  let id = ls.get('cy-device');
  if (!id) { id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); ls.set('cy-device', id); }
  return id;
}
function commit(writes) {
  return fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ writes }), keepalive: true }).catch(() => {});
}
const s = (v) => ({ stringValue: String(v) });
const ts = (f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' });

export function logVisit() {
  const d = today(), id = device();
  if (ls.get('cy-last') === d) return;
  const first = !ls.get('cy-last');
  ls.set('cy-last', d);
  const fields = first ? { firstDay: s(d), lastDay: s(d) } : { lastDay: s(d) };
  commit([
    { update: { name: `${DOC}/cheongyak_devices/${id}`, fields }, updateMask: { fieldPaths: Object.keys(fields) }, updateTransforms: [ts('last')] },
    { update: { name: `${DOC}/cheongyak_daily/${d}_${id}`, fields: { day: s(d) } }, currentDocument: { exists: false }, updateTransforms: [ts('last')] },
  ]);
}

function key(str) { let h = 5381; for (const c of str) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return 'c' + h.toString(36); }
export function logClick(item) {
  commit([{
    update: { name: `${DOC}/cheongyak_clicks/${key(item.id)}`, fields: { name: s(item.name.slice(0, 150)), src: s(item.src) } },
    updateMask: { fieldPaths: ['name', 'src'] },
    updateTransforms: [{ fieldPath: 'n', increment: { integerValue: '1' } }, ts('last')],
  }]);
}
