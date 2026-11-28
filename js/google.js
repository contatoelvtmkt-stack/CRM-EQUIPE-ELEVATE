// Integração com o Google (Agenda/Meet e Drive) — conexão por pessoa.
// Enquanto a conta não está conectada, a agenda funciona normalmente com links colados à mão.
import { I } from './ui.js';

export const google = {
  connected: () => false,
  connectCard: () => `<section class="card ag-google rise"><h3>${I.camera} Google Meet e Drive</h3>
    <p class="muted">Em breve: conecte sua conta Google para criar reuniões com Meet direto daqui e vincular pastas do Drive aos clientes.</p></section>`,
  bindConnect: () => {},
  async createMeeting() { throw new Error('Conecte sua conta Google para criar o Meet automaticamente.'); }
};
