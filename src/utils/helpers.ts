/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AgendamentoClinico, SessaoClinica, Honorario, ModalidadeAtendimento } from '../types';

/**
 * Formata valor numérico para Moeda Brasileira (R$)
 */
export function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(valor || 0);
}

/**
 * Arredonda valor monetário para 2 casas decimais seguras
 */
export function arredondarMoeda(valor: number): number {
  return Math.round((Number(valor) || 0) * 100) / 100;
}

/**
 * Formata data no padrão brasileiro DD/MM/AAAA
 */
export function formatarData(dataIso: string | undefined): string {
  if (!dataIso) return '—';
  // Trata formato YYYY-MM-DD diretamente sem desvio de fuso horário
  if (typeof dataIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dataIso)) {
    const [ano, mes, dia] = dataIso.split('-');
    return `${dia}/${mes}/${ano}`;
  }
  const data = new Date(dataIso);
  if (Number.isNaN(data.getTime())) return '—';
  return data.toLocaleDateString('pt-BR');
}

/**
 * Formata data e hora no padrão brasileiro DD/MM/AAAA às HH:mm
 */
export function formatarDataHora(dataIso: string | undefined): string {
  if (!dataIso) return '—';
  const data = new Date(dataIso);
  if (Number.isNaN(data.getTime())) return '—';
  return `${data.toLocaleDateString('pt-BR')} às ${data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * Extrai dia, mês, ano e idade de nascimento com segurança total de fuso horário.
 * Evita o clássico problema em que 'YYYY-MM-DD' é interpretado como UTC e retrocede 1 dia em UTC-3.
 */
export function extrairDadosAniversario(nascimentoIso?: string): {
  dia: number;
  mes: number;
  ano: number;
  idade: number;
  formatadoExtenso: string;
  diaMesExtenso: string;
  fazAniversarioMesAtual: boolean;
  eHoje: boolean;
} | null {
  if (!nascimentoIso) return null;
  const str = String(nascimentoIso).trim();
  let ano = 0;
  let mes = 0;
  let dia = 0;

  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const partes = str.slice(0, 10).split('-');
    ano = parseInt(partes[0], 10);
    mes = parseInt(partes[1], 10); // 1 a 12
    dia = parseInt(partes[2], 10);
  } else if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
    const partes = str.slice(0, 10).split('/');
    dia = parseInt(partes[0], 10);
    mes = parseInt(partes[1], 10);
    ano = parseInt(partes[2], 10);
  } else {
    const d = new Date(str);
    if (isNaN(d.getTime())) return null;
    ano = d.getUTCFullYear();
    mes = d.getUTCMonth() + 1;
    dia = d.getUTCDate();
  }

  if (!dia || !mes || isNaN(dia) || isNaN(mes)) return null;

  const mesesExtenso = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
  ];
  const nomeMes = mesesExtenso[mes - 1] || '';

  const hoje = new Date();
  const diaHoje = hoje.getDate();
  const mesHoje = hoje.getMonth() + 1;
  const anoHoje = hoje.getFullYear();

  let idade = anoHoje - ano;
  if (mesHoje < mes || (mesHoje === mes && diaHoje < dia)) {
    idade--;
  }
  if (idade < 0) idade = 0;

  const fazAniversarioMesAtual = mes === mesHoje;
  const eHoje = mes === mesHoje && dia === diaHoje;

  return {
    dia,
    mes,
    ano,
    idade,
    formatadoExtenso: `dia ${dia} de ${nomeMes}`,
    diaMesExtenso: `${dia} de ${nomeMes}`,
    fazAniversarioMesAtual,
    eHoje
  };
}

export function adicionarDias(dataIso: string, dias: number): string {
  const data = new Date(dataIso);
  data.setDate(data.getDate() + dias);
  return data.toISOString();
}

export function diferencaDias(dataInicio: string, dataFim: string = new Date().toISOString()): number {
  const diffTime = new Date(dataFim).getTime() - new Date(dataInicio).getTime();
  return Math.floor(diffTime / (1000 * 60 * 60 * 24));
}

/**
 * Extrai somente dígitos numéricos
 */
export function limparDigitos(valor: string | undefined | null): string {
  if (!valor) return '';
  return valor.replace(/\D/g, '');
}

/**
 * Validação oficial de CPF por dígitos verificadores (Módulo 11)
 * CPF é opcional quando não preenchido; se fornecido, validação estrita é aplicada.
 */
export function validarCPF(cpf: string | undefined | null): boolean {
  if (!cpf) return true; // Se vazio, não viola obrigatoriedade se opcional
  const limpo = limparDigitos(cpf);
  if (limpo.length === 0) return true;
  if (limpo.length !== 11) return false;

  // Bloqueia repetições conhecidas de dígitos iguais (ex: 111.111.111-11)
  if (/^(\d)\1{10}$/.test(limpo)) return false;

  // Primeiro dígito verificador
  let soma = 0;
  for (let i = 0; i < 9; i++) {
    soma += parseInt(limpo.charAt(i), 10) * (10 - i);
  }
  let resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(limpo.charAt(9), 10)) return false;

  // Segundo dígito verificador
  soma = 0;
  for (let i = 0; i < 10; i++) {
    soma += parseInt(limpo.charAt(i), 10) * (11 - i);
  }
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(limpo.charAt(10), 10)) return false;

  return true;
}

/**
 * Máscara visual para CPF: 000.000.000-00
 */
export function formatarCPF(cpf: string | undefined | null): string {
  const limpo = limparDigitos(cpf).slice(0, 11);
  if (limpo.length <= 3) return limpo;
  if (limpo.length <= 6) return `${limpo.slice(0, 3)}.${limpo.slice(3)}`;
  if (limpo.length <= 9) return `${limpo.slice(0, 3)}.${limpo.slice(3, 6)}.${limpo.slice(6)}`;
  return `${limpo.slice(0, 3)}.${limpo.slice(3, 6)}.${limpo.slice(6, 9)}-${limpo.slice(9, 11)}`;
}

export const DDI_PADRAO = '55';

export const CODIGOS_PAIS_COMUNS: Array<{ codigo: string; pais: string }> = [
  { codigo: '55', pais: 'Brasil' },
  { codigo: '351', pais: 'Portugal' },
  { codigo: '1', pais: 'EUA / Canadá' },
  { codigo: '44', pais: 'Reino Unido' },
  { codigo: '34', pais: 'Espanha' },
  { codigo: '33', pais: 'França' },
  { codigo: '49', pais: 'Alemanha' },
  { codigo: '39', pais: 'Itália' },
  { codigo: '41', pais: 'Suíça' },
  { codigo: '353', pais: 'Irlanda' },
  { codigo: '54', pais: 'Argentina' },
  { codigo: '598', pais: 'Uruguai' },
  { codigo: '595', pais: 'Paraguai' },
  { codigo: '56', pais: 'Chile' },
  { codigo: '57', pais: 'Colômbia' },
  { codigo: '52', pais: 'México' },
  { codigo: '81', pais: 'Japão' },
  { codigo: '61', pais: 'Austrália' },
  { codigo: '244', pais: 'Angola' },
  { codigo: '258', pais: 'Moçambique' }
];

const DDIS_ORDENADOS_POR_TAMANHO = [...CODIGOS_PAIS_COMUNS]
  .map(item => item.codigo)
  .sort((a, b) => b.length - a.length);

/**
 * Formata apenas a parte local (DDD + número) de um telefone.
 * Para o Brasil (+55): (00) 00000-0000 ou (00) 0000-0000.
 * Para outros países: preserva até 14 dígitos sem truncar em 11.
 */
export function formatarNumeroLocal(numero: string | undefined | null, codigoPais: string = DDI_PADRAO): string {
  const ddi = limparDigitos(codigoPais) || DDI_PADRAO;
  if (ddi === '55') {
    const limpo = limparDigitos(numero).slice(0, 11);
    if (limpo.length <= 2) return limpo;
    if (limpo.length <= 6) return `(${limpo.slice(0, 2)}) ${limpo.slice(2)}`;
    if (limpo.length <= 10) return `(${limpo.slice(0, 2)}) ${limpo.slice(2, 6)}-${limpo.slice(6)}`;
    return `(${limpo.slice(0, 2)}) ${limpo.slice(2, 7)}-${limpo.slice(7, 11)}`;
  }

  const limpo = limparDigitos(numero).slice(0, 14);
  if (ddi === '1') {
    if (limpo.length <= 3) return limpo;
    if (limpo.length <= 6) return `(${limpo.slice(0, 3)}) ${limpo.slice(3)}`;
    if (limpo.length <= 10) return `(${limpo.slice(0, 3)}) ${limpo.slice(3, 6)}-${limpo.slice(6)}`;
    return limpo;
  }
  return limpo;
}

/**
 * Separa um telefone salvo (com ou sem '+') em código do país (DDI) e número local (DDD + número).
 */
export function separarTelefoneComDDI(telefone: string | undefined | null): { codigoPais: string; numeroLocal: string } {
  const bruto = (telefone || '').trim();
  if (!bruto) {
    return { codigoPais: DDI_PADRAO, numeroLocal: '' };
  }

  // Formato com separador explícito após o código do país: "+55 (11) 99999-9999" ou "+351 912345678"
  const matchExplicito = bruto.match(/^\+\s*(\d{1,4})[\s().-]+(.+)$/);
  if (matchExplicito) {
    return {
      codigoPais: matchExplicito[1],
      numeroLocal: limparDigitos(matchExplicito[2])
    };
  }

  const digitos = limparDigitos(bruto);
  if (!digitos) {
    return { codigoPais: DDI_PADRAO, numeroLocal: '' };
  }

  // Formato E.164 contínuo: "+5511999999999", "+351912345678", "+14155550199"
  if (bruto.startsWith('+')) {
    if (digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)) {
      return { codigoPais: '55', numeroLocal: digitos.slice(2) };
    }
    for (const ddi of DDIS_ORDENADOS_POR_TAMANHO) {
      if (digitos.startsWith(ddi) && digitos.length - ddi.length >= 7) {
        return { codigoPais: ddi, numeroLocal: digitos.slice(ddi.length) };
      }
    }
    if (digitos.length > 11) {
      const tamDdi = Math.min(4, digitos.length - 10);
      return { codigoPais: digitos.slice(0, tamDdi), numeroLocal: digitos.slice(tamDdi) };
    }
    return { codigoPais: DDI_PADRAO, numeroLocal: digitos };
  }

  // Legado sem '+' mas já incluindo 55 na frente (12 ou 13 dígitos)
  if (digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)) {
    return { codigoPais: '55', numeroLocal: digitos.slice(2) };
  }

  // Legado nacional (até 11 dígitos): assume Brasil (+55)
  if (digitos.length <= 11) {
    return { codigoPais: DDI_PADRAO, numeroLocal: digitos };
  }

  // Número longo sem '+': tenta detectar DDI conhecido
  for (const ddi of DDIS_ORDENADOS_POR_TAMANHO) {
    if (digitos.startsWith(ddi) && digitos.length - ddi.length >= 7) {
      return { codigoPais: ddi, numeroLocal: digitos.slice(ddi.length) };
    }
  }

  return { codigoPais: DDI_PADRAO, numeroLocal: digitos };
}

/**
 * Monta o telefone padronizado no formato +[código do país][DDD][número] (E.164).
 */
export function montarTelefoneInternacional(
  codigoPais: string | undefined | null,
  numeroLocal: string | undefined | null
): string {
  const local = limparDigitos(numeroLocal);
  if (!local) return '';
  const ddi = limparDigitos(codigoPais).slice(0, 4) || DDI_PADRAO;
  return `+${ddi}${local}`;
}

/**
 * Máscara visual para Telefone / WhatsApp.
 * Suporta números com código do país (+55 (11) 99999-9999, +351 912345678) e números locais legados ((11) 99999-9999).
 */
export function formatarTelefone(telefone: string | undefined | null): string {
  const bruto = (telefone || '').trim();
  if (!bruto) return '';

  const digitos = limparDigitos(bruto);
  if (!digitos) return '';

  const possuiCodigoPais = bruto.startsWith('+') || digitos.length > 11;
  if (possuiCodigoPais) {
    const { codigoPais, numeroLocal } = separarTelefoneComDDI(bruto);
    if (!numeroLocal) return `+${codigoPais}`;
    const localFormatado = formatarNumeroLocal(numeroLocal, codigoPais);
    return `+${codigoPais} ${localFormatado}`;
  }

  return formatarNumeroLocal(digitos, DDI_PADRAO);
}

/**
 * Máscara visual para CEP: 00000-000
 */
export function formatarCEP(cep: string | undefined | null): string {
  const limpo = limparDigitos(cep).slice(0, 8);
  if (limpo.length <= 5) return limpo;
  return `${limpo.slice(0, 5)}-${limpo.slice(5, 8)}`;
}

export interface ResultadoViaCEP {
  sucesso: boolean;
  logradouro?: string;
  bairro?: string;
  localidade?: string; // Cidade
  uf?: string;
  complemento?: string;
  erro?: string;
}

/**
 * Consulta CEP no serviço público ViaCEP com proteção contra respostas atrasadas (AbortController / signal)
 * Preenche estritamente os campos retornados pelo serviço.
 */
export async function consultarViaCEP(cep: string, signal?: AbortSignal): Promise<ResultadoViaCEP> {
  const limpo = limparDigitos(cep);
  if (limpo.length !== 8) {
    return { sucesso: false, erro: 'CEP deve possuir exatamente 8 dígitos.' };
  }

  try {
    const resposta = await fetch(`https://viacep.com.br/ws/${limpo}/json/`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal
    });

    if (!resposta.ok) {
      return { sucesso: false, erro: `Serviço ViaCEP retornou status ${resposta.status}.` };
    }

    const dados = await resposta.json();
    if (dados.erro === true || dados.erro === 'true') {
      return { sucesso: false, erro: 'CEP não encontrado na base dos Correios.' };
    }

    return {
      sucesso: true,
      logradouro: dados.logradouro || '',
      bairro: dados.bairro || '',
      localidade: dados.localidade || '',
      uf: dados.uf || '',
      complemento: dados.complemento || ''
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { sucesso: false, erro: 'Consulta cancelada por nova digitação de CEP.' };
    }
    return { sucesso: false, erro: 'Falha de conexão com o serviço de CEP. Preencha manualmente.' };
  }
}

/**
 * Verifica conflito de horário considerando início e duração em minutos
 */
export function verificarConflitoHorario(
  data: string,
  horaInicio: string,
  duracaoMin: number,
  agendamentos: AgendamentoClinico[],
  agendamentoIdIgnorar?: string
): { conflito: boolean; agendamentoConflitante?: AgendamentoClinico; mensagem?: string } {
  if (!data || !horaInicio || horaInicio === '00:00' || horaInicio === '00:00:00') {
    return { conflito: false };
  }

  const [hIni, mIni] = horaInicio.split(':').map(Number);
  if (Number.isNaN(hIni) || Number.isNaN(mIni)) return { conflito: false };
  const inicioEmMinutos = hIni * 60 + mIni;
  const fimEmMinutos = inicioEmMinutos + (duracaoMin || 50);

  // Considera apenas agendamentos ativos e com horário clínico válido (ignora cancelados, realizados e placeholders 00:00)
  const mesmoDia = agendamentos.filter(a => 
    a.data === data && 
    a.status !== 'cancelado' && 
    a.status !== 'realizado' && 
    a.id !== agendamentoIdIgnorar &&
    a.hora && 
    a.hora !== '00:00' && 
    a.hora !== '00:00:00'
  );

  for (const item of mesmoDia) {
    if (!item.hora) continue;
    const [h, m] = item.hora.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) continue;
    const itemInicioMin = h * 60 + m;
    const itemDuracao = item.duracaoMinutos || 50;
    const itemFimMin = itemInicioMin + itemDuracao;

    // Há sobreposição se: início do novo < fim do existente E fim do novo > início do existente
    if (inicioEmMinutos < itemFimMin && fimEmMinutos > itemInicioMin) {
      return {
        conflito: true,
        agendamentoConflitante: item,
        mensagem: `Conflito de agenda: Já existe atendimento reservado das ${item.hora} às ${String(Math.floor(itemFimMin / 60)).padStart(2, '0')}:${String(itemFimMin % 60).padStart(2, '0')} nesta mesma data.`
      };
    }
  }

  return { conflito: false };
}

/**
 * Consolidador Financeiro Único: Evita duplicidade de faturamento entre Sessões e Honorários
 * - Receita recebida inclui APENAS valores efetivamente pagos
 * - Pagamentos parciais contabilizam valor pago e saldo devedor
 * - Cobranças vencidas identificadas por vencimento < hoje e saldo > 0
 */
export function calcularMetricasFinanceiras(
  sessoes: SessaoClinica[],
  honorarios: Honorario[],
  modalidades?: ModalidadeAtendimento[]
) {
  const hojeStr = new Date().toISOString().slice(0, 10);

  // Mapeia preços de modalidades para recuperação caso valorCobrado não tenha sido salvo
  const modalidadesPrecoMap = new Map<string, number>();
  if (modalidades && Array.isArray(modalidades)) {
    for (const m of modalidades) {
      if (m.id && m.preco) modalidadesPrecoMap.set(m.id, m.preco);
    }
  }

  // Mapeia IDs de sessões que já existem na base para evitar double-counting
  const sessoesExistentes = new Set<string>();
  for (const s of sessoes) {
    if (s.id) {
      sessoesExistentes.add(s.id);
    }
  }

  let receitaRecebida = 0;
  let saldoPendente = 0;
  let saldoVencido = 0;
  let totalCobrado = 0;
  let qtdPendentes = 0;
  let qtdVencidos = 0;

  // 1. Processa Sessões Clínicas
  for (const s of sessoes) {
    const valorOriginal = Number(s.valorCobrado);
    const precoModalidade = s.modalidadeId ? modalidadesPrecoMap.get(s.modalidadeId) || 0 : 0;
    const valorCobrado = arredondarMoeda(
      !isNaN(valorOriginal) && valorOriginal > 0 ? valorOriginal : precoModalidade
    );
    totalCobrado += valorCobrado;
    const isAtrasado = Boolean(s.data && s.data.slice(0, 10) < hojeStr);

    if (s.pagamentoStatus === 'pago') {
      receitaRecebida += valorCobrado;
    } else if (s.pagamentoStatus === 'parcial') {
      const pago = arredondarMoeda(Number(s.valorPago) || 0);
      const saldo = arredondarMoeda(s.saldoDevedor !== undefined ? Number(s.saldoDevedor) : Math.max(0, valorCobrado - pago));
      receitaRecebida += pago;
      saldoPendente += saldo;
      if (saldo > 0) {
        qtdPendentes++;
        if (isAtrasado) {
          saldoVencido += saldo;
          qtdVencidos++;
        }
      }
    } else {
      // Pendente integral
      saldoPendente += valorCobrado;
      if (valorCobrado > 0) {
        qtdPendentes++;
        if (isAtrasado) {
          saldoVencido += valorCobrado;
          qtdVencidos++;
        }
      }
    }
  }

  // 2. Processa Honorários Avulsos
  for (const h of honorarios) {
    if (h.sessaoId && sessoesExistentes.has(h.sessaoId)) {
      continue; // Ignora apenas se vinculado a uma sessão já contabilizada
    }

    const valorCobrado = arredondarMoeda(Number(h.valor) || 0);
    totalCobrado += valorCobrado;
    const isPago = h.status === 'pago';
    const isAtrasado = h.status === 'atrasado' || Boolean(!isPago && h.vencimento && h.vencimento.slice(0, 10) < hojeStr);

    if (isPago) {
      receitaRecebida += valorCobrado;
    } else if (h.status === 'parcial') {
      const pago = arredondarMoeda(Number(h.valorPago) || 0);
      const saldo = arredondarMoeda(h.saldoDevedor !== undefined ? Number(h.saldoDevedor) : Math.max(0, valorCobrado - pago));
      receitaRecebida += pago;
      saldoPendente += saldo;
      if (saldo > 0) {
        qtdPendentes++;
        if (isAtrasado) {
          saldoVencido += saldo;
          qtdVencidos++;
        }
      }
    } else {
      // Pendente ou atrasado
      saldoPendente += valorCobrado;
      if (valorCobrado > 0) {
        qtdPendentes++;
        if (isAtrasado) {
          saldoVencido += valorCobrado;
          qtdVencidos++;
        }
      }
    }
  }

  const saldoNoPrazo = arredondarMoeda(Math.max(0, saldoPendente - saldoVencido));
  const qtdNoPrazo = Math.max(0, qtdPendentes - qtdVencidos);

  return {
    receitaRecebida: arredondarMoeda(receitaRecebida),
    saldoPendente: arredondarMoeda(saldoPendente),
    saldoNoPrazo,
    saldoVencido: arredondarMoeda(saldoVencido),
    totalCobrado: arredondarMoeda(totalCobrado),
    qtdPendentes,
    qtdNoPrazo,
    qtdVencidos
  };
}

export function abrirWhatsApp(telefone: string, mensagem: string): void {
  const { codigoPais, numeroLocal } = separarTelefoneComDDI(telefone);
  const numeroLimpo = numeroLocal ? `${codigoPais}${numeroLocal}` : limparDigitos(telefone);
  const textoCodificado = encodeURIComponent(mensagem);
  const url = `https://wa.me/${numeroLimpo}?text=${textoCodificado}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function substituirVariaveis(texto: string, variaveis: Record<string, string>): string {
  return texto.replace(/\{(\w+)\}/g, (match, chave) => {
    return variaveis[chave] !== undefined ? variaveis[chave] : match;
  });
}
