import { useId } from "react";
import { useChristmasSeason } from "../hooks/useChristmas";

type CinerianLogoProps = {
  className?: string;
};

export function CinerianLogo({ className }: CinerianLogoProps) {
  const gradientId = useId();
  const christmas = useChristmasSeason();

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 246.166 30.616"
      overflow="visible"
      className={className}
      aria-label="Cinerian"
      role="img"
    >
      <defs>
        <linearGradient id={gradientId} y1="0.5" x2="1" y2="0.5" gradientUnits="objectBoundingBox">
          <stop offset="0" stopColor="#f90" />
          <stop offset="0.27" stopColor="#ffad00" />
          <stop offset="0.46" stopColor="#ffb600" />
          <stop offset="0.58" stopColor="#ffbf00" />
          <stop offset="0.78" stopColor="#ffda00" />
          <stop offset="1" stopColor="#ff0" />
        </linearGradient>
      </defs>
      <path
        d="M160.77,461.712a10.847,10.847,0,0,1-1.678,5.491,10.1,10.1,0,0,1-4.306,3.691,14.63,14.63,0,0,1-6.328,1.31,11.69,11.69,0,0,1-9.243-3.825q-3.376-3.824-3.374-10.8v-1.471a18.056,18.056,0,0,1,1.523-7.659,11.558,11.558,0,0,1,4.385-5.071,12.234,12.234,0,0,1,6.627-1.791,12.833,12.833,0,0,1,8.713,2.854,11.277,11.277,0,0,1,3.743,7.863h-7.157a5.342,5.342,0,0,0-1.37-3.907,5.645,5.645,0,0,0-3.926-1.185,4.315,4.315,0,0,0-3.926,2q-1.247,2.005-1.31,6.4v2.108q0,4.765,1.2,6.81a4.377,4.377,0,0,0,4.12,2.047,5.508,5.508,0,0,0,3.782-1.166,4.942,4.942,0,0,0,1.392-3.7h7.139ZM180.191,471.8h-7.157V442.02h7.157Zm38.235,0h-7.138l-10.552-18.528V471.8h-7.178V442.02h7.178l10.531,18.529V442.02h7.157V471.8Zm31.383-12.638H238.52v7.117h13.333V471.8H231.342V442.02H251.9v5.543H238.52v6.28h11.289v5.317Zm24.409,2.107h-3.886V471.8h-7.178V442.02h11.719q5.294,0,8.284,2.348a7.957,7.957,0,0,1,2.988,6.639,9.668,9.668,0,0,1-1.258,5.147,8.915,8.915,0,0,1-3.938,3.31l6.216,12.023v.307h-7.69Zm-3.886-5.521h4.541a4.083,4.083,0,0,0,3.079-1.075,4.161,4.161,0,0,0,1.032-3,4.213,4.213,0,0,0-1.042-3.024,4.036,4.036,0,0,0-3.067-1.1h-4.541v8.2ZM306.5,471.8h-7.157V442.02H306.5Zm30.646-5.564H327.31l-1.718,5.564h-7.668l10.921-29.775h6.749l11,29.775h-7.711Zm-8.119-5.543h6.4l-3.21-10.327Zm52.979,11.1h-7.139l-10.552-18.528v18.528h-7.178V442.017h7.178l10.531,18.528V442.017H382v29.775Z"
        transform="translate(-135.84 -441.588)"
        fill={`url(#${gradientId})`}
      />
      {christmas && <g aria-hidden="true" transform="rotate(-14 12 3)" strokeLinejoin="round">
        <path fill="#ce2433" stroke="#85152c" d="M-2 3Q3-21 16-20Q24-20 31-9L23-11L26 4Z" />
        <path fill="#f34743" d="M2 0Q8-19 17-18Q10-14 9 0Z" />
        <path fill="#fffaf0" stroke="#d9c8ba" d="M-3 2Q-3-2 12-2T27 2V6Q27 8 24 7Q12 4 0 7Q-3 8-3 5Z" />
        <circle cx="31" cy="-8" r="5" fill="#fffaf0" stroke="#d9c8ba" />
      </g>}
    </svg>
  );
}
