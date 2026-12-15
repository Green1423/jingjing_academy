import type { FC } from 'react';
import {
  BuiltInProvidersSection,
  type BuiltInProvidersSectionProps,
} from './BuiltInProvidersSection';
import {
  CustomProvidersSection,
  type CustomProvidersSectionProps,
} from './CustomProvidersSection';
import { DefaultModelSection, type DefaultModelSectionProps } from './DefaultModelSection';

export type ModelTabProps = BuiltInProvidersSectionProps &
  CustomProvidersSectionProps &
  DefaultModelSectionProps;

export const ModelTab: FC<ModelTabProps> = (props) => (
  <>
    <div className="space-y-3">
      <BuiltInProvidersSection {...props} />
      <CustomProvidersSection {...props} />
    </div>

    <DefaultModelSection {...props} />
  </>
);
