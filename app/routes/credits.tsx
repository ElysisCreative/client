export default function Credits() {
  return (
    <main className="flex-1 h-full min-h-0 overflow-y-auto flex justify-center">
      <div className="max-w-xl w-full px-4 py-10 space-y-10 text-sm leading-relaxed">
        <section className="space-y-3">
          <h2 className="font-semibold text-base">Aviso legal</h2>
          <div className="space-y-3 text-muted">
            <p>
              Elysis Client es un launcher no oficial de Minecraft para
              distribución y acceso a los modpacks/instancias del estudio de
              eventos Elysis Creative.
            </p>
            <p>
              El código fuente y su desarrollo pertenecen a Elysis Creative y a
              Fitzxel, y cualquiera de estos dos puede tomar acciones ante un
              aparente uso indebido, acceso a la fuente del código o a servicios
              internos nuestros usados por el launcher. La copia exacta del
              estilo y diseño visual también se considera una infracción a la
              marca visual del launcher y del estudio.
            </p>
            <p>No estamos asociados a Mojang AB de ninguna manera.</p>
            <p>
              El launcher hace uso principal de{" "}
              <strong className="text-foreground font-medium">
                StackedHost
              </strong>
              , un servicio de hosting para launchers de Minecraft desarrollado,
              perteneciente y mantenido por Fitzxel. Es el servicio detrás del
              listado de instancias disponibles y su descarga.
            </p>
            <p>
              Ni Elysis Client, StackedHost ni Elysis Creative distribuyen
              assets licenciados del juego.
            </p>
          </div>
        </section>

        <hr className="border-muted/40" />

        <section className="space-y-4">
          <h2 className="font-semibold text-base">Aportes</h2>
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
              <dt className="font-medium">Prime</dt>
              <dd className="text-muted mt-0.5">
                Base original del launcher escrita en Rust que dio origen al
                proyecto, y código original del administrador de skins,
                incluyendo el backend de carga, descarga, edición y subida a
                Mojang.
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

        <hr className="border-muted/40" />

        <section className="space-y-2 pb-4">
          <h2 className="font-semibold text-base">Créditos técnicos</h2>
          <p className="text-muted text-xs leading-relaxed">
            Tauri v2 (MIT) · React 19 (MIT) · React Router v8 (MIT) · HeroUI
            (MIT) · Tailwind CSS v4 (MIT) · Three.js (MIT) · Zustand (MIT) ·
            Lucide React (ISC)
          </p>
        </section>
      </div>
    </main>
  );
}
