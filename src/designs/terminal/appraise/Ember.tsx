/** Cut amber suspended over an etched appraisal dial. */
export function Ember() {
  return (
    <svg aria-hidden className="h-[112px] w-auto sm:h-[132px]" viewBox="0 0 196 132" fill="none">
      <defs>
        <radialGradient id="ember-light">
          <stop stopColor="#ff853d" stopOpacity=".4" />
          <stop offset="1" stopColor="#ff7335" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ember-core" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff3b7" />
          <stop offset=".46" stopColor="#ff9d40" />
          <stop offset="1" stopColor="#cc3812" />
        </linearGradient>
      </defs>
      <ellipse cx="98" cy="65" rx="98" ry="66" fill="url(#ember-light)" />
      <g stroke="currentColor" className="text-t-accent" strokeWidth=".8">
        <circle cx="98" cy="64" r="52" strokeOpacity=".22" />
        <circle cx="98" cy="64" r="45" strokeOpacity=".36" strokeDasharray="1 5.42" />
        <path opacity=".36" d="M12 64h27m118 0h27M74 18a52 52 0 0 0-22 32m70-32a52 52 0 0 1 22 32M52 78a52 52 0 0 0 22 32m70-32a52 52 0 0 1-22 32" />
        <path d="m46 59 4 5-4 5-4-5Zm104 0 4 5-4 5-4-5Z" fill="#d26931" />
        <path d="m98 3 2 6-2 6-2-6Zm0 110 2 6-2 6-2-6Z" fill="#ffa55b" />
      </g>
      <g strokeLinejoin="round">
        <path d="m98 21 29 24-4 31-25 31-27-33-2-29Z" fill="#7a2713" stroke="#ffb365" strokeWidth="1.5" />
        <path d="m98 21-4 27-25-3Z" fill="#ffe49a" />
        <path d="m98 21 29 24-22-1Z" fill="#ff9b37" />
        <path d="m98 21 7 23-11 4Z" fill="#fff4c2" />
        <path d="m69 45 12 12 13-9Z" fill="#ff8d2b" />
        <path d="m69 45 2 29 10-17Z" fill="#ed5b16" />
        <path d="m71 74 10-17 10 17Z" fill="#ffa840" />
        <path d="m71 74 20 0 7 33Z" fill="#c84516" />
        <path d="m94 48 11-4 11 19-25 11-10-17Z" fill="url(#ember-core)" />
        <path d="m105 44 22 1-11 18Z" fill="#ff6f14" />
        <path d="m127 45-4 31-7-13Z" fill="#b8320f" />
        <path d="m116 63 7 13-25 31Z" fill="#ff8229" />
        <path d="m91 74 25-11-18 25Z" fill="#ffcb56" />
        <path d="m91 74 7 14v19Z" fill="#ff7021" />
        <path d="m98 88 18-25-18 44Z" fill="#ec5315" />
        <path d="m69 45 25 3 11-4 22 1M71 74l20 0 25-11 7 13M81 57l13-9 4-27m7 23 11 19-18 44" stroke="#fff3a3" strokeOpacity=".64" strokeWidth=".8" />
      </g>
      <path d="m80 33 1.8 7.2L89 42l-7.2 1.8L80 51l-1.8-7.2L71 42l7.2-1.8Z" fill="#fff8d0" />
      <path d="m132 81 1.2 4.8 4.8 1.2-4.8 1.2L132 93l-1.2-4.8L126 87l4.8-1.2ZM56 28l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" fill="#ffba72" />
    </svg>
  )
}
