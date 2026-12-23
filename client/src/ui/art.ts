// Only our own paths go through this helper. All player text uses textContent.
function carving(box: string, paths: string, style = ''): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', box);
  svg.setAttribute('class', style);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = paths;
  return svg;
}

const cuts = {
  ring: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="7"/><path d="M12 8V16M8 12H16"/>',
  exposed: '<path d="M12 2L23 21H1ZM12 8V14M12 16V18"/>',
  candle: '<path d="M13 1Q5 9 12 11Q17 10 13 1M8 13L10 12H16L15 21H8Z M5 22H19"/>',
  day: '<circle cx="12" cy="12" r="5"/><path d="M12 0V5M12 19V24M0 12H5M19 12H24M4 4L7 7M17 17L20 20M4 20L7 17M17 7L20 4"/>',
  night: '<path d="M15 2A10 10 0 1 0 22 16A10 10 0 0 1 15 2Z M18 5V11M15 8H21"/>',
  moot: '<path d="M1 10L12 2L23 10M5 9V21H19V9M12 16V21M12 10Q9 14 12 14T12 10"/>',
  lantern: '<path d="M9 7Q6 1 12 1T15 7M7 7H17L20 10H4L7 7M6 10L8 20H16L18 10M5 22H19M12 13Q8 18 12 18T12 13"/>',
  settings: '<path d="M2 6H10M14 6H22M2 12H5M9 12H22M2 18H15M19 18H22"/><circle cx="12" cy="6" r="2"/><circle cx="7" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  trace: '<path d="M3 7Q1 1 7 2Q10 2 9 8L8 11H4ZM5 14L9 13V16L6 17ZM15 14Q13 7 19 7Q23 7 21 13L20 16H16ZM16 19H20L19 22H16Z"/>',
  copy: '<path d="M5 17H2V3L16 2V5M8 8L21 7L22 21L8 22Z"/>',
  arrow: '<path d="M2 12H21M14 5L22 12L14 19"/>',
  chat: '<path d="M2 4L21 3L22 16H12L6 21V16H3ZM6 9H17M6 12H13"/>',
  close: '<path d="M4 4L20 20M20 4L4 20"/>',
  wisp: '<path d="M14 2Q-2 13 11 22Q14 18 18 16Q23 13 17 6L16 10Q12 8 14 2M12 13Q8 16 12 18Q15 16 12 13"/>',
};

export function icon(name: keyof typeof cuts) {
  return carving('0 0 24 24', cuts[name], 'glyph');
}

export function wordmark() {
  // A single cut of the knife widens on the downstroke. The A carries the wick.
  return carving('0 0 608 121', `<g fill="currentColor" fill-rule="evenodd">
    <path d="M69 11L70 41L61 26L48 20L34 24L23 39L20 66L25 86L36 98L52 99L66 90L73 78L67 105L45 112L23 108L9 96L2 76L1 50L9 29L27 14L48 10L63 15Z"/>
    <path d="M71 106L78 101L104 33L111 31L137 101L143 106H112L118 101L112 83L92 84L86 101L92 106ZM95 77L110 76L103 53Z"/>
    <path fill="#ffbc63" d="M110 1C110 10 93 17 105 28Q102 22 109 16L110 28C120 22 117 15 110 1Z"/>
    <path d="M145 106L151 100L150 37L142 30H165L200 79L199 36L193 30H214L208 36L207 109H202L158 49L159 100L166 106Z"/>
    <path d="M218 106L224 101L223 35L217 30L249 29L269 34L282 47L287 65L283 85L272 99L254 106ZM241 99L254 98L264 89L269 69L266 50L257 39L240 36Z"/>
    <path d="M292 106L298 101L297 35L291 30H320L314 35L315 99L335 97L345 82L342 107Z"/>
    <path d="M350 106L356 101L355 35L349 30L400 29L402 48L393 38L372 37L373 62L391 61L397 55L396 75L390 69L372 70L373 99L397 97L406 84L403 107Z"/>
    <path d="M411 114L418 107L417 20L410 13L474 11L476 35L464 21L437 22L436 57L458 55L465 48L464 72L457 65L437 66L436 106L444 113Z"/>
    <path d="M479 106L485 101L484 35L478 30L529 29L531 48L522 38L501 37L502 62L520 61L526 55L525 75L519 69L501 70L502 99L526 97L535 84L532 107Z"/>
    <path d="M539 106L545 100L544 37L536 30H559L594 79L593 36L587 30H608L602 36L601 113H596L552 49L553 100L560 106Z"/>
    </g><path fill="#362a1c" d="M12 80L14 39L15 60ZM107 47L115 67L110 58ZM229 51L232 91L232 72ZM303 66L305 92L306 78ZM422 48L426 23L424 38ZM488 32L514 33L499 34ZM569 51L590 83L582 73Z"/>`, 'wordmark');
}

export function seal(hollow: boolean) {
  const emblem = hollow
    ? `<path fill="#92cbc2" d="M29 130L44 106L51 73Q57 41 103 24Q144 39 151 80L159 107L173 129L141 136L104 132L69 138Z"/>
      <path fill="#0b2223" d="M52 126Q67 112 69 82Q73 64 99 49Q126 60 132 83Q136 113 149 126L97 136Z"/>
      <g fill="none" stroke="#285753" stroke-width="2">
        <path d="M36 130Q52 116 56 87T82 39M44 132Q60 111 63 89Q67 63 85 54M154 132Q139 117 136 78Q131 57 110 45M165 129Q151 107 147 84Q140 49 117 36"/>
        <path d="M47 97L63 106M51 80L68 87M57 64L71 73M67 50L80 61M80 37L91 53M94 29L104 47M112 30L101 41M130 43L117 52M142 58L127 66M149 74L135 81M154 91L139 98M160 107L146 114"/>
      </g>
      <path fill="#255553" d="M63 109L137 109L149 126L100 137L52 126Z"/>
      <path stroke="#b4e7dd" stroke-width="2" d="M63 109H137M32 135H80M116 139H161M59 146H89M122 148H147"/>
      <ellipse cx="102" cy="119" rx="28" ry="5" stroke="#d6fff1" stroke-width="2.7" fill="none"/>
      <path fill="#a5d9d1" d="M99 126Q96 138 105 143Q110 147 106 154L100 155Q107 148 100 144Q92 138 99 126M84 153L117 151L114 170L98 176L86 169Z"/>
      <path fill="#214948" d="M91 154L97 153L96 166Z"/>`
    : '<path fill="#ffc36b" d="M101 22Q106 45 87 66Q70 88 98 97Q88 85 103 68Q114 88 106 97Q138 85 101 22M75 102L126 101L124 161H76ZM57 166L142 165L130 172H70Z"/><path fill="#55351f" d="M83 104L88 136L91 107L98 105L84 104M116 102L118 116L122 103"/>';
  return carving('0 0 200 200', `<g fill="none" stroke="currentColor" opacity=".7"><path d="M100 2L197 100L100 198L3 100ZM100 9L189 100L100 191L11 100Z"/><circle cx="100" cy="100" r="84"/>${Array.from({length: 36}, (_, i) => `<path transform="rotate(${i * 10} 100 100)" d="M100 19L100 ${i % 3 ? 26 : 39}"/>`).join('')}</g>${emblem}`, 'seal');
}

// Uneven ink strokes and chisel marks along the edge of the timber.
export function timber() {
  let seed = 723;
  const rand = (n: number) => Math.floor((seed = seed * 16807 % 2147483647) / 2147483647 * n);
  let cuts = '', edge = '', reeds = '';
  for (let i = 0; i < 105; i++) {
    const x = rand(585), y = rand(920), width = rand(7) + 1;
    cuts += `<path d="M${x} ${y}q${width} -50 ${rand(12) - 6} -${90 + rand(230)}q${width + 3} 87 0 120Z"/>`;
  }
  for (let i = 0; i < 26; i++) edge += `L${569 + rand(16)} ${900 - i * 35}l-${rand(8)} ${rand(22)}`;
  for (let i = 0; i < 58; i++) {
    const x = rand(160) + (i % 2 ? -42 : 428), h = rand(176) + 10;
    reeds += `<path d="M${x} 920q${rand(72) - 36} -${h} ${rand(118) - 59} -${h}l5 ${rand(14)}L${x + 10} 925Z"/>`;
  }
  const print = carving('0 0 600 900', `<path fill="#081718" fill-opacity=".95" d="M0 0V900H570${edge}L569 0Z"/>
    <g fill="#93b6a5" opacity=".045">${cuts}</g>
    <path fill="none" stroke="#b89f69" opacity=".58" d="M551 0L548 518L553 900M557 0L554 352L558 900"/>
    <path fill="#b89f69" d="M551 24L561 68L551 89L541 68ZM550 873L560 837L550 816L540 837Z"/>
    <g fill="#284140" opacity=".55">${reeds}</g>`, 'timber');
  print.setAttribute('preserveAspectRatio', 'none');
  return print;
}
