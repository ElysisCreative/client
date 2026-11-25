import { Link } from "@heroui/react";
import { PageHeader } from "~/components/brand";

const GROUP =
  "grid grid-cols-[13rem_minmax(0,65ch)] gap-x-10 gap-y-3 border-t border-separator py-6 max-[60rem]:grid-cols-1";
const TITLE = "font-brand text-lg leading-tight";

export default function Credits() {
  return (
    <main className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Créditos" />
        <div className="px-8 pb-10 text-sm leading-relaxed max-[60rem]:px-5">
          <section className={GROUP}>
            <h2 className={TITLE}>Aviso legal</h2>
            <div className="space-y-3 text-muted">
              <p>
                Elysis Client es un launcher no oficial de Minecraft para
                distribución y acceso a los modpacks/instancias del estudio de
                eventos Elysis Creative.
              </p>
              <p>
                Es software libre, desarrollado por Elysis Creative y Fitzxel, y
                se distribuye sin garantía bajo la licencia GPL-3.0: podés ver,
                modificar y redistribuir el código respetando sus términos. El
                código está en{" "}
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
                La licencia no incluye los nombres y logos de Elysis Creative y
                Elysis Client, ni a CrysBot, la mascota del launcher: no se pueden
                reutilizar sin permiso. Tampoco autoriza el uso indebido de los
                servicios internos que usa el launcher.
              </p>
              <p>No estamos asociados a Mojang AB de ninguna manera.</p>
              <p>
                El launcher hace uso principal de{" "}
                <strong className="text-foreground font-medium">
                  HostMyLauncher
                </strong>
                , un servicio de hosting para launchers de Minecraft desarrollado,
                perteneciente y mantenido por Fitzxel. Es el servicio detrás del
                listado de instancias disponibles y su descarga.
              </p>
              <p>
                Ni Elysis Client, HostMyLauncher ni Elysis Creative distribuyen
                assets licenciados del juego.
              </p>
            </div>
          </section>

          <section className={GROUP}>
            <h2 className={TITLE}>Aportes</h2>
            <dl className="space-y-4">
              <div>
                <dt className="font-medium">Fitzxel</dt>
                <dd className="text-muted mt-0.5">
                  Dirección general del proyecto, arquitectura del cliente,
                  programación del frontend en React y la lógica del launcher en
                  Rust, integración con Tauri, sistema de autenticación,
                  instalador de instancias y gestión de lanzamiento.
                </dd>
              </div>
              <div>
                <dt className="font-medium">Suna y Drift</dt>
                <dd className="text-muted mt-0.5">
                  Modelado 3D y texturizado de CrysBot, la mascota del launcher.
                </dd>
              </div>
            </dl>
          </section>

          <section className={GROUP}>
            <h2 className={TITLE}>Créditos técnicos</h2>
            <p className="text-muted">
              Tauri v2 (MIT) · React 19 (MIT) · React Router v8 (MIT) · HeroUI
              (MIT) · Tailwind CSS v4 (MIT) · Three.js (MIT) · Zustand (MIT) ·
              Lucide React (ISC)
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
