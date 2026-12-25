import type { ChartCategoryOption } from './chartTemplates.ts';
import { CHART_CATEGORY_CARTESIAN_GROUPS } from './chartCategoryCatalog.cartesian.ts';
import { CHART_CATEGORY_PROPORTION_GROUPS } from './chartCategoryCatalog.proportion.ts';
import { CHART_CATEGORY_RELATIONSHIP_GROUPS } from './chartCategoryCatalog.relationships.ts';
import { CHART_CATEGORY_ADVANCED_GROUPS } from './chartCategoryCatalog.advanced.ts';

/* Ordered by the chart builder's major-family menu. */
export const CHART_CATEGORIES: ChartCategoryOption[] = [
  ...CHART_CATEGORY_CARTESIAN_GROUPS,
  ...CHART_CATEGORY_PROPORTION_GROUPS,
  ...CHART_CATEGORY_RELATIONSHIP_GROUPS,
  ...CHART_CATEGORY_ADVANCED_GROUPS,
];
