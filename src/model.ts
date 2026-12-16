import type { SubscriptionPlan, ClientSubscription } from "./subscriptions";
import type {
  Client,
  Calculator,
  CalculationSnapshot,
  RowCalculation,
} from "./intensity";
export const tagCategories = [
  "muscle",
  "movement",
  "equipment",
  "category",
  "custom",
] as const;
export type Tag = {
  id: string;
  name: string;
  category: (typeof tagCategories)[number];
};
export type ExerciseTag = {
  tag_id: string;
  role: "primary" | "secondary" | null;
};
export type Classification = {
  id: string;
  name: string;
  group: string;
  color?: string;
  group_name?: string;
  active: boolean;
};
export type ClassificationGroup = { id: string; name: string; active: boolean };
export type ProgramTag = {
  id: string;
  name: string;
  number: number;
  active: boolean;
};
export type RowTag = Pick<ProgramTag, "id" | "name" | "number">;
export type Exercise = {
  classification_id?: string | null;
  id: string;
  name: string;
  source_id: string | null;
  tags: ExerciseTag[];
};
export type Folder = {
  client_id?: string; // Absent only in legacy backups.
  id: string;
  name: string;
  parent_id: string | null;
  updated_at: string;
};
export type ProgramRow = {
  calculation?: RowCalculation;
  execution?: import("./program-execution").Execution;
  id: string;
  exercise_id: string | null;
  exercise_name: string;
  classification_id: string | null;
  classification_name: string;
  classification_color?: string | null;
  classification_group_name?: string | null;
  role_tag?: RowTag | null;
  classification_group: Classification["group"] | null;
  sets: number | null;
  reps: number | null;
  intensity: string;
  notes: string;
};
export type ProgramSession = {
  id: string;
  name: string;
  rows: ProgramRow[];
  day_index?: number | null;
};
export type ProgramWeek = {
  id: string;
  name: string;
  sessions: ProgramSession[];
};
export type Program = {
  start_date?: string | null;
  client_id?: string | null;
  calculation?: CalculationSnapshot;
  id: string;
  name: string;
  folder_id: string | null;
  updated_at: string;
  weeks: ProgramWeek[];
};
export type Snapshot = {
  subscriptionPlans?: SubscriptionPlan[];
  clientSubscriptions?: ClientSubscription[];
  intensityConversion?: import("./intensity-migration").IntensityConversionReport;
  clients?: Client[];
  calculator?: Calculator;
  classifications: Classification[];
  classificationGroups?: ClassificationGroup[];
  programTags?: ProgramTag[];
  exercises: Exercise[];
  tags: Tag[];
  folders: Folder[];
  programs: Program[];
};
export type RestorePreview = {
  appointments: number;
  subscriptionPlans: number;
  clientSubscriptions: number;
  token: string;
  exercises: number;
  tags: number;
  folders: number;
  programs: number;
  version: number;
  excludedPrograms: number;
  intensityConversion?: import("./intensity-migration").IntensityConversionReport;
};
export type Requests = import("./appointments").CalendarRequests & {
  saveSubscriptionPlan: { input: SubscriptionPlan; output: Snapshot };
  saveClientSubscription: {
    input: { period: ClientSubscription; editing: boolean };
    output: Snapshot;
  };
  deleteClientSubscription: {
    input: { id: string; clientId: string };
    output: Snapshot;
  };
  seedDemoClient: {
    input: import("./demo-data").DemoOptions;
    output: import("./demo-data").DemoResult;
  };
  saveBodyMeasurement: {
    input: {
      clientId: string;
      measurement: import("./body-measurements").BodyMeasurement;
      editing: boolean;
    };
    output: Snapshot;
  };
  deleteBodyMeasurement: {
    input: { clientId: string; id: string };
    output: Snapshot;
  };
  prepareProgramMaximum: {
    input: import("./program-maximum").MaximumRequest;
    output: import("./program-maximum").MaximumPreview;
  };
  confirmProgramMaximum: {
    input: { token: string };
    output: { program: Program; client: Client };
  };
  prepareClientRm: {
    input: import("./client-rm").RmChange;
    output: import("./client-rm").RmPreview;
  };
  confirmClientRm: { input: { token: string }; output: Snapshot };
  refreshClientPrograms: {
    input: { clientId: string; programIds: string[] };
    output: Snapshot;
  };
  saveClient: { input: Client; output: Snapshot };
  saveCalculator: { input: Calculator; output: Snapshot };
  saveClassificationGroup: { input: ClassificationGroup; output: Snapshot };
  saveProgramTag: { input: ProgramTag; output: Snapshot };
  saveClassification: { input: Classification; output: Snapshot };
  resetPrograms: { input: undefined; output: Snapshot };
  clearPrograms: { input: undefined; output: Snapshot };
  init: { input: undefined; output: Snapshot };
  snapshot: { input: undefined; output: Snapshot };
  saveExercise: {
    input: Omit<Exercise, "source_id"> & { maximumReference?: string | null };
    output: void;
  };
  saveTag: { input: Tag; output: Tag };
  saveFolder: { input: Folder; output: Snapshot };
  deleteFolder: { input: { id: string; clientId: string }; output: Snapshot };
  getProgram: { input: { id: string; clientId: string }; output: Program };
  saveProgram: { input: Program; output: Program };
  deleteProgram: { input: { id: string; clientId: string }; output: Snapshot };
  export: { input: undefined; output: Uint8Array };
  exportPrevious: { input: undefined; output: Uint8Array };
  inspectBackup: { input: Uint8Array; output: RestorePreview };
  restore: { input: string; output: Snapshot };
};
export type Request = {
  [K in keyof Requests]: { id: number; action: K; input: Requests[K]["input"] };
}[keyof Requests];
export type Response = {
  id: number;
  data?: unknown;
  error?: { code: string; message: string };
};
