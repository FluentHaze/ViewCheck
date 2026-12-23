export type Viewport = { width: number; height: number; label: string };
export type Issue = { kind: string; message: string; target?: string };
export type Result = {
  url: string;
  finalUrl?: string;
  viewport: Viewport;
  status: "success" | "failed" | "cancelled";
  title?: string;
  error?: string;
  httpStatus?: number | null;
  issues: Issue[];
};
export type Run = {
  id: string;
  projectId: string;
  url: string;
  createdAt: string;
  status: "running" | "complete" | "partial" | "failed" | "cancelled";
  viewports: Viewport[];
  results: Result[];
};
export type Project = {
  id: string;
  name: string;
  url: string;
  viewports: Viewport[];
  baselineId: string | null;
  createdAt: string;
};
export type Draft = {
  id?: string;
  name: string;
  url: string;
  viewports: Viewport[];
};
export type State = {
  version: number;
  projects: Project[];
  runs: Run[];
  guideDismissed?: boolean;
};
export type UpdateState = {
  currentVersion: string;
  status:
    | "idle"
    | "manual"
    | "checking"
    | "latest"
    | "available"
    | "downloading"
    | "downloaded"
    | "installing"
    | "error";
  platform: string;
  version?: string;
  percent?: number;
  error?: string;
};
export type Progress = {
  runId: string;
  done: number;
  total: number;
  viewport: string | null;
  status: string;
};
export type Diff = {
  percent: number;
  pixels: number;
  total: number;
  image: string;
};
declare global {
  interface Window {
    viewcheck: {
      state(): Promise<State>;
      guideComplete(): Promise<boolean>;
      updateState(): Promise<UpdateState>;
      updateAction(
        action: "check" | "download" | "install" | "manual",
      ): Promise<UpdateState>;
      onUpdate(cb: (s: UpdateState) => void): () => void;
      saveProject(p: Draft): Promise<string>;
      run(id: string): Promise<string>;
      cancel(): Promise<boolean>;
      baseline(p: string, r: string): Promise<boolean>;
      image(r: string, v: string): Promise<string>;
      compare(r: string, b: string, v: string): Promise<Diff | null>;
      export(r: string, b: string | null): Promise<string | null>;
      onProgress(cb: (p: Progress) => void): () => void;
    };
  }
}
