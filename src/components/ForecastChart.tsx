import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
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

export interface Row {
  ts: number;
  [key: string]: number | null | boolean | string;
}

export interface Series {
  key: string;
  name: string;
  color: string;
  kind: 'line' | 'area' | 'step';
  unit: string;
  dashed?: boolean;
  width?: number;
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
  yDomain?: [number | 'auto' | 'dataMin' | 'dataMax', number | 'auto' | 'dataMin' | 'dataMax'];
  yUnit?: string;
  markers?: Marker[];
  /** First forecast hour; earlier rows are observed. */
  nowTs?: number;
  /** First hour of the NBM extended outlook. */
  extTs?: number;
}

export default function ForecastChart({ title, rows, series, tz, midnights, nights, palette, height = 220, yDomain, yUnit = '', markers = [], nowTs, extTs }: Props) {
  const first = rows[0]?.ts ?? 0;
  const last = rows[rows.length - 1]?.ts ?? 0;

  return (
    <section className="chart">
      <h3>{title}</h3>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={rows} syncId="forecast" margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          {nights.map(([a, b]) => (
            <ReferenceArea key={a} x1={Math.max(a, first)} x2={Math.min(b, last)} fill={palette.night} stroke="none" ifOverflow="hidden" />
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
            domain={[first, last]}
            ticks={midnights}
            tickFormatter={(t: number) => `${weekday(t, tz)} ${monthDay(t, tz)}`}
            tick={{ fill: palette.axis, fontSize: 12 }}
            stroke={palette.grid}
          />
          <YAxis
            domain={yDomain ?? ['auto', 'auto']}
            tick={{ fill: palette.axis, fontSize: 12 }}
            tickFormatter={(v: number) => `${v}${yUnit}`}
            stroke={palette.grid}
            width={44}
            allowDecimals={false}
          />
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
          <Legend
            iconType="plainline"
            itemSorter={null}
            wrapperStyle={{ fontSize: 13 }}
            formatter={(value: string) => <span style={{ color: palette.axis }}>{value}</span>}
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
    </section>
  );
}
