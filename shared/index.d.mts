/** Shared v1 boundary types. Runtime JSON Schema remains authoritative. */
export type TaskState = '未着手' | '対応中' | '返答待ち' | '完了' | '対象外';
export type EditableField = 'state' | 'summary' | 'next' | 'owner' | 'waiting' | 'due';
export interface User {uid: string; displayName: string; role: 'editor' | 'viewer'}
export interface Task {
  id: string; tournamentId: string; name: string; state: TaskState;
  summary: string; next: string; owner: string; waiting: string; due: string;
  dependsOn: string[]; updated: string; version: string;
  source: 'manual' | 'participation'; editableFields: EditableField[];
}
export interface Tournament {id: string; name: string; date: string; place: string; tasks: Task[]}
export interface TaskRef {tournamentId: string; taskId: string}
export interface PatchRequest {version: string; changes: Partial<Pick<Task, EditableField>>}
export interface DashboardData {user: User; tournaments: Tournament[]}
export interface PatchData {task: Task; changed: boolean; stateChanged: boolean}
export type ApiBody<T> = {ok: true; data: T} | {ok: false; error: {code: string; message: string}};
export interface ApiResult<T> {status: number; headers: Record<string, string>; body: ApiBody<T>}
export interface DashboardApi {
  loadDashboard(): Promise<ApiResult<DashboardData>>;
  updateTask(reference: TaskRef, request: PatchRequest): Promise<ApiResult<PatchData>>;
}
export interface DashboardMock extends DashboardApi {
  setSession(session: {user: User | null; allowed?: boolean}): void;
  failNext(operation: 'loadDashboard' | 'updateTask', options?: {afterCommit?: boolean}): void;
}
export function createDashboardMock(options?: {tournaments?: Tournament[]; user?: User; allowed?: boolean; now?: () => string}): DashboardMock;
export type PhaseKind = 'ready' | 'reply' | 'blocked' | 'done';
export function analyzeTournament(tournament: Tournament): {tasks: {id: string; kind: PhaseKind; label: string; blockerIds: string[]}[]; counts: Record<PhaseKind, number>};
export function isPending(task: Task): boolean;
export function getEditableFields(source: Task['source'], role: User['role']): EditableField[];
export function validateContract(name: string, value: unknown): {valid: boolean; issues: {path: string; keyword: string; message: string}[]};
export function assertContract<T>(name: string, value: T): T;
export class ContractValidationError extends Error {issues: {path: string; keyword: string; message: string}[]}
export interface ParticipationSummary {
  tournamentId: string; taskId: string; version: string;
  rosterStatus: 'missing' | 'incomplete' | 'ready'; targetCount: number | null;
  answers: {yes: number; maybe: number; no: number; unanswered: number} | null;
  unmappedAnswerGroups: number; lastImportedAt: string;
}
export function assessParticipation(summary: ParticipationSummary): {kind: string; answeredCount: number | null; unansweredCount: number | null; undecidedCount: number | null; canComplete: boolean};
