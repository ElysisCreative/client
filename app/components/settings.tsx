import { t } from "~/i18n";
import type { ReactNode } from "react";
import { cn, NumberField, Slider, Switch } from "@heroui/react";
import { formatMb } from "~/utils/memory";

/** Grupo de ajustes: el título a la izquierda y las filas a la derecha. */
export function SettingsGroup({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid grid-cols-[13rem_minmax(0,1fr)] gap-x-10 gap-y-3 border-t border-separator py-6 first:border-t-0 max-[60rem]:grid-cols-1"
    >
      <div>
        <h2 id={id} className="font-brand text-lg leading-tight">
          {title}
        </h2>
        {description ? (
          <p className="mt-1.5 text-sm text-pretty text-muted">{description}</p>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">{children}</div>
    </section>
  );
}

/** Una fila: qué es y para qué sirve, con el control a la derecha. */
export function SettingRow({
  label,
  description,
  children,
  stacked = false,
  className,
}: {
  label: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** El control va debajo, a todo el ancho (sliders, rutas). */
  stacked?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex gap-x-6 gap-y-3 bg-surface px-4 py-3.5",
        stacked ? "flex-col" : "items-center justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        <div className="text-sm">{label}</div>
        {description ? (
          <p className="mt-0.5 max-w-[60ch] text-xs leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
      </div>
      {children ? (
        <div className={cn(stacked ? "w-full" : "shrink-0")}>{children}</div>
      ) : null}
    </div>
  );
}

export function SwitchRow({
  label,
  description,
  isSelected,
  isDisabled,
  onChange,
}: {
  label: string;
  description?: string;
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (selected: boolean) => void;
}) {
  return (
    <SettingRow label={label} description={description}>
      <Switch
        aria-label={label}
        isSelected={isSelected}
        isDisabled={isDisabled}
        onChange={onChange}
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Content>
      </Switch>
    </SettingRow>
  );
}

export function SliderTrack() {
  return (
    <Slider.Track>
      {({ state }) => (
        <>
          <Slider.Fill />
          {state.values.map((_, i) => (
            <Slider.Thumb key={i} index={i} />
          ))}
        </>
      )}
    </Slider.Track>
  );
}

export interface GameSettings {
  width: number;
  height: number;
  fullscreen: boolean;
  memoryMin: number;
  memoryMax: number;
}

/** Ventana y memoria del juego: iguales en Ajustes y en cada instancia. */
export function GameSettingsRows({
  value,
  systemRamMb,
  onChange,
  onMemoryPreview,
}: {
  value: GameSettings;
  systemRamMb: number;
  onChange: (patch: Partial<GameSettings>) => void;
  /** Mientras se arrastra, sin guardar todavía. */
  onMemoryPreview: (
    memory: Pick<GameSettings, "memoryMin" | "memoryMax">,
  ) => void;
}) {
  const toMemory = (v: number | number[]) => {
    const [memoryMin, memoryMax] = v as number[];
    return { memoryMin, memoryMax };
  };

  const dimension = (
    key: "width" | "height",
    label: string,
    min: number,
    step: number,
  ) => (
    <NumberField
      aria-label={label}
      className="w-36"
      minValue={min}
      step={step}
      value={value[key]}
      isDisabled={value.fullscreen}
      formatOptions={{ useGrouping: false }}
      onChange={(v) => onChange({ [key]: v })}
    >
      <NumberField.Group>
        <NumberField.DecrementButton />
        <NumberField.Input />
        <NumberField.IncrementButton />
      </NumberField.Group>
    </NumberField>
  );

  return (
    <>
      <SwitchRow
        label={t("Pantalla completa")}
        description={t("Ignora la resolución al iniciar.")}
        isSelected={value.fullscreen}
        onChange={(fullscreen) => onChange({ fullscreen })}
      />
      <SettingRow
        label={t("Resolución")}
        description={t("Ancho × alto, en píxeles.")}
      >
        <div className="flex items-center gap-2">
          {dimension("width", t("Ancho"), 640, 1)}
          <span className="text-muted">×</span>
          {dimension("height", t("Alto"), 480, 1)}
        </div>
      </SettingRow>
      <SettingRow
        stacked
        label={
          <span className="flex justify-between gap-4">
            {t("Memoria")}
            <span className="tabular-nums">
              {formatMb(value.memoryMin)} – {formatMb(value.memoryMax)}
            </span>
          </span>
        }
        description={
          systemRamMb
            ? t("Mínimo y máximo que puede usar el juego. Tu equipo tiene {total}.", {
                total: formatMb(systemRamMb),
              })
            : t("Mínimo y máximo que puede usar el juego.")
        }
      >
        <Slider
          aria-label={t("Memoria mínima y máxima")}
          minValue={512}
          maxValue={systemRamMb || 8192}
          step={256}
          value={[value.memoryMin, value.memoryMax]}
          formatOptions={{ style: "unit", unit: "megabyte" }}
          onChange={(v) => onMemoryPreview(toMemory(v))}
          onChangeEnd={(v) => onChange(toMemory(v))}
        >
          <SliderTrack />
        </Slider>
      </SettingRow>
    </>
  );
}
