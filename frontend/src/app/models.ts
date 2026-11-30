export interface MeasurementPoint {
  time: number | null;
  resistance?: number | null;
  temperature?: number | null;
  current?: number | null;
  voltage?: number | null;
}

export interface MeasurementStatus {
  running: boolean;
  preview?: boolean;
  time: number | null;
  resistance?: number | null;
  temperature?: number | null;
  current?: number | null;
  voltage?: number | null;
  points: MeasurementPoint[];
}

export interface AppStatus {
  thermometer: MeasurementStatus;
  current: MeasurementStatus;
  combined: boolean;
  logs: { time: string; level: string; message: string }[];
}

export interface Probe {
  R0: number;
  TCR: number;
}

export interface PlotSummary {
  average_amplitude: number | null;
  average_rise_time: number | null;
  average_fall_time: number | null;
  sample_count: number;
}

export interface PlotResult {
  time: number[];
  series: Record<string, (number | null)[]>;
  transitions: number[];
  transition_marks: number[];
  summary: PlotSummary;
}

export interface AnalysisResult extends PlotSummary {
  filename: string;
}

export interface CycleStep {
  current: number;
  duration: number;
  digital_io: 'low' | 'high';
}

export type Settings = Record<string, string | number | boolean | CycleStep[]>;
export type Tooltips = Record<string, string>;
export type ViewName = 'station' | 'plotter' | 'recalibration' | 'settings';
