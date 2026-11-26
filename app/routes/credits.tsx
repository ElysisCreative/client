import { t } from "~/i18n";
import { Link } from "@heroui/react";
import Isotipo from "~/components/icons/Isotipo";

const GROUP = "flex flex-col gap-3";

const CONTRIBUTORS = [
  {
    name: "Fitzxel",
    work: t("Dirección general del proyecto, arquitectura del cliente, programación del frontend en React y la lógica del launcher en Rust, integración con Tauri, sistema de autenticación, instalador de instancias y gestión de lanzamiento."),
  },
  {
    name: "Suna y Drift",
    work: t("Modelado 3D y texturizado de CrysBot, la mascota del launcher."),
  },
];
const TITLE =
  "font-brand text-xs tracking-[.16em] text-accent-bright uppercase";

export default function Credits() {
  // items-start: estirada al alto de la pantalla, la columna se desbordaba y su
  // relleno inferior quedaba detrás de la barra de JUGAR.
  return (
    <main className="flex min-w-0 flex-1 items-start justify-center overflow-y-auto">
      <div aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden bg-background">
        <div className="absolute top-0 left-1/2 h-[30rem] w-[54rem] -translate-1/2 bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--accent)_32%,transparent),transparent_75%)]" />
        <div className="iso-lines absolute inset-0 [mask-image:radial-gradient(ellipse_55%_40%_at_50%_0%,#000,transparent)]" />
      </div>
      <div className="pieces flex w-full max-w-xl flex-col gap-10 px-5 pt-10 pb-12 text-sm leading-relaxed">
          <header className="flex flex-col items-center gap-4 text-center">
            <Isotipo className="h-20 w-[70px] text-accent" />
            <p className={TITLE}>{t("Créditos")}</p>
            <h1 className="font-display text-3xl tracking-[.08em]">ELYSIS CLIENT</h1>
            <p className="text-muted italic">
              {t("Abriendo paso a lo desconocido, explorando lo inevitable.")}
            </p>
          </header>

          <section className={GROUP}>
            <h2 className={TITLE}>{t("Aportes")}</h2>
            <dl>
              {CONTRIBUTORS.map(({ name, work }) => (
                <div key={name} className="border-t border-separator py-4">
                  <dt className="font-brand text-base tracking-[.04em]">{name}</dt>
                  <dd className="mt-1 text-muted">{work}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={GROUP}>
            <h2 className={TITLE}>{t("Aviso legal")}</h2>
            <div className="space-y-3 text-muted">
              <p>
                {t(
                  "Elysis Client es un launcher no oficial de Minecraft para distribución y acceso a los modpacks/instancias del estudio de eventos Elysis Creative.",
                )}
              </p>
              <p>
                {t(
                  "Es software libre, desarrollado por Elysis Creative y Fitzxel, y se distribuye sin garantía bajo la licencia GPL-3.0: puedes ver, modificar y redistribuir el código respetando sus términos. El código está en",
                )}{" "}
                <Link
                  href="https://github.com/ElysisCreative/client"
                  className="text-sm"
                >
                  GitHub
                  <Link.Icon />
                </Link>
                .
              </p>
              <p>
                {t(
                  "La licencia no incluye los nombres y logos de Elysis Creative y Elysis Client, ni a CrysBot, la mascota del launcher: no se pueden reutilizar sin permiso. Tampoco autoriza el uso indebido de los servicios internos que usa el launcher.",
                )}
              </p>
              <p>{t("No estamos asociados a Mojang AB de ninguna manera.")}</p>
              <p>
                {t("El launcher hace uso principal de")}{" "}
                <strong className="text-foreground font-medium">
                  HostMyLauncher
                </strong>
                {t(
                  ", un servicio de hosting para launchers de Minecraft desarrollado, perteneciente y mantenido por Fitzxel. Es el servicio detrás del listado de instancias disponibles y su descarga.",
                )}
              </p>
              <p>
                {t("Ni Elysis Client, HostMyLauncher ni Elysis Creative distribuyen assets licenciados del juego.")}
              </p>
            </div>
          </section>

          <section className={GROUP}>
            <h2 className={TITLE}>{t("Créditos técnicos")}</h2>
            <p className="text-muted">
              Tauri v2 (MIT) · React 19 (MIT) · React Router v8 (MIT) · HeroUI
              (MIT) · Tailwind CSS v4 (MIT) · Three.js (MIT) · Zustand (MIT) ·
              Lucide React (ISC)
            </p>
          </section>
      </div>
    </main>
  );
}
