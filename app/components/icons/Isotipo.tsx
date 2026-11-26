/** Trazos del isotipo (viewBox 0 0 351 406): el cubo y su techo. */
export const ISOTYPE_OUTER =
  "M157 406V251L39 172v-39l118-79 18.5-12.5L194 54l118 79v39l-118 79v155l157-104V118L194 12.5 175.5 0 157 12.5 0 118v184l157 104zm-38-139v72l-80-53.5V214l80 53zm113 0v72l80-53.5V214l-80 53z";
export const ISOTYPE_INNER =
  "M157 136.5l-57 39-31-20 87.5-60 19-13 19 13 87.5 60-31 20-57-39-18.5-12.5-18.5 12.5z";

export default function ElysisIsotipo({
  ...props
}: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={351}
      height={406}
      viewBox="0 0 351 406"
      fill="none"
      color="#FF2C2C"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d={ISOTYPE_OUTER}
        fill="currentColor"
      />
      <path
        d={ISOTYPE_INNER}
        fill="currentColor"
      />
    </svg>
  );
}
