import React, { useState, useEffect, useRef } from 'react';
import { 
  Mic, 
  Square, 
  Pause, 
  Play, 
  Check, 
  Trash2, 
  AlertCircle, 
  Clock, 
  Copy, 
  Volume2, 
  Sparkles, 
  Loader2, 
  Download, 
  Info, 
  Plus,
  Upload,
  Radio,
  FileAudio,
  Video,
  HelpCircle,
  Headphones,
  RotateCcw,
  Cpu,
  Wand2
} from 'lucide-react';
import { Card } from './ui-compact';
import { getSupabase } from '../lib/supabase';
import {
  criarReconhecedorAoVivoVosk,
  modeloVoskEstaCarregado,
  obterModeloVoskLocal,
  transcreverAudioArquivoLocalVosk,
  type SessaoAoVivoVosk
} from '../lib/transcricaoLocalVosk';

interface GravadorSessaoProps {
  nomePaciente?: string;
  onInserirTexto: (texto: string) => void;
  textoAtual?: string;
  onAudioGravado?: (blob: Blob, url: string, transcricao: string) => void;
}

type EstadoGravador = 'ocioso' | 'solicitando' | 'gravando' | 'pausado' | 'processando' | 'concluido' | 'falha';
export type ModoCapturaAudio = 'presencial' | 'teleconsulta' | 'google_meet';
export type MotorTranscricao = 'local_vosk' | 'ia_gemini';
type OrigemTranscricao = 'ia_gemini' | 'local_vosk' | 'rascunho_navegador' | null;

export function suportaCapturaTelaTeleconsulta(
  nav: any = typeof navigator !== 'undefined' ? navigator : undefined
): boolean {
  if (!nav) return false;
  const temGetDisplayMedia = Boolean(
    nav.mediaDevices && typeof nav.mediaDevices.getDisplayMedia === 'function'
  );
  if (!temGetDisplayMedia) return false;

  const ua = String(nav.userAgent || '');
  const ehMovelOuTablet =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(ua) ||
    Boolean(nav.userAgentData?.mobile) ||
    (typeof nav.platform === 'string' &&
      nav.platform === 'MacIntel' &&
      typeof nav.maxTouchPoints === 'number' &&
      nav.maxTouchPoints > 1);

  return !ehMovelOuTablet;
}

export default function GravadorSessao({
  nomePaciente = 'Paciente',
  onInserirTexto,
  textoAtual = '',
  onAudioGravado
}: GravadorSessaoProps) {
  const suportaTeleconsultaTela = suportaCapturaTelaTeleconsulta();
  const [motorTranscricao, setMotorTranscricao] = useState<MotorTranscricao>('local_vosk');
  const [estado, setEstado] = useState<EstadoGravador>('ocioso');
  const [tempoSegundos, setTempoSegundos] = useState(0);
  const [transcricaoTexto, setTranscricaoTexto] = useState('');
  const [rascunhoVozNavegador, setRascunhoVozNavegador] = useState('');
  const [origemTranscricao, setOrigemTranscricao] = useState<OrigemTranscricao>(null);
  const [progressoTrechos, setProgressoTrechos] = useState<{ atual: number; total: number } | null>(null);
  const [processandoMotor, setProcessandoMotor] = useState<'local' | 'ia' | null>(null);
  const [statusMotorLocal, setStatusMotorLocal] = useState<string | null>(null);
  const [modeloLocalPronto, setModeloLocalPronto] = useState<boolean>(() => modeloVoskEstaCarregado());
  const [pontuandoTexto, setPontuandoTexto] = useState(false);
  const [erroMensagem, setErroMensagem] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [suportaFalaAoVivo, setSuportaFalaAoVivo] = useState(false);
  const [estaOuvindoFala, setEstaOuvindoFala] = useState(false);
  const [statusPermissaoMic, setStatusPermissaoMic] = useState<'concedida' | 'solicitando' | 'negada' | 'desconhecido'>('desconhecido');
  const [modoCaptura, setModoCaptura] = useState<ModoCapturaAudio>(() =>
    suportaCapturaTelaTeleconsulta() ? 'teleconsulta' : 'presencial'
  );
  const [modalAjudaTeleconsulta, setModalAjudaTeleconsulta] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecognitionRef = useRef<any>(null);
  const estadoRef = useRef<EstadoGravador>('ocioso');
  const transcricaoTextoRef = useRef('');
  const rascunhoVozNavegadorRef = useRef('');
  const textoFinalAcumuladoRef = useRef('');
  const trechosArmazenadosRef = useRef<Blob[]>([]);
  const trechosResultadosRef = useRef<Record<number, string>>({});
  const trechosConcluidosRef = useRef<Set<number>>(new Set());
  const tentativaMicRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const voskSessaoRef = useRef<SessaoAoVivoVosk | null>(null);
  const voskTextoAoVivoRef = useRef('');
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const motorTranscricaoRef = useRef<MotorTranscricao>(motorTranscricao);

  const alterarMotorTranscricao = (novoMotor: MotorTranscricao) => {
    setMotorTranscricao(novoMotor);
    motorTranscricaoRef.current = novoMotor;
    setErroMensagem(null);
  };

  // Sincroniza ref com estado
  useEffect(() => {
    transcricaoTextoRef.current = transcricaoTexto;
  }, [transcricaoTexto]);

  // Sincroniza estadoRef
  useEffect(() => {
    estadoRef.current = estado;
  }, [estado]);

  useEffect(() => {
    motorTranscricaoRef.current = motorTranscricao;
  }, [motorTranscricao]);

  // Purga preferência antiga para garantir início sempre em modo offline local
  useEffect(() => {
    try {
      localStorage.removeItem('psi4_motor_transcricao');
    } catch (_) {}
  }, []);

  // Verifica suporte da API de Fala contínua e status de permissão de microfone
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    setSuportaFalaAoVivo(Boolean(SpeechRecognition));

    if (navigator?.permissions?.query) {
      navigator.permissions.query({ name: 'microphone' as any })
        .then(res => {
          if (res.state === 'granted') setStatusPermissaoMic('concedida');
          else if (res.state === 'denied') setStatusPermissaoMic('negada');
          else setStatusPermissaoMic('solicitando');

          res.onchange = () => {
            if (res.state === 'granted') setStatusPermissaoMic('concedida');
            else if (res.state === 'denied') setStatusPermissaoMic('negada');
            else setStatusPermissaoMic('solicitando');
          };
        })
        .catch(() => {
          setStatusPermissaoMic('desconhecido');
        });
    }

    return () => {
      tentativaMicRef.current += 1;
      estadoRef.current = 'ocioso';
      pararHardware();
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, []);

  const formatarTempo = (segundos: number) => {
    const min = Math.floor(segundos / 60);
    const seg = segundos % 60;
    const hrs = Math.floor(min / 60);
    if (hrs > 0) {
      const minRest = min % 60;
      return `${String(hrs).padStart(2, '0')}:${String(minRest).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
    }
    return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
  };

  const pararHardware = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.abort();
      } catch (_) {}
      speechRecognitionRef.current = null;
      setEstaOuvindoFala(false);
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch (_) {}
    }

    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach(track => track.stop());
      } catch (_) {}
      streamRef.current = null;
    }

    if (micStreamRef.current) {
      try {
        micStreamRef.current.getTracks().forEach(track => track.stop());
      } catch (_) {}
      micStreamRef.current = null;
    }

    if (displayStreamRef.current) {
      try {
        displayStreamRef.current.getTracks().forEach(track => track.stop());
      } catch (_) {}
      displayStreamRef.current = null;
    }

    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.onaudioprocess = null;
        scriptProcessorRef.current.disconnect();
      } catch (_) {}
      scriptProcessorRef.current = null;
    }

    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch (_) {}
      silentGainRef.current = null;
    }

    if (voskSessaoRef.current) {
      try {
        voskSessaoRef.current.descartar();
      } catch (_) {}
      voskSessaoRef.current = null;
    }

    if (audioContextRef.current) {
      try {
        audioContextRef.current.close().catch(() => {});
      } catch (_) {}
      audioContextRef.current = null;
    }
  };

  // Inicia reconhecimento de fala ao vivo via Web Speech API nativa se suportada
  const iniciarFalaAoVivo = () => {
    try {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRecognition) return;

      if (speechRecognitionRef.current) {
        try { speechRecognitionRef.current.abort(); } catch (_) {}
        speechRecognitionRef.current = null;
      }

      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'pt-BR';

      recognition.onstart = () => {
        setEstaOuvindoFala(true);
      };

      recognition.onresult = (event: any) => {
        let textoFinalDestaSessao = '';
        let textoIntermediario = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          const item = event.results[i];
          if (item.isFinal) {
            textoFinalDestaSessao += item[0].transcript + ' ';
          } else {
            textoIntermediario += item[0].transcript;
          }
        }

        if (textoFinalDestaSessao) {
          const anterior = textoFinalAcumuladoRef.current ? textoFinalAcumuladoRef.current.trim() + ' ' : '';
          textoFinalAcumuladoRef.current = (anterior + textoFinalDestaSessao).trim();
        }

        const completo = (
          (textoFinalAcumuladoRef.current ? textoFinalAcumuladoRef.current.trim() + ' ' : '') + 
          textoIntermediario
        ).trim();

        if (completo) {
          rascunhoVozNavegadorRef.current = completo;
          setRascunhoVozNavegador(completo);
        }
      };

      recognition.onerror = (event: any) => {
        if (event.error !== 'no-speech') {
          console.warn('[WebSpeech reconhecimento aviso]:', event.error);
        }
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setEstaOuvindoFala(false);
        }
      };

      recognition.onend = () => {
        setEstaOuvindoFala(false);
        // Reinicia de forma resiliente caso o usuário ainda esteja com a sessão gravando
        if (estadoRef.current === 'gravando') {
          try {
            recognition.start();
            setEstaOuvindoFala(true);
          } catch (_) {}
        }
      };

      recognition.start();
      speechRecognitionRef.current = recognition;
    } catch (err) {
      console.warn('[SpeechRecognition falha de inicialização]:', err);
    }
  };

  // Converte Blob para base64 para envio à API do servidor quando necessário
  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = reader.result as string;
        const base64 = res.split(',')[1] || res;
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  const inferirMimeAudio = (blob: Blob): string => {
    const tipoBruto = (blob.type || '').split(';')[0].trim().toLowerCase();
    if (tipoBruto && tipoBruto !== 'application/octet-stream') {
      return tipoBruto;
    }
    const nome = ((blob as File)?.name || '').toLowerCase();
    if (nome.endsWith('.mp3')) return 'audio/mp3';
    if (nome.endsWith('.m4a') || nome.endsWith('.mp4')) return 'audio/mp4';
    if (nome.endsWith('.wav')) return 'audio/wav';
    if (nome.endsWith('.ogg') || nome.endsWith('.opus')) return 'audio/ogg';
    if (nome.endsWith('.aac')) return 'audio/aac';
    if (nome.endsWith('.flac')) return 'audio/flac';
    if (nome.endsWith('.webm')) return 'audio/webm';
    return 'audio/webm';
  };

  const obterTokenSessaoValido = async (forcarRefresh: boolean = false): Promise<string> => {
    const supabase = getSupabase();
    if (forcarRefresh) {
      const { data: refreshed, error: errRefresh } = await supabase.auth.refreshSession();
      if (!errRefresh && refreshed.session?.access_token) {
        return refreshed.session.access_token;
      }
      throw new Error('Sessão expirada ou não autenticada. Entre novamente para transcrever o áudio.');
    }

    const { data: sessao, error: erroSessao } = await supabase.auth.getSession();
    const sessionAtual = sessao?.session;
    if (erroSessao || !sessionAtual?.access_token) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      if (refreshed.session?.access_token) {
        return refreshed.session.access_token;
      }
      throw new Error('Sessão expirada ou não autenticada. Entre novamente para transcrever o áudio.');
    }

    const agoraSeg = Math.floor(Date.now() / 1000);
    if (sessionAtual.expires_at && sessionAtual.expires_at - agoraSeg < 120) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      if (refreshed.session?.access_token) {
        return refreshed.session.access_token;
      }
    }

    return sessionAtual.access_token;
  };

  const aguardarMs = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  /**
   * Extrai um segmento do AudioBuffer e serializa em um Blob de formato WAV padrão 16-bit PCM mono (16kHz).
   * Também calcula a energia RMS para detectar trechos completamente silenciosos em gravações longas.
   */
  const extrairTrechoWav = (audioBuffer: AudioBuffer, startSec: number, endSec: number): { blob: Blob; silencioso: boolean } => {
    const targetSampleRate = 16000; // Taxa de amostragem padrão para IA e fala clínica
    const startSample = Math.floor(startSec * audioBuffer.sampleRate);
    const endSample = Math.min(Math.floor(endSec * audioBuffer.sampleRate), audioBuffer.length);
    const lengthInOriginal = Math.max(0, endSample - startSample);

    // Mixagem para Mono para economia de banda sem perda de fidelidade vocal
    const numChannels = audioBuffer.numberOfChannels;
    const originalMono = new Float32Array(lengthInOriginal);
    for (let c = 0; c < numChannels; c++) {
      const channelData = audioBuffer.getChannelData(c).subarray(startSample, endSample);
      for (let i = 0; i < lengthInOriginal; i++) {
        originalMono[i] += channelData[i] / numChannels;
      }
    }

    // Reamostragem para 16kHz via interpolação linear
    let finalSamples: Float32Array;
    if (audioBuffer.sampleRate === targetSampleRate) {
      finalSamples = originalMono;
    } else {
      const ratio = targetSampleRate / audioBuffer.sampleRate;
      const newLength = Math.max(1, Math.round(lengthInOriginal * ratio));
      finalSamples = new Float32Array(newLength);
      for (let i = 0; i < newLength; i++) {
        const origIndex = i / ratio;
        const indexFloor = Math.floor(origIndex);
        const indexCeil = Math.min(indexFloor + 1, lengthInOriginal - 1);
        const frac = origIndex - indexFloor;
        finalSamples[i] = originalMono[indexFloor] * (1 - frac) + originalMono[indexCeil] * frac;
      }
    }

    const numSamples = finalSamples.length;
    const dataByteLength = numSamples * 2; // 16-bit PCM = 2 bytes por amostra
    const buffer = new ArrayBuffer(44 + dataByteLength);
    const view = new DataView(buffer);

    // Cabeçalho RIFF canônico (44 bytes)
    view.setUint32(0, 0x52494646, false); // "RIFF"
    view.setUint32(4, 36 + dataByteLength, true); // chunkSize
    view.setUint32(8, 0x57415645, false); // "WAVE"
    // Subchunk fmt
    view.setUint32(12, 0x666d7420, false); // "fmt "
    view.setUint32(16, 16, true); // subchunk1Size (16 para PCM)
    view.setUint16(20, 1, true); // áudio format PCM = 1
    view.setUint16(22, 1, true); // mono = 1
    view.setUint32(24, targetSampleRate, true); // sampleRate (16000)
    view.setUint32(28, targetSampleRate * 2, true); // byteRate (16000 * 1 * 2)
    view.setUint16(32, 2, true); // blockAlign (1 * 2)
    view.setUint16(34, 16, true); // bitsPerSample = 16
    // Subchunk data
    view.setUint32(36, 0x64617461, false); // "data"
    view.setUint32(40, dataByteLength, true); // data size

    let offset = 44;
    let somaQuadrados = 0;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, finalSamples[i]));
      somaQuadrados += s * s;
      const intSample = s < 0 ? s * 0x8000 : s * 0x7FFF;
      view.setInt16(offset, intSample, true);
      offset += 2;
    }

    const rms = numSamples > 0 ? Math.sqrt(somaQuadrados / numSamples) : 0;
    return {
      blob: new Blob([buffer], { type: 'audio/wav' }),
      silencioso: rms < 0.0005
    };
  };

  /**
   * Segmenta áudios longos em trechos leves de 60 segundos (~1.83 MB WAV / ~2.44 MB base64),
   * garantindo margem ampla abaixo dos limites do servidor e respostas muito mais rápidas na IA.
   */
  const segmentarAudioEmTrechos = async (blob: Blob, segundosPorTrecho: number = 60): Promise<Blob[]> => {
    const AudioCtxClass = typeof window !== 'undefined' ? (window.AudioContext || (window as any).webkitAudioContext) : null;
    if (!AudioCtxClass) {
      return [blob];
    }

    const audioCtx = new AudioCtxClass();
    try {
      const arrayBuffer = await blob.arrayBuffer();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      const totalSegundos = audioBuffer.duration;

      if (totalSegundos <= segundosPorTrecho) {
        const trechoUnico = extrairTrechoWav(audioBuffer, 0, totalSegundos);
        return [trechoUnico.blob];
      }

      const trechos: Blob[] = [];
      let inicioSec = 0;
      while (inicioSec < totalSegundos) {
        const fimSec = Math.min(inicioSec + segundosPorTrecho, totalSegundos);
        const { blob: trechoWav, silencioso } = extrairTrechoWav(audioBuffer, inicioSec, fimSec);
        if (!silencioso) {
          trechos.push(trechoWav);
        }
        inicioSec = fimSec;
      }

      if (trechos.length > 0) return trechos;
      // Se todos os trechos pareceram silenciosos, envia ao menos o primeiro para validação real
      return [extrairTrechoWav(audioBuffer, 0, Math.min(totalSegundos, segundosPorTrecho)).blob];
    } catch (err) {
      console.warn('[Processamento Web Audio para WAV falhou, fallback para blob original]:', err);
      return [blob];
    } finally {
      audioCtx.close().catch(() => {});
    }
  };

  // Processa áudio no servidor em trechos sequenciais com renovação de sessão, retentativa automática e tolerância a silêncio
  const processarTranscricaoServidor = async (blob: Blob, urlFornecida?: string, retomar: boolean = false) => {
    const finalUrl = urlFornecida || audioUrl || URL.createObjectURL(blob);
    if (!audioUrl && finalUrl) {
      setAudioUrl(finalUrl);
    }
    setAudioBlob(blob);

    setProcessandoMotor('ia');
    setEstado('processando');
    estadoRef.current = 'processando';
    setErroMensagem(null);

    try {
      // 1. Obtém token de sessão válido (renovando automaticamente se expirado ou perto de vencer)
      let token = await obterTokenSessaoValido(false);

      // 2. Prepara os trechos de 60s caso não esteja retomando
      if (!retomar || trechosArmazenadosRef.current.length === 0) {
        setProgressoTrechos({ atual: 1, total: 1 });
        const trechos = await segmentarAudioEmTrechos(blob, 60);
        trechosArmazenadosRef.current = trechos;
        trechosResultadosRef.current = {};
        trechosConcluidosRef.current = new Set();
      }

      const trechos = trechosArmazenadosRef.current;
      const totalTrechos = trechos.length;

      // 3. Processa cada trecho sequencialmente com retentativas para falhas transitórias
      for (let i = 0; i < totalTrechos; i++) {
        if (trechosConcluidosRef.current.has(i)) continue;

        setProgressoTrechos({ atual: i + 1, total: totalTrechos });

        const trechoAtual = trechos[i];
        if (trechoAtual.size > 3 * 1024 * 1024) {
          throw new Error(
            `O arquivo de áudio (${(trechoAtual.size / (1024 * 1024)).toFixed(1)} MB) não pôde ser dividido pelo navegador e excede o limite de 3 MB por envio. Converta para .mp3/.wav ou use a Transcrição Offline (Local).`
          );
        }

        const base64 = await blobToBase64(trechoAtual);
        const mime = inferirMimeAudio(trechoAtual);

        let trechoSucesso = false;
        let erroFinalTrecho: Error | null = null;
        const maxTentativas = 3;

        for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
          try {
            const response = await fetch('/api/transcrever-audio', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`
              },
              body: JSON.stringify({
                audioBase64: base64,
                mimeType: mime
              })
            });

            // Token expirou durante a sessão: renova automaticamente e tenta novamente sem interromper o usuário
            if (response.status === 401 && tentativa < maxTentativas) {
              token = await obterTokenSessaoValido(true);
              continue;
            }

            const isJson = response.headers.get('content-type')?.includes('application/json');
            if (!isJson) {
              const msgHttp = response.status === 413
                ? `O trecho ${i + 1} excede o limite de upload do servidor.`
                : response.status === 504
                ? `Tempo limite excedido no trecho ${i + 1}.`
                : `A rota de transcrição retornou erro HTTP ${response.status}.`;
              if ([502, 503, 504].includes(response.status) && tentativa < maxTentativas) {
                await aguardarMs(tentativa * 1800);
                continue;
              }
              throw new Error(msgHttp);
            }

            const data = await response.json();

            // Em gravações com múltiplos trechos, um trecho silencioso (422) não deve cancelar toda a sessão
            if (response.status === 422 && totalTrechos > 1) {
              trechosResultadosRef.current[i] = '';
              trechosConcluidosRef.current.add(i);
              trechoSucesso = true;
              break;
            }

            if (!response.ok || !data.ok) {
              const motivo = data?.erro || `Erro HTTP ${response.status}`;
              const transitorio = [429, 502, 503, 504].includes(response.status);
              if (transitorio && tentativa < maxTentativas) {
                await aguardarMs(tentativa === 1 ? 1500 : 3500);
                continue;
              }
              throw new Error(totalTrechos > 1 ? `Falha no trecho ${i + 1} de ${totalTrechos}: ${motivo}` : motivo);
            }

            const textoTrecho = (data.transcricao || '').trim();
            trechosResultadosRef.current[i] = textoTrecho;
            trechosConcluidosRef.current.add(i);
            trechoSucesso = true;

            // Atualiza progressivamente a caixa de texto para o usuário acompanhar em tempo real e nunca perder progresso
            const parcialAcumulado = trechos
              .map((_, idx) => trechosResultadosRef.current[idx] || '')
              .filter(Boolean)
              .join('\n\n')
              .trim();
            if (parcialAcumulado) {
              setTranscricaoTexto(parcialAcumulado);
              transcricaoTextoRef.current = parcialAcumulado;
            }
            break;
          } catch (errTentativa: any) {
            erroFinalTrecho = errTentativa instanceof Error ? errTentativa : new Error(String(errTentativa));
            const erroRede = errTentativa?.name === 'TypeError' || /failed to fetch|network/i.test(erroFinalTrecho.message);
            if (erroRede && tentativa < maxTentativas) {
              await aguardarMs(tentativa * 1800);
              continue;
            }
            if (tentativa >= maxTentativas || !erroRede) {
              break;
            }
          }
        }

        if (!trechoSucesso && erroFinalTrecho) {
          throw erroFinalTrecho;
        }
      }

      // 4. Consolida todos os trechos em ordem cronológica estrita
      const textoConsolidado = trechos
        .map((_, idx) => trechosResultadosRef.current[idx] || '')
        .filter(Boolean)
        .join('\n\n')
        .trim();

      if (!textoConsolidado) {
        throw new Error('Não foi obtida transcrição com falas compreensíveis neste áudio.');
      }

      setTranscricaoTexto(textoConsolidado);
      transcricaoTextoRef.current = textoConsolidado;
      textoFinalAcumuladoRef.current = textoConsolidado;
      setOrigemTranscricao('ia_gemini');
      setProgressoTrechos(null);
      setProcessandoMotor(null);
      setEstado('concluido');
      estadoRef.current = 'concluido';
      setErroMensagem(null);

      if (onAudioGravado) {
        onAudioGravado(blob, finalUrl, textoConsolidado);
      }
      onInserirTexto(textoConsolidado);

    } catch (err: any) {
      console.warn('[Erro transcrição servidor]:', err);
      setProcessandoMotor(null);
      setEstado('falha');
      estadoRef.current = 'falha';
      setProgressoTrechos(null);
      setErroMensagem(
        err?.message || 'Falha na comunicação com o serviço de transcrição. O áudio completo permanece disponível para download e nova tentativa.'
      );
    }
  };

  // Processa áudio localmente via Vosk WASM no navegador
  const processarTranscricaoLocalArquivo = async (blob: Blob, urlFornecida?: string) => {
    const finalUrl = urlFornecida || audioUrl || URL.createObjectURL(blob);
    if (!audioUrl && finalUrl) {
      setAudioUrl(finalUrl);
    }
    setAudioBlob(blob);
    setProcessandoMotor('local');
    setEstado('processando');
    estadoRef.current = 'processando';
    setErroMensagem(null);
    setProgressoTrechos({ atual: 1, total: 1 });

    try {
      const textoLocal = await transcreverAudioArquivoLocalVosk(blob, {
        onStatus: (st) => setStatusMotorLocal(st),
        onProgresso: (atual, total) => setProgressoTrechos({ atual, total }),
        onTextoParcial: (textoVisual) => {
          if (textoVisual) {
            setTranscricaoTexto(textoVisual);
            transcricaoTextoRef.current = textoVisual;
          }
        }
      });

      setModeloLocalPronto(modeloVoskEstaCarregado());
      setStatusMotorLocal(null);
      setProgressoTrechos(null);
      setProcessandoMotor(null);

      if (!textoLocal) {
        setEstado('falha');
        estadoRef.current = 'falha';
        setErroMensagem('Não foi identificada fala audível pelo motor local. O áudio continua disponível para ouvir, baixar ou processar via transcrição em nuvem.');
        return;
      }

      setTranscricaoTexto(textoLocal);
      transcricaoTextoRef.current = textoLocal;
      textoFinalAcumuladoRef.current = textoLocal;
      setOrigemTranscricao('local_vosk');
      setEstado('concluido');
      estadoRef.current = 'concluido';
      setErroMensagem(null);

      if (onAudioGravado) {
        onAudioGravado(blob, finalUrl, textoLocal);
      }
      onInserirTexto(textoLocal);
    } catch (err: any) {
      console.warn('[Erro transcrição local Vosk]:', err);
      setStatusMotorLocal(null);
      setProgressoTrechos(null);
      setProcessandoMotor(null);
      setEstado('falha');
      estadoRef.current = 'falha';
      setErroMensagem(
        err?.message || 'Falha no motor de transcrição local. Você pode tentar novamente ou alternar para a transcrição em nuvem.'
      );
    }
  };

  // Envia apenas o texto transcrito localmente para organizar pontuação e parágrafos
  const handlePontuarTextoComGemini = async () => {
    const textoAtualCaixa = transcricaoTexto.trim();
    if (!textoAtualCaixa || pontuandoTexto) return;
    setPontuandoTexto(true);
    setErroMensagem(null);

    try {
      let token = await obterTokenSessaoValido(false);

      let response = await fetch('/api/transcrever-audio', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          acao: 'pontuar_texto',
          texto: textoAtualCaixa
        })
      });

      if (response.status === 401) {
        token = await obterTokenSessaoValido(true);
        response = await fetch('/api/transcrever-audio', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            acao: 'pontuar_texto',
            texto: textoAtualCaixa
          })
        });
      }

      const data = await response.json();
      if (!response.ok || !data.ok || !data.transcricao) {
        throw new Error(data?.erro || 'Não foi possível pontuar o texto.');
      }

      const textoPontuado = String(data.transcricao).trim();
      setTranscricaoTexto(textoPontuado);
      transcricaoTextoRef.current = textoPontuado;
      textoFinalAcumuladoRef.current = textoPontuado;
      onInserirTexto(textoPontuado);
      if (audioBlob && audioUrl && onAudioGravado) {
        onAudioGravado(audioBlob, audioUrl, textoPontuado);
      }
    } catch (err: any) {
      setErroMensagem(err?.message || 'Falha ao organizar pontuação do texto.');
    } finally {
      setPontuandoTexto(false);
    }
  };

  // Permite adotar o rascunho de voz local do navegador caso o usuário prefira
  const handleUsarRascunhoNavegador = () => {
    if (!rascunhoVozNavegador.trim()) return;
    const rascunho = rascunhoVozNavegador.trim();
    setTranscricaoTexto(rascunho);
    transcricaoTextoRef.current = rascunho;
    textoFinalAcumuladoRef.current = rascunho;
    setOrigemTranscricao('rascunho_navegador');
    setEstado('concluido');
    estadoRef.current = 'concluido';
    setErroMensagem(null);
    if (audioBlob && audioUrl && onAudioGravado) {
      onAudioGravado(audioBlob, audioUrl, rascunho);
    }
    onInserirTexto(rascunho);
  };

  // Obter stream de microfone com tolerância máxima a dispositivos e navegadores
  const obterMediaStream = async (): Promise<MediaStream> => {
    const nav = navigator as any;

    if (nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function') {
      try {
        // Tenta com parâmetros ideais para voz clínica
        return await nav.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
      } catch (errRestricao: any) {
        if (['NotAllowedError', 'PermissionDeniedError', 'NotFoundError', 'NotReadableError'].includes(errRestricao?.name)) throw errRestricao;
        console.warn('[Microfone ideal falhou, tentando fallback simples]:', errRestricao);
        // Fallback para áudio sem restrições
        return await nav.mediaDevices.getUserMedia({ audio: true });
      }
    }

    // Suporte a navegadores mais antigos ou webviews
    const legacyGUM = nav.getUserMedia || nav.webkitGetUserMedia || nav.mozGetUserMedia || nav.msGetUserMedia;
    if (legacyGUM) {
      return new Promise<MediaStream>((resolve, reject) => {
        legacyGUM.call(nav, { audio: true }, resolve, reject);
      });
    }

    throw new Error('Dispositivo de microfone não suportado pelo navegador atual.');
  };

  // 1. Iniciar Gravação
  const iniciarGravacao = async (modoForcado?: ModoCapturaAudio | React.MouseEvent) => {
    if (['solicitando', 'gravando', 'pausado', 'processando'].includes(estadoRef.current)) return;

    const podeCapturarTela = suportaCapturaTelaTeleconsulta();
    let modoEfetivo: ModoCapturaAudio = typeof modoForcado === 'string' ? modoForcado : modoCaptura;
    if ((modoEfetivo === 'teleconsulta' || modoEfetivo === 'google_meet') && !podeCapturarTela) {
      // Em tablets e celulares (Chrome/Safari móvel), getDisplayMedia não existe: usa automaticamente o microfone do dispositivo
      modoEfetivo = 'presencial';
      setModoCaptura('presencial');
    }

    const tentativa = ++tentativaMicRef.current;
    estadoRef.current = 'solicitando';
    setEstado('solicitando');
    setErroMensagem(null);
    setTranscricaoTexto('');
    transcricaoTextoRef.current = '';
    setTempoSegundos(0);
    audioChunksRef.current = [];
    textoFinalAcumuladoRef.current = '';

    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    setAudioBlob(null);

    let limitePermissao: ReturnType<typeof setTimeout> | undefined;
    let micAutorizado = false;
    try {
      if (!window.isSecureContext) {
        const errCtx = new Error('Abra o sistema pelo endereço HTTPS para usar o microfone.');
        (errCtx as any).mensagemDireta = true;
        throw errCtx;
      }
      if (typeof MediaRecorder === 'undefined') {
        const errMR = new Error('Este navegador não suporta gravação de áudio. Atualize o Chrome ou use a opção "Importar Áudio Externo".');
        (errMR as any).mensagemDireta = true;
        throw errMR;
      }
      const pedido = obterMediaStream().then(stream => {
        if (tentativa !== tentativaMicRef.current) {
          stream.getTracks().forEach(track => track.stop());
          throw new Error('Solicitação de microfone encerrada. Clique para tentar novamente.');
        }
        return stream;
      });
      const micStream = await Promise.race([
        pedido,
        new Promise<MediaStream>((_, reject) => {
          limitePermissao = setTimeout(() => {
            if (tentativa === tentativaMicRef.current) tentativaMicRef.current += 1;
            reject(new Error('A autorização do microfone não foi concluída. Confira o pedido de permissão no navegador e tente novamente.'));
          }, 30000);
        })
      ]);
      clearTimeout(limitePermissao);
      micStreamRef.current = micStream;
      micAutorizado = true;
      setStatusPermissaoMic('concedida');

      let stream: MediaStream = micStream;

      // Se o modo selecionado for Teleconsulta Online (Meet, Zoom, WhatsApp Web, Teams, etc.), captura a chamada com áudio
      if (modoEfetivo === 'teleconsulta' || modoEfetivo === 'google_meet') {
        const nav = navigator as any;
        if (!nav.mediaDevices || typeof nav.mediaDevices.getDisplayMedia !== 'function') {
          const errDisp = new Error('A captura de áudio de outra aba/teleconsulta só está disponível em computador (desktop). No tablet ou celular, use o modo "Microfone do Dispositivo" ou "Importar Áudio Externo".');
          (errDisp as any).mensagemDireta = true;
          throw errDisp;
        }

        let displayStream: MediaStream;
        try {
          displayStream = await nav.mediaDevices.getDisplayMedia({
            video: true,
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false
            }
          });
        } catch (errDisplay: any) {
          micStream.getTracks().forEach(t => t.stop());
          const errSel = new Error(
            errDisplay?.name === 'NotAllowedError' || errDisplay?.name === 'AbortError'
              ? 'Seleção da chamada cancelada. Para gravar teleconsultas (Meet, Zoom, WhatsApp Web, Teams), selecione a guia da chamada (ou Tela Inteira) e certifique-se de marcar a caixa "Compartilhar áudio".'
              : `Falha ao selecionar a chamada online: ${errDisplay?.message || 'Permissão negada'}`
          );
          (errSel as any).mensagemDireta = true;
          throw errSel;
        }

        const callAudioTracks = displayStream.getAudioTracks();
        if (callAudioTracks.length === 0) {
          displayStream.getTracks().forEach(t => t.stop());
          micStream.getTracks().forEach(t => t.stop());
          const errSemAudio = new Error('A guia ou tela da reunião foi selecionada, mas a caixa "Compartilhar áudio da guia" (ou áudio do sistema) NÃO foi marcada no diálogo do navegador. Clique em Gravar novamente e lembre-se de marcar a caixinha de áudio.');
          (errSemAudio as any).mensagemDireta = true;
          throw errSemAudio;
        }

        displayStreamRef.current = displayStream;

        // Mixa Microfone (Terapeuta) + Chamada Online (Paciente) via Web Audio API
        const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtxClass) {
          const audioCtx = new AudioCtxClass();
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
          audioContextRef.current = audioCtx;
          const destination = audioCtx.createMediaStreamDestination();

          const micSource = audioCtx.createMediaStreamSource(micStream);
          micSource.connect(destination);

          const callSource = audioCtx.createMediaStreamSource(displayStream);
          callSource.connect(destination);

          // Se modo local (Vosk) estiver ativo, também alimenta o reconhecedor ao vivo com ambos os áudios sem eco
          if (motorTranscricaoRef.current === 'local_vosk' && typeof audioCtx.createScriptProcessor === 'function') {
            const processor = audioCtx.createScriptProcessor(4096, 1, 1);
            const silentGain = audioCtx.createGain();
            silentGain.gain.value = 0;

            micSource.connect(processor);
            callSource.connect(processor);
            processor.connect(silentGain);
            silentGain.connect(audioCtx.destination);

            processor.onaudioprocess = (event) => {
              if (estadoRef.current === 'gravando' && voskSessaoRef.current) {
                voskSessaoRef.current.enviarPcm(event.inputBuffer.getChannelData(0), audioCtx.sampleRate);
              }
            };
            scriptProcessorRef.current = processor;
            silentGainRef.current = silentGain;
          }

          stream = destination.stream;
        } else {
          stream = new MediaStream([
            ...micStream.getAudioTracks(),
            ...callAudioTracks
          ]);
        }
      } else if (motorTranscricaoRef.current === 'local_vosk') {
        // Modo Presencial / Microfone do Dispositivo com Motor Local (Vosk): conecta microfone ao ScriptProcessor silencioso
        const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtxClass) {
          const audioCtx = new AudioCtxClass();
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
          audioContextRef.current = audioCtx;
          if (typeof audioCtx.createScriptProcessor === 'function') {
            const micSource = audioCtx.createMediaStreamSource(micStream);
            const processor = audioCtx.createScriptProcessor(4096, 1, 1);
            const silentGain = audioCtx.createGain();
            silentGain.gain.value = 0;

            micSource.connect(processor);
            processor.connect(silentGain);
            silentGain.connect(audioCtx.destination);

            processor.onaudioprocess = (event) => {
              if (estadoRef.current === 'gravando' && voskSessaoRef.current) {
                voskSessaoRef.current.enviarPcm(event.inputBuffer.getChannelData(0), audioCtx.sampleRate);
              }
            };
            scriptProcessorRef.current = processor;
            silentGainRef.current = silentGain;
          }
        }
      }

      streamRef.current = stream;
      voskTextoAoVivoRef.current = '';

      // Seleção de melhor formato compatível para MediaRecorder
      let options: MediaRecorderOptions | undefined = undefined;
      const tiposPossiveis = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/mp4',
        'audio/aac'
      ];

      if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
        for (const t of tiposPossiveis) {
          try {
            if (MediaRecorder.isTypeSupported(t)) {
              options = { mimeType: t };
              break;
            }
          } catch (_) {}
        }
      }

      let mediaRecorder: MediaRecorder;
      try {
        mediaRecorder = options ? new MediaRecorder(stream, options) : new MediaRecorder(stream);
      } catch (eOpt) {
        console.warn('[MediaRecorder com opções falhou, usando padrão do navegador]:', eOpt);
        mediaRecorder = new MediaRecorder(stream);
      }

      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const sessaoVosk = voskSessaoRef.current;
        voskSessaoRef.current = null;

        if (scriptProcessorRef.current) {
          try {
            scriptProcessorRef.current.onaudioprocess = null;
            scriptProcessorRef.current.disconnect();
          } catch (_) {}
          scriptProcessorRef.current = null;
        }
        if (silentGainRef.current) {
          try { silentGainRef.current.disconnect(); } catch (_) {}
          silentGainRef.current = null;
        }
        if (audioContextRef.current) {
          try { audioContextRef.current.close().catch(() => {}); } catch (_) {}
          audioContextRef.current = null;
        }

        if (audioChunksRef.current.length > 0) {
          const mime = audioChunksRef.current[0]?.type || options?.mimeType || 'audio/webm';
          const blob = new Blob(audioChunksRef.current, { type: mime });
          const url = URL.createObjectURL(blob);
          setAudioBlob(blob);
          setAudioUrl(url);

          if (motorTranscricaoRef.current === 'local_vosk') {
            if (sessaoVosk) {
              try {
                const textoVosk = (await sessaoVosk.finalizar()).trim();
                const textoFinal = textoVosk || voskTextoAoVivoRef.current.trim();
                if (textoFinal) {
                  setTranscricaoTexto(textoFinal);
                  transcricaoTextoRef.current = textoFinal;
                  textoFinalAcumuladoRef.current = textoFinal;
                  setOrigemTranscricao('local_vosk');
                  setStatusMotorLocal(null);
                  setProgressoTrechos(null);
                  setEstado('concluido');
                  estadoRef.current = 'concluido';
                  setErroMensagem(null);
                  if (onAudioGravado) {
                    onAudioGravado(blob, url, textoFinal);
                  }
                  onInserirTexto(textoFinal);
                  return;
                }
              } catch (errVosk) {
                console.warn('[Vosk ao vivo finalizar aviso]:', errVosk);
              }
            }
            // Se o modelo ainda estava baixando ou não captou ao vivo, preserva o blob no formulário e processa localmente
            if (onAudioGravado) {
              onAudioGravado(blob, url, '');
            }
            await processarTranscricaoLocalArquivo(blob, url);
          } else {
            if (sessaoVosk) {
              try { sessaoVosk.descartar(); } catch (_) {}
            }
            // Não aciona a IA automaticamente ao parar: preserva o áudio e só envia para a nuvem se o usuário clicar
            const rascunho = rascunhoVozNavegadorRef.current.trim();
            if (rascunho) {
              setTranscricaoTexto(rascunho);
              transcricaoTextoRef.current = rascunho;
              textoFinalAcumuladoRef.current = rascunho;
              setOrigemTranscricao('rascunho_navegador');
            } else {
              setOrigemTranscricao(null);
            }
            setProgressoTrechos(null);
            setErroMensagem(null);
            setEstado('concluido');
            estadoRef.current = 'concluido';
            if (onAudioGravado) {
              onAudioGravado(blob, url, rascunho);
            }
            if (rascunho) {
              onInserirTexto(rascunho);
            }
          }
        } else {
          if (sessaoVosk) {
            try { sessaoVosk.descartar(); } catch (_) {}
          }
          setEstado('falha');
          estadoRef.current = 'falha';
          setErroMensagem('Nenhum dado de áudio foi capturado pelo gravador.');
        }
      };

      // Inicia captura a cada 1 segundo
      mediaRecorder.start(1000);

      setEstado('gravando');
      estadoRef.current = 'gravando';

      if (motorTranscricaoRef.current === 'local_vosk') {
        const sr = audioContextRef.current?.sampleRate || 16000;
        criarReconhecedorAoVivoVosk(sr, {
          onStatus: (st) => setStatusMotorLocal(st),
          onResultadoFinal: (_frase, acumulado) => {
            if (estadoRef.current !== 'gravando' && estadoRef.current !== 'pausado') return;
            voskTextoAoVivoRef.current = acumulado;
            setTranscricaoTexto(acumulado);
            transcricaoTextoRef.current = acumulado;
            setOrigemTranscricao('local_vosk');
          },
          onParcial: (_parcial, visualCompleto) => {
            if (estadoRef.current !== 'gravando') return;
            if (visualCompleto) {
              setTranscricaoTexto(visualCompleto);
              transcricaoTextoRef.current = visualCompleto;
            }
          },
          onErro: (msg) => setStatusMotorLocal(msg)
        })
          .then((sessao) => {
            if (estadoRef.current === 'gravando' || estadoRef.current === 'pausado' || estadoRef.current === 'processando') {
              voskSessaoRef.current = sessao;
              setModeloLocalPronto(true);
              setStatusMotorLocal(null);
            } else {
              sessao.descartar();
            }
          })
          .catch((errVosk) => {
            console.warn('[Vosk ao vivo erro inicialização]:', errVosk);
            setStatusMotorLocal(null);
          });
      } else {
        // Modelo Antigo: rascunho de fala contínua via Web Speech API
        iniciarFalaAoVivo();
      }

      // Inicia cronômetro
      timerRef.current = setInterval(() => {
        setTempoSegundos(prev => prev + 1);
      }, 1000);

    } catch (err: any) {
      console.error('[Microfone Erro]:', err);
      
      let msg = 'Não foi possível iniciar a gravação.';
      if (err?.mensagemDireta && err?.message) {
        msg = err.message;
      } else if (!micAutorizado && (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError')) {
        setStatusPermissaoMic('negada');
        msg = 'Permissão de microfone bloqueada pelo navegador. Para habilitar: clique no ícone de cadeado/permissões ao lado do endereço do site (URL), selecione "Permitir Microfone" e recarregue. Você também pode importar arquivos de áudio (.mp3, .m4a, .wav) pelo botão abaixo.';
      } else if (!micAutorizado && (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError')) {
        msg = 'Nenhum microfone foi detectado neste dispositivo. Conecte um fone de ouvido com microfone ou use o botão "Importar Áudio Externo".';
      } else if (!micAutorizado && (err?.name === 'NotReadableError' || err?.name === 'TrackStartError')) {
        msg = 'O microfone está ocupado por outro aplicativo. Feche outras abas ou programas que utilizam áudio e tente novamente.';
      } else if (micAutorizado) {
        msg = `Não foi possível iniciar a gravação (${err?.message || 'erro no gravador do navegador'}). Tente novamente ou use a opção "Importar Áudio Externo".`;
      } else {
        msg = `Acesso ao microfone indisponível (${err?.message || 'Permissão restrita'}). Use a opção "Importar Áudio Externo" para transcrever qualquer gravação de sessão.`;
      }

      estadoRef.current = 'falha';
      pararHardware();

      setEstado('falha');
      estadoRef.current = 'falha';
      setErroMensagem(msg);
    } finally {
      clearTimeout(limitePermissao);
    }
  };

  // 2. Pausar / Retomar
  const alternarPausa = () => {
    if (estado === 'gravando') {
      setEstado('pausado');
      estadoRef.current = 'pausado';

      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        try { mediaRecorderRef.current.pause(); } catch (_) {}
      }
      if (speechRecognitionRef.current) {
        try { speechRecognitionRef.current.stop(); } catch (_) {}
        setEstaOuvindoFala(false);
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    } else if (estado === 'pausado') {
      setEstado('gravando');
      estadoRef.current = 'gravando';

      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
        try { mediaRecorderRef.current.resume(); } catch (_) {}
      }
      if (motorTranscricaoRef.current !== 'local_vosk') {
        iniciarFalaAoVivo();
      }
      timerRef.current = setInterval(() => {
        setTempoSegundos(prev => prev + 1);
      }, 1000);
    }
  };

  // 3. Concluir / Parar Gravação
  const finalizarGravacao = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (speechRecognitionRef.current) {
      try { speechRecognitionRef.current.stop(); } catch (_) {}
      speechRecognitionRef.current = null;
      setEstaOuvindoFala(false);
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch (_) {}
    }

    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach(track => track.stop());
      } catch (_) {}
      streamRef.current = null;
    }

    if (micStreamRef.current) {
      try {
        micStreamRef.current.getTracks().forEach(track => track.stop());
      } catch (_) {}
      micStreamRef.current = null;
    }

    if (displayStreamRef.current) {
      try {
        displayStreamRef.current.getTracks().forEach(track => track.stop());
      } catch (_) {}
      displayStreamRef.current = null;
    }

    // No modo ia_gemini fecha o AudioContext imediatamente; no modo local_vosk o onstop fecha após finalizar o buffer
    if (motorTranscricaoRef.current !== 'local_vosk' && audioContextRef.current) {
      try {
        audioContextRef.current.close().catch(() => {});
      } catch (_) {}
      audioContextRef.current = null;
    }

    setEstado('processando');
    estadoRef.current = 'processando';
  };

  // 4. Descartar gravação atual para recomeçar
  const descartarGravacao = () => {
    pararHardware();
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    setAudioBlob(null);
    audioChunksRef.current = [];
    trechosArmazenadosRef.current = [];
    trechosResultadosRef.current = {};
    trechosConcluidosRef.current = new Set();
    voskTextoAoVivoRef.current = '';
    setTranscricaoTexto('');
    transcricaoTextoRef.current = '';
    setRascunhoVozNavegador('');
    rascunhoVozNavegadorRef.current = '';
    textoFinalAcumuladoRef.current = '';
    setTempoSegundos(0);
    setErroMensagem(null);
    setProgressoTrechos(null);
    setStatusMotorLocal(null);
    setOrigemTranscricao(null);
    setEstado('ocioso');
    estadoRef.current = 'ocioso';
  };

  // 5. Upload manual de arquivo de áudio gravado em outro dispositivo (sempre transcreve offline localmente)
  const handleUploadAudioArquivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    descartarGravacao();
    alterarMotorTranscricao('local_vosk');

    const url = URL.createObjectURL(file);
    setAudioBlob(file);
    setAudioUrl(url);
    if (onAudioGravado) {
      onAudioGravado(file, url, '');
    }

    await processarTranscricaoLocalArquivo(file, url);

    // Reseta o input para permitir selecionar o mesmo arquivo novamente se desejar
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Inserir a transcrição obtida nas notas da sessão
  const handleInserirNasNotas = () => {
    if (!transcricaoTexto.trim()) return;

    let novoConteudo = textoAtual ? `${textoAtual}\n\n` : '';
    novoConteudo += `--- Transcrição do Diálogo da Sessão (${nomePaciente}) ---\n${transcricaoTexto.trim()}`;

    onInserirTexto(novoConteudo);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };

  return (
    <Card className="p-4 sm:p-5 border-border bg-card space-y-4">
      {/* Input oculto para importação de áudio gravado externamente */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.wav,.ogg,.webm,.aac"
        onChange={handleUploadAudioArquivo}
        className="hidden"
      />

      <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`p-2.5 rounded-xl transition-all shrink-0 ${
            estado === 'gravando'
              ? 'bg-rose-500/20 text-rose-500 animate-pulse ring-2 ring-rose-500/30'
              : estado === 'pausado'
              ? 'bg-amber-500/20 text-amber-500'
              : estado === 'processando'
              ? 'bg-primary/20 text-primary'
              : estado === 'concluido'
              ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
              : 'bg-muted text-muted-foreground'
          }`}>
            <Mic className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-foreground">
                Gravação de Áudio & Transcrição da Sessão
              </h4>
              {estaOuvindoFala && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 animate-pulse">
                  <Radio className="size-3" />
                  Voz Ativa
                </span>
              )}
              {estado === 'gravando' && (modoCaptura === 'teleconsulta' || modoCaptura === 'google_meet') && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-600 dark:text-sky-400">
                  <Video className="size-3" />
                  Teleconsulta Ativa
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Atendimento com: <strong className="text-foreground">{nomePaciente}</strong>
              {modoCaptura === 'teleconsulta' || modoCaptura === 'google_meet'
                ? ' • Modo Teleconsulta Online (Chamada + Microfone)'
                : suportaTeleconsultaTela
                ? ' • Modo Presencial (Microfone)'
                : ' • Modo Microfone do Dispositivo (Tablet/Celular)'}
            </p>
          </div>
        </div>

        {/* Badge de Estado Atual */}
        <div className="flex items-center gap-2">
          <span className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
            estado === 'gravando'
              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 animate-pulse'
              : estado === 'pausado'
              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              : estado === 'processando'
              ? 'bg-primary/15 text-primary'
              : estado === 'concluido'
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              : estado === 'falha'
              ? 'bg-destructive/15 text-destructive'
              : 'bg-muted text-muted-foreground'
          }`}>
            {estado === 'gravando' && <Clock className="size-3.5 animate-spin" />}
            {estado === 'processando' && <Loader2 className="size-3.5 animate-spin" />}
            {estado === 'concluido' && <Check className="size-3.5" />}
            
            {estado === 'ocioso' && 'Pronto para Gravar'}
            {estado === 'solicitando' && 'Aguardando microfone...'}
            {estado === 'gravando' && `Gravando (${formatarTempo(tempoSegundos)})`}
            {estado === 'pausado' && `Pausado (${formatarTempo(tempoSegundos)})`}
            {estado === 'processando' && (progressoTrechos && progressoTrechos.total > 1 ? (processandoMotor === 'ia' ? `Transcrevendo em Nuvem (${progressoTrechos.atual}/${progressoTrechos.total})` : `Transcrevendo Offline (${progressoTrechos.atual}/${progressoTrechos.total})`) : processandoMotor === 'ia' ? 'Transcrevendo com IA...' : 'Processando Offline...')}
            {estado === 'concluido' && (origemTranscricao === 'ia_gemini' ? 'Transcrição IA Concluída' : origemTranscricao === 'local_vosk' ? 'Transcrição Local Concluída' : origemTranscricao === 'rascunho_navegador' ? 'Áudio Gravado (Aguardando Transcrição)' : 'Áudio Pronto (Clique para Transcrever)')}
            {estado === 'falha' && 'Transcrição Pendente'}
          </span>
        </div>
      </div>

      {/* Seletor de Motor de Transcrição (Local Offline vs Nuvem IA) */}
      <div className="p-3 rounded-xl bg-muted/30 border border-border/60 text-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="size-4 text-primary shrink-0" />
            <span className="font-bold text-foreground">
              {motorTranscricao === 'local_vosk'
                ? 'Transcrição Offline (Processamento Local)'
                : 'Transcrição em Nuvem (IA Clínica)'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {motorTranscricao === 'local_vosk' ? (
              <>
                {!modeloLocalPronto && (estado === 'ocioso' || estado === 'concluido' || estado === 'falha') && (
                  <button
                    type="button"
                    onClick={() => {
                      obterModeloVoskLocal((st) => setStatusMotorLocal(st))
                        .then(() => {
                          setModeloLocalPronto(true);
                          setStatusMotorLocal(null);
                        })
                        .catch((err) => setErroMensagem(err?.message || 'Erro ao carregar modelo local.'));
                    }}
                    className="px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                  >
                    Preparar Motor Offline
                  </button>
                )}
                <button
                  type="button"
                  disabled={estado === 'gravando' || estado === 'processando'}
                  onClick={() => alterarMotorTranscricao('ia_gemini')}
                  className="px-2.5 py-1 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 disabled:opacity-50 text-[11px] font-bold text-primary flex items-center gap-1 cursor-pointer"
                  title="Alternar para transcrição em nuvem com pontuação automática"
                >
                  <RotateCcw className="size-3" />
                  <span>Usar Transcrição em Nuvem</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={estado === 'gravando' || estado === 'processando'}
                onClick={() => alterarMotorTranscricao('local_vosk')}
                className="px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 cursor-pointer"
              >
                <Cpu className="size-3" />
                <span>Usar Transcrição Offline (Local)</span>
              </button>
            )}
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground leading-relaxed">
          {motorTranscricao === 'local_vosk'
            ? 'Transcrição automática em tempo real processada localmente no navegador (Presencial, Teleconsulta com fones e Áudio Importado), garantindo privacidade. A IA em nuvem não é acionada automaticamente.'
            : 'Modo manual de IA em nuvem: o áudio é apenas gravado/importado e a transcrição em nuvem só é executada quando você clicar explicitamente no botão de transcrever.'}
        </p>

        {statusMotorLocal && (
          <div className="flex items-center gap-2 text-[11px] font-semibold text-primary bg-primary/10 px-2.5 py-1.5 rounded-lg">
            <Loader2 className="size-3.5 animate-spin shrink-0" />
            <span>{statusMotorLocal}</span>
          </div>
        )}
      </div>

      {/* Aviso de áudio pronto aguardando comando manual quando não foi acionada a IA */}
      {estado === 'concluido' && audioBlob && origemTranscricao !== 'ia_gemini' && origemTranscricao !== 'local_vosk' && (
        <div className="p-3 rounded-xl bg-primary/5 border border-primary/20 text-xs text-foreground flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2">
            <Info className="size-4 text-primary shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-bold block">Áudio pronto! Nenhuma transcrição por IA foi executada automaticamente.</span>
              <p className="text-[11px] text-muted-foreground">
                Clique ao lado ou nos botões abaixo somente se desejar transcrever este áudio.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => processarTranscricaoServidor(audioBlob, undefined, false)}
            className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold shadow-sm hover:opacity-90 flex items-center gap-1.5 shrink-0 cursor-pointer self-start sm:self-center"
          >
            <Sparkles className="size-3.5" />
            <span>Transcrever com IA</span>
          </button>
        </div>
      )}

      {/* Rascunho de voz ao vivo do navegador durante a gravação (Modo Nuvem Manual) */}
      {motorTranscricao === 'ia_gemini' && estado === 'gravando' && rascunhoVozNavegador.trim() && (
        <div className="p-3 rounded-xl bg-muted/40 border border-border/60 space-y-1.5">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
            <Radio className="size-3 text-emerald-500 animate-pulse" />
            <span>Rascunho de voz em tempo real (Navegador)</span>
            <span className="text-[10px] lowercase text-muted-foreground/80 font-normal">
              (ao finalizar, o áudio ficará pronto para você clicar e transcrever somente se desejar)
            </span>
          </div>
          <p className="text-xs text-foreground/90 font-mono italic line-clamp-3 bg-background/60 p-2 rounded-lg border border-border/40">
            {rascunhoVozNavegador}
          </p>
        </div>
      )}

      {/* Alerta Preventivo de Permissão de Microfone Negada */}
      {statusPermissaoMic === 'negada' && !erroMensagem && (
        <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>
              O microfone está bloqueado pelo navegador. Para habilitar: clique no ícone de cadeado/permissões ao lado da URL do navegador, selecione &quot;Permitir Microfone&quot; e recarregue.
            </span>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-xs font-bold underline cursor-pointer hover:opacity-80"
          >
            Importar Arquivo de Áudio (.mp3, .m4a, .wav)
          </button>
        </div>
      )}

      {/* Alerta de Erro ou Notificação com Recuperação Segura */}
      {erroMensagem && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs space-y-2.5">
          <div className="flex items-start gap-2">
            <AlertCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-semibold block">{erroMensagem}</span>
              {audioUrl && (
                <p className="text-[11px] text-muted-foreground">
                  O áudio gravado está 100% preservado no player abaixo e pode ser reproduzido ou baixado a qualquer momento.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-500/20">
            {audioBlob && trechosArmazenadosRef.current.length > 1 && trechosConcluidosRef.current.size > 0 && trechosConcluidosRef.current.size < trechosArmazenadosRef.current.length && (
              <button
                type="button"
                onClick={() => processarTranscricaoServidor(audioBlob, undefined, true)}
                className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold shadow-sm hover:opacity-90 flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="size-3.5" />
                <span>Continuar do Trecho {trechosConcluidosRef.current.size + 1} de {trechosArmazenadosRef.current.length}</span>
              </button>
            )}

            {audioBlob && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    alterarMotorTranscricao('local_vosk');
                    processarTranscricaoLocalArquivo(audioBlob);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <Cpu className="size-3.5" />
                  <span>{motorTranscricao === 'local_vosk' ? 'Tentar Novamente Offline (Local)' : 'Retranscrever Offline (Local)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    processarTranscricaoServidor(audioBlob, undefined, false);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/10 hover:bg-primary/20 text-xs font-bold text-primary flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="size-3.5" />
                  <span>{motorTranscricao === 'ia_gemini' ? 'Tentar Novamente em Nuvem (IA)' : 'Transcrever em Nuvem (IA)'}</span>
                </button>
              </>
            )}

            {rascunhoVozNavegador.trim() && (
              <button
                type="button"
                onClick={handleUsarRascunhoNavegador}
                className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5 cursor-pointer"
                title="Aplica o texto captado localmente pelo navegador como transcrição provisória"
              >
                <Radio className="size-3.5 text-amber-600" />
                <span>Usar Rascunho de Voz do Navegador (Local)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Seletor de Modo de Atendimento: Presencial vs Teleconsulta Online (Meet, Zoom, WhatsApp, Teams, etc.) */}
      {(estado === 'ocioso' || (estado === 'falha' && !audioBlob)) && (
        <div className="p-3.5 rounded-xl bg-card border border-border/80 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Volume2 className="size-3.5 text-primary" />
              Modo de Atendimento & Captação de Áudio
            </span>
            <button
              type="button"
              onClick={() => setModalAjudaTeleconsulta(prev => !prev)}
              className="text-[11px] text-primary hover:underline flex items-center gap-1 font-medium cursor-pointer"
            >
              <HelpCircle className="size-3" />
              {modalAjudaTeleconsulta ? 'Ocultar orientações' : 'Como gravar no Zoom, WhatsApp, Teams ou Meet?'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Opção Teleconsulta Online (Google Meet, Zoom, WhatsApp Web, Teams, etc.) */}
            <button
              type="button"
              disabled={!suportaTeleconsultaTela}
              onClick={() => {
                if (suportaTeleconsultaTela) setModoCaptura('teleconsulta');
              }}
              className={`p-3 rounded-xl border text-left transition-all flex items-start gap-3 ${
                !suportaTeleconsultaTela
                  ? 'border-border/50 bg-muted/30 opacity-75 cursor-not-allowed'
                  : modoCaptura === 'teleconsulta' || modoCaptura === 'google_meet'
                  ? 'border-primary bg-primary/5 ring-1 ring-primary/30 cursor-pointer'
                  : 'border-border/60 hover:bg-muted/40 cursor-pointer'
              }`}
            >
              <div className={`p-2 rounded-lg shrink-0 mt-0.5 ${
                suportaTeleconsultaTela && (modoCaptura === 'teleconsulta' || modoCaptura === 'google_meet')
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground'
              }`}>
                <Video className="size-4" />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-bold text-foreground flex items-center gap-1.5 flex-wrap">
                  <span>Teleconsulta Online</span>
                  {suportaTeleconsultaTela ? (
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-primary/20 text-primary">
                      Misto (Terapeuta + Paciente)
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                      Somente Computador
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {suportaTeleconsultaTela ? (
                    <>Mixa a sua voz (microfone) <strong>e o áudio do paciente vindo da chamada</strong> (Google Meet, Zoom, WhatsApp Web, Teams, etc.), funcionando perfeitamente com fones!</>
                  ) : (
                    <>O navegador em tablets e celulares não libera captura de áudio interno de outras abas. Neste dispositivo, use o modo <strong>Microfone do Dispositivo</strong> ao lado (funciona em atendimento presencial ou teleconsulta no viva-voz).</>
                  )}
                </p>
                {suportaTeleconsultaTela && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">Google Meet</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">Zoom</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">WhatsApp Web</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">Teams</span>
                  </div>
                )}
              </div>
            </button>

            {/* Opção Presencial / Microfone do Dispositivo */}
            <button
              type="button"
              onClick={() => setModoCaptura('presencial')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                modoCaptura === 'presencial'
                  ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                  : 'border-border/60 hover:bg-muted/40'
              }`}
            >
              <div className={`p-2 rounded-lg shrink-0 mt-0.5 ${
                modoCaptura === 'presencial' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
              }`}>
                <Mic className="size-4" />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-bold text-foreground flex items-center gap-1.5 flex-wrap">
                  <span>{suportaTeleconsultaTela ? 'Presencial no Consultório' : 'Microfone do Dispositivo (Tablet/Celular)'}</span>
                  {!suportaTeleconsultaTela && (
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      Compatível
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {suportaTeleconsultaTela
                    ? 'Grava exclusivamente pelo microfone local. Indicado quando psicólogo e paciente estão presencialmente na mesma sala de atendimento.'
                    : 'Grava diretamente pelo microfone do tablet ou celular. Ideal para sessões presenciais ou teleconsultas com áudio ambiente (viva-voz).'}
                </p>
                <div className="pt-0.5">
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">Microfone Ambiente</span>
                </div>
              </div>
            </button>
          </div>

          {/* Dica rápida quando modo Teleconsulta está ativo */}
          {suportaTeleconsultaTela && (modoCaptura === 'teleconsulta' || modoCaptura === 'google_meet') && (
            <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/20 text-sky-950 dark:text-sky-200 text-xs flex items-start gap-2 leading-relaxed">
              <Info className="size-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
              <div className="text-[11px] space-y-0.5">
                <span className="font-semibold block">Compatível com qualquer plataforma de chamada:</span>
                <p>
                  Ao clicar em <strong>&quot;Gravar Chamada Online&quot;</strong>, o navegador exibirá a janela de compartilhamento. Basta selecionar a guia ou tela da sua reunião (Meet, WhatsApp Web, Zoom ou Teams) e <strong>manter marcada a caixinha &quot;Compartilhar áudio&quot;</strong>.
                </p>
              </div>
            </div>
          )}

          {/* Guia detalhado passo a passo de todas as plataformas */}
          {modalAjudaTeleconsulta && (
            <div className="p-3.5 rounded-lg bg-muted/60 border border-border text-xs space-y-3">
              <div className="font-bold text-foreground flex items-center gap-1.5">
                <Headphones className="size-3.5 text-primary" />
                Como captar áudio nas diferentes plataformas de teleconsulta:
              </div>

              <div className="space-y-2 text-[11px] text-muted-foreground leading-relaxed">
                <div className="p-2 rounded bg-card/80 border border-border/60">
                  <strong className="text-foreground block mb-0.5">1. Google Meet, WhatsApp Web ou Zoom pelo Navegador:</strong>
                  Ao clicar em &quot;Gravar Chamada Online&quot;, escolha a aba <strong>&quot;Guia do Chrome / Guia do Navegador&quot;</strong>, selecione a guia da reunião e marque a caixa <strong>&quot;Compartilhar áudio da guia&quot;</strong> no canto inferior.
                </div>

                <div className="p-2 rounded bg-card/80 border border-border/60">
                  <strong className="text-foreground block mb-0.5">2. Aplicativos Instalados no Computador (Zoom Desktop, Teams Desktop, Skype):</strong>
                  Se a chamada estiver em um programa instalado fora do navegador, no diálogo de compartilhamento clique na opção <strong>&quot;Tela Inteira&quot;</strong> e marque a caixinha <strong>&quot;Compartilhar áudio do sistema&quot;</strong>. Dessa forma, o áudio que sai no seu fone/caixa de som é mixado perfeitamente com a sua fala.
                </div>

                <div className="p-2 rounded bg-card/80 border border-border/60">
                  <strong className="text-foreground block mb-0.5">3. Gravação Nativa da Plataforma (Importar Áudio Externo):</strong>
                  Se você costuma gravar direto pelo Zoom, Teams ou por um gravador digital, basta usar o botão <strong>&quot;Importar Áudio Externo&quot;</strong> abaixo. O arquivo (.mp3, .m4a, .wav) pode ser transcrito Offline (Local) ou em Nuvem (IA), com opção de retranscrição a qualquer momento!
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Barra de Controles de Gravação */}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {estado === 'solicitando' && (
          <div role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-primary font-medium">
            <Loader2 className="size-4 animate-spin" />
            {modoCaptura === 'teleconsulta' || modoCaptura === 'google_meet'
              ? 'Aguardando microfone e seleção da chamada online com a opção de áudio marcada...'
              : 'Aguardando acesso ao microfone. Se o navegador solicitar, clique em Permitir.'}
          </div>
        )}
        {estado === 'ocioso' && (
          <>
            <button
              type="button"
              onClick={iniciarGravacao}
              className="px-5 py-2.5 rounded-xl gradient-emerald text-primary-foreground text-xs font-bold shadow-md hover:opacity-95 transition-all flex items-center gap-2 cursor-pointer"
            >
              {modoCaptura === 'teleconsulta' || modoCaptura === 'google_meet' ? (
                <>
                  <Video className="size-4" />
                  <span>Gravar Chamada Online & Transcrever</span>
                </>
              ) : (
                <>
                  <Mic className="size-4" />
                  <span>{suportaTeleconsultaTela ? 'Gravar Sessão Presencial & Transcrever' : 'Gravar Sessão (Microfone) & Transcrever'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors flex items-center gap-2 cursor-pointer"
              title="Transcrever áudio de arquivo (.mp3, .m4a, .wav, .webm)"
            >
              <Upload className="size-3.5 text-primary" />
              <span>Importar Áudio Externo</span>
            </button>
          </>
        )}

        {(estado === 'gravando' || estado === 'pausado') && (
          <>
            <button
              type="button"
              onClick={alternarPausa}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition-colors flex items-center gap-2 cursor-pointer ${
                estado === 'pausado'
                  ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                  : 'bg-card text-foreground border-border hover:bg-muted'
              }`}
            >
              {estado === 'pausado' ? <Play className="size-4" /> : <Pause className="size-4" />}
              <span>{estado === 'pausado' ? 'Retomar Gravação' : 'Pausar Gravação'}</span>
            </button>

            <button
              type="button"
              onClick={finalizarGravacao}
              className="px-5 py-2.5 rounded-xl bg-rose-600 text-white hover:bg-rose-700 text-xs font-bold shadow-md transition-all flex items-center gap-2 cursor-pointer"
            >
              <Square className="size-4" />
              <span>Concluir Gravação</span>
            </button>
          </>
        )}

        {estado === 'processando' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-bold text-primary py-2.5 px-3.5 rounded-xl bg-primary/10 border border-primary/20 w-full">
            <div className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin text-primary shrink-0" />
              <span>
                {progressoTrechos && progressoTrechos.total > 1
                  ? processandoMotor === 'ia'
                    ? `Transcrevendo trecho ${progressoTrechos.atual} de ${progressoTrechos.total} com IA...`
                    : `Transcrevendo offline trecho ${progressoTrechos.atual} de ${progressoTrechos.total}...`
                  : processandoMotor === 'ia'
                  ? 'Processando áudio e gerando transcrição fiel com IA...'
                  : 'Processando áudio offline no navegador...'}
              </span>
            </div>
            {progressoTrechos && progressoTrechos.total > 1 && (
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] text-muted-foreground font-normal">
                  {Math.round(((progressoTrechos.atual - 1) / progressoTrechos.total) * 100)}% concluído
                </span>
                <div className="w-24 h-2 bg-primary/20 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all duration-300"
                    style={{ width: `${Math.round(((progressoTrechos.atual - 1) / progressoTrechos.total) * 100)}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {(estado === 'concluido' || estado === 'falha') && (
          <div className="flex flex-wrap items-center gap-2">
            {estado === 'falha' && !audioBlob && (
              <button
                type="button"
                onClick={() => iniciarGravacao()}
                className="px-4 py-2 rounded-xl gradient-emerald text-primary-foreground text-xs font-bold shadow-sm hover:opacity-95 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Mic className="size-3.5" />
                <span>Tentar Gravar Novamente</span>
              </button>
            )}

            <button
              type="button"
              onClick={descartarGravacao}
              className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="size-3.5" />
              <span>Gravar Nova Sessão</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="size-3.5 text-primary" />
              <span>Importar Outro Áudio</span>
            </button>

            {audioBlob && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    alterarMotorTranscricao('local_vosk');
                    processarTranscricaoLocalArquivo(audioBlob);
                  }}
                  className={`px-4 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                    motorTranscricao === 'local_vosk'
                      ? 'border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'border-emerald-500/30 bg-card hover:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  }`}
                  title="Processar ou refazer a transcrição do áudio localmente no navegador sem enviar à nuvem"
                >
                  <Cpu className="size-3.5" />
                  <span>Retranscrever Offline (Local)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    processarTranscricaoServidor(audioBlob, undefined, false);
                  }}
                  className="px-4 py-2 rounded-xl border border-primary/30 bg-primary/5 hover:bg-primary/10 text-xs font-bold text-primary transition-colors flex items-center gap-1.5 cursor-pointer"
                  title="Processar ou refazer a transcrição do áudio em nuvem com pontuação automática"
                >
                  <Sparkles className="size-3.5" />
                  <span>
                    {origemTranscricao === 'ia_gemini'
                      ? 'Retranscrever em Nuvem (IA)'
                      : 'Processar em Nuvem (IA)'}
                  </span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Player de Áudio Gravado */}
      {audioUrl && (
        <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span className="flex items-center gap-1.5 text-foreground">
              <Volume2 className="size-3.5 text-primary" />
              <span>Áudio Gravado da Sessão</span>
              {tempoSegundos > 0 && <span className="text-muted-foreground">({formatarTempo(tempoSegundos)})</span>}
            </span>
            <a
              href={audioUrl}
              download={`sessao_${nomePaciente.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.webm`}
              className="text-xs text-primary hover:underline flex items-center gap-1 font-bold"
            >
              <Download className="size-3.5" />
              <span>Baixar Áudio</span>
            </a>
          </div>
          <audio controls src={audioUrl} className="w-full h-9 rounded-lg" />
        </div>
      )}

      {/* Caixa de Exibição da Transcrição Real */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-primary" />
              Transcrição Textual da Sessão
              {transcricaoTexto.trim() && (
                <span className="text-[11px] font-normal text-muted-foreground lowercase">
                  ({transcricaoTexto.length} caracteres)
                </span>
              )}
            </label>
            {origemTranscricao === 'ia_gemini' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Sparkles className="size-3" /> Transcrição Clínica por IA
              </span>
            )}
            {origemTranscricao === 'local_vosk' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Cpu className="size-3" /> Transcrição Local (Offline)
              </span>
            )}
            {origemTranscricao === 'rascunho_navegador' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                <Radio className="size-3" /> Rascunho Local do Navegador
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {transcricaoTexto.trim() && origemTranscricao === 'local_vosk' && estado !== 'gravando' && estado !== 'processando' && (
              <button
                type="button"
                disabled={pontuandoTexto}
                onClick={handlePontuarTextoComGemini}
                className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                title="Adiciona pontuação e parágrafos automáticos ao texto transcrito"
              >
                {pontuandoTexto ? <Loader2 className="size-3.5 animate-spin" /> : <Wand2 className="size-3.5" />}
                <span>{pontuandoTexto ? 'Organizando...' : 'Organizar Pontuação e Parágrafos'}</span>
              </button>
            )}
            {origemTranscricao === 'rascunho_navegador' && audioBlob && estado !== 'processando' && (
              <button
                type="button"
                onClick={() => processarTranscricaoServidor(audioBlob, undefined, false)}
                className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="size-3.5" />
                <span>Processar com IA Gemini</span>
              </button>
            )}
            {transcricaoTexto.trim() && (
              <button
                type="button"
                onClick={handleInserirNasNotas}
                className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
              >
                {copiado ? <Check className="size-3.5 text-emerald-600" /> : <Plus className="size-3.5" />}
                <span>{copiado ? 'Inserido no Prontuário!' : 'Inserir nas Anotações da Sessão'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="relative">
          <textarea
            rows={5}
            readOnly={estado === 'gravando'}
            value={transcricaoTexto}
            onChange={e => {
              const val = e.target.value;
              setTranscricaoTexto(val);
              transcricaoTextoRef.current = val;
              textoFinalAcumuladoRef.current = val;
              onInserirTexto(val);
            }}
            placeholder={
              estado === 'gravando'
                ? motorTranscricao === 'local_vosk'
                  ? 'Gravando e transcrevendo localmente em tempo real... Conforme vocês falam, o texto aparece aqui.'
                  : 'Gravando... As falas da sessão estão sendo captadas e o áudio preservado com máxima fidelidade...'
                : 'A transcrição automática da gravação de áudio aparecerá aqui. Você poderá editar o texto livremente antes de salvá-lo no prontuário do paciente.'
            }
            className={`w-full rounded-xl border border-border p-3.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring leading-relaxed resize-y font-mono transition-colors ${
              estado === 'gravando' ? 'bg-primary/5 border-primary/30' : 'bg-background'
            }`}
          />
        </div>
      </div>
    </Card>
  );
}
