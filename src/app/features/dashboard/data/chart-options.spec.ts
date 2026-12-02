// SPDX-License-Identifier: AGPL-3.0-or-later
import type { BarSeriesOption, PieSeriesOption } from 'echarts/charts';
import { compact, escapeHtml, hourChartOptions, mixChartOptions } from './chart-options';
import { ChartPalette } from './chart-theme';

const P: ChartPalette = {
  text: '#111',
  muted: '#666',
  border: '#ddd',
  surface: '#fff',
  series: ['#10b981', '#0ea5e9'],
};
const money = (n: number) => `$${n}`;

describe('chart options', () => {
  it('plots net sales per hour as bars with the first series color', () => {
    const o = hourChartOptions(
      { labels: ['00', '01'], net: [0, 1500], count: [0, 2] },
      P,
      'Ventas',
      money,
    );
    const [bar] = o.series as BarSeriesOption[];
    expect(bar.type).toBe('bar');
    expect(bar.name).toBe('Ventas');
    expect(bar.data).toEqual([0, 1500]);
    expect((bar.itemStyle as { color: string }).color).toBe('#10b981');
    expect(o.xAxis).toMatchObject({ data: ['00', '01'] });
  });

  it('builds a doughnut with one slice per payment method', () => {
    const o = mixChartOptions({ labels: ['Efectivo', 'Tarjeta'], amounts: [70, 30] }, P, money);
    const [pie] = o.series as PieSeriesOption[];
    expect(pie.type).toBe('pie');
    expect(pie.data).toEqual([
      { name: 'Efectivo', value: 70 },
      { name: 'Tarjeta', value: 30 },
    ]);
    expect(o['color']).toEqual(P.series);
  });

  it('keeps zero in range and extends the axis below it for negative hours', () => {
    const o = hourChartOptions(
      { labels: ['00', '01'], net: [-200, 1500], count: [1, 2] },
      P,
      'Ventas',
      money,
    );
    expect((o.series as BarSeriesOption[])[0].data).toEqual([-200, 1500]);
    const min = (o.yAxis as { min: (e: { min: number; max: number }) => number }).min;
    expect(min({ min: -200, max: 1500 })).toBe(-200);
    expect(min({ min: 300, max: 1500 })).toBe(0);
  });

  it('escapes the payment method name in the HTML tooltip', () => {
    const o = mixChartOptions(
      { labels: ['<img src=x onerror=alert(1)>'], amounts: [10] },
      P,
      money,
    );
    const formatter = (o.tooltip as { formatter: (p: object) => string }).formatter;
    const html = formatter({
      marker: '<span class="m"></span>',
      name: '<img src=x onerror=alert(1)>',
      value: 10,
      percent: 100,
    });
    expect(html).toBe('<span class="m"></span>&lt;img src=x onerror=alert(1)&gt;: $10 (100%)');
    expect(escapeHtml(`a&b"c'd`)).toBe('a&amp;b&quot;c&#39;d');
  });

  it('shortens axis labels', () => {
    expect(compact(950)).toBe('950');
    expect(compact(1200)).toBe('1.2k');
    expect(compact(3500000)).toBe('3.5M');
    expect(compact(2000000000)).toBe('2B');
  });
});
