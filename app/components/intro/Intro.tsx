import { t } from "~/i18n";
// Intro de arranque (≈3,3 s, se puede saltar), con sonido sintetizado:
// 1) hebras de luz llegan desde fuera y dibujan el contorno del cubo
// 2) impacto: el cubo se enciende, la escena tiembla y sale una onda en rombo
// 3) la onda enciende el escenario en cascada (barras, ventanas, suelo)
// 4) el cubo se abre por la grieta como una puerta doble y deja ver el launcher.
// No se muestra si está apagada en Ajustes, con «Reducir animaciones» (del
// client o del sistema) ni sin aceleración gráfica (modo lite).
import { useEffect, useRef, useState } from "react";
import { playIntroSound, INTRO_TIMING } from "./sound";
import { getPreference } from "~/utils/preferences";
import { motionReady } from "~/utils/motion";
import { ISOTYPE_INNER, ISOTYPE_OUTER } from "../icons/Isotipo";

// Se muestra una sola vez por arranque (no al recargar por HMR ni al cambiar de pantalla)
let shown = false;

function WholeCube() {
  return (
    <svg viewBox="0 0 351 406" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={ISOTYPE_OUTER} stroke="#FF8A88" strokeWidth={2.5} strokeLinejoin="round" />
      <path fill="currentColor" d={ISOTYPE_INNER} stroke="#FF8A88" strokeWidth={2.5} strokeLinejoin="round" />
    </svg>
  );
}

/** Solo el contorno, para dibujarlo con las hebras. */
function CubeOutline() {
  return (
    <svg viewBox="0 0 351 406" className="intro-outline absolute inset-0 size-full overflow-visible" aria-hidden="true">
      <path pathLength={1} fill="none" d={ISOTYPE_OUTER} stroke="#FF6B69" strokeWidth={3} strokeLinejoin="round" />
      <path pathLength={1} fill="none" d={ISOTYPE_INNER} stroke="#FF6B69" strokeWidth={3} strokeLinejoin="round" />
    </svg>
  );
}

// Escenario: barras de dentro hacia fuera
const BARS = [
  { x: 430, y: 165, h: 355 },
  { x: 355, y: 205, h: 315 },
  { x: 300, y: 250, h: 270 },
];
const WINDOWS = [
  { x: 205, y: 250, w: 46, h: 74 },
  { x: 380, y: 330, w: 18, h: 30 },
  { x: 250, y: 420, w: 22, h: 34 },
];

// Vértices del cubo (200 × 230 px) respecto a su centro, y hebras que llegan a ellos
const VERTICES = [
  [0, -115],
  [-100, -48],
  [-100, 56],
  [0, 115],
  [100, 56],
  [100, -48],
] as const;
const STRANDS = [
  { a: -100, v: 0, d: 0.1 },
  { a: -72, v: 0, d: 0.32 },
  { a: -150, v: 1, d: 0.18 },
  { a: -170, v: 1, d: 0.4 },
  { a: 160, v: 2, d: 0.24 },
  { a: 135, v: 2, d: 0.46 },
  { a: 95, v: 3, d: 0.14 },
  { a: 68, v: 3, d: 0.36 },
  { a: 25, v: 4, d: 0.22 },
  { a: 8, v: 4, d: 0.44 },
  { a: -22, v: 5, d: 0.16 },
  { a: -45, v: 5, d: 0.38 },
].map(({ a, v, d }) => {
  const [vx, vy] = VERTICES[v];
  const r = 1150;
  const rad = (a * Math.PI) / 180;
  return { x1: Math.cos(rad) * r, y1: Math.sin(rad) * r * 0.72, x2: vx, y2: vy, d };
});

export default function Intro() {
  const [visible, setVisible] = useState(
    () =>
      !shown &&
      getPreference("intro") &&
      !getPreference("reduceMotion") &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [playing, setPlaying] = useState(false);
  const [opening, setOpening] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const stopSound = useRef<() => void>(() => {});

  // Arranca el sonido con la animación; la máscara de opening solo existe al abrirse
  useEffect(() => {
    if (!playing) return;
    stopSound.current = playIntroSound();
    const timer = setTimeout(() => setOpening(true), INTRO_TIMING.opening * 1000);
    return () => clearTimeout(timer);
  }, [playing]);

  // Al abrir la app la ventana tarda en pintar: si la animación arranca antes,
  // se pierde el comienzo. Esperamos a las fuentes y a dos cuadros pintados.
  useEffect(() => {
    if (!visible) return;
    shown = true;
    buttonRef.current?.focus();
    let cancelled = false;
    let raf = 0;
    const start = () => {
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          if (!cancelled) setPlaying(true);
        });
      });
    };
    const fonts = document.fonts?.ready ?? Promise.resolve();
    // Sin GPU (modo lite) la intro se traba: no se muestra.
    void motionReady.then((lite) => {
      if (cancelled) return;
      if (lite) return setVisible(false);
      void Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]).then(start);
    });
    // Red de seguridad por si la animación final nunca avisa
    const fallback = setTimeout(() => setVisible(false), 7500);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      clearTimeout(fallback);
    };
  }, [visible]);

  // Saltarla a mano corta el sonido; si termina sola, las colas suenan hasta el final
  const skip = () => {
    stopSound.current();
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={t("Saltar la intro")}
      onClick={skip}
      onKeyDown={(e) => {
        if (e.key === "Escape") skip();
      }}
      onAnimationEnd={(e) => {
        // Termina cuando la puerta doble acabó de abrirse
        if (e.target === e.currentTarget && e.animationName === "intro-open-scene")
          setVisible(false);
      }}
      className={
        "intro fixed inset-0 z-[100] cursor-pointer overflow-hidden bg-background outline-none " +
        (playing ? "intro--play " : "") +
        (opening ? "intro--opening" : "")
      }
    >
      <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_50%_45%,#3a0807_0%,#140303_55%,#050506_100%)]" />

      {/* Todo lo que tiembla con el impacto */}
      <div aria-hidden="true" className="intro-shake absolute inset-0">
        <svg viewBox="0 0 1150 720" preserveAspectRatio="xMidYMid slice" className="intro-stage absolute inset-0 size-full">
          <defs>
            <linearGradient id="intro-beam" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFD9D8" stopOpacity="0.55" />
              <stop offset="1" stopColor="#FF2C2C" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon className="intro-beam" points="530,0 620,0 720,470 430,470" fill="url(#intro-beam)" />
          {/* De dentro hacia fuera, alternando lados: coincide con las sparks del sonido */}
          {BARS.flatMap((b, i) =>
            [1, -1].map((side, j) => (
              <rect
                key={`${side}-${i}`}
                className="intro-bar"
                stroke="#FF2C2C"
                strokeOpacity="0.18"
                strokeWidth="8"
                paintOrder="stroke"
                style={{ animationDelay: `${INTRO_TIMING.sparks[i * 2 + j]}s` }}
                x={side === 1 ? b.x : 1150 - b.x - 3}
                y={b.y}
                width="3"
                height={b.h}
                fill="#FF6B69"
              />
            )),
          )}
          {[1, -1].map((side) =>
            WINDOWS.map((v, i) => {
              const x = side === 1 ? v.x : 1150 - v.x - v.w;
              const skew = v.h * 0.35 * side;
              return (
                <path
                  key={`v${side}-${i}`}
                  className="intro-window"
                  style={{ animationDelay: `${1.25 + i * 0.08}s` }}
                  d={`M${x} ${v.y} L${x + v.w} ${v.y + skew} L${x + v.w} ${v.y + v.h + skew} L${x} ${v.y + v.h} Z`}
                  fill="#D12A28"
                  fillOpacity="0.75"
                />
              );
            }),
          )}
          <g className="intro-floor" fill="none" stroke="#FF2C2C" strokeWidth="2">
            <path d="M575 545 L1060 615 L575 700 L90 615 Z" strokeOpacity="0.9" />
            <path d="M575 565 L880 610 L575 664 L270 610 Z" strokeOpacity="0.7" />
            <path d="M575 582 L720 604 L575 630 L430 604 Z" fill="#FF2C2C" fillOpacity="0.18" strokeOpacity="0.6" />
          </g>
        </svg>

        {/* Hebras y onda: en píxeles alrededor del centro del cubo */}
        <svg
          viewBox="-1150 -720 2300 1440"
          width="2300"
          height="1440"
          className="pointer-events-none absolute top-[46%] left-1/2 -translate-1/2 overflow-visible"
        >
          {STRANDS.map((h, i) => (
            <line
              key={i}
              className="intro-strand"
              pathLength={1}
              x1={h.x1}
              y1={h.y1}
              x2={h.x2}
              y2={h.y2}
              stroke="#FF8A88"
              strokeWidth="2.5"
              strokeLinecap="round"
              style={{ animationDelay: `${h.d}s` }}
            />
          ))}
          <path className="intro-wave" d="M0 -60 L90 0 L0 60 L-90 0 Z" fill="none" stroke="#FF6B69" vectorEffect="non-scaling-stroke" />
        </svg>

        {/* El cubo: primero el contorno, luego se enciende */}
        <div className="intro-camera absolute top-[46%] left-1/2 h-[230px] w-[200px] -translate-1/2">
          <div className="absolute inset-0 text-accent">
            <span className="intro-halo absolute -inset-20 bg-[radial-gradient(closest-side,rgb(255_44_44/0.45),transparent_72%)]" />
            <span className="intro-crack absolute top-[28%] left-[calc(50%-5px)] h-[72%] w-2.5 bg-[#FFE3E2] shadow-[0_0_30px_rgb(255_44_44/1),0_0_80px_rgb(255_44_44/0.8)]" />
            <CubeOutline />
            {/* Cada mitad es una "puerta": el mismo cubo recortado a la izquierda o a la derecha */}
            <div className="intro-fill absolute inset-0">
              <div className="intro-door-left absolute inset-0 [clip-path:inset(-20%_50%_-20%_-20%)]">
                <WholeCube />
              </div>
              <div className="intro-door-right absolute inset-0 [clip-path:inset(-20%_-20%_-20%_50%)]">
                <WholeCube />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fogonazo del impacto y destello que sale por la grieta al abrirse */}
      <div aria-hidden="true" className="intro-flash pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_30%_40%_at_50%_46%,rgb(255_200_198/0.6)_0%,rgb(255_44_44/0.25)_40%,transparent_75%)]" />
      <div aria-hidden="true" className="intro-burst pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_22%_60%_at_50%_46%,rgb(255_235_234/0.95)_0%,rgb(255_44_44/0.55)_35%,transparent_75%)]" />

      <span aria-hidden="true" className="intro-name absolute inset-x-0 top-[calc(46%+150px)] text-center font-display text-lg tracking-[0.24em] text-foreground">
        ELYSIS CLIENT
      </span>

      <span className="intro-skip absolute right-5 bottom-4 text-xs text-muted">
        {t("Clic, Enter o Esc para saltar")}
      </span>
    </button>
  );
}
