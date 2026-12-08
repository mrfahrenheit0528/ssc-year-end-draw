// Die-cut stickers: a small illustration with a white border cut around its outline.
// Each one is an SVG string on a 100 × 100 grid; the border comes from an SVG filter
// that grows the drawing's own shape, so it follows the outline of whatever is drawn.

const W = 'fill="#fff" stroke="#d8dee8" stroke-width="1.2"'; // white parts keep a faint edge
const DARK = '#2b2530';

function star(cx, cy, R, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 ? r : R;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

// a small six-armed snowflake drawn with lines
const flake = (cx, cy, s, color, w = 1.6) => `<g stroke="${color}" stroke-width="${w}" stroke-linecap="round" fill="none">${
  [0, 60, 120].map((d) => `<path transform="rotate(${d} ${cx} ${cy})" d="M${cx} ${cy - s}V${cy + s}M${cx} ${cy - s * 0.55}l-${s * 0.3} -${s * 0.3}M${cx} ${cy - s * 0.55}l${s * 0.3} -${s * 0.3}M${cx} ${cy + s * 0.55}l-${s * 0.3} ${s * 0.3}M${cx} ${cy + s * 0.55}l${s * 0.3} ${s * 0.3}"/>`).join('')}</g>`;

const ART = {
  santa: () => `
<path d="M28 47C30 27 46 15 62 20C70 22 75 28 77 34L70 38C66 32 61 31 58 32C64 37 67 42 68 47Z" fill="#d42c37"/>
<path d="M58 32C64 37 67 42 68 47H60C60 41 59 36 58 32Z" fill="#a91d28"/>
<circle cx="74" cy="35" r="6.5" ${W}/>
<circle cx="50" cy="56" r="15.5" fill="#f5c7a6"/>
<g ${W}><circle cx="35" cy="64" r="9"/><circle cx="41" cy="73" r="10"/><circle cx="50" cy="78" r="11"/><circle cx="59" cy="73" r="10"/><circle cx="65" cy="64" r="9"/></g>
<rect x="27" y="43" width="46" height="10" rx="5" ${W}/>
<circle cx="44" cy="57" r="2" fill="${DARK}"/><circle cx="56" cy="57" r="2" fill="${DARK}"/>
<circle cx="39.5" cy="62" r="3.3" fill="#f39a9a" opacity=".75"/><circle cx="60.5" cy="62" r="3.3" fill="#f39a9a" opacity=".75"/>
<g ${W}><ellipse cx="44.5" cy="67" rx="7" ry="3.8" transform="rotate(14 44.5 67)"/><ellipse cx="55.5" cy="67" rx="7" ry="3.8" transform="rotate(-14 55.5 67)"/></g>
<circle cx="50" cy="63" r="3.4" fill="#ec9378"/>`,

  snowman: () => `
<circle cx="50" cy="69" r="16.5" ${W}/>
<circle cx="50" cy="42" r="12.5" ${W}/>
<rect x="35" y="27" width="30" height="4.5" rx="2.2" fill="${DARK}"/>
<rect x="40" y="13" width="20" height="16" rx="2" fill="${DARK}"/>
<rect x="40" y="23" width="20" height="4" fill="#c62d38"/>
<path d="M58 23.5l4-2.5 1 3.5z" fill="#3b8a55"/>
<circle cx="45.5" cy="40" r="1.8" fill="${DARK}"/><circle cx="54.5" cy="40" r="1.8" fill="${DARK}"/>
<path d="M50 43.5L62 46L50 47.5Z" fill="#f08a24"/>
<rect x="37" y="51" width="26" height="7" rx="3.5" fill="#c62d38"/>
<rect x="54" y="53" width="7" height="16" rx="3" fill="#c62d38" transform="rotate(12 57 55)"/>
<path d="M39 54.5h22" stroke="#fff" stroke-width="1" stroke-dasharray="2 2.5" opacity=".7"/>
<circle cx="50" cy="66" r="2" fill="${DARK}"/><circle cx="50" cy="74" r="2" fill="${DARK}"/>`,

  gingerbread: () => `
<path fill="#b86b34" d="M50 15a12.5 12.5 0 0 1 5 24v4H66Q78 43 78 51Q78 59 68 59H64L70 77Q72 85 64 85Q59 85 57 80L50 68L43 80Q41 85 36 85Q28 85 30 77L36 59H32Q22 59 22 51Q22 43 34 43H45V39a12.5 12.5 0 0 1 5 -24Z"/>
<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
<path d="M28 46.5l3 4.5l-3 4.5M72 46.5l-3 4.5l3 4.5M31 77l3.5 3l3.5 -3M62 77l3.5 3l3.5 -3"/>
<path d="M45 32q5 4 10 0"/></g>
<circle cx="45.5" cy="25.5" r="2" fill="#fff"/><circle cx="54.5" cy="25.5" r="2" fill="#fff"/>
<circle cx="50" cy="50" r="3" fill="#d32f3a"/><circle cx="50" cy="59" r="3" fill="#2c8a4e"/>`,

  reindeer: () => `
<g fill="none" stroke="#6b3d1f" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round">
<path d="M42 42C38 31 33 25 28 19M35.5 30L26 30M32 23L34 14"/>
<path d="M58 42C62 31 67 25 72 19M64.5 30L74 30M68 23L66 14"/></g>
<ellipse cx="32" cy="47" rx="8" ry="3.8" transform="rotate(-28 32 47)" fill="#9a5b34"/>
<ellipse cx="68" cy="47" rx="8" ry="3.8" transform="rotate(28 68 47)" fill="#9a5b34"/>
<ellipse cx="50" cy="57" rx="17" ry="19.5" fill="#9a5b34"/>
<ellipse cx="50" cy="69" rx="11.5" ry="8.5" fill="#d2a070"/>
<circle cx="43" cy="53" r="2.6" fill="${DARK}"/><circle cx="57" cy="53" r="2.6" fill="${DARK}"/>
<circle cx="43.8" cy="52.2" r=".9" fill="#fff"/><circle cx="57.8" cy="52.2" r=".9" fill="#fff"/>
<circle cx="50" cy="64" r="6" fill="#e0303c"/><circle cx="48" cy="62" r="1.8" fill="#fff" opacity=".7"/>
<path d="M46 72.5q4 3 8 0" fill="none" stroke="#6b3d1f" stroke-width="1.6" stroke-linecap="round"/>`,

  penguin: () => `
<ellipse cx="31" cy="61" rx="5.5" ry="13" transform="rotate(16 31 61)" fill="#26314a"/>
<ellipse cx="69" cy="61" rx="5.5" ry="13" transform="rotate(-16 69 61)" fill="#26314a"/>
<ellipse cx="50" cy="58" rx="20" ry="25" fill="#26314a"/>
<path d="M50 41c8 0 13 4 13 10c0 3-1 4-1 6c2 4 3 7 3 11c0 10-7 15-15 15s-15-5-15-15c0-4 1-7 3-11c0-2-1-3-1-6c0-6 5-10 13-10z" fill="#fff"/>
<ellipse cx="43" cy="83" rx="6" ry="3" fill="#f2a03a"/><ellipse cx="57" cy="83" rx="6" ry="3" fill="#f2a03a"/>
<circle cx="44.5" cy="49" r="2.2" fill="${DARK}"/><circle cx="55.5" cy="49" r="2.2" fill="${DARK}"/>
<circle cx="40.5" cy="55" r="2.6" fill="#f6a3b0" opacity=".8"/><circle cx="59.5" cy="55" r="2.6" fill="#f6a3b0" opacity=".8"/>
<path d="M46 53.5H54L50 58.5Z" fill="#f2a03a"/>
<path d="M30.5 40Q32 21 50 21Q68 21 69.5 40Z" fill="#c62d38"/>
<path d="M38 24v14M44 22v16M50 21v17M56 22v16M62 24v14" stroke="#a51e2a" stroke-width="1.2" opacity=".6"/>
<rect x="29" y="36" width="42" height="8" rx="4" ${W}/>
<circle cx="50" cy="19" r="5.5" ${W}/>`,

  candycane: () => `
<path d="M58 84V36a12 12 0 0 0 -24 0v3" fill="none" stroke="#d8dee8" stroke-width="13.5" stroke-linecap="round"/>
<path d="M58 84V36a12 12 0 0 0 -24 0v3" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round"/>
<path d="M58 84V36a12 12 0 0 0 -24 0v3" fill="none" stroke="#d4232f" stroke-width="11" stroke-dasharray="5.5 6"/>
<path d="M60.5 84V38" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>
<ellipse cx="66" cy="55" rx="9" ry="4.5" transform="rotate(-30 66 55)" fill="#2c8a4e"/>
<ellipse cx="50" cy="55" rx="9" ry="4.5" transform="rotate(30 50 55)" fill="#2c8a4e"/>
<circle cx="58" cy="58" r="3.5" fill="#c1121f"/><circle cx="54" cy="61.5" r="3" fill="#c1121f"/><circle cx="62" cy="61.5" r="3" fill="#c1121f"/>`,

  gift: () => `
<rect x="23" y="47" width="54" height="36" rx="3" fill="#2f8a57"/>
<g fill="#fff" opacity=".28"><circle cx="32" cy="56" r="2.6"/><circle cx="66" cy="54" r="2.6"/><circle cx="36" cy="74" r="2.6"/><circle cx="68" cy="73" r="2.6"/></g>
<rect x="19" y="38" width="62" height="13" rx="3" fill="#38a066"/>
<rect x="45.5" y="38" width="9" height="45" fill="#efc14e"/>
<rect x="23" y="51" width="54" height="3" fill="#000" opacity=".12"/>
<ellipse cx="39" cy="31" rx="11" ry="6.5" transform="rotate(-24 39 31)" fill="#efc14e"/>
<ellipse cx="61" cy="31" rx="11" ry="6.5" transform="rotate(24 61 31)" fill="#efc14e"/>
<ellipse cx="40" cy="31.5" rx="5" ry="2.4" transform="rotate(-24 40 31.5)" fill="#c99a2e"/>
<ellipse cx="60" cy="31.5" rx="5" ry="2.4" transform="rotate(24 60 31.5)" fill="#c99a2e"/>
<circle cx="50" cy="35" r="5" fill="#dcaa38"/>`,

  ornament: () => `
<defs><radialGradient id="b" cx="38%" cy="35%" r="75%"><stop offset="0" stop-color="#4f8fe0"/><stop offset=".6" stop-color="#1d5bb0"/><stop offset="1" stop-color="#123a78"/></radialGradient>
<clipPath id="c"><circle cx="50" cy="58" r="25"/></clipPath></defs>
<circle cx="50" cy="20.5" r="4" fill="none" stroke="#d4a73c" stroke-width="2.2"/>
<rect x="42.5" y="25" width="15" height="9" rx="2" fill="#d4a73c"/>
<path d="M44 26v7M47 26v7M50 26v7M53 26v7M56 26v7" stroke="#a87c22" stroke-width="1"/>
<circle cx="50" cy="58" r="25" fill="url(#b)"/>
<g clip-path="url(#c)">
<rect x="20" y="50" width="60" height="5" fill="#f1cf6b"/><rect x="20" y="64" width="60" height="5" fill="#f1cf6b"/>
<path d="M20 59.5l5 -4l5 4l5 -4l5 4l5 -4l5 4l5 -4l5 4l5 -4l5 4l5 -4l5 4" fill="none" stroke="#fff" stroke-width="1.6"/></g>
${flake(50, 41, 5, '#fff', 1.4)}${flake(50, 76, 4, '#fff', 1.3)}
<ellipse cx="39" cy="48" rx="5" ry="9" transform="rotate(35 39 48)" fill="#fff" opacity=".35"/>`,

  cocoa: () => `
<circle cx="67" cy="62" r="9.5" fill="none" stroke="#b8222d" stroke-width="6"/>
<path d="M24 45H70V74Q70 84 60 84H34Q24 84 24 74Z" fill="#d42c37"/>
<ellipse cx="47" cy="45" rx="23" ry="5.5" fill="#b8222d"/>
<ellipse cx="47" cy="45.5" rx="20" ry="4" fill="#6b3b22"/>
<g ${W}><rect x="33" y="38" width="8" height="7" rx="1.8" transform="rotate(-12 37 41)"/><rect x="43" y="36" width="8" height="7" rx="1.8" transform="rotate(8 47 39)"/><rect x="52" y="39" width="8" height="7" rx="1.8" transform="rotate(-6 56 42)"/></g>
<path d="M40 31q-3 -5 0 -9q3 -4 0 -9M52 30q-3 -5 0 -9q3 -4 0 -8" fill="none" stroke="#c9d4e4" stroke-width="2.4" stroke-linecap="round"/>
${flake(47, 65, 8, '#fff', 1.8)}
<path d="M27 50V74" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".3"/>`,

  mitten: () => `
<path d="M33 38Q33 21 48 21Q63 21 63 38V51L69 45Q75 40 79 45Q82 50 77 55L63 70V73H33Z" fill="#c62d38"/>
<path d="M63 51L69 45Q75 40 79 45" fill="none" stroke="#9e1c27" stroke-width="1.4" opacity=".6"/>
<g fill="#fff"><circle cx="40" cy="33" r="1.4"/><circle cx="48" cy="30" r="1.4"/><circle cx="56" cy="33" r="1.4"/><circle cx="40" cy="62" r="1.4"/><circle cx="56" cy="62" r="1.4"/></g>
${flake(48, 48, 8.5, '#fff', 1.9)}
<rect x="29" y="70" width="38" height="15" rx="5" ${W}/>
<path d="M34 73v9M39 73v9M44 73v9M49 73v9M54 73v9M59 73v9M64 73v9" stroke="#d8dee8" stroke-width="1.4"/>`,

  tree: () => `
<rect x="44.5" y="72" width="11" height="12" rx="1.5" fill="#7a4b2a"/>
<path d="M50 17L64 36H57.5L70 54H62L77 74H23L38 54H30L42.5 36H36Z" fill="#2f8a57" stroke="#2f8a57" stroke-width="2" stroke-linejoin="round"/>
<path d="M50 17L64 36H57.5L70 54H62L77 74H50Z" fill="#000" opacity=".1"/>
<path d="M40 41Q51 46 60 39M35 59Q50 66 66 57" fill="none" stroke="#efc14e" stroke-width="2" stroke-linecap="round"/>
<g><circle cx="44" cy="31" r="2.4" fill="#e0303c"/><circle cx="55" cy="46" r="2.4" fill="#4f8fe0"/><circle cx="43" cy="50" r="2.4" fill="#efc14e"/><circle cx="60" cy="66" r="2.4" fill="#e0303c"/><circle cx="34" cy="68" r="2.4" fill="#f6a3d0"/><circle cx="49" cy="68" r="2.4" fill="#efc14e"/><circle cx="66" cy="49" r="2.4" fill="#fff"/></g>
<polygon points="${star(50, 17, 9, 3.8)}" fill="#f6c548" stroke="#d9a22c" stroke-width="1"/>`,

  poinsettia: () => `
<g fill="#2c8a4e">${[22, 112, 202, 292].map((d) => `<ellipse cx="50" cy="27" rx="7.5" ry="17" transform="rotate(${d} 50 50)"/>`).join('')}</g>
<g fill="#c1121f">${[0, 72, 144, 216, 288].map((d) => `<ellipse cx="50" cy="28" rx="8" ry="17" transform="rotate(${d} 50 50)"/>`).join('')}</g>
<g fill="#e23845">${[36, 108, 180, 252, 324].map((d) => `<ellipse cx="50" cy="33" rx="6.5" ry="13" transform="rotate(${d} 50 50)"/>`).join('')}</g>
<g stroke="#9b0f1a" stroke-width=".9" opacity=".6">${[0, 72, 144, 216, 288].map((d) => `<path d="M50 44V16" transform="rotate(${d} 50 50)"/>`).join('')}</g>
<g fill="#f6c548" stroke="#c99a2e" stroke-width=".6"><circle cx="50" cy="50" r="2.6"/><circle cx="45.5" cy="47.5" r="2.2"/><circle cx="54.5" cy="47.5" r="2.2"/><circle cx="46" cy="53.5" r="2.2"/><circle cx="54" cy="53.5" r="2.2"/></g>`,

  hohoho: () => `
<g transform="rotate(-9 50 50)">
<rect x="19" y="34" width="62" height="32" rx="10" fill="#d42c37"/>
<rect x="22.5" y="37.5" width="55" height="25" rx="7.5" fill="none" stroke="#fff" stroke-width="1.4" stroke-dasharray="3 2.6" opacity=".75"/>
<text x="50" y="51" text-anchor="middle" dominant-baseline="central" fill="#fff" font-family="'Arial Black', 'Segoe UI Black', Impact, sans-serif" font-weight="900" font-size="12" textLength="47" lengthAdjust="spacingAndGlyphs">HO HO HO</text>
</g>
<polygon points="${star(76, 31, 7, 3)}" fill="#f6c548" stroke="#d9a22c" stroke-width="1"/>
<polygon points="${star(25, 69, 5.5, 2.4)}" fill="#f6c548" stroke="#d9a22c" stroke-width="1"/>`,
};

// The white border: grow the drawing's shape, round it off, fill it white; a pale grey rim under it.
const FILTER = `<filter id="cut" filterUnits="userSpaceOnUse" x="0" y="0" width="100" height="100" color-interpolation-filters="sRGB">
<feGaussianBlur in="SourceAlpha" stdDeviation="3.4"/>
<feComponentTransfer result="r"><feFuncA type="linear" slope="40" intercept="-1.6"/></feComponentTransfer>
<feMorphology in="r" operator="dilate" radius=".9" result="r2"/>
<feFlood flood-color="#c9d1dd"/><feComposite in2="r2" operator="in" result="rim"/>
<feFlood flood-color="#fff"/><feComposite in2="r" operator="in" result="w"/>
<feMerge><feMergeNode in="rim"/><feMergeNode in="w"/><feMergeNode in="SourceGraphic"/></feMerge>
</filter>`;

export const STICKER_IDS = Object.keys(ART);

export function stickerSvg(id) {
  const art = (ART[id] || ART.santa)();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${FILTER}</defs><g filter="url(#cut)">${art}</g></svg>`;
}
