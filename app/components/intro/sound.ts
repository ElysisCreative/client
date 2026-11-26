// Sonidos de la intro: archivos generados con ElevenLabs (public/sounds/intro)
// y, de respaldo, versiones sintetizadas en el momento con Web Audio:
// si un archivo falta o no carga, suena su versión sintetizada. Volumen bajo.
// Se apagan con «Sonido de la intro» en Ajustes.
import { getPreference } from "~/utils/preferences";

const introSoundEnabled = () =>
  getPreference("intro") && getPreference("introSound");

/** Ruido blanco reutilizable (1 s). */
function noise(ctx: AudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Envolvente: sube en `attack` y cae exponencialmente hasta `end`. */
function envelope(g: GainNode, t: number, peak: number, attack: number, end: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + end);
}

/** Zumbido grave que sube mientras las hebras dibujan el cubo. */
function rise(ctx: AudioContext, out: AudioNode, t: number, dur: number) {
  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(48, t);
  osc.frequency.exponentialRampToValueAtTime(96, t + dur);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(160, t);
  filter.frequency.exponentialRampToValueAtTime(1800, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32, t + dur * 0.95);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
  osc.connect(filter).connect(g).connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.1);

  // Aire que acompaña la rise
  const n = ctx.createBufferSource();
  n.buffer = noise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(400, t);
  bp.frequency.exponentialRampToValueAtTime(4200, t + dur);
  const gn = ctx.createGain();
  gn.gain.setValueAtTime(0.0001, t);
  gn.gain.exponentialRampToValueAtTime(0.09, t + dur * 0.95);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);
  n.connect(bp).connect(gn).connect(out);
  n.start(t);
  n.stop(t + dur + 0.1);
}

/** Golpe grave + chasquido metálico when el cubo se enciende. */
function impact(ctx: AudioContext, out: AudioNode, t: number) {
  // Golpe: seno que cae de tono
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(130, t);
  osc.frequency.exponentialRampToValueAtTime(38, t + 0.5);
  const g = ctx.createGain();
  envelope(g, t, 0.9, 0.008, 0.75);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + 0.8);

  // Chasquido: ráfaga de noise agudo muy corta
  const n = ctx.createBufferSource();
  n.buffer = noise(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 2500;
  const gn = ctx.createGain();
  envelope(gn, t, 0.35, 0.002, 0.12);
  n.connect(hp).connect(gn).connect(out);
  n.start(t);
  n.stop(t + 0.15);

  // Resonancia metálica: parciales inarmónicos que se apagan
  for (const [f, v] of [
    [612, 0.05],
    [1243, 0.04],
    [1871, 0.025],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = f;
    const go = ctx.createGain();
    envelope(go, t, v, 0.004, 0.9);
    o.connect(go).connect(out);
    o.start(t);
    o.stop(t + 1);
  }
}

/** Chispazo de neón corto al encenderse cada barra. */
function spark(ctx: AudioContext, out: AudioNode, t: number, f: number) {
  const o = ctx.createOscillator();
  o.type = "square";
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.05);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = f;
  bp.Q.value = 6;
  const g = ctx.createGain();
  envelope(g, t, 0.05, 0.003, 0.07);
  o.connect(bp).connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.09);
}

/** «Whoosh» when el cubo se abre como una puerta doble. */
function opening(ctx: AudioContext, out: AudioNode, t: number, dur: number) {
  const n = ctx.createBufferSource();
  n.buffer = noise(ctx);
  n.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(350, t);
  bp.frequency.exponentialRampToValueAtTime(2600, t + dur * 0.45);
  bp.frequency.exponentialRampToValueAtTime(700, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22, t + dur * 0.4);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(bp).connect(g).connect(out);
  n.start(t);
  n.stop(t + dur + 0.05);
}

/** Tiempos (en segundos desde el inicio) que deben coincidir con app.css. */
export const INTRO_TIMING = {
  impact: 1.0,
  sparks: [1.08, 1.16, 1.24, 1.32, 1.4, 1.48],
  opening: 2.25,
};

// ── Sonidos grabados (ElevenLabs) ────────────────────────────────────────
// Archivos en public/sounds/intro. Si alguno falta o no carga, ese momento
// usa su versión sintetizada de arriba, así la intro nunca se queda muda.
const FILES = {
  rise: "/sounds/intro/rise.mp3",
  impact: "/sounds/intro/impact.mp3",
  spark: "/sounds/intro/spark.mp3",
  opening: "/sounds/intro/opening.mp3",
} as const;
type Part = keyof typeof FILES;

// Volumen de cada pieza (los archivos vienen normalizados al mismo peak)
const VOLUME: Record<Part, number> = { rise: 0.55, impact: 0.9, spark: 0.22, opening: 0.6 };

// Se descargan en cuanto se importa el módulo, antes de que empiece la intro
const rawFiles: Promise<Partial<Record<Part, ArrayBuffer>>> =
  typeof window === "undefined" || !introSoundEnabled()
    ? Promise.resolve({})
    : Promise.all(
        (Object.keys(FILES) as Part[]).map(async (k) => {
          try {
            const r = await fetch(FILES[k]);
            if (!r.ok) return [k, undefined] as const;
            return [k, await r.arrayBuffer()] as const;
          } catch {
            return [k, undefined] as const;
          }
        }),
      ).then((pairs) => Object.fromEntries(pairs.filter(([, v]) => v)) as Partial<Record<Part, ArrayBuffer>>);

async function decodeAll(ctx: AudioContext): Promise<Partial<Record<Part, AudioBuffer>>> {
  const data = await rawFiles;
  const out: Partial<Record<Part, AudioBuffer>> = {};
  await Promise.all(
    (Object.keys(data) as Part[]).map(async (k) => {
      try {
        // slice: decodeAudioData se queda con el buffer y lo vacía
        out[k] = await ctx.decodeAudioData(data[k]!.slice(0));
      } catch {
        /* archivo dañado: se usa el sintetizado */
      }
    }),
  );
  return out;
}

function playBuffer(ctx: AudioContext, out: AudioNode, buf: AudioBuffer, when: number, vol: number) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(g).connect(out);
  // Si llegó tarde (carga lenta), arranca donde iría en vez de sonar desfasado
  const delay = ctx.currentTime - when;
  if (delay > 0) {
    if (delay < buf.duration * 0.5) src.start(ctx.currentTime, delay);
    return;
  }
  src.start(when);
}

/**
 * Programa todos los sonidos de la intro de una vez.
 * Devuelve una función para cortarlos (si se salta la intro).
 */
export function playIntroSound(): () => void {
  if (!introSoundEnabled()) return () => {};
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => {};
  let ctx: AudioContext;
  try {
    ctx = new Ctx();
  } catch {
    return () => {};
  }
  void ctx.resume().catch(() => {});

  const master = ctx.createGain();
  master.gain.value = 0.4;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);

  const t0 = ctx.currentTime + 0.03;
  void decodeAll(ctx).then((buf) => {
    if (ctx.state === "closed") return;
    if (buf.rise) playBuffer(ctx, master, buf.rise, t0 + INTRO_TIMING.impact - buf.rise.duration, VOLUME.rise);
    else rise(ctx, master, Math.max(t0, ctx.currentTime), INTRO_TIMING.impact);
    if (buf.impact) playBuffer(ctx, master, buf.impact, t0 + INTRO_TIMING.impact, VOLUME.impact);
    else impact(ctx, master, t0 + INTRO_TIMING.impact);
    INTRO_TIMING.sparks.forEach((s, i) => {
      if (buf.spark) playBuffer(ctx, master, buf.spark, t0 + s, VOLUME.spark * (1 - i * 0.08));
      else spark(ctx, master, t0 + s, 1500 + i * 120);
    });
    if (buf.opening) playBuffer(ctx, master, buf.opening, t0 + INTRO_TIMING.opening, VOLUME.opening);
    else opening(ctx, master, t0 + INTRO_TIMING.opening, 0.95);
  });

  // Los sonidos más largos acaban hacia los 4,3 s
  const closeTimer = setTimeout(() => void ctx.close().catch(() => {}), 5500);
  return () => {
    clearTimeout(closeTimer);
    // Corte suave para que no chasque
    try {
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
    } catch {
      /* ya cerrado */
    }
    setTimeout(() => void ctx.close().catch(() => {}), 250);
  };
}
