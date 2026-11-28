// Datas comemorativas do Brasil para planejar pauta (fixas e móveis)
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day));
}
const addD = (dt, n) => new Date(dt.getTime() + n * 864e5);
const isoD = (dt) => dt.toISOString().slice(0, 10);
// n-ésimo dia da semana (0=dom) de um mês
function nth(y, m, wd, n) {
  const first = new Date(Date.UTC(y, m - 1, 1));
  const delta = (wd - first.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(y, m - 1, 1 + delta + (n - 1) * 7));
}

const FIXAS = [
  [1, 1, 'Ano Novo'], [1, 20, 'Dia do Farmacêutico'], [1, 25, 'Aniversário de São Paulo'], [1, 30, 'Dia da Saudade'],
  [2, 14, 'Valentine’s Day'], [3, 8, 'Dia da Mulher'], [3, 15, 'Dia do Consumidor'], [3, 20, 'Dia da Felicidade'],
  [4, 1, 'Dia da Mentira'], [4, 7, 'Dia do Jornalismo'], [4, 21, 'Tiradentes'], [4, 22, 'Dia da Terra'],
  [5, 1, 'Dia do Trabalho'], [5, 25, 'Dia da Indústria'], [6, 5, 'Dia do Meio Ambiente'], [6, 12, 'Dia dos Namorados'],
  [6, 24, 'São João'], [7, 13, 'Dia do Rock'], [7, 20, 'Dia do Amigo'], [7, 26, 'Dia dos Avós'],
  [8, 11, 'Dia do Estudante'], [8, 19, 'Dia da Fotografia'], [9, 7, 'Independência do Brasil'], [9, 15, 'Dia do Cliente'],
  [9, 21, 'Dia da Árvore'], [10, 1, 'Outubro Rosa'], [10, 12, 'Dia das Crianças'], [10, 15, 'Dia do Professor'],
  [10, 31, 'Halloween'], [11, 1, 'Novembro Azul'], [11, 2, 'Finados'], [11, 15, 'Proclamação da República'],
  [11, 20, 'Dia da Consciência Negra'], [12, 24, 'Véspera de Natal'], [12, 25, 'Natal'], [12, 31, 'Véspera de Ano Novo']
];

export function datasDoAno(y) {
  const out = FIXAS.map(([m, d, n]) => ({ date: iso(y, m, d), name: n }));
  const pas = easter(y);
  out.push({ date: isoD(addD(pas, -47)), name: 'Carnaval' }, { date: isoD(addD(pas, -2)), name: 'Sexta-feira Santa' }, { date: isoD(pas), name: 'Páscoa' });
  out.push({ date: isoD(nth(y, 5, 0, 2)), name: 'Dia das Mães' }, { date: isoD(nth(y, 8, 0, 2)), name: 'Dia dos Pais' });
  const bf = addD(nth(y, 11, 4, 4), 1);
  out.push({ date: isoD(bf), name: 'Black Friday' }, { date: isoD(addD(bf, 3)), name: 'Cyber Monday' });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function datasEntre(from, to) {
  const y1 = Number(from.slice(0, 4)), y2 = Number(to.slice(0, 4));
  const all = [];
  for (let y = y1; y <= y2; y++) all.push(...datasDoAno(y));
  return all.filter((d) => d.date >= from && d.date <= to);
}
