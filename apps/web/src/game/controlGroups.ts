export interface ControlGroupKey {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly repeat: boolean;
}

export interface ControlGroupIntent {
  readonly group: number;
  readonly mode: "assign" | "recall";
}

export function parseControlGroupKey(event: ControlGroupKey): ControlGroupIntent | null {
  if (event.repeat || event.altKey || event.metaKey || !/^[1-9]$/.test(event.key)) return null;
  return {
    group: Number(event.key),
    mode: event.ctrlKey ? "assign" : "recall",
  };
}
