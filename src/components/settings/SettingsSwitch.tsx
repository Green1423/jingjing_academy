import * as Switch from '@radix-ui/react-switch';

interface SettingsSwitchProps {
  'aria-labelledby': string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function SettingsSwitch(props: SettingsSwitchProps) {
  return (
    <Switch.Root
      {...props}
      className="relative h-6 w-10 shrink-0 rounded-full border-2 border-[var(--md-sys-color-outline)] bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:border-[var(--md-sys-color-primary)] data-[state=checked]:bg-[var(--md-sys-color-primary)]"
    >
      <Switch.Thumb className="jj-switch-thumb block h-4 w-4 rounded-full bg-[var(--md-sys-color-on-surface-variant)] data-[state=checked]:bg-[var(--md-sys-color-on-primary)]" />
    </Switch.Root>
  );
}
