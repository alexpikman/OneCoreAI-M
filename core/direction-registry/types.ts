export type TargetService = 'main' | 'hub' | 'builder' | 'runtime';

export type DirectionRouteMap = Readonly<Record<string, TargetService>>;

export interface DirectionEntry {
  readonly direction: string;
  readonly targetService: TargetService;
}
