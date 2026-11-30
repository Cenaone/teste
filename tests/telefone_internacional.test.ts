import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  separarTelefoneComDDI,
  montarTelefoneInternacional,
  formatarTelefone,
  formatarNumeroLocal
} from '../src/utils/helpers.ts';

test('montarTelefoneInternacional gera formato +[código do país][DDD][número]', () => {
  assert.equal(montarTelefoneInternacional('55', '(11) 99999-8888'), '+5511999998888');
  assert.equal(montarTelefoneInternacional('+351', '912 345 678'), '+351912345678');
  assert.equal(montarTelefoneInternacional('1', '(415) 555-0199'), '+14155550199');
  assert.equal(montarTelefoneInternacional('55', ''), '');
});

test('separarTelefoneComDDI interpreta formatos E.164, formatados e legados sem perder dígitos', () => {
  assert.deepEqual(separarTelefoneComDDI('+5511999998888'), {
    codigoPais: '55',
    numeroLocal: '11999998888'
  });
  assert.deepEqual(separarTelefoneComDDI('+55 (11) 99999-8888'), {
    codigoPais: '55',
    numeroLocal: '11999998888'
  });
  assert.deepEqual(separarTelefoneComDDI('5511988880011'), {
    codigoPais: '55',
    numeroLocal: '11988880011'
  });
  assert.deepEqual(separarTelefoneComDDI('11988880011'), {
    codigoPais: '55',
    numeroLocal: '11988880011'
  });
  assert.deepEqual(separarTelefoneComDDI('+351912345678'), {
    codigoPais: '351',
    numeroLocal: '912345678'
  });
  assert.deepEqual(separarTelefoneComDDI('+14155550199'), {
    codigoPais: '1',
    numeroLocal: '4155550199'
  });
});

test('formatarTelefone preserva código do país sem truncar dígitos e formata corretamente', () => {
  assert.equal(formatarTelefone('+5511999998888'), '+55 (11) 99999-8888');
  assert.equal(formatarTelefone('5511988880011'), '+55 (11) 98888-0011');
  assert.equal(formatarTelefone('+351912345678'), '+351 912345678');
  assert.equal(formatarTelefone('+14155550199'), '+1 (415) 555-0199');
  assert.equal(formatarTelefone('11988880011'), '(11) 98888-0011');
  assert.equal(formatarNumeroLocal('1133334444', '55'), '(11) 3333-4444');
});

test('ModalCadastroPaciente possui campo de código do país para todos os telefones', () => {
  const conteudo = fs.readFileSync('src/components/ModalCadastroPaciente.tsx', 'utf-8');
  assert.match(conteudo, /Código do país do WhatsApp/);
  assert.match(conteudo, /Código do país do telefone secundário/);
  assert.match(conteudo, /Código do país do telefone do responsável/);
  assert.match(conteudo, /montarTelefoneInternacional\(/);
  assert.match(conteudo, /lista-ddi-paises/);
});
