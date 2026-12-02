// SPDX-License-Identifier: AGPL-3.0-or-later
import type { BarSeriesOption, PieSeriesOption } from 'echarts/charts';
import { compact, hourChartOptions, mixChartOptions } from './chart-options';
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

  it('shortens axis labels', () => {
    expect(compact(950)).toBe('950');
    expect(compact(1200)).toBe('1.2k');
    expect(compact(3500000)).toBe('3.5M');
    expect(compact(2000000000)).toBe('2B');
  });
});
