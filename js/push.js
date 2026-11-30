// Notificações do Jeremias (push): cobranças de hora em hora, 8h às 18h, segunda a sexta, mesmo com o CRM fechado.
import { api } from './api.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { toast, esc } from './ui.js';

const FN = `${SUPABASE_URL}/functions/v1/jeremias-push`;
const ua = navigator.userAgent;
export const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

let reg = null;
export async function registerSW() {
  if (!('serviceWorker' in navigator) || api.demo) return null;
  try { reg = await navigator.serviceWorker.register('sw.js', { scope: './' }); } catch { reg = null; }
  return reg;
}

const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

// situação das notificações neste aparelho
export async function pushState() {
  if (api.demo) return { state: sessionStorage.getItem('demo-push') === '1' ? 'on' : 'off' };
  if (isIOS && !isStandalone()) return { state: 'ios-install' };
  if (!supported()) return { state: 'unsupported' };
  if (Notification.permission === 'denied') return { state: 'denied' };
  const r = reg || (await navigator.serviceWorker.getRegistration());
  const sub = r && (await r.pushManager.getSubscription());
  return { state: sub && Notification.permission === 'granted' ? 'on' : 'off' };
}

export async function enablePush() {
  if (api.demo) { sessionStorage.setItem('demo-push', '1'); toast('Notificações ativadas (demonstração).'); return true; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('As notificações não foram permitidas. Libere nas configurações do navegador.'); return false; }
  const r = reg || (await registerSW()) || (await navigator.serviceWorker.ready);
  const res = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, body: JSON.stringify({ action: 'public_key' }) });
  const { key, error } = await res.json().catch(() => ({}));
  if (!key) throw new Error(error || 'A função "jeremias-push" ainda não foi publicada no Supabase.');
  let sub = await r.pushManager.getSubscription();
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const j = sub.toJSON();
  await api.savePushSub({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device: `${isIOS ? 'iPhone/iPad' : /Android/i.test(ua) ? 'Android' : 'Computador'} · ${new Date().toLocaleDateString('pt-BR')}` });
  toast('Pronto! O Jeremias vai te chamar de hora em hora 🔔');
  return true;
}

export async function disablePush() {
  if (api.demo) { sessionStorage.removeItem('demo-push'); return; }
  const r = reg || (await navigator.serviceWorker.getRegistration());
  const sub = r && (await r.pushManager.getSubscription());
  if (sub) { await api.deletePushSub(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
  toast('Notificações desativadas neste aparelho.');
}

export async function testPush() {
  if (api.demo) return toast('Na demonstração o teste só abre o pop-up.');
  const data = await api.pushTest();
  toast(data.sent ? 'Teste enviado! Deve chegar em alguns segundos.' : 'Nenhum aparelho seu com notificações ativas.');
}

// cartão para ativar (Perfil e pop-up do Jeremias)
export async function pushCard() {
  const st = (await pushState()).state;
  const msg = {
    on: 'Ativadas neste aparelho. O Jeremias te chama de hora em hora, das 8h às 18h, de segunda a sexta.',
    off: 'Receba as cobranças do Jeremias no celular e no computador, mesmo com o CRM fechado.',
    'ios-install': 'No iPhone, primeiro instale o CRM: toque em Compartilhar <b>⎋</b> → <b>Adicionar à Tela de Início</b>. Depois abra o CRM pelo ícone novo e ative aqui.',
    denied: 'As notificações estão bloqueadas neste navegador. Libere em Configurações do site → Notificações e volte aqui.',
    unsupported: 'Este navegador não recebe notificações. No celular, use o Chrome (Android) ou instale o CRM na tela inicial (iPhone).'
  }[st];
  return `<section class="card push-card rise" data-push="${st}"><h3>🔔 Notificações do Jeremias</h3><p class="muted">${msg}</p>
    <div class="push-acts">${st === 'off' ? '<button class="btn btn-red btn-sm" data-pa="on">Ativar notificações</button>' : ''}
    ${st === 'on' ? '<button class="btn btn-white btn-sm" data-pa="test">Enviar um teste</button><button class="btn btn-ghost btn-sm" data-pa="off">Desativar</button>' : ''}</div></section>`;
}
export function bindPushCard(root, refresh) {
  root.querySelectorAll('[data-pa]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      if (b.dataset.pa === 'on') await enablePush();
      else if (b.dataset.pa === 'off') await disablePush();
      else await testPush();
    } catch (e) { toast(esc(e.message)); }
    b.disabled = false; refresh && refresh();
  }));
}

// som curto e amigável (sem arquivo: tocado pelo próprio navegador)
let actx = null;
export function chime() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t0 = actx.currentTime;
    [[784, 0], [988, 0.13], [1319, 0.26]].forEach(([f, d]) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.22, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.35);
      o.connect(g).connect(actx.destination); o.start(t0 + d); o.stop(t0 + d + 0.4);
    });
  } catch { /* sem som neste navegador */ }
}
// o navegador só libera som depois do primeiro toque na página
addEventListener('pointerdown', () => { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch { /* */ } }, { once: true });
