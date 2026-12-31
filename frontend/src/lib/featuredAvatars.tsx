type FeaturedAvatarOption = {
  id: string
  background: string
  fur: string
  accent: string
}

export function FeaturedAvatar({ option }: { option: FeaturedAvatarOption }) {
  const face = option.id === 'aurora-fox' ? (
    <>
      <path d="m21 39-5-26 22 17m41 9 5-26-22 17" fill={option.fur} />
      <path d="m22 27 12 9-13-3m47-6-12 9 13-3" fill={option.accent} />
      <path d="M20 48c0-17 12-27 30-27s30 10 30 27c0 20-13 30-30 30S20 68 20 48z" fill={option.fur} />
      <path d="M26 56c5-12 13-17 24-17s19 5 24 17c-4 12-13 18-24 18s-20-6-24-18z" fill="#fff0d9" />
      <ellipse cx="38" cy="48" rx="3.5" ry="5" fill="#292638" /><ellipse cx="62" cy="48" rx="3.5" ry="5" fill="#292638" />
      <path d="m46 58 4-2 4 2-4 4z" fill="#292638" /><path d="M46 64q4 4 8 0" fill="none" stroke="#8d5460" strokeLinecap="round" strokeWidth="2" />
    </>
  ) : option.id === 'moon-cat' ? (
    <>
      <path d="m22 45 2-27 20 16m14 0 20-16 2 27" fill={option.fur} />
      <path d="M21 51c0-17 12-27 29-27s29 10 29 27-12 27-29 27-29-10-29-27z" fill={option.fur} />
      <path d="m61 31a12 12 0 1 0 10 18 10 10 0 0 1-10-18z" fill={option.accent} />
      <ellipse cx="39" cy="51" rx="3" ry="4.5" fill="#26243b" /><ellipse cx="61" cy="51" rx="3" ry="4.5" fill="#26243b" />
      <path d="m47 61 3-2 3 2-3 3z" fill="#e783a1" /><path d="M46 67q4 3 8 0" fill="none" stroke="#5b3d58" strokeLinecap="round" strokeWidth="2" />
      <path d="M23 63 13 61m11 7-9 3m62-8 10-2m-11 9 9 3" stroke="#fff0f8" strokeLinecap="round" strokeWidth="2" />
    </>
  ) : option.id === 'panda-star' ? (
    <>
      <circle cx="27" cy="31" r="13" fill={option.fur} /><circle cx="73" cy="31" r="13" fill={option.fur} />
      <ellipse cx="50" cy="52" rx="32" ry="29" fill="#f8f3e8" />
      <ellipse cx="38" cy="49" rx="8" ry="11" transform="rotate(22 38 49)" fill={option.fur} />
      <ellipse cx="62" cy="49" rx="8" ry="11" transform="rotate(-22 62 49)" fill={option.fur} />
      <circle cx="39" cy="49" r="3" fill="#fff" /><circle cx="61" cy="49" r="3" fill="#fff" />
      <ellipse cx="50" cy="61" rx="5" ry="4" fill="#292638" /><path d="M46 68q4 4 8 0" fill="none" stroke="#6b5150" strokeLinecap="round" strokeWidth="2" />
      <path d="m50 17 2.5 5.5 6 .8-4.3 4.1 1 6-5.2-2.8-5.2 2.8 1-6-4.3-4.1 6-.8z" fill={option.accent} />
    </>
  ) : option.id === 'coral-axolotl' ? (
    <>
      <path d="M29 43 15 34l11 18-15 2 19 8m41-19 14-9-11 18 15 2-19 8" fill="none" stroke={option.accent} strokeLinecap="round" strokeLinejoin="round" strokeWidth="6" />
      <ellipse cx="50" cy="54" rx="30" ry="25" fill={option.fur} />
      <ellipse cx="39" cy="51" rx="3" ry="4" fill="#382642" /><ellipse cx="61" cy="51" rx="3" ry="4" fill="#382642" />
      <path d="M45 62q5 5 10 0" fill="none" stroke="#71394d" strokeLinecap="round" strokeWidth="2.5" />
      <ellipse cx="33" cy="61" rx="5" ry="3" fill={option.accent} opacity=".7" /><ellipse cx="67" cy="61" rx="5" ry="3" fill={option.accent} opacity=".7" />
      <circle cx="50" cy="20" r="4" fill="#fff3cd" /><circle cx="19" cy="24" r="3" fill="#fff3cd" />
    </>
  ) : option.id === 'cloud-dragon' ? (
    <>
      <path d="m27 39-5-21 17 12m34 9 5-21-17 12" fill={option.accent} />
      <path d="m29 35 6-17 10 12m26 5-6-17-10 12" fill={option.fur} />
      <path d="M20 51c0-17 12-27 30-27s30 10 30 27-12 27-30 27-30-10-30-27z" fill={option.fur} />
      <path d="m29 30 5-10 7 11m18-1 7-11 5 10" fill={option.accent} />
      <ellipse cx="39" cy="50" rx="3" ry="4" fill="#263642" /><ellipse cx="61" cy="50" rx="3" ry="4" fill="#263642" />
      <ellipse cx="50" cy="62" rx="17" ry="10" fill="#e5f4ce" /><circle cx="50" cy="59" r="3" fill="#263642" />
      <path d="M45 67q5 3 10 0" fill="none" stroke="#56794b" strokeLinecap="round" strokeWidth="2" />
    </>
  ) : option.id === 'neon-robot' ? (
    <>
      <path d="M50 24V14m0 0 12-5" fill="none" stroke={option.accent} strokeLinecap="round" strokeWidth="5" />
      <circle cx="64" cy="8" r="5" fill={option.accent} />
      <rect x="17" y="27" width="66" height="51" rx="18" fill={option.fur} />
      <rect x="25" y="34" width="50" height="35" rx="12" fill="#c7fff0" />
      <circle cx="39" cy="49" r="5" fill="#187c83" /><circle cx="61" cy="49" r="5" fill="#187c83" />
      <path d="M40 60h20" stroke="#187c83" strokeLinecap="round" strokeWidth="4" />
      <rect x="10" y="42" width="8" height="19" rx="4" fill={option.accent} /><rect x="82" y="42" width="8" height="19" rx="4" fill={option.accent} />
      <circle cx="32" cy="75" r="3" fill={option.accent} /><circle cx="50" cy="75" r="3" fill={option.accent} /><circle cx="68" cy="75" r="3" fill={option.accent} />
    </>
  ) : option.id === 'berry-frog' ? (
    <>
      <circle cx="34" cy="34" r="15" fill={option.fur} /><circle cx="66" cy="34" r="15" fill={option.fur} />
      <ellipse cx="50" cy="56" rx="34" ry="28" fill={option.fur} />
      <circle cx="35" cy="36" r="7" fill="#fff8d8" /><circle cx="65" cy="36" r="7" fill="#fff8d8" />
      <circle cx="36" cy="37" r="3.5" fill="#343044" /><circle cx="64" cy="37" r="3.5" fill="#343044" />
      <path d="M38 63q12 11 24 0" fill="none" stroke="#335c4c" strokeLinecap="round" strokeWidth="3" />
      <path d="M30 21c1-10 10-15 20-15s19 5 20 15c-12 5-28 5-40 0z" fill="#e65d76" />
      <circle cx="41" cy="13" r="2" fill="#fff2c2" /><circle cx="58" cy="11" r="2" fill="#fff2c2" /><circle cx="51" cy="19" r="2" fill="#fff2c2" />
    </>
  ) : option.id === 'star-owl' ? (
    <>
      <path d="m19 39-4-25 21 16m49 9 4-25-21 16" fill={option.fur} />
      <ellipse cx="50" cy="52" rx="32" ry="31" fill={option.fur} />
      <ellipse cx="37" cy="50" rx="13" ry="15" fill="#fff2cf" /><ellipse cx="63" cy="50" rx="13" ry="15" fill="#fff2cf" />
      <circle cx="38" cy="50" r="6" fill="#342a42" /><circle cx="62" cy="50" r="6" fill="#342a42" />
      <circle cx="40" cy="48" r="2" fill="#fff" /><circle cx="64" cy="48" r="2" fill="#fff" />
      <path d="m50 56-6 7h12z" fill={option.accent} />
      <path d="m50 9 2 4 4 .5-3 3 .7 4.5-3.7-2-3.7 2 .7-4.5-3-3 4-.5z" fill={option.accent} />
    </>
  ) : option.id === 'cosmic-whale' ? (
    <>
      <path d="M24 50c0-16 14-27 34-27 15 0 25 7 28 20l9 9-11 4c-4 13-16 21-32 21-17 0-28-10-28-27z" fill={option.fur} />
      <path d="M25 57c14 13 39 15 58-1-2 13-14 21-31 21-13 0-23-7-27-20z" fill={option.accent} />
      <path d="m27 45-17-12 5 21-8 11 20-4" fill={option.fur} />
      <circle cx="66" cy="45" r="3" fill="#26334a" /><path d="M60 62q6 4 12 0" fill="none" stroke="#496cb5" strokeLinecap="round" strokeWidth="2" />
      <path d="M45 18c0-5 4-8 4-12m8 13c0-5 4-8 4-12" fill="none" stroke="#e9faff" strokeLinecap="round" strokeWidth="3" />
      <circle cx="41" cy="14" r="3" fill="#fff" /><circle cx="64" cy="13" r="2" fill={option.accent} />
    </>
  ) : (
    <>
      <path d="M31 49c-6-13-7-35 2-40 9-4 15 15 17 30 3-15 9-34 18-30 9 5 7 27 1 40" fill={option.fur} />
      <path d="M37 36c-2-10-1-18 2-20 4 1 7 12 8 22m12-2c2-10 5-19 9-20 3 2 2 10 0 20" fill={option.accent} />
      <ellipse cx="50" cy="56" rx="31" ry="27" fill={option.fur} />
      <ellipse cx="39" cy="53" rx="3" ry="4" fill="#382c43" /><ellipse cx="61" cy="53" rx="3" ry="4" fill="#382c43" />
      <path d="m46 63 4-3 4 3-4 4z" fill="#ed8ba5" /><path d="M46 69q4 3 8 0" fill="none" stroke="#634552" strokeLinecap="round" strokeWidth="2" />
      <path d="m25 31 2-4 2 4 4 2-4 2-2 4-2-4-4-2z" fill="#fff1ba" />
    </>
  )

  return (
    <svg viewBox="0 0 100 100" focusable="false">
      <rect width="100" height="100" rx="14" fill={option.background} />
      <rect x="6" y="6" width="88" height="88" rx="10" fill="#fff" opacity=".12" />
      {face}
    </svg>
  )
}
