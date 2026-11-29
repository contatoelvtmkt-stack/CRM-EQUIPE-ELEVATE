// Conta Azul: conexão da agência e sincronização do Financeiro e dos Clientes nos dois sentidos.
// O trabalho pesado fica na função "contaazul" do Supabase; aqui ficam a tela e os atalhos.
import { api, todayBR } from './api.js';
import { I, state, $, esc, toast, busy, ago } from './ui.js';

export const CA_LOGO = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="#2687e9"/><path d="M15 31.5 22.6 14h2.8L33 31.5h-3.6l-1.7-4.1h-7.4l-1.7 4.1zm6.4-7h5.2L24 18.1z" fill="#fff"/></svg>';

export const contaAzul = {
  status: { connected: false },
  async load() {
    try { this.status = await api.caStatus(); } catch { this.status = { connected: false }; }
    return this.status;
  },
  connected() { return !!this.status?.connected; },
  // volta do login da Conta Azul (?contaazul=ok)
  returnParam() {
    const qs = new URLSearchParams(location.search);
    const r = qs.get('contaazul');
    if (!r) return null;
    const msg = { ok: 'Conta Azul conectada! A primeira sincronização começou.', cancelado: 'Conexão com a Conta Azul cancelada.', erro: 'Não foi possível conectar a Conta Azul. Confira o Client ID, o Client Secret e o endereço de redirecionamento.' }[r];
    if (msg) setTimeout(() => toast(msg), 500);
    qs.delete('contaazul');
    history.replaceState(null, '', `${location.pathname}${qs.toString() ? '?' + qs : ''}${location.hash}`);
    return r;
  },
  async connect() {
    try {
      const back = `${location.origin}${location.pathname}${api.demo ? '?demo' : ''}`;
      const { url } = await api.contaazul({ action: 'start', return_to: back });
      location.href = url;
    } catch (e) { toast(e.message); }
  },
  // envia o que mudou no CRM logo depois de salvar (sem travar a tela)
  _t: 0,
  kick(after) {
    if (!this.connected()) return;
    clearTimeout(this._t);
    this._t = setTimeout(async () => {
      try { const r = await api.contaazul({ action: 'sync' }); if (r?.busy) return; await this.load(); after && after(r); } catch { /* aparece no painel da Conta Azul */ }
    }, 800);
  }
};

const resultText = (r) => r ? [
  r.entries_sent ? `${r.entries_sent} lançamento${r.entries_sent === 1 ? '' : 's'} enviado${r.entries_sent === 1 ? '' : 's'}` : '',
  r.clients_sent ? `${r.clients_sent} cliente${r.clients_sent === 1 ? '' : 's'} enviado${r.clients_sent === 1 ? '' : 's'}` : '',
  r.created ? `${r.created} novo${r.created === 1 ? '' : 's'} da Conta Azul` : '',
  r.updated ? `${r.updated} atualizado${r.updated === 1 ? '' : 's'}` : '',
  r.removed ? `${r.removed} removido${r.removed === 1 ? '' : 's'}` : ''
].filter(Boolean).join(' · ') || 'nada mudou' : '';

// Aba "Conta Azul" do Financeiro (só administrador)
export async function finContaAzul(body, refresh) {
  const st = await contaAzul.load();
  if (!st.connected) {
    body.innerHTML = `<section class="card rise ca-card"><h3>${CA_LOGO} Conta Azul</h3>
      <p class="muted">Conecte a Conta Azul da Elevate uma vez. Depois disso, tudo anda junto, nos dois sentidos:</p>
      <ul class="ca-list">
        <li><b>Do CRM para a Conta Azul:</b> clientes viram clientes; receitas viram contas a receber; custos viram contas a pagar; marcar <b>Pago</b> dá baixa; <b>Cancelado</b> vira perda.</li>
        <li><b>Da Conta Azul para o CRM:</b> contas a receber e a pagar, recebimentos e clientes novos aparecem aqui a cada 5 minutos.</li>
        <li>Antes de criar, o CRM procura um lançamento igual (mesmo valor, cliente e vencimento próximo) para não duplicar.</li>
      </ul>
      ${st.error ? `<p class="g-info err">Rode o <b>schema.sql</b> atualizado no Supabase antes de conectar (${esc(st.error)}).</p>` : ''}
      <button class="btn btn-white" id="ca-on" style="width:100%;margin-top:12px">${CA_LOGO} Conectar Conta Azul</button></section>`;
    $('#ca-on', body).onclick = () => contaAzul.connect();
    return;
  }
  const cfg = st.config || {};
  const r = st.last_result;
  body.innerHTML = `
    <section class="card rise ca-card"><h3>${CA_LOGO} Conta Azul conectada</h3>
      <p class="muted">${st.company ? `Empresa: <b style="color:var(--white)">${esc(st.company)}</b> · ` : ''}${st.connected_at ? 'conectada ' + ago(st.connected_at) : 'conectada'}</p>
      <p class="g-info ${st.last_error ? 'err' : 'ok'}">${st.last_error ? `Última tentativa falhou: ${esc(st.last_error)}`
        : st.last_sync_at ? `Última sincronização ${ago(st.last_sync_at)}: ${esc(resultText(r))}.` : 'A primeira sincronização ainda vai acontecer (em até 5 minutos).'}
        ${st.pending ? `<br>${st.pending} alteração${st.pending === 1 ? '' : 'ões'} do CRM esperando para ir à Conta Azul.` : ''}
        ${st.errors ? `<br><b>${st.errors} item${st.errors === 1 ? '' : 's'} com erro</b> (aparecem com ⚠ nos Lançamentos).` : ''}</p>
      <div class="ca-acts">
        <button class="btn btn-red btn-sm" id="ca-sync">${I.refresh} Sincronizar agora</button>
        <button class="btn btn-ghost btn-sm" id="ca-full">Conferência completa</button>
        ${st.errors ? '<button class="btn btn-ghost btn-sm" id="ca-retry">Tentar de novo os erros</button>' : ''}
      </div>
    </section>
    <section class="card rise ca-card" style="--i:1"><h3>Configurações</h3>
      <form id="ca-f">
        <div class="field"><label for="ca-desde">Sincronizar lançamentos com vencimento a partir de</label><input class="input" type="date" id="ca-desde" value="${esc(cfg.desde || todayBR().slice(0, 8) + '01')}">
          <small class="muted">Datas antes desta não vão nem vêm (evita mexer no histórico antigo).</small></div>
        <div class="field"><label for="ca-conta">Conta financeira padrão</label><select class="input" id="ca-conta"><option value="">Carregando…</option></select></div>
        <div class="row2">
          <div class="field"><label for="ca-cr">Categoria padrão de receita</label><select class="input" id="ca-cr"><option value="">Carregando…</option></select></div>
          <div class="field"><label for="ca-cc">Categoria padrão de custo</label><select class="input" id="ca-cc"><option value="">Carregando…</option></select></div>
        </div>
        <p class="muted" style="font-size:12.5px;line-height:1.5;margin:-4px 0 12px">Quando a categoria do lançamento no CRM tem o mesmo nome de uma categoria da Conta Azul, ela é usada. Se não, vai a padrão.</p>
        <label class="card cfg-feat" style="margin-bottom:12px"><span class="info"><b>Trazer clientes novos</b><small>Cliente cadastrado na Conta Azul também é criado no CRM.</small></span>
          <span class="sw"><input type="checkbox" id="ca-imp" ${cfg.importar_clientes !== false ? 'checked' : ''}><i aria-hidden="true"></i></span></label>
        <div class="err" id="ca-err"></div>
        <div class="actions"><button class="btn btn-white" type="submit">Salvar configurações</button></div>
      </form>
    </section>
    <section class="card rise ca-card" style="--i:2"><h3>Bom saber</h3>
      <ul class="ca-list">
        <li>Lançamentos que já estão na Conta Azul não podem ser excluídos pelo CRM (a Conta Azul não permite). Exclua lá, ou marque <b>Cancelado</b> aqui.</li>
        <li>Para o cliente ir completo para a Conta Azul, preencha CNPJ/CPF, e-mail e telefone na ficha do cliente.</li>
        <li>Custos sem fornecedor vão para "Fornecedores diversos (CRM)"; receitas sem cliente vão para "Clientes diversos (CRM)".</li>
      </ul>
      <button class="btn btn-ghost btn-sm" id="ca-off" style="width:100%;margin-top:10px;color:var(--red-hi)">Desconectar Conta Azul</button>
    </section>`;
  const run = (btn, action, extra = {}) => busy(btn, async () => {
    try {
      const res = await api.contaazul({ action, ...extra });
      toast(res?.busy ? 'Uma sincronização já está rodando. Aguarde um instante.' : `Sincronizado: ${resultText(res)}.`);
      refresh();
    } catch (e) { toast(e.message); }
  });
  $('#ca-sync', body).onclick = (e) => run(e.currentTarget, 'sync');
  $('#ca-full', body).onclick = (e) => run(e.currentTarget, 'sync', { full: true });
  const rt = $('#ca-retry', body); if (rt) rt.onclick = (e) => run(e.currentTarget, 'retry');
  $('#ca-off', body).onclick = async () => {
    if (!confirm('Desconectar a Conta Azul? Os lançamentos continuam no CRM, mas param de sincronizar.')) return;
    try { await api.contaazul({ action: 'disconnect' }); contaAzul.status = { connected: false }; toast('Conta Azul desconectada.'); refresh(); } catch (e) { toast(e.message); }
  };
  // listas da Conta Azul para os padrões
  api.contaazul({ action: 'options' }).then((o) => {
    const fill = (sel, list, cur, auto) => { $(sel, body).innerHTML = `<option value="">${auto}</option>` + list.map((x) => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.nome)}${x.padrao ? ' (padrão)' : ''}</option>`).join(''); };
    fill('#ca-conta', o.contas || [], cfg.conta_financeira, 'Usar a conta padrão da Conta Azul');
    fill('#ca-cr', o.receitas || [], cfg.cat_receita, 'Primeira categoria de receita');
    fill('#ca-cc', o.custos || [], cfg.cat_custo, 'Primeira categoria de despesa');
  }).catch((e) => { $('#ca-err', body).textContent = `Não foi possível carregar as contas e categorias: ${e.message}`; });
  $('#ca-f', body).onsubmit = (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      try {
        await api.contaazul({ action: 'config', config: {
          desde: $('#ca-desde', body).value, conta_financeira: $('#ca-conta', body).value || null,
          cat_receita: $('#ca-cr', body).value || null, cat_custo: $('#ca-cc', body).value || null, importar_clientes: $('#ca-imp', body).checked
        } });
        toast('Configurações da Conta Azul salvas.');
      } catch (er) { $('#ca-err', body).textContent = er.message; }
    });
  };
}
