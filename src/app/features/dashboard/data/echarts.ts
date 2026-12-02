// SPDX-License-Identifier: AGPL-3.0-or-later
// Tree-shaken ECharts: only the charts and components the dashboard uses (registered once, in the lazy chunk).
import { BarChart, PieChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';

echarts.use([BarChart, PieChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

export { echarts };
