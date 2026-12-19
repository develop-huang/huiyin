import { Button } from "@astryxdesign/core/Button";

export function Action({
  label,
  run,
  primary = false,
  submit = false,
}: {
  label: string;
  run?: () => void;
  primary?: boolean;
  submit?: boolean;
}) {
  return (
    <Button
      className={primary ? "ui-action ui-primary" : "ui-action"}
      label={label}
      variant={primary ? "primary" : "secondary"}
      size="lg"
      type={submit ? "submit" : "button"}
      onClick={run}
    />
  );
}
