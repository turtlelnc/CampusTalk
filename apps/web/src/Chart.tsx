import { tr } from "./i18n";
import { useId, useState } from "react";
import type { Props } from "./Views";
const colors = ["#0b9984", "#6990cf", "#efac58", "#9e86cb", "#d66874"];
export function Chart({ view, rows }: Props) {
  const [hover, pick] = useState<number>();
  const uid = useId();
  const [a, b] = view.columns;
  const values = rows.map((r) => r.values[b?.field_id]);
  if (
    !a ||
    !b ||
    rows.some((r) => r.values[a.field_id] == null) ||
    !values.every((n) => typeof n === "number") ||
    !view.chart_type
  )
    return <p>{tr("图表字段不匹配")}</p>;
  const labels = rows.map((r) => String(r.values[a.field_id]));
  const total = values.reduce((x, y) => x + y, 0);
  const pie = view.chart_type === "pie",
    bar = view.chart_type === "bar";
  if (pie && (total <= 0 || values.some((n) => n < 0)))
    return <p>{tr("占比数据无效")}</p>;
  const low = values.reduce((a, b) => Math.min(a, b), 0),
    high = values.reduce((a, b) => Math.max(a, b), view.unit === "%" ? 100 : 1);
  const x = (i: number) =>
    bar || values.length === 1
      ? ((i + 0.5) * 500) / values.length
      : (i * 500) / (values.length - 1);
  const y = (v: number) => 155 - ((v - low) * 150) / (high - low);
  const path = values
    .map((v, i) => (i ? "L" : "M") + x(i) + " " + y(v))
    .join(" ");
  if (!Number.isFinite(high - low) || !Number.isFinite(total))
    return <p>{tr("数值超出图表范围")}</p>;
  const fmt = (n: number) => Number(n.toFixed(2)) + (view.unit ?? "");
  return (
    <div className="plot">
      {pie ? (
        <div className="pie">
          <svg viewBox="0 0 42 42">
            {values.map((v, i) => (
              <circle
                key={i}
                cx="21"
                cy="21"
                r="15.91549"
                fill="none"
                stroke={colors[i % 5]}
                strokeWidth="9"
                strokeDasharray={(100 * v) / total + " 100"}
                strokeDashoffset={
                  (-100 * values.slice(0, i).reduce((a, b) => a + b, 0)) / total
                }
              />
            ))}
          </svg>
          <div>
            {values.map((v, i) => (
              <div key={i}>
                <i style={{ background: colors[i % 5] }} />
                {labels[i]} · {fmt(v)}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="graph" onMouseLeave={() => pick(undefined)}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              className="gridline"
              style={{ top: (5 + i * 37.5) / 1.6 + "%" }}
              key={i}
            >
              <span>{fmt(high - ((high - low) * i) / 4)}</span>
            </div>
          ))}
          <svg
            viewBox="0 0 500 160"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={uid} x2="0" y2="1">
                <stop stopColor="#18b598" stopOpacity=".23" />
                <stop offset="1" stopColor="#18b598" stopOpacity=".015" />
              </linearGradient>
            </defs>
            {bar ? (
              values.map((v, i) => (
                <rect
                  key={i}
                  x={x(i) - 145 / values.length}
                  y={Math.min(y(0), y(v))}
                  width={290 / values.length}
                  height={Math.abs(y(v) - y(0))}
                  rx={3}
                  fill={colors[0]}
                />
              ))
            ) : (
              <>
                <path
                  d={path + " L500 155 L0 155Z"}
                  fill={"url(#" + uid + ")"}
                />
                <path
                  d={path}
                  fill="none"
                  stroke={colors[0]}
                  strokeWidth="2.8"
                  vectorEffect="non-scaling-stroke"
                />
              </>
            )}
          </svg>
          {values.map((v, i) => (
            <div key={i} className="point" style={{ left: x(i) / 5 + "%" }}>
              <span
                tabIndex={0}
                aria-label={labels[i] + " " + fmt(v)}
                onFocus={() => pick(i)}
                onBlur={() => pick(undefined)}
                onMouseEnter={() => pick(i)}
                style={{ top: y(v) / 1.6 + "%" }}
              >
                {hover === i && <b>{fmt(v)}</b>}
              </span>
              {(i === values.length - 1 ||
                (i % Math.ceil(values.length / 5) === 0 &&
                  i < values.length - Math.ceil(values.length / 5))) && (
                <small>{labels[i]}</small>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
