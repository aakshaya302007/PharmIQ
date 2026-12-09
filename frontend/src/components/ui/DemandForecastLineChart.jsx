import React from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

/**
 * Shared Recharts line chart displaying trailing historical consumption alongside predicted demand.
 */
export function DemandForecastLineChart({
  data,
  historicalName = 'Historical Consumption',
  forecastName = 'Predicted Demand',
  yAxisWidth = 48,
  containerClassName = 'h-52 w-full',
  margin = { top: 8, right: 12, left: 0, bottom: 0 },
  xAxisStroke = '#E2E8F0',
  yAxisLine = false,
  legendFontSize = '12px',
  legendPaddingTop = '6px',
  showAxisLine = true,
  forecastDashArray = '5 4',
  connectHistoricalNulls = false,
  connectForecastNulls = true,
  tooltipFontSize = '12px',
}) {
  return (
    <div className={containerClassName}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={margin}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: '#475569' }}
            tickLine={false}
            axisLine={showAxisLine ? { stroke: xAxisStroke } : true}
            tickFormatter={(v) => String(v).slice(5)}
          />
          <YAxis
            tick={{ fontSize: 11, fill: '#475569' }}
            tickLine={false}
            axisLine={yAxisLine}
            width={yAxisWidth}
          />
          <Tooltip
            contentStyle={{
              fontSize: tooltipFontSize,
              borderRadius: '6px',
              borderColor: '#E2E8F0',
            }}
          />
          <Legend wrapperStyle={{ fontSize: legendFontSize, paddingTop: legendPaddingTop }} />
          <Line
            type="monotone"
            dataKey="historical"
            name={historicalName}
            stroke="#0D9488"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            connectNulls={connectHistoricalNulls}
          />
          <Line
            type="monotone"
            dataKey="forecast"
            name={forecastName}
            stroke="#2563EB"
            strokeWidth={2}
            strokeDasharray={forecastDashArray}
            dot={false}
            isAnimationActive={false}
            connectNulls={connectForecastNulls}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
