import type { ReactNode } from "react";

/** The week and the night, drawn. Flat colour, one ink line, the same few students all the way through. */
const INK = "#0d2621", BLUE = "#2438d6", MINT = "#8fe3bf", PAPER = "#fffdf7", RED = "#e4553b", GOLD = "#f5b52e", WOOD = "#d99a5b";
const SKIN = ["#c68a5e", "#8d5a3b", "#a9714b", "#6e4430"];
const CLOTH = [BLUE, RED, GOLD, "#0f7a52", "#d14b8f", "#f7f3e6", "#5a7fd6"];

type Look = { x: number; y?: number; s?: number; n: number; flip?: boolean; phone?: boolean; sit?: boolean; walk?: boolean; you?: boolean };

/** Head to toe. `n` picks the clothes; even numbers wear their hair long. */
export function Student({ x, y = 240, s = 1, n, flip, phone, sit, walk, you }: Look) {
  const skin = SKIN[n % 4], shirt = you ? BLUE : CLOTH[(n * 3 + 1) % 7], long = n % 2 === 0, kurta = n % 3 === 0;
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`} stroke={INK} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      <g className={walk ? "walker" : undefined} style={walk ? { animationDelay: `${-n * 0.37}s` } : undefined}>
        {long && <path d="M-11-78C-15-60-13-52-12-46H9C12-56 12-70 10-78z" fill={INK} />}
        {!sit && <path d={walk ? "M-3-28-10-2h-5M4-28 11-2h6" : "M-5-28V-2h-5M5-28V-2h6"} fill="none" strokeWidth="6" stroke={kurta ? "#f7f3e6" : "#33465f"} />}
        {!sit && <path d={walk ? "M-16-1h8M9-1h9" : "M-11-1h8M4-1h9"} strokeWidth="4" />}
        <path d={kurta && !sit ? "M-12-14V-50Q-12-62 0-62T12-50V-14z" : "M-12-26V-50Q-12-62 0-62T12-50V-26z"} fill={shirt} />
        {n % 4 === 1 && !sit && <path d="M-9-59 9-30M12-34h-9v14h12v-14z" fill="#33465f" />}
        <path d="M-3-66v6h6v-6" fill={skin} />
        <circle cy="-75" r="10.5" fill={skin} />
        <path d={long ? "M-11-73C-12-90 12-90 11-74 4-76 0-80-2-83-4-78-8-75-11-73z" : "M-11-76C-11-91 11-91 11-76 6-79-2-79-11-76z"} fill={INK} />
        <path d="M5-74v1M-1-74v1" strokeWidth="2.4" />
        <path d={phone ? "M5-54Q12-40 20-52" : "M8-54Q14-42 11-32"} fill="none" stroke={INK} strokeWidth="8" />
        <path d={phone ? "M5-54Q12-40 20-52" : "M8-54Q14-42 11-32"} fill="none" stroke={shirt} strokeWidth="5" />
        {phone && <path d="M17-66h9v15h-9z" fill={PAPER} />}
      </g>
    </g>
  );
}

const Qr = ({ x, y, s = 1, ink = INK }: { x: number; y: number; s?: number; ink?: string }) => (
  <path transform={`translate(${x} ${y}) scale(${s})`} fill={ink} d="M0 0h7v7H0zM11 0h7v7h-7zM0 11h7v7H0zM9 2h1v5H9zM9 9h3v3H9zM13 9h5v2h-5zM14 13h4v5h-2v-3h-2zM9 14h3v4H9z" />
);
const Tree = ({ x, s = 1 }: { x: number; s?: number }) => (
  <g transform={`translate(${x} 240) scale(${s})`} stroke={INK} strokeWidth="2" strokeLinejoin="round">
    <path d="M-5 0-3-60h6L6 0z" fill={WOOD} />
    <path d="M-6-52C-46-46-48-84-26-90-28-118 10-126 18-104 46-108 50-66 26-60 18-50 4-50-6-52z" fill="#3fae7c" />
    <path d="M-18-78q8 6 14 0M8-90q8 6 14 0M0-66q8 6 14 0" fill="none" />
  </g>
);
const Lamp = ({ x, on }: { x: number; on?: boolean }) => (
  <g stroke={INK} strokeWidth="3" strokeLinecap="round">
    <path d={`M${x} 240V82q0-10 22-10`} fill="none" />
    <path d={`M${x + 14} 72h20l4 10h-28z`} fill={on ? "#ffe08a" : PAPER} strokeWidth="2" />
  </g>
);
const Bubble = ({ x, y, w, children, tone = PAPER, late = 0 }: { x: number; y: number; w: number; children: ReactNode; tone?: string; late?: number }) => (
  <g className="bubble" style={{ animationDelay: `${late}s` }}>
    <path d={`M${x} ${y}h${w}v26h${-w + 18}l-8 9v-9h-10z`} fill={tone} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
    <text x={x + 9} y={y + 18} fontSize="13" fontWeight="700" fill={INK}>{children}</text>
  </g>
);

const scenes: { sky: string; ground: string; art: ReactNode }[] = [
  { sky: "#dff6ec", ground: "#bfe9d5", art: (
    <>
      <Tree x={356} />
      <g stroke={INK} strokeWidth="2">
        <path d="M58 240V96M242 240V96" strokeWidth="8" /><path d="M58 240V96M242 240V96" stroke={WOOD} strokeWidth="5" />
        <path d="M40 66h220v116H40z" fill={WOOD} /><path d="M49 75h202v98H49z" fill="#2f7d5d" />
        <path d="M60 86h40v30H60zM64 126h34v38H64z" fill={PAPER} /><path d="M66 95h28M66 102h20M70 136h22M70 144h22M70 152h14" opacity=".45" />
        <path d="M206 84h34v46h-34z" fill={GOLD} /><path d="M212 94h22M212 102h22M212 110h12" opacity=".5" /><path d="M208 140h30v24h-30z" fill="#f7c4da" />
        <path d="M116 82h78v86h-78z" fill={PAPER} /><path d="M116 82h78v20h-78z" fill={BLUE} />
      </g>
      <text x="155" y="96" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">Robot night</text>
      <Qr x={134} y={110} s={2.3} />
      <g fill={RED} stroke={INK} strokeWidth="1.5"><circle cx="155" cy="80" r="3.5" /><circle cx="80" cy="86" r="3" /><circle cx="223" cy="84" r="3" /></g>
      <Student x={214} n={1} you phone flip s={1.12} />
      <Student x={300} n={4} walk />
    </>
  ) },
  { sky: "#fbeecb", ground: "#e2c68f", art: (
    <>
      <path d="M40 34h150v9H40z" fill="#fff" stroke={INK} strokeWidth="2" /><path d="M52 43h126" stroke="#fff" strokeWidth="5" />
      <g stroke={INK} strokeWidth="2.5" fill={PAPER}><circle cx="346" cy="62" r="24" /><path d="M346 62V46M346 62l-13 0" strokeLinecap="round" /></g>
      <path d="M232 40h62v48h-62z" fill="#2f7d5d" stroke={INK} strokeWidth="2" /><path d="M242 54h40M242 64h28M242 74h34" stroke="#d9f3e6" strokeWidth="2" />
      <Student x={120} y={214} n={2} sit s={1.25} /><Student x={262} y={214} n={5} sit flip s={1.25} />
      <g stroke={INK} strokeWidth="2" strokeLinejoin="round">
        <path d="M58 262V190M342 262V190" strokeWidth="7" /><path d="M36 180h328v13H36z" fill={WOOD} />
        {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M${58 + (i % 2) * 3} ${174 - i * 5}h52v5h-52z`} fill={PAPER} />)}
        {[0, 1].map((i) => <path key={i} d={`M${292 + i * 3} ${174 - i * 5}h48v5h-48z`} fill="#f7c4da" />)}
        <path d="M162 180l6-34h52l6 34z" fill="#33465f" /><path d="M172 151h44l4 24h-52z" fill={MINT} />
        <path d="M242 180v-14h13v14zM136 180v-14h13v14z" fill="#b8652b" />
      </g>
      <path d="M180 160h16M180 167h24" stroke={INK} strokeWidth="2" /><path d="m203 158 4 4 7-8" fill="none" stroke={BLUE} strokeWidth="3" />
      <Bubble x={46} y={104} w={42}>yes</Bubble><Bubble x={300} y={122} w={62} tone="#f7c4da" late={0.5}>twice?</Bubble>
    </>
  ) },
  { sky: "#ffdf9e", ground: "#f0b95e", art: (
    <>
      <circle cx="344" cy="54" r="24" fill="#fff3c9" stroke={INK} strokeWidth="2" />
      <g stroke={INK} strokeWidth="2" strokeLinejoin="round">
        <path d="M22 240V88h138v152z" fill={PAPER} /><path d="M32 130h118v54H32z" fill="#33465f" /><path d="M26 184h130v14H26z" fill={WOOD} />
        {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M${14 + i * 26} 88h26v22q-13 12-26 0z`} fill={i % 2 ? "#fff" : RED} />)}
        <path d="m50 184 10-18 10 18zM68 184l10-18 10 18z" fill={GOLD} /><path d="M112 184v-20h18v20z" fill="#b9c4cc" />
      </g>
      <text x="91" y="80" textAnchor="middle" fontSize="15" fontWeight="700" fill={INK}>Canteen</text>
      <Student x={262} n={1} you phone s={1.2} />
      <Student x={352} n={6} s={1.1} flip />
      <g stroke={INK} strokeWidth="2" strokeLinejoin="round"><path d="M294 240v-44h26v44" fill="none" /><path d="M278 188h58v9h-58z" fill={WOOD} /><path d="m296 188 9-15 9 15z" fill={GOLD} /></g>
      <Bubble x={206} y={96} w={96} tone="#fff">You are in!</Bubble>
    </>
  ) },
  { sky: "#c9d4fb", ground: "#93a5e6", art: (
    <>
      <path d="M34 240V44h332v196z" fill="#f3d9c2" stroke={INK} strokeWidth="2" /><path d="M24 34h352v14H24z" fill={RED} stroke={INK} strokeWidth="2" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const x = 54 + (i % 4) * 78, y = 66 + Math.floor(i / 4) * 88, lit = i !== 2 && i !== 4;
        return (
          <g key={i} stroke={INK} strokeWidth="2">
            <path d={`M${x} ${y}h54v56h-54z`} fill={lit ? "#ffe08a" : "#53648f"} />
            {lit && <svg x={x} y={y} width="54" height="56" viewBox="0 0 54 56"><Student x={27} y={86} n={i + 1} you={i === 1} sit s={0.86} /></svg>}
            <path d={`M${x - 4} ${y + 56}h62v6h-62z`} fill={PAPER} />
          </g>
        );
      })}
      <Bubble x={150} y={44} w={66} tone={MINT}>Coming</Bubble><Bubble x={300} y={44} w={66} tone={MINT} late={0.4}>Coming</Bubble>
      <Bubble x={142} y={134} w={66} tone={MINT} late={0.8}>Coming</Bubble><Bubble x={296} y={134} w={82} tone="#f7c4da" late={1.1}>Can't, lab</Bubble>
    </>
  ) },
  { sky: "#f6a986", ground: "#a65a4b", art: (
    <>
      <circle cx="96" cy="150" r="46" fill="#ffd38a" /><path d="M0 178q60-34 130-10t150-8 120 6v74H0z" fill="#c9705a" />
      <Lamp x={34} on />
      <g stroke={INK} strokeWidth="2" strokeLinejoin="round">
        <path d="M296 240V84h120v156z" fill="#f3d9c2" /><path d="M284 84 356 46l72 38z" fill={RED} /><path d="M326 240V140q30-34 60 0v100z" fill={INK} /><path d="M334 240v-96q22-24 44 0v96z" fill="#ffe08a" />
      </g>
      <text x="356" y="114" textAnchor="middle" fontSize="13" fontWeight="700" fill={INK}>Auditorium</text>
      {[7, 4, 1, 6, 3].map((n, i) => <Student key={n} x={76 + i * 48} n={n} you={n === 1} phone={i !== 1} s={1 + (i % 2) * 0.07} />)}
    </>
  ) },
  { sky: "#1c4a45", ground: "#0f2f2b", art: (
    <>
      <path d="M244 240V52h132v188z" fill="#ffe08a" stroke={INK} strokeWidth="2" /><path d="M244 240V52l-40 22v186z" fill={WOOD} stroke={INK} strokeWidth="2" /><circle cx="214" cy="160" r="4" fill={INK} />
      <path d="M256 18h108v26H256z" fill={MINT} stroke={INK} strokeWidth="2" /><text x="310" y="36" textAnchor="middle" fontSize="14" fontWeight="700" fill={INK}>Gate 1</text>
      <path className="torch" d="M286 164 122 128v74z" fill="#fff3c0" opacity=".75" />
      <Student x={98} n={1} you phone s={1.35} /><Student x={318} n={4} flip phone s={1.35} />
      <Student x={34} n={7} s={1.2} phone />
      <g className="bubble"><circle cx="196" cy="92" r="27" fill="#00a656" stroke={PAPER} strokeWidth="3" /><path d="m183 92 9 9 17-18" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></g>
      <g stroke={PAPER} strokeWidth="3" fill="none" strokeLinecap="round" opacity=".9"><path d="M30 58q16-14 32 0M37 67q9-8 18 0M24 44l46 32" /><circle cx="46" cy="75" r="1.5" /></g>
      <text x="24" y="28" fontSize="13" fontWeight="700" fill={PAPER}>no signal, no problem</text>
    </>
  ) },
  { sky: "#24306e", ground: "#1a2352", art: (
    <>
      <path d="M52 26h296v112H52z" fill={PAPER} stroke={INK} strokeWidth="2" />
      <path d="M96 104c0-44 70-52 96-22s52 34 92 6" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" />
      <g className="robot" stroke={INK} strokeWidth="2"><path d="M-15-11h30V9h-30z" fill={RED} /><circle cx="-9" cy="10" r="5" fill={INK} /><circle cx="9" cy="10" r="5" fill={INK} /><path d="M-5-3h.1M5-3h.1" strokeWidth="4" strokeLinecap="round" stroke="#fff" /></g>
      <text x="334" y="126" textAnchor="end" fontSize="13" fontWeight="700" fill={INK}>88 of 100 in</text>
      <path d="M20 138h360v16H20z" fill={WOOD} stroke={INK} strokeWidth="2" />
      {[0, 1, 2].map((r) => Array.from({ length: 9 }, (_, i) => {
        const x = 32 + i * 42 + (r % 2) * 14, y = 196 + r * 32, empty = (i * 5 + r * 3) % 11 === 4, n = i + r * 4 + 1, you = r === 1 && i === 4;
        return (
          <g key={`${r}${i}`} stroke={INK} strokeWidth="2">
            {!empty && <><circle cx={x} cy={y - 16} r="11" fill={INK} />{n % 2 === 0 && <path d={`M${x - 11} ${y - 16}v18h22v-18z`} fill={INK} />}</>}
            <path d={`M${x - 17} ${y + 32}V${y}q0-8 8-8h18q8 0 8 8v32z`} fill={you ? BLUE : empty ? "#3a4793" : "#5a68bd"} />
          </g>
        );
      }))}
    </>
  ) },
  { sky: "#e9e1cc", ground: "#cbb98e", art: (
    <>
      <path d="M36 28h92v76H36z" fill="#1c4a45" stroke={INK} strokeWidth="2" /><circle cx="104" cy="50" r="9" fill="#ffe9a8" /><path d="M82 28v76M36 66h92" stroke={INK} strokeWidth="2" />
      <Student x={300} y={232} n={3} sit flip s={1.5} />
      <g stroke={INK} strokeWidth="2" fill="none"><circle cx="292" cy="121" r="6" /><circle cx="306" cy="121" r="6" /></g>
      <path d="M288 106q14-16 28 2" stroke="#d9d4c7" strokeWidth="7" fill="none" strokeLinecap="round" />
      <Student x={68} n={1} you s={1.3} />
      <g stroke={INK} strokeWidth="2" strokeLinejoin="round">
        <path d="M118 268v-60M376 268v-60" strokeWidth="7" /><path d="M96 196h300v14H96z" fill={WOOD} />
        <path d="M134 196 156 122h104l-12 74z" fill={PAPER} /><path d="M151 140h104M148 152h104M145 164h104M142 176h104M186 122l-14 74M224 122l-13 74" opacity=".55" />
        <path d="m228 158 34-20 6 8-33 18-9 2z" fill={BLUE} />
      </g>
      <path className="sign" d="M214 171q5-10 8 0t8-3 8 1" fill="none" stroke={BLUE} strokeWidth="2.5" />
      <path d="M344 196v-18h20v18z" fill={RED} stroke={INK} strokeWidth="2" />
    </>
  ) },
];

export function Scene({ stage }: { stage: number }) {
  const { sky, ground, art } = scenes[stage];
  return (
    <svg className="scene" viewBox="0 0 400 270" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <path d="M-200-100h800v400h-800z" fill={sky} />
      <path d="M-200 240h800v60h-800z" fill={ground} />
      <path d="M-200 240h800" stroke={INK} strokeWidth="2" />
      {art}
    </svg>
  );
}

/** Where one part of the page ends: people crossing the campus, towards the hall or home. */
export function Street({ home = false }: { home?: boolean }) {
  return (
    <svg className="street" viewBox="0 62 1440 182" preserveAspectRatio={home ? "xMinYMax slice" : "xMaxYMax slice"} aria-hidden="true">
      <g>
        {[70, 420, 1010, 1390].map((x, i) => <Tree key={x} x={x} s={0.92 + (i % 2) * 0.2} />)}
        {[230, 860].map((x) => <Lamp key={x} x={x} on={home} />)}
        <g stroke={INK} strokeWidth="2" strokeLinejoin="round"><path d="M560 240v-24M640 240v-24" strokeWidth="4" /><path d="M548 208h104v9H548zM552 186h96v10h-96z" fill={WOOD} /></g>
        <Student x={600} y={244} n={8} sit phone s={0.95} />
        {[150, 300, 345, 480, 720, 770, 940, 1090, 1140, 1240, 1300].map((x, i) => <Student key={x} x={x} n={i + 1} you={i === 4} walk flip={home} s={0.94 + (i % 3) * 0.05} phone={i % 4 === 2} />)}
      </g>
      <path d="M0 240h1440" stroke={INK} strokeWidth="3" />
    </svg>
  );
}

/** Every page a guest sees stands on the same street. */
export function Campus({ mid = false, children }: { mid?: boolean; children: ReactNode }) {
  return <div className="campus"><main className={mid ? "night-page mid" : "night-page"}>{children}</main><Street /></div>;
}
