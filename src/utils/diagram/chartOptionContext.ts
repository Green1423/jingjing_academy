import type { ChartSpec } from '../chartTemplates.ts';

/** Data shared by the chart-family option builders. */
export interface ChartOptionSeries {
  name: string;
  data: any[];
}

export interface ChartOptionContext {
  spec: ChartSpec;
  type: ChartSpec['type'];
  variant: string;
  secondaryColor: string;
  tertiaryColor: string;
  neutral: string;
  colorAt: (index: number) => string;
  labels: string[];
  series: ChartOptionSeries[];
  shownSeries: ChartOptionSeries[];
  showLegend: boolean;
  common: any;
  axis: any;
  grid: any;
  assertVariant: (allowed: string[]) => void;
  textColor: string;
  borderColor: string;
  accentColor: string;
}
