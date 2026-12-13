import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Palette } from '../palette';
import { fullTime, monthDay, weekday } from '../time';
import HScroll, { DAY_PX } from './HScroll';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const MARGIN_TOP = 18; // room for marker labels
const X_AXIS_H = 30;

export interface Row {
  ts: number;
  [key: string]: number | null | boolean | string | undefined;
}

export interface Series {
  key: string;
  name: string;
  color: string;
  kind: 'line' | 'area' | 'step';
  unit: string;
  dashed?: boolean;
  width?: number;
  /** Areas sharing a stack id pile on top of each other. */
  stack?: string;
}

export interface Marker {
  ts: number;
  value: number;
  color: string;
}

interface Props {
  title: string;
  rows: Row[];
  series: Series[];
  tz: string;
  midnights: number[];
  nights: [number, number][];
  palette: Palette;
  height?: number;
  /** Fixed axis ends; omitted ends fit the data. */
  yMin?: number;
  yMax?: number;
  yUnit?: string;
  markers?: Marker[];
  /** First forecast hour; earlier rows are observed. */
  nowTs?: number;
  /** First hour of the NBM extended outlook. */
  extTs?: number;
}

/** Round axis bounds and evenly spaced ticks (~5) covering the values. */
function niceScale(values: number[], yMin?: number, yMax?: number) {
  let lo = yMin ?? Math.min(...values);
  let hi = yMax ?? Math.max(...values);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) [lo, hi] = [0, 1];
  const raw = (hi - lo || 1) / 6;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  if (yMin == null) lo = Math.floor(lo / step) * step;
  if (yMax == null) hi = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 1000; v += step) ticks.push(Math.round(v * 100) / 100);
  return { lo, hi, ticks };
}

export default function ForecastChart(props: Props) {
  const { title, rows, series, tz, midnights, nights, palette, height = 220, yMin, yMax, yUnit = '', markers = [], nowTs, extTs } = props;
  const first = rows[0]?.ts ?? 0;
  const days = Math.max(1, Math.round(rows.length / 24));
  const end = first + days * DAY; // whole days, so each day spans exactly DAY_PX
  const values = rows.flatMap((r) => series.map((s) => r[s.key])).filter((v): v is number => typeof v === 'number');
  const { lo, hi, ticks } = niceScale(values, yMin, yMax);
  const plotH = height - MARGIN_TOP - X_AXIS_H;
  const yPos = (v: number) => MARGIN_TOP + (1 - (v - lo) / (hi - lo)) * plotH;

  return (
    <section className="chart">
      <div className="chart-head">
        <h3>{title}</h3>
        <ul className="legend">
          {series.map((s) => (
            <li key={s.key}>
              <svg width="18" height="8" aria-hidden="true">
                <line x1="1" y1="4" x2="17" y2="4" stroke={s.color} strokeWidth={s.kind === 'area' ? 6 : 2.5} strokeDasharray={s.dashed ? '4 3' : undefined} />
              </svg>
              {s.name}
            </li>
          ))}
        </ul>
      </div>
      <div className="chart-body">
        {/* Pinned y-axis: stays put while the plot scrolls. */}
        <div className="y-axis" style={{ height }} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ top: yPos(t) }}>
              {t}
              {yUnit}
            </span>
          ))}
        </div>
        <HScroll className="chart-scroll">
          <div style={{ width: days * DAY_PX }}>
            <ResponsiveContainer width="100%" height={height}>
              <ComposedChart data={rows} syncId="forecast" margin={{ top: MARGIN_TOP, right: 0, bottom: 0, left: 0 }}>
                {nights.map(([a, b]) => (
                  <ReferenceArea key={a} x1={Math.max(a, first)} x2={Math.min(b, end)} fill={palette.night} stroke="none" ifOverflow="hidden" />
                ))}
                <CartesianGrid vertical={false} stroke={palette.grid} />
                {midnights.map((m) => (
                  <ReferenceLine key={m} x={m} stroke={palette.midnight} />
                ))}
                {nowTs != null && nowTs > first && (
                  <ReferenceLine
                    x={nowTs}
                    stroke={palette.text}
                    strokeWidth={2}
                    strokeDasharray="2 3"
                    label={{ value: 'now', position: 'insideTopLeft', fill: palette.text, fontSize: 11, fontWeight: 700 }}
                  />
                )}
                {extTs != null && (
                  <ReferenceLine
                    x={extTs}
                    stroke={palette.axis}
                    strokeWidth={2}
                    strokeDasharray="2 3"
                    label={{ value: 'extended outlook →', position: 'insideTopLeft', fill: palette.axis, fontSize: 11, fontWeight: 700 }}
                  />
                )}
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={[first, end]}
                  ticks={[first, ...midnights.filter((m) => m > first)]}
                  tickFormatter={(t: number) => `${weekday(t, tz)} ${monthDay(t, tz)}`}
                  tick={{ fill: palette.axis, fontSize: 12, textAnchor: 'start', dx: 6 }}
                  stroke={palette.grid}
                  height={X_AXIS_H}
                  interval={0}
                  allowDataOverflow
                />
                <YAxis hide domain={[lo, hi]} ticks={ticks} allowDataOverflow />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ stroke: palette.axis, strokeWidth: 1 }}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <div className="tooltip">
                        <div className="tooltip-time">
                          {fullTime(Number(label), tz)}
                          {payload[0].payload.obs && <span className="obs-tag">observed</span>}
                          {payload[0].payload.ext && <span className="obs-tag">extended</span>}
                        </div>
                        {series.map((s) => {
                          const v = payload[0].payload[s.key];
                          return (
                            <div key={s.key} className="tooltip-row">
                              <span className="swatch" style={{ background: s.color }} />
                              <span>{s.name}</span>
                              <strong>{v == null ? '–' : `${v}${s.unit}`}</strong>
                            </div>
                          );
                        })}
                      </div>
                    ) : null
                  }
                />
                {series.map((s) =>
                  s.kind === 'line' ? (
                    <Line
                      key={s.key}
                      dataKey={s.key}
                      name={s.name}
                      stroke={s.color}
                      strokeWidth={s.width ?? 2}
                      strokeDasharray={s.dashed ? '4 3' : undefined}
                      dot={false}
                      activeDot={{ r: 4 }}
                      type="monotone"
                      connectNulls
                      isAnimationActive={false}
                    />
                  ) : (
                    <Area
                      key={s.key}
                      dataKey={s.key}
                      name={s.name}
                      stroke={s.color}
                      fill={s.color}
                      fillOpacity={s.kind === 'step' ? 0.35 : 0.5}
                      strokeWidth={s.kind === 'step' ? 1.5 : 0}
                      type={s.kind === 'step' ? 'stepAfter' : 'monotone'}
                      stackId={s.stack}
                      connectNulls
                      isAnimationActive={false}
                    />
                  ),
                )}
                {markers.map((m) => (
                  <ReferenceDot
                    key={m.ts}
                    x={m.ts}
                    y={m.value}
                    r={5}
                    fill={m.color}
                    stroke={palette.surface}
                    strokeWidth={2}
                    label={{ value: m.value, position: 'top', fill: palette.text, fontSize: 12, fontWeight: 700 }}
                  />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </HScroll>
      </div>
    </section>
  );
}
