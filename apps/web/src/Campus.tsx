/** The same open-book mark appears at sign-in and in the workspace. */
export function Brand() {
  return (
    <div className="brand">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
        <path fill="var(--green)" d="M1 5Q9 4 15 10V30Q9 24 1 24Z" />
        <path fill="#12ad92" d="M17 10Q23 4 31 5V24Q23 24 17 30Z" />
        <path fill="var(--green)" d="M12 2L16 0L20 2L16 7Z" />
      </svg>
      CampusTalk
    </div>
  );
}

/** Original campus courtyard illustration. No user data, network or motion. */
export function Courtyard() {
  const range = (n: number) => Array.from({ length: n }, (_, i) => i);
  return (
    <svg
      className="courtyard"
      viewBox="0 0 760 750"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <defs>
        <g id="bay">
          <path fill="#486e66" d="M0 112V27a28 27 0 0 1 56 0v85Z" />
          <path fill="#174c48" d="M0 112V27a28 27 0 0 1 42-23Q10 4 10 35v77Z" />
          <path
            stroke="#abbfa7"
            strokeWidth="2"
            d="M11 30h45M33 4v108M11 72h45"
          />
        </g>
        <g id="pane">
          <path fill="#43706c" d="M0 0h32v64H0Z" />
          <path fill="#204e4b" d="M0 0h32v7H6v57H0Z" />
          <path stroke="#d1d6ae" d="M18 7v57M6 22h26" />
        </g>
        <g id="cypress">
          <path stroke="#164743" strokeWidth="6" d="M0 0v-118" />
          <path
            fill="#276359"
            d="M-4-22C-51-22-28-134-2-229Q8-245 23-142C41-17 26-34-4-22"
          />
          <path
            fill="#154945"
            d="M-2-229Q-43-109-29-43Q-13-18 0-22Q-18-110-2-229"
          />
          <path
            stroke="#698c6d"
            strokeWidth="2"
            fill="none"
            d="M0-28v-152m0 107 14-20M0-98l-10-16m10-12 8-14"
          />
        </g>
        <g
          id="bird"
          fill="none"
          stroke="#375d55"
          strokeWidth="2.1"
          strokeLinecap="round"
        >
          <path d="M0 0q9-3 15 5Q20-7 33-8" />
        </g>
      </defs>
      <circle fill="#edbc73" cx="517" cy="225" r="89" />
      <g fill="#fff8df">
        <path d="M0 258h254q-10-8-32-9-9-22-43-17-15-34-57-15-21-38-71-24Q12 177 0 181Z" />
        <path d="M556 274h204v-43q-39-8-60 15-49-15-65 13-48-1-79 15Z" />
      </g>
      <use href="#bird" x="301" y="205" />
      <use href="#bird" x="359" y="182" />
      <use href="#bird" x="327" y="220" />
      <path
        fill="#b9cbb2"
        d="M0 385q125-89 278-38t234 4q180-72 248-34v337H0Z"
      />
      <path
        fill="#88a891"
        d="M0 425q119-64 208-42t201 24q216-79 351-51v248H0Z"
      />
      <path fill="#f4ebcf" d="M-30 382h820v219h-820Z" />
      <path fill="#27574e" d="M-15 363h787v17H-15Z" />
      <path fill="#acb79c" d="M-15 380h787v8H-15Z" />
      {range(17).map((i) => (
        <use key={i} href="#pane" x={i * 47 - 11} y="398" />
      ))}
      <path fill="#aec0a2" d="M0 471h760v6H0Z" />
      {range(11).map((i) => (
        <use key={i} href="#bay" x={i * 72 - 7} y="490" />
      ))}
      <path fill="#d9d5ae" d="M254 601V327h149v274Z" />
      <path fill="#f5ebcd" d="M272 601V327h138v274Z" />
      <path fill="#1e534e" d="m233 332 100-61 97 61Z" />
      <path fill="#30675c" d="m249 332 85-51 85 51Z" />
      <path fill="#194742" d="M324 280h17l-8-47Z" />
      <path stroke="#184944" strokeWidth="2" d="M333 278v-78" />
      <path fill="#c57442" d="M334 200q16-7 35 0l-14 7 14 6q-22-5-35 1Z" />
      <circle
        cx="340"
        cy="396"
        r="42"
        fill="#e3d5ac"
        stroke="#d0c296"
        strokeWidth="2"
      />
      <circle
        cx="340"
        cy="396"
        r="35"
        fill="#fff9dd"
        stroke="#315b51"
        strokeWidth="3"
      />
      <g stroke="#315b51">
        {range(12).map((i) => (
          <path
            key={i}
            transform={"rotate(" + i * 30 + " 340 396)"}
            d="M340 365v5"
            strokeWidth="2"
          />
        ))}
      </g>
      <path
        stroke="#315b51"
        fill="none"
        strokeLinecap="round"
        strokeWidth="4"
        d="M326 383l14 13 19-12"
      />
      <path fill="#b4b593" d="M253 455h157v12H253Z" />
      <use href="#bay" transform="translate(293 479) scale(1.63 1.10)" />
      <path fill="#7c9c7a" d="M0 602h760v148H0Z" />
      <path fill="#efe7c9" d="M283 602h110L697 750H76Z" />
      <path
        fill="#dfd2a9"
        d="M250 603h177v9H250Zm-20 13h220v8H230Zm-22 15h265v7H208Z"
      />
      <path fill="#527b64" d="M0 656l225-18 42 9-267 58Zm444-5 316-23v40Z" />
      {[
        [14, 630, 1.5],
        [108, 618, 1.13],
        [194, 610, 0.76],
        [489, 611, 0.78],
        [586, 624, 1],
        [697, 656, 1.58],
        [748, 625, 1.14],
      ].map(([x, y, s]) => (
        <use
          key={x}
          href="#cypress"
          transform={"translate(" + x + " " + y + ") scale(" + s + ")"}
        />
      ))}
      <path
        fill="#10453e"
        d="M0 750v-80q44-46 101-12 30-22 58 8 52-5 72 29l-73 55Zm760 0V640q-42-24-67 8-55-11-74 29-37-14-72 9l134 64Z"
      />
      <path
        fill="#4e795f"
        d="M0 686q95 0 165 64H0Zm771 1q-48-2-112 36l22 27h79Z"
      />
    </svg>
  );
}
