// SPDX-License-Identifier: AGPL-3.0-or-later
import type { BarSeriesOption, PieSeriesOption } from 'echarts/charts';
import type {
  GridComponentOption,
  LegendComponentOption,
  TooltipComponentOption,
} from 'echarts/components';
import type { ComposeOption } from 'echarts/core';
import { ChartPalette } from './chart-theme';
import { HourSeries, MixSeries } from './dashboard-math';

export type DashboardChartOption = ComposeOption<
  | BarSeriesOption
  | PieSeriesOption
  | GridComponentOption
  | LegendComponentOption
  | TooltipComponentOption
>;

/** Formats a plotted amount for tooltips and the axis (money shown in the page itself comes from strings). */
export type MoneyFormat = (n: number) => string;

const tooltipStyle = (p: ChartPalette): TooltipComponentOption => ({
  backgroundColor: p.surface,
  borderColor: p.border,
  textStyle: { color: p.text },
});

/** Net sales per hour of the day (bars). */
export function hourChartOptions(
  s: HourSeries,
  p: ChartPalette,
  seriesName: string,
  money: MoneyFormat,
): DashboardChartOption {
  return {
    animationDuration: 300,
    grid: { left: 8, right: 8, top: 16, bottom: 8, containLabel: true },
    tooltip: {
      ...tooltipStyle(p),
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (v) => money(Number(v ?? 0)),
    },
    xAxis: {
      type: 'category',
      data: s.labels,
      axisLabel: { color: p.muted },
      axisLine: { lineStyle: { color: p.border } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      // Zero always in range; extends below it when an hour nets negative (e.g. refunds).
      min: (extent: { min: number }) => Math.min(0, extent.min),
      axisLabel: { color: p.muted, formatter: (v: number) => compact(v) },
      splitLine: { lineStyle: { color: p.border } },
    },
    series: [
      {
        type: 'bar',
        name: seriesName,
        data: s.net,
        itemStyle: { color: p.series[0], borderRadius: [3, 3, 0, 0] },
        barMaxWidth: 28,
      },
    ],
  };
}

/** Share of each payment method (doughnut). */
export function mixChartOptions(
  s: MixSeries,
  p: ChartPalette,
  money: MoneyFormat,
): DashboardChartOption {
  return {
    animationDuration: 300,
    color: p.series,
    tooltip: {
      ...tooltipStyle(p),
      trigger: 'item',
      formatter: (params) => {
        const item = Array.isArray(params) ? params[0] : params;
        // The tooltip renders HTML: the method name is user-defined, so it is escaped.
        return `${item.marker ?? ''}${escapeHtml(String(item.name ?? ''))}: ${money(Number(item.value ?? 0))} (${item.percent ?? 0}%)`;
      },
    },
    legend: { bottom: 0, textStyle: { color: p.text }, icon: 'circle' },
    series: [
      {
        type: 'pie',
        radius: ['50%', '75%'],
        center: ['50%', '42%'],
        avoidLabelOverlap: true,
        label: { show: false },
        itemStyle: { borderColor: p.surface, borderWidth: 2 },
        data: s.labels.map((name, i) => ({ name, value: s.amounts[i] })),
      },
    ],
  };
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text interpolated into the HTML that the ECharts tooltip renders. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/** Short axis labels: 1200 -> 1.2k, 3500000 -> 3.5M. */
export function compact(n: number): string {
  const abs = Math.abs(n);
  const fmt = (x: number, unit: string) => `${Number(x.toFixed(1))}${unit}`;
  if (abs >= 1e9) return fmt(n / 1e9, 'B');
  if (abs >= 1e6) return fmt(n / 1e6, 'M');
  if (abs >= 1e3) return fmt(n / 1e3, 'k');
  return String(n);
}
