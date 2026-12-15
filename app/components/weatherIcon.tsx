import type { WeatherKind } from '../types';

/**
 * iPhone 天气风格的双色实心天气图标。
 * 画法参照系统天气应用：太阳是实心圆加短光芒，云是圆角实心并带一点底部阴影，
 * 雨点、雪花、雾带、闪电是彩色的实心小形状。
 * 只有灵动岛使用：纯黑底上，实心图形比单色线条更容易一眼认出。
 */

const SUN = '#FFD60A';
const MOON = '#E4E9FF';
const CLOUD = '#E4EAF6';
const CLOUD_SHADE = '#A9B5CB';
const RAIN = '#5AC8FA';
const SNOW = '#F4F9FF';
const FOG = '#C5CEDD';
const BOLT = '#FFD60A';

/** 一朵平底的云：三个圆加一块矩形拼成，底边在 y=17 */
function CloudShape() {
  return (
    <>
      <circle cx="8.2" cy="13.4" r="3.6" />
      <circle cx="13.6" cy="10.6" r="5.2" />
      <circle cx="17.6" cy="13.9" r="3.1" />
      <rect x="8.2" y="13.4" width="9.4" height="3.6" />
    </>
  );
}

/** 云的主体压在阴影层上方一点，露出的下缘形成立体感；dy 用来整体上下移动 */
function Cloud({ dy = 0 }: { dy?: number }) {
  return (
    <>
      <g transform={`translate(0 ${dy + 0.9})`} fill={CLOUD_SHADE}>
        <CloudShape />
      </g>
      <g transform={`translate(0 ${dy})`} fill={CLOUD}>
        <CloudShape />
      </g>
    </>
  );
}

function Sun() {
  return (
    <>
      <circle cx="12" cy="12" r="5" fill={SUN} />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
        <rect
          key={angle}
          x="11.1"
          y="1.4"
          width="1.8"
          height="3.4"
          rx="0.9"
          fill={SUN}
          transform={`rotate(${angle} 12 12)`}
        />
      ))}
    </>
  );
}

/** 四角星，中心在 (x, y) */
function Star({ x, y, r }: { x: number; y: number; r: number }) {
  const k = r * 0.32;
  return (
    <path
      d={`M${x} ${y - r}L${x + k} ${y - k}L${x + r} ${y}L${x + k} ${y + k}L${x} ${y + r}L${x - k} ${y + k}L${x - r} ${y}L${x - k} ${y - k}Z`}
      fill={MOON}
    />
  );
}

function Moon() {
  return (
    <>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" fill={MOON} />
      <Star x={17.6} y={5.3} r={1.3} />
      <Star x={21.2} y={9} r={0.8} />
    </>
  );
}

function Rain() {
  return (
    <>
      <Cloud dy={-0.9} />
      <g stroke={RAIN} strokeWidth="1.9" strokeLinecap="round">
        <path d="M9.2 17.6 8.3 20.6" />
        <path d="M13.3 17.6 12.4 20.6" />
        <path d="M17.4 17.6 16.5 20.6" />
      </g>
    </>
  );
}

/** 小雪花：三条线交叉成六向 */
function Flake({ x, y }: { x: number; y: number }) {
  const arm = 'M0 -1.7V1.7';
  return (
    <g transform={`translate(${x} ${y})`} stroke={SNOW} strokeWidth="1.25" strokeLinecap="round">
      <path d={arm} />
      <path d={arm} transform="rotate(60)" />
      <path d={arm} transform="rotate(120)" />
    </g>
  );
}

function Snow() {
  return (
    <>
      <Cloud dy={-0.9} />
      <Flake x={9} y={19.6} />
      <Flake x={13.3} y={19.6} />
      <Flake x={17.6} y={19.6} />
    </>
  );
}

function Fog() {
  return (
    <>
      <Cloud dy={-0.9} />
      <g stroke={FOG} strokeWidth="1.8" strokeLinecap="round">
        <path d="M5 18.8h11.5" />
        <path d="M7.5 21.4h11" />
      </g>
    </>
  );
}

function Storm() {
  return (
    <>
      <Cloud dy={-0.9} />
      <polygon
        points="12.7,16.2 9.9,20.4 12.4,20.4 11.3,23.4 15.1,19 12.6,19 13.7,16.2"
        fill={BOLT}
      />
    </>
  );
}

/** 灵动岛上使用的实心天气图标；只有晴天区分昼夜 */
export function WeatherGlyph({
  kind,
  isDay = true,
  size,
}: {
  kind: WeatherKind;
  isDay?: boolean;
  size: number;
}) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="shrink-0" aria-hidden="true">
      {kind === 'clear' ? (isDay ? <Sun /> : <Moon />) : null}
      {kind === 'cloud' ? <Cloud dy={0.6} /> : null}
      {kind === 'rain' ? <Rain /> : null}
      {kind === 'snow' ? <Snow /> : null}
      {kind === 'fog' ? <Fog /> : null}
      {kind === 'storm' ? <Storm /> : null}
    </svg>
  );
}
