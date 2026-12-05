import { BRAND } from '../../styles/tokens';

interface BrandLogoProps {
  compact?: boolean;
}

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <svg
        width={compact ? 28 : 34}
        height={compact ? 28 : 34}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1.5"
          y="1.5"
          width="33"
          height="33"
          rx="8"
          className="fill-rw-accent/10 stroke-rw-accent"
          strokeWidth="1.5"
        />
        <path
          d="M9 14.5C12.5 11 16.5 11 18 14.5C19.5 18 23.5 18 27 14.5"
          stroke="#167C78"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M9 21.5C12.5 18 16.5 18 18 21.5C19.5 25 23.5 25 27 21.5"
          stroke="#D6A35D"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M14.5 9.5V26.5M21.5 9.5V26.5"
          className="stroke-rw-text/75"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeDasharray="2 3"
        />
      </svg>
      <span
        className={`font-heading font-bold tracking-tight text-rw-text whitespace-nowrap shrink-0 ${
          compact ? 'text-base' : 'text-lg'
        }`}
      >
        {BRAND.name}
      </span>
    </div>
  );
}
